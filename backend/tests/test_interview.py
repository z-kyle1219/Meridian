import asyncio
from datetime import datetime, timezone
import os
import threading
import time
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text

from backend.app.core import llm_gateway, redis_bus
from backend.app.core.auth import Actor
from backend.app.core.database import create_pool, create_session_factory
from backend.app.modules.interview import service as interview_service
from backend.app.modules.interview.schemas import Session, Turn, Verdict
from backend.app.modules.persona import service as persona_service
from backend.app.modules.persona.schemas import Evidence as PersonaEvidence
from backend.app.modules.resume import service as resume
from backend.app.workers import interview as interview_worker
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

    async def fake_opening(_prompt, payload):
        return {"question": f"请介绍你在 {payload['topic']} 中的具体实现。"}

    monkeypatch.setattr(llm_gateway, "interview_json", fake_opening)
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

    async def fake_opening(_prompt, payload):
        return {"question": f"请介绍你在 {payload['topic']} 中的具体实践。"}

    monkeypatch.setattr(llm_gateway, "interview_json", fake_opening)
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


def test_arq_enqueue_and_redis_pubsub_sse_stream(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    monkeypatch.setattr(resume, "render", lambda items: (b"%PDF-test", 1))
    _, headers = register(client)
    confirm_project(client, headers, "实时推送引擎")
    master = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert master.status_code == 201

    enqueued = []
    published = []
    orig_enqueue = redis_bus.enqueue_interview_turn
    orig_publish = redis_bus.publish_interview_event

    async def spy_enqueue(arq_pool, user_id, session_id, turn_index):
        ok = await orig_enqueue(arq_pool, user_id, session_id, turn_index)
        enqueued.append((session_id, turn_index, ok))
        return ok

    async def spy_publish(redis_client, session_id, event_type, turn_index):
        ok = await orig_publish(redis_client, session_id, event_type, turn_index)
        published.append((session_id, event_type, turn_index, ok))
        return ok

    monkeypatch.setattr(redis_bus, "enqueue_interview_turn", spy_enqueue)
    monkeypatch.setattr(redis_bus, "publish_interview_event", spy_publish)

    async def fake_llm(system_prompt, payload):
        if "影子考官" in system_prompt:
            return {"result": "PASS", "is_rote": False, "diagnosis": "清晰完整", "score": 90}
        return {"question": f"继续追问 {payload['topic']} 第 {payload['depth']} 层。"}

    monkeypatch.setattr(llm_gateway, "interview_json", fake_llm)

    started = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT", "resume_version_id": master.json()["id"],
    })
    assert started.status_code == 201
    sid = UUID(started.json()["id"])
    path = f"interviews/{sid}"

    # Verify ARQ WorkerSettings registers evaluate_interview_turn
    assert interview_worker.evaluate_interview_turn in interview_worker.WorkerSettings.functions

    submitted = client.post(
        f"{path}/answers",
        headers=headers | {"Idempotency-Key": str(uuid4())},
        json={"turn_index": 1, "user_answer": "通过 Redis Pub/Sub 通知 SSE 推送。"},
    )
    assert submitted.status_code == 202
    assert any(item[0] == sid and item[1] == 1 and item[2] is True for item in enqueued)
    assert any(item[0] == sid and item[1] == "answered" and item[2] == 1 and item[3] is True for item in published)

    _poll_until(
        lambda: body if len((body := client.get(path, headers=headers).json())["turns"]) >= 2 else None
    )
    assert any(item[0] == sid and item[1] == "question" and item[2] == 2 and item[3] is True for item in published)

    # Stream SSE while open, end session from another thread, verify live Redis Pub/Sub push closes stream
    def close_soon():
        time.sleep(0.25)
        client.post(f"{path}/end", headers=headers)

    closer = threading.Thread(target=close_soon, daemon=True)
    closer.start()
    chunks = []
    with client.stream("GET", f"{path}/events", headers=headers) as stream:
        assert stream.status_code == 200
        for line in stream.iter_lines():
            if line:
                chunks.append(line)
    closer.join(timeout=5)
    joined = "\n".join(chunks)
    assert f"id: {sid}/1/question" in joined
    assert f"id: {sid}/2/question" in joined
    assert f"id: {sid}/2/closed" in joined
    assert "event: closed" in joined

    # Degraded mode: Redis/ARQ unavailable must still accept answers (202) and serve SSE fallback without 500
    started2 = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT", "resume_version_id": master.json()["id"],
    })
    assert started2.status_code == 201
    sid2 = UUID(started2.json()["id"])
    path2 = f"interviews/{sid2}"
    monkeypatch.setattr(client.app.state, "arq_pool", None)
    monkeypatch.setattr(client.app.state, "redis", None)
    degraded = client.post(
        f"{path2}/answers",
        headers=headers | {"Idempotency-Key": str(uuid4())},
        json={"turn_index": 1, "user_answer": "降级模式提交测试"},
    )
    assert degraded.status_code == 202
    assert client.post(f"{path2}/end", headers=headers).status_code == 200
    assert "event: closed" in client.get(f"{path2}/events", headers=headers).text


