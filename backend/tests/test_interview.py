import asyncio
from datetime import datetime, timezone
import threading
import time
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text

from backend.app.core import llm_gateway
from backend.app.core.auth import Actor
from backend.app.core.database import create_pool, create_session_factory
from backend.app.modules.interview import service as interview_service
from backend.app.modules.interview.schemas import Session, Turn, Verdict
from backend.app.modules.resume import service as resume
from backend.tests.test_persona import client, register
from backend.tests.test_resume import confirm_project


def _poll_until(predicate, timeout=10.0, interval=0.15):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = predicate()
        if value:
            return value
        time.sleep(interval)
    raise AssertionError("Timed out waiting for async interview evaluation")


def test_interview_rejects_blank_answer_and_foreign_session(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    monkeypatch.setattr(resume, "render", lambda items: (b"%PDF-test", 1))
    _, headers = register(client)
    _, other = register(client)
    confirm_project(client, headers, "项目面试")
    version = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert version.status_code == 201
    start = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT", "resume_version_id": version.json()["id"],
    })
    assert start.status_code == 201
    path = f"interviews/{start.json()['id']}"
    assert client.get(path, headers=other).status_code == 404
    bad_key = client.post(
        f"{path}/answers",
        headers=headers | {"Idempotency-Key": "not-a-uuid"},
        json={"turn_index": 1, "user_answer": "测试回答"},
    )
    assert bad_key.status_code == 422
    assert "Idempotency-Key" in bad_key.json()["message"]
    keyed = headers | {"Idempotency-Key": str(uuid4())}
    blank = client.post(f"{path}/answers", headers=keyed, json={"turn_index": 1, "user_answer": " "})
    assert blank.status_code == 422
    assert "答案不能为空" in blank.json()["message"]
    answer = {"turn_index": 1, "user_answer": "不会"}
    assert client.post(f"{path}/answers", headers=keyed, json=answer).status_code == 202
    assert client.post(f"{path}/answers", headers=keyed, json=answer).status_code == 202
    assert client.post(f"{path}/answers", headers=keyed, json=answer | {"user_answer": "不同"}).status_code == 409
    closed = client.post(f"{path}/end", headers=headers)
    assert closed.status_code == 200
    assert closed.json()["summary"].startswith("已作答 1 题")
    assert client.post(f"{path}/end", headers=headers).json() == closed.json()
    assert "event: closed" in client.get(f"{path}/events", headers=headers).text


def test_jd_targeted_mode_validation_and_empty_topics_422(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    monkeypatch.setattr(resume, "render", lambda items: (b"%PDF-test", 1))
    _, headers = register(client)
    _, other = register(client)

    intake = client.post("persona/intake", headers=headers, json={"city": "北京"})
    assert intake.status_code == 201
    cands = intake.json()["candidates"]
    confirm_name = client.post("persona/decisions", headers=headers, json={
        "revision": intake.json()["revision"],
        "decisions": [{"id": c["id"], "kind": c["kind"], "action": "CONFIRM"} for c in cands],
    })
    assert confirm_name.status_code == 200
    empty_master = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert empty_master.status_code == 201
    no_topics = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT", "resume_version_id": empty_master.json()["id"],
    })
    assert no_topics.status_code == 422
    assert "考点" in no_topics.json()["message"]

    confirm_project(client, headers, "订单系统")
    master = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert master.status_code == 201

    async def fake_extract_jd(_):
        return {
            "company_name": "星图科技",
            "job_title": "后端工程师",
            "required": ["PostgreSQL", "FastAPI"],
            "preferred": ["Redis"],
            "focus": ["并发锁"],
        }

    monkeypatch.setattr(llm_gateway, "extract_jd", fake_extract_jd)
    preview = client.post("jds/preview", headers=headers, json={
        "source_type": "TEXT",
        "raw_text": "招聘后端工程师，要求掌握 PostgreSQL、FastAPI 和 Redis，熟悉并发锁设计。",
    })
    assert preview.status_code == 200
    saved_jd = client.post("jds", headers=headers, json=preview.json())
    assert saved_jd.status_code == 201
    jd_id = saved_jd.json()["id"]

    missing_jd = client.post("interviews", headers=headers, json={
        "session_mode": "JD_TARGETED", "resume_version_id": master.json()["id"],
    })
    assert missing_jd.status_code == 422
    extra_jd = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT",
        "resume_version_id": master.json()["id"],
        "target_jd_id": jd_id,
    })
    assert extra_jd.status_code == 422

    confirm_project(client, other, "其他项目")
    other_master = client.post("resumes", headers=other, json={"resume_type": "MASTER"})
    assert other_master.status_code == 201
    foreign_jd = client.post("interviews", headers=other, json={
        "session_mode": "JD_TARGETED",
        "resume_version_id": other_master.json()["id"],
        "target_jd_id": jd_id,
    })
    assert foreign_jd.status_code == 404

    targeted = client.post("interviews", headers=headers, json={
        "session_mode": "JD_TARGETED",
        "resume_version_id": master.json()["id"],
        "target_jd_id": jd_id,
    })
    assert targeted.status_code == 201
    body = targeted.json()
    assert body["session_mode"] == "JD_TARGETED"
    assert body["target_jd_id"] == jd_id
    assert "PostgreSQL" in body["initial_topics"]
    assert body["turns"][0]["skill_topic"] == body["initial_topics"][0]


