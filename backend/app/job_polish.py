import json
from typing import TypedDict

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError

from .chunking import blocks_from_text
from .models import Job, Resume
from .resume_draft import blocks_from_profile, draft_resume
from .schemas import JobRequirementSet, ProfileInput
from .scoring import score_fit
from .services import _job_input
from .tracing import traced_node


class ProjectExcerpt(BaseModel):
    source: str = Field(min_length=1, max_length=1024)
    text: str = Field(min_length=1, max_length=16000)


class PolishAction(BaseModel):
    evidence: str | None = Field(default=None, max_length=4000)
    excerpts: list[ProjectExcerpt] = Field(default_factory=list, max_length=4)
    accept: bool | None = None


class PolishState(TypedDict, total=False):
    plan: list[str]
    evidence: str
    excerpts: list[dict[str, str]]
    draft: dict
    accepted: bool


def build_graph(run, client, checkpointer):
    from langgraph.graph import END, START, StateGraph
    from langgraph.types import interrupt

    def plan(_state):
        result = run.baseline["result"]
        return {"plan": (result["must_gaps"] + result["gaps"])[:3]}

    def collect(state):
        supplied = interrupt({"stage": "evidence", "plan": state["plan"]})
        return supplied if isinstance(supplied, dict) else {"evidence": supplied}

    def write(state):
        blocks = blocks_from_profile(run.baseline["candidate"])
        blocks.extend(blocks_from_text(state["evidence"], source="用户确认的补充材料"))

        class TargetedWriter:
            def complete_json(self, *, system, user):
                return client.complete_json(
                    system=system.replace("不针对任何岗位", "面向目标岗位").replace(
                        "或任何针对某个 JD 的措辞，那是下一阶段的事", "或未获候选人材料支持的能力"
                    ),
                    user=user + "\n以下 JD 与缺口仅供选择表达重点，不能作为候选人事实或引用：\n"
                    + json.dumps({
                        "jd": run.jd,
                        "gaps": state["plan"],
                        "project_context": state.get("excerpts", []),
                    }, ensure_ascii=False),
                )

        result = draft_resume(blocks, TargetedWriter())
        return {"draft": {
            "content": result.content.model_dump() if result.content else None,
            "degraded": result.degraded,
            "notes": result.notes,
            "sources": [{"id": chunk.chunk_id, "text": chunk.text, "source": chunk.source} for chunk in result.cited],
        }}

    def review(state):
        draft = state["draft"]
        if draft["degraded"] or not draft["content"]:
            return {"accepted": False}
        return {"accepted": interrupt({"stage": "review", "draft": draft})}

    graph = StateGraph(PolishState)
    for name, handler in (("plan", plan), ("collect", collect), ("write", write), ("review", review)):
        graph.add_node(name, traced_node("job_polish", name, handler))
    graph.add_edge(START, "plan")
    graph.add_edge("plan", "collect")
    graph.add_edge("collect", "write")
    graph.add_edge("write", "review")
    graph.add_edge("review", END)
    return graph.compile(checkpointer=checkpointer)


def save_polish_result(session, run, state):
    saved = session.get(Resume, run.id)
    if saved is not None:
        return saved

    baseline = run.baseline
    if baseline["scoring_version"] != "v1":
        raise HTTPException(409, "该任务的评分版本暂不可复测")
    before = baseline["result"]
    evidence = state["evidence"].strip()
    after = before
    if evidence:
        candidate = ProfileInput.model_validate(baseline["candidate"])
        candidate.experiences = [*candidate.experiences, evidence]
        jd = dict(run.jd)
        for name in ("title", "company", "description", "requirements"):
            jd[name] = jd.get(name) or "未提供"
        job = _job_input(Job(**jd), baseline["preferences"]["employment_type"])
        requirements = JobRequirementSet.model_validate(baseline["requirements"])
        after = score_fit(candidate, job, requirements).model_dump(mode="json")
        after["score_source"] = before["score_source"]

    source = session.get(Resume, baseline["source_resume_id"]) if baseline["source_resume_id"] else None
    version = source.version + 1 if source and source.user_id == run.user_id else 1
    draft = state["draft"]
    saved = Resume(
        id=run.id,
        user_id=run.user_id,
        source_type="tailored",
        source_name="JD 定向打磨",
        version=version,
        content={
            **draft["content"],
            "cited_chunks": draft["sources"],
            "run_id": run.id,
            "jd_revision_id": run.jd_revision_id,
            "baseline_match_id": baseline["id"],
            "source_resume_id": baseline["source_resume_id"],
            "confirmed_evidence": evidence,
            "confirmed_project_excerpts": state.get("excerpts", []),
            "comparison": {"before": before, "after": after},
        },
    )
    session.add(saved)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        existing = session.get(Resume, run.id)
        if existing is None:
            raise
        return existing
    return saved


class NextStepState(TypedDict, total=False):
    score: float
    breakdown: list[dict]
    actions: list[str]
    learning: list[dict]


def recommend_next_steps(state: NextStepState):
    actions = ["interview", "learn", "switch"] if state["score"] >= 0.8 else ["learn", "switch", "interview"]
    learning = []
    for item in state["breakdown"]:
        if item["status"] == "covered":
            continue
        terms = "、".join(item["missing_terms"])
        practice = (
            f"围绕 {terms} 做一个小练习，记录实现步骤与验证结果。"
            if terms else "准备一个能展示这项要求的项目案例，写清你的做法和验证结果。"
        )
        learning.append({"requirement_id": item["requirement_id"], "text": item["text"], "practice": practice})
    return {"actions": actions, "learning": learning}


def next_steps(report):
    from langgraph.graph import START, END, StateGraph

    graph = StateGraph(NextStepState)
    graph.add_node("recommend", traced_node("job_next_steps", "recommend", recommend_next_steps))
    graph.add_edge(START, "recommend")
    graph.add_edge("recommend", END)
    result = graph.compile().invoke({"score": report["score"], "breakdown": report["breakdown"]})
    return {"actions": result["actions"], "learning": result["learning"]}


def run_polish(run, client, action: PolishAction, *, session=None):
    try:
        from langgraph.checkpoint.sqlite import SqliteSaver
        from langgraph.types import Command
    except ImportError as exc:
        raise HTTPException(503, "请先安装 LangGraph 打磨依赖") from exc

    config = {"configurable": {"thread_id": run.id}}
    with SqliteSaver.from_conn_string("job_polish.sqlite3") as saver:
        graph = build_graph(run, client, saver)
        snapshot = graph.get_state(config)
        if not snapshot.values:
            graph.invoke({}, config)
        elif snapshot.interrupts:
            stage = snapshot.interrupts[0].value["stage"]
            value = action.accept
            if stage == "evidence":
                value = None if action.evidence is None else {
                    "evidence": action.evidence,
                    "excerpts": [excerpt.model_dump() for excerpt in action.excerpts] if action.evidence.strip() else [],
                }
            if value is not None:
                graph.invoke(Command(resume=value), config)
        elif snapshot.next:
            graph.invoke(None, config)
        snapshot = graph.get_state(config)
        result = {
            **snapshot.values,
            "stage": snapshot.interrupts[0].value["stage"] if snapshot.interrupts else "done",
        }
    if result["stage"] == "done" and result.get("accepted") and session is not None:
        saved = save_polish_result(session, run, result)
        result.update(resume_id=saved.id, version=saved.version, comparison=saved.content["comparison"])
        result["next_steps"] = next_steps(result["comparison"]["after"])
    return result