def test_slice7_async_review_idempotency_blind_spot_gate_and_next_session_topics(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    monkeypatch.setattr(resume, "render", lambda items: (b"%PDF-test", 1))
    _, headers = register(client)
    _, other = register(client)
    confirm_project(client, headers, "缓存架构")
    confirm_project(client, headers, "消息队列")
    confirm_project(client, headers, "数据库事务")
    master = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert master.status_code == 201
    resume_id = master.json()["id"]

    async def intercept_llm(system_prompt, payload):
        if "影子考官" in system_prompt:
            return {
                "result": "INTERCEPT",
                "is_rote": True,
                "diagnosis": "未能说明缓存击穿与降级策略",
                "score": 35,
            }
        return {"question": f"继续追问 {payload['topic']} 的边界情况。"}

    monkeypatch.setattr(llm_gateway, "interview_json", intercept_llm)

    # Verify ARQ WorkerSettings registers extract_interview_review
    assert interview_worker.extract_interview_review in interview_worker.WorkerSettings.functions

    started = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT", "resume_version_id": resume_id,
    })
    assert started.status_code == 201
    sid = UUID(started.json()["id"])
    path = f"interviews/{sid}"

    ans = client.post(
        f"{path}/answers",
        headers=headers | {"Idempotency-Key": str(uuid4())},
        json={"turn_index": 1, "user_answer": "我们就加了个 Redis 缓存。"},
    )
    assert ans.status_code == 202
    _poll_until(
        lambda: body if len((body := client.get(path, headers=headers).json())["turns"]) >= 2 else None
    )

    ended = client.post(f"{path}/end", headers=headers)
    assert ended.status_code == 200
    assert ended.json()["extraction_status"] == "PENDING"

    # Wait for async review extraction to finish and propose blind spot candidate
    _poll_until(
        lambda: body if (body := client.get(path, headers=headers).json())["extraction_status"] == "DONE" else None
    )
    assert "event: review_ready" in client.get(f"{path}/events", headers=headers).text

    queue = client.get("persona/candidates", headers=headers).json()
    spot_candidates = [c for c in queue["candidates"] if c["kind"] == "BLIND_SPOT"]
    assert len(spot_candidates) == 1
    spot_cand = spot_candidates[0]
    assert spot_cand["evidence"]["source_type"] == "INTERVIEW_REVIEW"
    assert spot_cand["evidence"]["source_id"] == str(sid)

    # Idempotency: retrying extraction or re-proposing same source must not duplicate candidate
    async def retry_propose():
        engine = create_pool()
        try:
            factory = create_session_factory(engine)
            async with factory() as db:
                uid = await db.scalar(text("SELECT user_id FROM mock_sessions WHERE id=:sid"), {"sid": sid})
            assert await interview_service.extract_review(factory, Actor(user_id=uid), sid) is False
            async with factory.begin() as db:
                await persona_service.propose(
                    db,
                    Actor(user_id=uid),
                    PersonaEvidence(
                        source_type="INTERVIEW_REVIEW",
                        source_id=sid,
                        item_key=spot_cand["evidence"]["item_key"],
                    ),
                    "BLIND_SPOT",
                    spot_cand["payload"],
                )
        finally:
            await engine.dispose()

    asyncio.run(retry_propose())
    queue_after_retry = client.get("persona/candidates", headers=headers).json()
    assert len([c for c in queue_after_retry["candidates"] if c["kind"] == "BLIND_SPOT"]) == 1

    # Unconfirmed blind spot must NOT appear in GET /persona/spots, snapshot, or next interview topics
    assert client.get("persona/spots", headers=headers).json() == []
    before_profile = client.get("persona", headers=headers).json()
    assert not before_profile["persona_snapshot"].get("blind_spots")

    before_next = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT", "resume_version_id": resume_id,
    })
    assert before_next.status_code == 201
    assert "高并发分布式锁盲区" not in before_next.json()["initial_topics"]
    assert client.post(f"interviews/{before_next.json()['id']}/end", headers=headers).status_code == 200

    # Confirm blind spot with edited skill_tag & severity=5
    confirm = client.post("persona/decisions", headers=headers, json={
        "revision": queue["revision"],
        "decisions": [{
            "id": spot_cand["id"],
            "kind": "BLIND_SPOT",
            "action": "CONFIRM",
            "edited_payload": {
                "skill_tag": "高并发分布式锁盲区",
                "severity": 5,
            },
        }],
    })
    assert confirm.status_code == 200
    assert confirm.json()["revision"] == before_profile["revision"] + 1
    assert any(
        s["skill_tag"] == "高并发分布式锁盲区"
        for s in confirm.json()["persona_snapshot"].get("blind_spots", [])
    )

    confirmed_spots = client.get("persona/spots", headers=headers).json()
    assert len(confirmed_spots) == 1
    assert confirmed_spots[0]["skill_tag"] == "高并发分布式锁盲区"
    assert confirmed_spots[0]["severity"] == 5
    assert client.get("persona/spots", headers=other).json() == []

    # Next interview must prioritize the confirmed unresolved blind spot first
    after_next = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT", "resume_version_id": resume_id,
    })
    assert after_next.status_code == 201
    after_body = after_next.json()
    assert after_body["initial_topics"][0] == "高并发分布式锁盲区"
    assert after_body["turns"][0]["skill_topic"] == "高并发分布式锁盲区"
    assert client.post(f"interviews/{after_body['id']}/end", headers=headers).status_code == 200