def test_dual_role_state_machine_three_intercepts_and_twelve_turn_cap(client, monkeypatch, tmp_path):
    now = datetime.now(timezone.utc)
    sid, rid = uuid4(), uuid4()

    def make_turn(idx, topic, depth, verdict=None):
        return Turn(
            id=uuid4(),
            turn_index=idx,
            skill_topic=topic,
            probe_depth=depth,
            interviewer_question=f"Q{idx}",
            user_answer="A",
            critic_verdict=verdict,
            answered_at=now,
        )

    def make_session(turns):
        return Session(
            id=sid,
            session_mode="BASELINE_AUDIT",
            resume_version_id=rid,
            target_jd_id=None,
            initial_topics=["T1", "T2"],
            started_at=now,
            turns=turns,
        )

    pass_v = Verdict(result="PASS", is_rote=False, diagnosis="ok", score=85)
    intercept_v = Verdict(result="INTERCEPT", is_rote=True, diagnosis="vague", score=40)

    # PASS advances depth 1 -> 2 -> 3, then switches to next topic at depth 1
    assert interview_service.next_probe(make_session([make_turn(1, "T1", 1)]), pass_v) == ("T1", 2)
    assert interview_service.next_probe(make_session([make_turn(2, "T1", 2)]), pass_v) == ("T1", 3)
    assert interview_service.next_probe(make_session([make_turn(3, "T1", 3)]), pass_v) == ("T2", 1)

    # Three consecutive INTERCEPTs on T1 force topic switch to T2 (depth 1)
    t1_1 = make_turn(1, "T1", 1, intercept_v)
    t1_2 = make_turn(2, "T1", 1, intercept_v)
    assert interview_service.next_probe(make_session([make_turn(1, "T1", 1)]), intercept_v) == ("T1", 1)
    assert interview_service.next_probe(make_session([t1_1, make_turn(2, "T1", 1)]), intercept_v) == ("T1", 1)
    assert interview_service.next_probe(make_session([t1_1, t1_2, make_turn(3, "T1", 1)]), intercept_v) == ("T2", 1)

    # 12th turn is allowed to be answered, then deterministically ends session
    assert interview_service.next_probe(make_session([make_turn(12, "T1", 1)]), pass_v) is None

    # End-to-end HTTP + background worker + meridian_test persistence for 3-intercept topic switch
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    monkeypatch.setattr(resume, "render", lambda items: (b"%PDF-test", 1))
    _, headers = register(client)
    confirm_project(client, headers, "风控引擎")
    confirm_project(client, headers, "任务调度")
    master = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert master.status_code == 201

    async def fake_interview_json(system_prompt, payload):
        if "影子考官" in system_prompt:
            return {
                "result": "INTERCEPT",
                "is_rote": True,
                "diagnosis": "回答缺少具体参数和验证数据",
                "score": 45,
            }
        return {"question": f"请进一步说明 {payload['topic']} 在第 {payload['depth']} 层的实现细节。"}

    monkeypatch.setattr(llm_gateway, "interview_json", fake_interview_json)
    started = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT", "resume_version_id": master.json()["id"],
    })
    assert started.status_code == 201
    session = started.json()
    assert len(session["initial_topics"]) >= 2
    first_topic, second_topic = session["initial_topics"][0], session["initial_topics"][1]
    path = f"interviews/{session['id']}"

    for idx in (1, 2, 3):
        submitted = client.post(
            f"{path}/answers",
            headers=headers | {"Idempotency-Key": str(uuid4())},
            json={"turn_index": idx, "user_answer": f"第 {idx} 轮空泛回答"},
        )
        assert submitted.status_code == 202
        session = _poll_until(
            lambda expected=idx + 1: (
                body if len((body := client.get(path, headers=headers).json())["turns"]) >= expected else None
            )
        )

    assert session["turns"][0]["skill_topic"] == first_topic
    assert session["turns"][1]["skill_topic"] == first_topic
    assert session["turns"][2]["skill_topic"] == first_topic
    assert session["turns"][3]["skill_topic"] == second_topic
    assert session["turns"][3]["probe_depth"] == 1

    ended = client.post(f"{path}/end", headers=headers)
    assert ended.status_code == 200
    assert ended.json()["overall_score"] == 45
    assert ended.json()["summary"] == "已作答 3 题，完成评估 3 题。"