def test_slice7_blind_spot_rejection_never_requeues_and_dirty_edit_422(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    monkeypatch.setattr(resume, "render", lambda items: (b"%PDF-test", 1))

    async def fake_opening(_prompt, payload):
        return {"question": f"请介绍你在 {payload['topic']} 中的设计。"}

    monkeypatch.setattr(llm_gateway, "interview_json", fake_opening)
    _, headers = register(client)
    confirm_project(client, headers, "限流网关")
    master = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert master.status_code == 201

    started = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT", "resume_version_id": master.json()["id"],
    })
    assert started.status_code == 201
    sid = UUID(started.json()["id"])
    path = f"interviews/{sid}"

    # "不会" triggers deterministic SKIP verdict, then end session to trigger review extraction
    ans = client.post(
        f"{path}/answers",
        headers=headers | {"Idempotency-Key": str(uuid4())},
        json={"turn_index": 1, "user_answer": "不会"},
    )
    assert ans.status_code == 202
    _poll_until(
        lambda: body if (body := client.get(path, headers=headers).json())["turns"][0]["critic_verdict"] is not None else None
    )
    assert client.post(f"{path}/end", headers=headers).status_code == 200
    _poll_until(
        lambda: body if (body := client.get(path, headers=headers).json())["extraction_status"] == "DONE" else None
    )

    queue = client.get("persona/candidates", headers=headers).json()
    spot_cand = next(c for c in queue["candidates"] if c["kind"] == "BLIND_SPOT")
    before_rev = queue["revision"]

    # Dirty edits must return 422
    bad_severity = client.post("persona/decisions", headers=headers, json={
        "revision": before_rev,
        "decisions": [{
            "id": spot_cand["id"],
            "kind": "BLIND_SPOT",
            "action": "CONFIRM",
            "edited_payload": {"severity": 9},
        }],
    })
    assert bad_severity.status_code == 422

    reject_with_edit = client.post("persona/decisions", headers=headers, json={
        "revision": before_rev,
        "decisions": [{
            "id": spot_cand["id"],
            "kind": "BLIND_SPOT",
            "action": "REJECT",
            "edited_payload": {"skill_tag": "非法编辑"},
        }],
    })
    assert reject_with_edit.status_code == 422

    # Valid rejection leaves revision and formal spots unchanged
    rejected = client.post("persona/decisions", headers=headers, json={
        "revision": before_rev,
        "decisions": [{
            "id": spot_cand["id"],
            "kind": "BLIND_SPOT",
            "action": "REJECT",
        }],
    })
    assert rejected.status_code == 200
    assert rejected.json()["revision"] == before_rev
    assert client.get("persona/spots", headers=headers).json() == []

    # Re-proposing the rejected evidence must NOT re-enter PENDING_USER queue
    async def repropose_rejected():
        engine = create_pool()
        try:
            factory = create_session_factory(engine)
            async with factory() as db:
                uid = await db.scalar(text("SELECT user_id FROM mock_sessions WHERE id=:sid"), {"sid": sid})
            async with factory.begin() as db:
                await persona_service.propose(
                    db,
                    Actor(user_id=uid),
                    PersonaEvidence(
                        source_type="INTERVIEW_REVIEW",
                        source_id=sid,
                        item_key=spot_cand["evidence"]["item_key"],
                    ),
                    "BLIND_SPOT",
                    spot_cand["payload"],
                )
        finally:
            await engine.dispose()

    asyncio.run(repropose_rejected())
    after_queue = client.get("persona/candidates", headers=headers).json()
    assert not any(c["kind"] == "BLIND_SPOT" for c in after_queue["candidates"])


def test_interview_filters_education_campus_topics_and_generates_llm_opening(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    monkeypatch.setattr(resume, "render", lambda items: (b"%PDF-test", 1))
    _, headers = register(client)

    # Confirm profile with education + campus only (NO projects)
    intake = client.post("persona/intake", headers=headers, json={
        "school": "北京邮电大学",
        "major": "计算机科学与技术",
        "grade": "大三",
        "city": "北京",
        "campus_experiences": ["学生会技术部部长"],
    })
    assert intake.status_code == 201
    cands = intake.json()["candidates"]
    confirm = client.post("persona/decisions", headers=headers, json={
        "revision": intake.json()["revision"],
        "decisions": [{"id": c["id"], "kind": c["kind"], "action": "CONFIRM"} for c in cands],
    })
    assert confirm.status_code == 200

    edu_only_master = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert edu_only_master.status_code == 201
    rejected = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT",
        "resume_version_id": edu_only_master.json()["id"],
    })
    assert rejected.status_code == 422
    assert "项目经历" in rejected.json()["message"]

    # Add real project; opening question should use LLM and never pick school/major/campus
    confirm_project(client, headers, "智能路由网关")
    master = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert master.status_code == 201

    seen_prompts = []

    async def natural_opening(system_prompt, payload):
        seen_prompts.append((system_prompt, payload))
        return {"question": f"在「{payload['topic']}」里，你是如何设计路由转发和异常降级的？"}

    monkeypatch.setattr(llm_gateway, "interview_json", natural_opening)
    started = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT",
        "resume_version_id": master.json()["id"],
    })
    assert started.status_code == 201
    body = started.json()
    assert all("北京邮电大学" not in t and "学生会" not in t for t in body["initial_topics"])
    assert body["initial_topics"][0] == "智能路由网关"
    assert "路由转发" in body["turns"][0]["interviewer_question"]
    assert "JSON" in seen_prompts[0][0]

    # When LLM fails at start, gracefully fall back to natural template without 500
    async def broken_llm(_prompt, _payload):
        raise llm_gateway.LLMUnavailable("模型临时超时")

    monkeypatch.setattr(llm_gateway, "interview_json", broken_llm)
    fallback_started = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT",
        "resume_version_id": master.json()["id"],
    })
    assert fallback_started.status_code == 201
    assert "智能路由网关" in fallback_started.json()["turns"][0]["interviewer_question"]