def test_dirty_llm_verdict_and_late_worker_after_manual_end(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    monkeypatch.setattr(resume, "render", lambda items: (b"%PDF-test", 1))
    _, headers = register(client)
    confirm_project(client, headers, "支付网关")
    master = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert master.status_code == 201

    entered = threading.Event()
    release = threading.Event()
    finished = threading.Event()

    # 1. Dirty model JSON must raise controlled LLMUnavailable and never corrupt DB or cause 500
    async def dirty_llm(_system_prompt, _payload):
        return {"result": "MAYBE", "score": "high"}

    monkeypatch.setattr(llm_gateway, "interview_json", dirty_llm)
    started = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT", "resume_version_id": master.json()["id"],
    })
    assert started.status_code == 201
    sid = UUID(started.json()["id"])
    path = f"interviews/{sid}"

    submitted = client.post(
        f"{path}/answers",
        headers=headers | {"Idempotency-Key": str(uuid4())},
        json={"turn_index": 1, "user_answer": "我们使用了异步重试和幂等键。"},
    )
    assert submitted.status_code == 202

    async def run_dirty_process():
        engine = create_pool()
        try:
            factory = create_session_factory(engine)
            async with factory() as db:
                uid = await db.scalar(
                    text("SELECT user_id FROM mock_sessions WHERE id=:sid"), {"sid": sid}
                )
            await interview_service.process(factory, Actor(user_id=uid), sid)
        finally:
            await engine.dispose()

    with pytest.raises(llm_gateway.LLMUnavailable):
        asyncio.run(run_dirty_process())
    fetched = client.get(path, headers=headers)
    assert fetched.status_code == 200
    assert fetched.json()["turns"][0]["critic_verdict"] is None

    # 2. Manual end during in-flight LLM call must not block, and late verdict is safely discarded
    async def slow_valid_llm(system_prompt, _payload):
        if "影子考官" in system_prompt:
            entered.set()
            await asyncio.to_thread(release.wait, 5)
            finished.set()
            return {"result": "PASS", "is_rote": False, "diagnosis": "具体清晰", "score": 88}
        return {"question": "迟到的追问不应该落库"}

    monkeypatch.setattr(llm_gateway, "interview_json", slow_valid_llm)
    assert entered.wait(timeout=8), "Background worker did not pick up pending turn"

    ended = client.post(f"{path}/end", headers=headers)
    assert ended.status_code == 200
    assert ended.json()["ended_at"] is not None

    release.set()
    assert finished.wait(timeout=5)
    time.sleep(0.3)

    final = client.get(path, headers=headers)
    assert final.status_code == 200
    body = final.json()
    assert body["ended_at"] is not None
    assert len(body["turns"]) == 1
    assert body["turns"][0]["critic_verdict"] is None