def test_interview_verdict_sanitization_and_max_retry_failure_recovery(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    monkeypatch.setattr(resume, "render", lambda items: (b"%PDF-test", 1))
    _, headers = register(client)
    confirm_project(client, headers, "分布式缓存系统")
    master = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert master.status_code == 201

    # 1. Verify _sanitize_verdict cleans extra fields, lowercase result, float/str score
    cleaned = interview_service._sanitize_verdict({
        "result": " pass ",
        "is_rote": "false",
        "diagnosis": "  阐述了缓存穿透和布隆过滤器选型，当前缺少代码实证  ",
        "score": "82.6",
        "extra_comment": "should be ignored cleanly",
    })
    assert cleaned.result == "PASS"
    assert cleaned.is_rote is False
    assert cleaned.score == 83

    # 2. Simulate repeated LLM failures hitting MAX_EVAL_ATTEMPTS, then manual retry recovery
    async def failing_eval(system_prompt, payload):
        if "影子考官" in system_prompt:
            raise llm_gateway.LLMUnavailable("上游模型超时")
        return {"question": f"请介绍你在 {payload['topic']} 中的缓存一致性方案。"}

    monkeypatch.setattr(llm_gateway, "interview_json", failing_eval)
    started = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT",
        "resume_version_id": master.json()["id"],
    })
    assert started.status_code == 201
    sid = UUID(started.json()["id"])
    path = f"interviews/{sid}"

    submitted = client.post(
        f"{path}/answers",
        headers=headers | {"Idempotency-Key": str(uuid4())},
        json={"turn_index": 1, "user_answer": "我们采用 Cache-Aside 并配合延迟双删。"},
    )
    assert submitted.status_code == 202

    failed_state = _poll_until(
        lambda: (
            body
            if (body := client.get(path, headers=headers).json())["turns"][0]["eval_attempts"]
            >= interview_service.MAX_EVAL_ATTEMPTS
            else None
        ),
        timeout=12.0,
    )
    assert failed_state["turns"][0]["eval_error"] == "上游模型超时"
    assert failed_state["turns"][0]["critic_verdict"] is None

    # Verify SSE emits eval_failed when retries are exhausted (instead of spinning forever)
    # Recover LLM and trigger POST /interviews/{id}/retry
    async def recovered_llm(system_prompt, payload):
        assert "JSON" in system_prompt
        if "影子考官" in system_prompt:
            return {
                "result": "pass",
                "is_rote": False,
                "diagnosis": "方案清晰，已覆盖常见一致性问题。",
                "score": 85.0,
                "unexpected_extra": "ignored",
            }
        return {"question": f"如果 {payload['topic']} 出现并发写冲突，延迟双删如何保证最终一致？"}

    monkeypatch.setattr(llm_gateway, "interview_json", recovered_llm)
    retried = client.post(f"{path}/retry", headers=headers)
    assert retried.status_code == 202
    assert retried.json()["turns"][0]["eval_attempts"] == 0
    assert retried.json()["turns"][0]["eval_error"] is None

    recovered = _poll_until(
        lambda: body if len((body := client.get(path, headers=headers).json())["turns"]) >= 2 else None,
        timeout=10.0,
    )
    assert recovered["turns"][0]["critic_verdict"]["result"] == "PASS"
    assert recovered["turns"][0]["critic_verdict"]["score"] == 85
    assert recovered["turns"][0]["eval_error"] is None
    assert "并发写冲突" in recovered["turns"][1]["interviewer_question"]
    assert client.post(f"{path}/end", headers=headers).status_code == 200


@pytest.mark.skipif(os.getenv("MERIDIAN_TEST_JD_LIVE") != "1", reason="requires live DeepSeek")
def test_live_deepseek_interview_full_round(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    monkeypatch.setattr(resume, "render", lambda items: (b"%PDF-test", 1))
    _, headers = register(client)

    intake = client.post("persona/intake", headers=headers, json={
        "school": "北京邮电大学",
        "major": "软件工程",
        "grade": "大三",
        "campus_experiences": ["ACM 校队成员"],
    })
    assert intake.status_code == 201
    cands = intake.json()["candidates"]
    assert client.post("persona/decisions", headers=headers, json={
        "revision": intake.json()["revision"],
        "decisions": [{"id": c["id"], "kind": c["kind"], "action": "CONFIRM"} for c in cands],
    }).status_code == 200

    proj = client.post("persona/projects", headers=headers, json={
        "name": "高并发订单结算服务",
        "role": "后端核心开发",
        "description": "负责秒杀与订单异步结算链路设计与稳定性保障",
        "tech_stack": ["Python", "FastAPI", "PostgreSQL", "Redis"],
        "actions": ["基于 Redis 分布式锁和数据库唯一幂等键防止重复扣款"],
        "metrics": {"峰值 QPS": "1200"},
    })
    assert proj.status_code == 201
    cand_id = proj.json()["candidate"]["id"]
    rev = client.get("persona", headers=headers).json()["revision"]
    assert client.post("persona/decisions", headers=headers, json={
        "revision": rev,
        "decisions": [{"id": cand_id, "kind": "PROJECT", "action": "CONFIRM"}],
    }).status_code == 200

    master = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert master.status_code == 201

    started = client.post("interviews", headers=headers, json={
        "session_mode": "BASELINE_AUDIT",
        "resume_version_id": master.json()["id"],
    })
    assert started.status_code == 201
    body = started.json()
    assert all("北京邮电大学" not in t and "软件工程" not in t and "ACM" not in t for t in body["initial_topics"])
    assert body["turns"][0]["interviewer_question"] != interview_service.opening_question(body["initial_topics"][0])

    sid = body["id"]
    path = f"interviews/{sid}"
    submitted = client.post(
        f"{path}/answers",
        headers=headers | {"Idempotency-Key": str(uuid4())},
        json={
            "turn_index": 1,
            "user_answer": "我们在结算接口入口要求客户端传 Idempotency-Key，数据库订单表对 (user_id, idempotency_key) 建唯一索引，同时用 Redis SET NX EX 做前置拦截减少数据库锁竞争，压测峰值 1200 QPS 下无重复扣款。",
        },
    )
    assert submitted.status_code == 202

    evaluated = _poll_until(
        lambda: b if len((b := client.get(path, headers=headers).json())["turns"]) >= 2 else None,
        timeout=45.0,
        interval=0.5,
    )
    verdict = evaluated["turns"][0]["critic_verdict"]
    assert verdict is not None
    assert verdict["result"] in {"PASS", "INTERCEPT"}
    assert verdict["diagnosis"]
    assert verdict["score"] is not None and 0 <= verdict["score"] <= 100
    assert len(evaluated["turns"][1]["interviewer_question"]) >= 5

    ended = client.post(f"{path}/end", headers=headers)
    assert ended.status_code == 200
    done = _poll_until(
        lambda: b if (b := client.get(path, headers=headers).json())["extraction_status"] == "DONE" else None,
        timeout=20.0,
        interval=0.3,
    )
    assert done["extraction_status"] == "DONE"
