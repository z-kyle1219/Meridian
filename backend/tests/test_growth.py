import asyncio
from datetime import datetime, timedelta, timezone
import time
from uuid import UUID, uuid4

from sqlalchemy import text

from backend.app.core import llm_gateway
from backend.app.core.auth import Actor
from backend.app.core.database import create_pool, create_session_factory
from backend.app.modules.persona import memories as memory_repo
from backend.app.modules.persona.schemas import Evidence
from backend.app.modules.resume import service as resume
from backend.tests.test_persona import client, register


def _poll_until(predicate, timeout=10.0, interval=0.15):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        val = predicate()
        if val:
            return val
        time.sleep(interval)
    raise AssertionError("Timed out waiting for async prep log extraction")


def test_prep_log_backdate_async_extract_idempotency_and_memory_gate(client, monkeypatch):
    _, headers = register(client)
    _, other = register(client)

    async def fake_extract(raw_content: str, _log_type: str | None = None):
        if "Redis" in raw_content:
            return [
                {
                    "memory_type": "INTERVIEW_LESSON",
                    "content": "掌握 Redis 脑裂场景下 min-replicas-to-write 的丢数边界与降级权衡",
                    "skill_tags": ["Redis", "分布式缓存"],
                    "evidence_weight": 0.8,
                    "temporal_mode": "ONGOING",
                },
                {
                    "memory_type": "SELF_REFLECTION",
                    "content": "回答高并发问题时需先给架构取舍再展开参数细节",
                    "skill_tags": ["面试表达"],
                    "evidence_weight": 0.5,
                    "temporal_mode": "POINT",
                },
            ]
        return []

    monkeypatch.setattr(llm_gateway, "extract_memories_from_log", fake_extract)

    # 1. Submit backdated log + newer log out of order; both return 201 immediately
    older = client.post(
        "persona/logs",
        headers=headers,
        json={
            "raw_content": "上周复盘了 Redis 脑裂和延迟双删方案。",
            "log_type": "REAL_INTERVIEW",
            "happened_at": "2026-12-20T10:00:00+08:00",
        },
    )
    assert older.status_code == 201
    older_body = older.json()
    assert older_body["extraction_status"] == "PENDING"
    assert older_body["log_type"] == "REAL_INTERVIEW"

    newer = client.post(
        "persona/logs",
        headers=headers,
        json={
            "raw_content": "今天整理了简历里的项目指标。",
            "happened_at": "2026-12-28T20:00:00+08:00",
        },
    )
    assert newer.status_code == 201
    assert newer.json()["log_type"] is None

    # Tenant isolation on GET /persona/logs/{id}
    assert client.get(f"persona/logs/{older_body['id']}", headers=other).status_code == 404

    # Timeline sorted by happened_at DESC regardless of insertion order
    timeline = client.get("persona/logs", headers=headers).json()
    assert [row["id"] for row in timeline[:2]] == [newer.json()["id"], older_body["id"]]

    # Wait for background worker extraction
    done_log = _poll_until(
        lambda: b if (b := client.get(f"persona/logs/{older_body['id']}", headers=headers).json())["extraction_status"] == "DONE" else None
    )
    assert done_log["extraction_status"] == "DONE"

    # Unconfirmed memories must NOT leak into GET /persona/memories or persona_snapshot
    assert client.get("persona/memories", headers=headers).json() == []
    before_profile = client.get("persona", headers=headers).json()
    assert not before_profile["persona_snapshot"].get("memories")

    queue = client.get("persona/candidates", headers=headers).json()
    mem_cands = [c for c in queue["candidates"] if c["kind"] == "MEMORY"]
    assert len(mem_cands) == 2

    # Idempotency: re-running extract_log must not duplicate candidates
    async def retry_extract():
        engine = create_pool()
        try:
            factory = create_session_factory(engine)
            async with factory() as db:
                uid = await db.scalar(
                    text("SELECT user_id FROM prep_logs WHERE id=:id"),
                    {"id": UUID(older_body["id"])},
                )
            assert await memory_repo.extract_log(factory, Actor(user_id=uid), UUID(older_body["id"])) is False
        finally:
            await engine.dispose()

    asyncio.run(retry_extract())
    assert len([c for c in client.get("persona/candidates", headers=headers).json()["candidates"] if c["kind"] == "MEMORY"]) == 2

    # Confirm 1st memory with edited_payload, reject 2nd memory
    first, second = mem_cands[0], mem_cands[1]
    confirm = client.post(
        "persona/decisions",
        headers=headers,
        json={
            "revision": queue["revision"],
            "decisions": [
                {
                    "id": first["id"],
                    "kind": "MEMORY",
                    "action": "CONFIRM",
                    "edited_payload": {
                        "content": "已掌握 Redis Cluster 脑裂场景下 min-replicas-to-write 的工程权衡",
                        "skill_tags": ["Redis", "高可用"],
                    },
                },
                {
                    "id": second["id"],
                    "kind": "MEMORY",
                    "action": "REJECT",
                },
            ],
        },
    )
    assert confirm.status_code == 200
    assert confirm.json()["revision"] == before_profile["revision"] + 1
    assert len(confirm.json()["persona_snapshot"].get("memories", [])) == 1

    confirmed_list = client.get("persona/memories", headers=headers).json()
    assert len(confirmed_list) == 1
    assert "min-replicas-to-write" in confirmed_list[0]["content"]
    assert confirmed_list[0]["skill_tags"] == ["Redis", "高可用"]
    assert client.get("persona/memories", headers=other).json() == []

    # Re-proposing rejected evidence must NOT re-enter PENDING_USER queue
    async def repropose_rejected():
        engine = create_pool()
        try:
            factory = create_session_factory(engine)
            async with factory() as db:
                uid = await db.scalar(
                    text("SELECT user_id FROM prep_logs WHERE id=:id"),
                    {"id": UUID(older_body["id"])},
                )
            async with factory.begin() as db:
                await memory_repo.propose(
                    db,
                    Actor(user_id=uid),
                    Evidence(
                        source_type="PREP_LOG",
                        source_id=UUID(older_body["id"]),
                        item_key=second["evidence"]["item_key"],
                    ),
                    second["payload"],
                )
        finally:
            await engine.dispose()

    asyncio.run(repropose_rejected())
    after_queue = client.get("persona/candidates", headers=headers).json()
    assert not any(c["kind"] == "MEMORY" for c in after_queue["candidates"])


def test_prep_log_dirty_inputs_422_and_dirty_llm_sanitization(client):
    _, headers = register(client)

    blank = client.post("persona/logs", headers=headers, json={"raw_content": "   "})
    assert blank.status_code == 422
    assert "成长记录" in blank.json()["message"]
    assert "邮箱" not in blank.json()["message"]

    bad_type = client.post(
        "persona/logs",
        headers=headers,
        json={"raw_content": "今天学了异步编程", "log_type": "UNKNOWN_TYPE"},
    )
    assert bad_type.status_code == 422
    assert "成长记录" in bad_type.json()["message"]

    # Dirty LLM memory output sanitization never crashes
    sanitized = llm_gateway.sanitize_memories({
        "memories": [
            {
                "memory_type": "weird_type",
                "content": "  排查了 PostgreSQL 死锁问题  ",
                "skill_tags": "PostgreSQL, 事务锁, 无",
                "evidence_weight": 9.9,
                "temporal_mode": "invalid",
            },
            {"content": "无"},
            "not-a-dict",
        ]
    })
    assert len(sanitized) == 1
    assert sanitized[0]["memory_type"] == "TECH_LEARNING"
    assert sanitized[0]["content"] == "排查了 PostgreSQL 死锁问题"
    assert sanitized[0]["skill_tags"] == ["PostgreSQL", "事务锁"]
    assert sanitized[0]["evidence_weight"] == 1.0
    assert sanitized[0]["temporal_mode"] == "POINT"


def _unit_vec(axis: int) -> list[float]:
    vec = [0.0] * 1024
    vec[axis] = 1.0
    return vec


def test_memory_embedding_cosine_recall_and_tag_fallback(client, monkeypatch):
    _, headers = register(client)

    async def fake_extract(_raw: str, _log_type: str | None = None):
        return [
            {
                "memory_type": "TECH_LEARNING",
                "content": "深入理解了 Redis 延迟双删与缓存击穿防护",
                "skill_tags": ["Redis", "缓存"],
                "evidence_weight": 0.8,
                "temporal_mode": "ONGOING",
            },
            {
                "memory_type": "TECH_LEARNING",
                "content": "整理了 PostgreSQL MVCC 与 ReadView 可见性规则",
                "skill_tags": ["PostgreSQL", "数据库"],
                "evidence_weight": 0.8,
                "temporal_mode": "ONGOING",
            },
        ]

    async def fake_embed(text_input: str) -> list[float]:
        if "Redis" in text_input or "缓存" in text_input:
            return _unit_vec(0)
        return _unit_vec(1)

    monkeypatch.setattr(llm_gateway, "extract_memories_from_log", fake_extract)
    monkeypatch.setattr(llm_gateway, "embed_text", fake_embed)

    log_res = client.post("persona/logs", headers=headers, json={"raw_content": "复盘缓存和数据库底层原理"})
    assert log_res.status_code == 201
    _poll_until(
        lambda: b if (b := client.get(f"persona/logs/{log_res.json()['id']}", headers=headers).json())["extraction_status"] == "DONE" else None
    )

    queue = client.get("persona/candidates", headers=headers).json()
    mem_cands = [c for c in queue["candidates"] if c["kind"] == "MEMORY"]
    assert len(mem_cands) == 2

    # Unconfirmed memories must NOT be embedded
    async def check_unconfirmed_not_embedded():
        engine = create_pool()
        try:
            factory = create_session_factory(engine)
            async with factory() as db:
                statuses = (
                    await db.execute(
                        text("SELECT embedding_status FROM prep_memories WHERE id = ANY(CAST(:ids AS uuid[]))"),
                        {"ids": [UUID(c["id"]) for c in mem_cands]},
                    )
                ).scalars().all()
            assert all(s is None for s in statuses)
        finally:
            await engine.dispose()

    asyncio.run(check_unconfirmed_not_embedded())

    # Confirm both memories -> triggers async 1024-d vectorization
    assert client.post(
        "persona/decisions",
        headers=headers,
        json={
            "revision": queue["revision"],
            "decisions": [{"id": c["id"], "kind": "MEMORY", "action": "CONFIRM"} for c in mem_cands],
        },
    ).status_code == 200

    embedded = _poll_until(
        lambda: (
            rows
            if len(rows := client.get("persona/memories", headers=headers).json()) == 2
            and all(r["embedding_status"] == "DONE" for r in rows)
            else None
        ),
        timeout=10.0,
    )
    assert len(embedded) == 2

    # Exact pgvector cosine recall ranks Redis memory first for cache query
    recalled = client.get("persona/memories", headers=headers, params={"q": "高并发缓存"}).json()
    assert len(recalled) == 2
    assert "Redis" in recalled[0]["content"]

    # When embedding service is unavailable, smoothly fall back to skill_tags / keyword search
    async def broken_embed(_text: str) -> list[float]:
        raise llm_gateway.LLMUnavailable("embedding offline")

    monkeypatch.setattr(llm_gateway, "embed_text", broken_embed)
    fallback = client.get("persona/memories", headers=headers, params={"q": "PostgreSQL"}).json()
    assert len(fallback) == 1
    assert "PostgreSQL" in fallback[0]["content"]


def test_memory_supersede_reject_preserves_old_and_retract_hides_from_recall(client, monkeypatch):
    _, headers = register(client)
    _, other = register(client)

    async def fake_extract(_raw: str, _log_type: str | None = None):
        return [
            {
                "memory_type": "TECH_LEARNING",
                "content": "还不熟悉 Raft 成员变更机制",
                "skill_tags": ["Raft", "分布式"],
                "evidence_weight": 0.5,
                "temporal_mode": "ONGOING",
            }
        ]

    async def broken_embed(_text: str) -> list[float]:
        raise llm_gateway.LLMUnavailable("no embed key")

    monkeypatch.setattr(llm_gateway, "extract_memories_from_log", fake_extract)
    monkeypatch.setattr(llm_gateway, "embed_text", broken_embed)

    log_res = client.post("persona/logs", headers=headers, json={"raw_content": "记录 Raft 盲点"})
    assert log_res.status_code == 201
    _poll_until(
        lambda: b if (b := client.get(f"persona/logs/{log_res.json()['id']}", headers=headers).json())["extraction_status"] == "DONE" else None
    )

    queue = client.get("persona/candidates", headers=headers).json()
    mem_cand = next(c for c in queue["candidates"] if c["kind"] == "MEMORY")
    assert client.post(
        "persona/decisions",
        headers=headers,
        json={"revision": queue["revision"], "decisions": [{"id": mem_cand["id"], "kind": "MEMORY", "action": "CONFIRM"}]},
    ).status_code == 200

    old_mem = client.get("persona/memories", headers=headers).json()[0]
    old_id = old_mem["id"]

    # Dirty change payloads must return 422; foreign memory must return 404
    assert client.post(
        f"persona/memories/{old_id}/changes",
        headers=headers,
        json={"change_type": "SUPERSEDE"},
    ).status_code == 422
    assert client.post(
        f"persona/memories/{old_id}/changes",
        headers=headers,
        json={"change_type": "RETRACT", "replacement": {"content": "非法"}},
    ).status_code == 422
    assert client.post(
        f"persona/memories/{old_id}/changes",
        headers=other,
        json={"change_type": "RETRACT"},
    ).status_code == 404

    # 1. Propose SUPERSEDE then REJECT -> old memory must stay intact and revision unchanged
    prop1 = client.post(
        f"persona/memories/{old_id}/changes",
        headers=headers,
        json={
            "change_type": "SUPERSEDE",
            "reason": "已复现 Joint Consensus",
            "replacement": {
                "memory_type": "TECH_LEARNING",
                "content": "已掌握 Raft 单节点成员变更与 Joint Consensus 区别",
                "skill_tags": ["Raft", "一致性"],
            },
        },
    )
    assert prop1.status_code == 201
    rev_before_reject = client.get("persona", headers=headers).json()["revision"]
    rej = client.post(
        "persona/decisions",
        headers=headers,
        json={
            "revision": rev_before_reject,
            "decisions": [{"id": prop1.json()["id"], "kind": "MEMORY_CHANGE", "action": "REJECT"}],
        },
    )
    assert rej.status_code == 200
    assert rej.json()["revision"] == rev_before_reject
    still_old = client.get("persona/memories", headers=headers).json()
    assert len(still_old) == 1 and still_old[0]["id"] == old_id

    # 2. Propose SUPERSEDE and CONFIRM -> old row closed & superseded_by set, new row active
    prop2 = client.post(
        f"persona/memories/{old_id}/changes",
        headers=headers,
        json={
            "change_type": "SUPERSEDE",
            "replacement": {
                "memory_type": "TECH_LEARNING",
                "content": "已掌握 Raft 单节点成员变更与 Joint Consensus 区别",
                "skill_tags": ["Raft", "一致性"],
            },
        },
    )
    assert prop2.status_code == 201
    conf = client.post(
        "persona/decisions",
        headers=headers,
        json={
            "revision": rev_before_reject,
            "decisions": [{"id": prop2.json()["id"], "kind": "MEMORY_CHANGE", "action": "CONFIRM"}],
        },
    )
    assert conf.status_code == 200
    assert conf.json()["revision"] == rev_before_reject + 1
    active_after = client.get("persona/memories", headers=headers).json()
    assert len(active_after) == 1
    new_id = active_after[0]["id"]
    assert new_id != old_id
    assert "Joint Consensus" in active_after[0]["content"]

    # 3. Propose RETRACT on new memory and CONFIRM -> immediately removed from recall & list
    prop3 = client.post(
        f"persona/memories/{new_id}/changes",
        headers=headers,
        json={"change_type": "RETRACT", "reason": "不再需要"},
    )
    assert prop3.status_code == 201
    conf_retract = client.post(
        "persona/decisions",
        headers=headers,
        json={
            "revision": conf.json()["revision"],
            "decisions": [{"id": prop3.json()["id"], "kind": "MEMORY_CHANGE", "action": "CONFIRM"}],
        },
    )
    assert conf_retract.status_code == 200
    assert client.get("persona/memories", headers=headers).json() == []
    assert client.get("persona/memories", headers=headers, params={"q": "Raft"}).json() == []


def test_activity_timezone_midnight_boundary_and_invalid_tz_422(client, monkeypatch):
    _, headers = register(client)

    async def empty_extract(_raw: str, _log_type: str | None = None):
        return []

    monkeypatch.setattr(llm_gateway, "extract_memories_from_log", empty_extract)

    # 17:30 UTC on day D is 01:30 next day (D+1) in Asia/Shanghai (UTC+8)
    utc_day = datetime.now(timezone.utc).date() - timedelta(days=2)
    shanghai_day = utc_day + timedelta(days=1)
    boundary_ts = datetime(utc_day.year, utc_day.month, utc_day.day, 17, 30, tzinfo=timezone.utc).isoformat()

    created = client.post(
        "persona/logs",
        headers=headers,
        json={"raw_content": "跨零点时区边界测试记录", "happened_at": boundary_ts},
    )
    assert created.status_code == 201

    sh_res = client.get("persona/activity", headers=headers, params={"tz": "Asia/Shanghai", "days": 14})
    assert sh_res.status_code == 200
    sh_body = sh_res.json()
    sh_map = {d["date"]: d for d in sh_body["daily"]}
    assert sh_body["timezone"] == "Asia/Shanghai"
    assert sh_body["total_logs"] == 1
    assert sh_body["active_days"] == 1
    assert sh_map[shanghai_day.isoformat()]["log_count"] == 1
    assert sh_map[utc_day.isoformat()]["log_count"] == 0

    utc_res = client.get("persona/activity", headers=headers, params={"tz": "UTC", "days": 14})
    assert utc_res.status_code == 200
    utc_map = {d["date"]: d for d in utc_res.json()["daily"]}
    assert utc_map[utc_day.isoformat()]["log_count"] == 1
    assert utc_map[shanghai_day.isoformat()]["log_count"] == 0

    # Dirty inputs: invalid IANA timezone & out-of-range days
    bad_tz = client.get("persona/activity", headers=headers, params={"tz": "Mars/Olympus"})
    assert bad_tz.status_code == 422
    assert "时区" in bad_tz.json()["message"]

    bad_days = client.get("persona/activity", headers=headers, params={"tz": "UTC", "days": 2})
    assert bad_days.status_code == 422


def test_growth_portrait_self_vs_verified_empty_and_evolution_chain(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    monkeypatch.setattr(resume, "render", lambda items: (b"%PDF-test", 1))
    _, headers = register(client)

    async def fake_extract(_raw: str, _log_type: str | None = None):
        return [
            {
                "memory_type": "TECH_LEARNING",
                "content": "还不熟悉 PostgreSQL 覆盖索引的回表代价",
                "skill_tags": ["PostgreSQL", "索引"],
                "evidence_weight": 0.8,
                "temporal_mode": "ONGOING",
            }
        ]

    async def broken_embed(_text: str) -> list[float]:
        raise llm_gateway.LLMUnavailable("offline")

    async def fake_interview_json(_prompt: str, payload: dict) -> dict:
        if "answer" in payload:
            return {
                "result": "PASS",
                "is_rote": False,
                "score": 88,
                "diagnosis": "方案清晰且给出量化指标",
                "evidence": [],
            }
        return {"question": f"围绕「{payload['topic']}」，请结合项目说明关键取舍。"}

    monkeypatch.setattr(llm_gateway, "extract_memories_from_log", fake_extract)
    monkeypatch.setattr(llm_gateway, "embed_text", broken_embed)
    monkeypatch.setattr(llm_gateway, "interview_json", fake_interview_json)

    # 1. Confirm a manual project so self-reported skills are populated
    proj = client.post(
        "persona/projects",
        headers=headers,
        json={
            "name": "Meridian 引擎",
            "description": "异步后端与向量检索系统",
            "tech_stack": ["FastAPI", "PostgreSQL"],
            "actions": ["实现异步后端与向量检索系统"],
        },
    )
    assert proj.status_code == 201
    rev = client.get("persona", headers=headers).json()["revision"]
    assert client.post(
        "persona/decisions",
        headers=headers,
        json={"revision": rev, "decisions": [{"id": proj.json()["candidate"]["id"], "kind": "PROJECT", "action": "CONFIRM"}]},
    ).status_code == 200

    # 2. Create and confirm a memory
    log_res = client.post("persona/logs", headers=headers, json={"raw_content": "记录索引盲点"})
    assert log_res.status_code == 201
    _poll_until(
        lambda: b if (b := client.get(f"persona/logs/{log_res.json()['id']}", headers=headers).json())["extraction_status"] == "DONE" else None
    )
    q1 = client.get("persona/candidates", headers=headers).json()
    mem_cand = next(c for c in q1["candidates"] if c["kind"] == "MEMORY")
    assert client.post(
        "persona/decisions",
        headers=headers,
        json={"revision": q1["revision"], "decisions": [{"id": mem_cand["id"], "kind": "MEMORY", "action": "CONFIRM"}]},
    ).status_code == 200

    # 3. Before any interview: verified portrait MUST honestly report "暂无实测"
    empty_portrait = client.get("persona/portrait", headers=headers).json()
    assert "FastAPI" in empty_portrait["self_reported"]["project_skills"]
    assert "PostgreSQL" in empty_portrait["self_reported"]["project_skills"]
    assert empty_portrait["verified"]["has_samples"] is False
    assert empty_portrait["verified"]["status_label"] == "暂无实测"
    assert empty_portrait["verified"]["average_score"] is None
    assert empty_portrait["evolutions"] == []

    # 4. Supersede the memory -> evolution chain appears in portrait
    old_mem = client.get("persona/memories", headers=headers).json()[0]
    prop = client.post(
        f"persona/memories/{old_mem['id']}/changes",
        headers=headers,
        json={
            "change_type": "SUPERSEDE",
            "reason": "已用 EXPLAIN ANALYZE 实测覆盖索引",
            "replacement": {
                "memory_type": "TECH_LEARNING",
                "content": "已掌握 PostgreSQL Index-Only Scan 与可见性映射机制",
                "skill_tags": ["PostgreSQL", "索引优化"],
            },
        },
    )
    assert prop.status_code == 201
    rev2 = client.get("persona", headers=headers).json()["revision"]
    assert client.post(
        "persona/decisions",
        headers=headers,
        json={"revision": rev2, "decisions": [{"id": prop.json()["id"], "kind": "MEMORY_CHANGE", "action": "CONFIRM"}]},
    ).status_code == 200

    evolved = client.get("persona/portrait", headers=headers).json()
    assert len(evolved["evolutions"]) == 1
    assert "还不熟悉" in evolved["evolutions"][0]["old_content"]
    assert "Index-Only Scan" in evolved["evolutions"][0]["new_content"]

    # 5. Complete one interview with PASS turn (score 88) -> verified portrait lights up
    version = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert version.status_code == 201
    sess = client.post(
        "interviews",
        headers=headers,
        json={"session_mode": "BASELINE_AUDIT", "resume_version_id": version.json()["id"]},
    )
    assert sess.status_code == 201
    sid = sess.json()["id"]
    assert client.post(
        f"interviews/{sid}/answers",
        headers=headers | {"Idempotency-Key": str(uuid4())},
        json={"turn_index": 1, "user_answer": "我们在 Meridian 引擎里用异步连接池和联合覆盖索引将 P99 降到 18ms。"},
    ).status_code == 202
    _poll_until(
        lambda: s if (s := client.get(f"interviews/{sid}", headers=headers).json())["turns"][0]["critic_verdict"] is not None else None
    )
    assert client.post(f"interviews/{sid}/end", headers=headers).status_code == 200

    verified_portrait = client.get("persona/portrait", headers=headers).json()
    assert verified_portrait["verified"]["has_samples"] is True
    assert verified_portrait["verified"]["interview_count"] == 1
    assert verified_portrait["verified"]["average_score"] == 88
    assert verified_portrait["verified"]["status_label"] != "暂无实测"
    assert len(verified_portrait["verified"]["passed_skills"]) >= 1


def _seed_confirmed_spot(client, headers, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    monkeypatch.setattr(resume, "render", lambda items: (b"%PDF-test", 1))

    async def fake_opening(_prompt: str, payload: dict) -> dict:
        return {"question": f"请深入说明你在「{payload['topic']}」中的关键实现细节。"}

    monkeypatch.setattr(llm_gateway, "interview_json", fake_opening)

    proj = client.post(
        "persona/projects",
        headers=headers,
        json={
            "name": "分布式任务调度器",
            "description": "基于 Redis 与 PostgreSQL 的任务调度",
            "tech_stack": ["Redis", "PostgreSQL"],
            "actions": ["设计高可用调度锁与重试队列"],
        },
    )
    assert proj.status_code == 201
    rev = client.get("persona", headers=headers).json()["revision"]
    assert client.post(
        "persona/decisions",
        headers=headers,
        json={"revision": rev, "decisions": [{"id": proj.json()["candidate"]["id"], "kind": "PROJECT", "action": "CONFIRM"}]},
    ).status_code == 200

    ver = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert ver.status_code == 201
    sess = client.post(
        "interviews",
        headers=headers,
        json={"session_mode": "BASELINE_AUDIT", "resume_version_id": ver.json()["id"]},
    )
    assert sess.status_code == 201
    sid = sess.json()["id"]
    assert client.post(
        f"interviews/{sid}/answers",
        headers=headers | {"Idempotency-Key": str(uuid4())},
        json={"turn_index": 1, "user_answer": "不会"},
    ).status_code == 202
    _poll_until(
        lambda: s if (s := client.get(f"interviews/{sid}", headers=headers).json())["turns"][0]["critic_verdict"] is not None else None
    )
    assert client.post(f"interviews/{sid}/end", headers=headers).status_code == 200
    _poll_until(
        lambda: s if (s := client.get(f"interviews/{sid}", headers=headers).json())["extraction_status"] == "DONE" else None
    )
    queue = client.get("persona/candidates", headers=headers).json()
    spot_cand = next(c for c in queue["candidates"] if c["kind"] == "BLIND_SPOT")
    assert client.post(
        "persona/decisions",
        headers=headers,
        json={"revision": queue["revision"], "decisions": [{"id": spot_cand["id"], "kind": "BLIND_SPOT", "action": "CONFIRM"}]},
    ).status_code == 200
    return client.get("persona/spots", headers=headers).json()[0]


def test_regression_drill_full_lifecycle_pass_to_mastered_and_portrait_sync(client, monkeypatch, tmp_path):
    _, headers = register(client)
    _, other = register(client)
    spot = _seed_confirmed_spot(client, headers, monkeypatch, tmp_path)
    spot_id = spot["id"]
    assert spot["status"] == "UNRESOLVED"

    # Cannot start REGRESSION_DRILL before spot is VERIFYING
    pre_drill = client.post(
        "interviews",
        headers=headers,
        json={"session_mode": "REGRESSION_DRILL", "spot_ids": [spot_id]},
    )
    assert pre_drill.status_code == 422

    # Tenant isolation on verify endpoint
    assert client.post(f"persona/spots/{spot_id}/verify", headers=other, json={}).status_code == 404

    # 1. Propose VERIFYING -> confirm -> spot enters VERIFYING
    verify_req = client.post(
        f"persona/spots/{spot_id}/verify",
        headers=headers,
        json={"note": "已复盘分布式锁续期与时钟漂移边界"},
    )
    assert verify_req.status_code == 201
    verify_cand = verify_req.json()
    assert verify_cand["kind"] == "SPOT_UPDATE"
    assert verify_cand["payload"]["target_status"] == "VERIFYING"

    rev_before = client.get("persona", headers=headers).json()["revision"]
    confirm_verify = client.post(
        "persona/decisions",
        headers=headers,
        json={
            "revision": rev_before,
            "decisions": [{"id": verify_cand["id"], "kind": "SPOT_UPDATE", "action": "CONFIRM"}],
        },
    )
    assert confirm_verify.status_code == 200
    assert confirm_verify.json()["revision"] == rev_before + 1
    assert client.get("persona/spots", headers=headers).json()[0]["status"] == "VERIFYING"

    # 2. Start REGRESSION_DRILL without resume_version_id
    async def fake_drill_llm(_prompt: str, payload: dict) -> dict:
        if "answer" in payload:
            return {
                "result": "PASS",
                "is_rote": False,
                "score": 92,
                "diagnosis": "对锁续期、fencing token 与故障切换均给出可验证细节",
                "evidence": [],
            }
        return {"question": f"回归复测：针对「{payload['topic']}」，如何防止锁过期导致的并发双写？"}

    monkeypatch.setattr(llm_gateway, "interview_json", fake_drill_llm)

    drill = client.post(
        "interviews",
        headers=headers,
        json={"session_mode": "REGRESSION_DRILL", "spot_ids": [spot_id]},
    )
    assert drill.status_code == 201
    drill_body = drill.json()
    assert drill_body["resume_version_id"] is None
    assert drill_body["initial_topics"] == [spot["skill_tag"]]
    assert drill_body["target_spot_ids"] == [spot_id]
    drill_id = drill_body["id"]

    # Answer and finish drill
    assert client.post(
        f"interviews/{drill_id}/answers",
        headers=headers | {"Idempotency-Key": str(uuid4())},
        json={"turn_index": 1, "user_answer": "采用看门狗续期配合单调递增 fencing token，存储层校验 token 防止过期写覆盖。"},
    ).status_code == 202
    _poll_until(
        lambda: s if (s := client.get(f"interviews/{drill_id}", headers=headers).json())["turns"][0]["critic_verdict"] is not None else None
    )
    assert client.post(f"interviews/{drill_id}/end", headers=headers).status_code == 200
    _poll_until(
        lambda: s if (s := client.get(f"interviews/{drill_id}", headers=headers).json())["extraction_status"] == "DONE" else None
    )

    # Unconfirmed mastery must NOT leak into formal blind_spots
    assert client.get("persona/spots", headers=headers).json()[0]["status"] == "VERIFYING"

    queue_after = client.get("persona/candidates", headers=headers).json()
    master_cand = next(
        c
        for c in queue_after["candidates"]
        if c["kind"] == "SPOT_UPDATE" and c["payload"]["target_status"] == "MASTERED"
    )
    assert master_cand["payload"]["resolved_by_source_id"] == drill_id

    # Confirm MASTERED -> spot gains resolved_at & portrait updates mastered count
    confirm_master = client.post(
        "persona/decisions",
        headers=headers,
        json={
            "revision": queue_after["revision"],
            "decisions": [{"id": master_cand["id"], "kind": "SPOT_UPDATE", "action": "CONFIRM"}],
        },
    )
    assert confirm_master.status_code == 200
    mastered_spot = client.get("persona/spots", headers=headers).json()[0]
    assert mastered_spot["status"] == "MASTERED"
    assert mastered_spot["resolved_at"] is not None
    assert "复测通过" in (mastered_spot["resolution_note"] or "")

    portrait = client.get("persona/portrait", headers=headers).json()
    assert portrait["verified"]["mastered_spots_count"] == 1
    assert portrait["verified"]["unresolved_spots_count"] == 0

    # Re-verifying an already MASTERED spot returns 409
    assert client.post(f"persona/spots/{spot_id}/verify", headers=headers, json={}).status_code == 409


def test_regression_drill_failure_keeps_verifying_and_dirty_inputs_422(client, monkeypatch, tmp_path):
    _, headers = register(client)
    spot = _seed_confirmed_spot(client, headers, monkeypatch, tmp_path)
    spot_id = spot["id"]

    # Move spot to VERIFYING
    v = client.post(f"persona/spots/{spot_id}/verify", headers=headers, json={})
    assert v.status_code == 201
    rev = client.get("persona", headers=headers).json()["revision"]
    assert client.post(
        "persona/decisions",
        headers=headers,
        json={"revision": rev, "decisions": [{"id": v.json()["id"], "kind": "SPOT_UPDATE", "action": "CONFIRM"}]},
    ).status_code == 200

    # Dirty inputs: empty spot_ids, JD attached to REGRESSION_DRILL, missing resume on BASELINE_AUDIT
    assert client.post(
        "interviews",
        headers=headers,
        json={"session_mode": "REGRESSION_DRILL", "spot_ids": []},
    ).status_code == 422
    assert client.post(
        "interviews",
        headers=headers,
        json={"session_mode": "REGRESSION_DRILL", "spot_ids": [spot_id], "target_jd_id": str(uuid4())},
    ).status_code == 422
    assert client.post(
        "interviews",
        headers=headers,
        json={"session_mode": "BASELINE_AUDIT"},
    ).status_code == 422

    # Start drill and fail (SKIP) -> spot stays VERIFYING and NO MASTERED candidate is proposed
    drill = client.post(
        "interviews",
        headers=headers,
        json={"session_mode": "REGRESSION_DRILL", "spot_ids": [spot_id]},
    )
    assert drill.status_code == 201
    drill_id = drill.json()["id"]
    assert client.post(
        f"interviews/{drill_id}/answers",
        headers=headers | {"Idempotency-Key": str(uuid4())},
        json={"turn_index": 1, "user_answer": "不会"},
    ).status_code == 202
    _poll_until(
        lambda: s if (s := client.get(f"interviews/{drill_id}", headers=headers).json())["turns"][0]["critic_verdict"] is not None else None
    )
    assert client.post(f"interviews/{drill_id}/end", headers=headers).status_code == 200
    _poll_until(
        lambda: s if (s := client.get(f"interviews/{drill_id}", headers=headers).json())["extraction_status"] == "DONE" else None
    )

    cands = client.get("persona/candidates", headers=headers).json()["candidates"]
    assert not any(c["kind"] == "SPOT_UPDATE" for c in cands)
    assert client.get("persona/spots", headers=headers).json()[0]["status"] == "VERIFYING"


def test_log_edit_delete_preserves_confirmed_memories_and_cleans_pending(client, monkeypatch):
    _, headers_a = register(client)
    _, headers_b = register(client)

    async def two_memories(_raw: str, _log_type: str | None = None):
        return [
            {
                "memory_type": "TECH_LEARNING",
                "content": "掌握了 PostgreSQL WAL 刷盘与 checkpoint 权衡",
                "skill_tags": ["PostgreSQL", "WAL"],
                "evidence_weight": 0.8,
                "temporal_mode": "ONGOING",
            },
            {
                "memory_type": "SELF_REFLECTION",
                "content": "未确认的临时想法候选",
                "skill_tags": ["复盘"],
                "evidence_weight": 0.5,
                "temporal_mode": "POINT",
            },
        ]

    async def offline_embed(_text: str) -> list[float]:
        raise llm_gateway.LLMUnavailable("offline")

    monkeypatch.setattr(llm_gateway, "extract_memories_from_log", two_memories)
    monkeypatch.setattr(llm_gateway, "embed_text", offline_embed)

    today_ts = datetime.now(timezone.utc)
    yesterday_ts = today_ts - timedelta(days=1)

    created = client.post(
        "persona/logs",
        headers=headers_a,
        json={
            "raw_content": "今天彻底搞懂了 WAL 刷盘机制",
            "log_type": "DAILY_PREP",
            "mood_tag": "BREAKTHROUGH",
            "is_pinned": True,
            "happened_at": today_ts.isoformat(),
        },
    )
    assert created.status_code == 201
    log_id = created.json()["id"]
    assert created.json()["mood_tag"] == "BREAKTHROUGH"
    assert created.json()["is_pinned"] is True

    _poll_until(
        lambda: b
        if (b := client.get(f"persona/logs/{log_id}", headers=headers_a).json())["extraction_status"] == "DONE"
        else None
    )

    queue = client.get("persona/candidates", headers=headers_a).json()
    mem_cands = [c for c in queue["candidates"] if c["kind"] == "MEMORY" and c["evidence"]["source_id"] == log_id]
    assert len(mem_cands) == 2

    # Confirm ONLY the first memory, leave the second PENDING_USER
    keep_cand = next(c for c in mem_cands if "WAL" in c["payload"]["content"])
    assert (
        client.post(
            "persona/decisions",
            headers=headers_a,
            json={"revision": queue["revision"], "decisions": [{"id": keep_cand["id"], "kind": "MEMORY", "action": "CONFIRM"}]},
        ).status_code
        == 200
    )

    # Cross-tenant PATCH & DELETE must return 404
    assert client.patch(f"persona/logs/{log_id}", headers=headers_b, json={"is_pinned": False}).status_code == 404
    assert client.delete(f"persona/logs/{log_id}", headers=headers_b).status_code == 404

    # Owner PATCH updates content, mood_tag, is_pinned, and shifts happened_at to yesterday without re-extracting
    patched = client.patch(
        f"persona/logs/{log_id}",
        headers=headers_a,
        json={
            "raw_content": "补记：今天彻底搞懂了 PostgreSQL WAL 刷盘与 checkpoint 调优",
            "mood_tag": "REFLECTION",
            "is_pinned": False,
            "happened_at": yesterday_ts.isoformat(),
        },
    )
    assert patched.status_code == 200
    patched_body = patched.json()
    assert patched_body["extraction_status"] == "DONE"
    assert patched_body["mood_tag"] == "REFLECTION"
    assert patched_body["is_pinned"] is False
    assert "checkpoint" in patched_body["raw_content"]

    # Heatmap reflects the shifted date (UTC yesterday has log_count == 1)
    act = client.get("persona/activity", headers=headers_a, params={"tz": "UTC", "days": 7}).json()
    act_map = {d["date"]: d for d in act["daily"]}
    assert act_map[yesterday_ts.date().isoformat()]["log_count"] == 1

    # Owner DELETE removes log & its PENDING_USER candidate, while preserving confirmed memory
    deleted = client.delete(f"persona/logs/{log_id}", headers=headers_a)
    assert deleted.status_code == 204
    assert client.get(f"persona/logs/{log_id}", headers=headers_a).status_code == 404

    remaining_cands = client.get("persona/candidates", headers=headers_a).json()["candidates"]
    assert not any(c["kind"] == "MEMORY" and c["evidence"]["source_id"] == log_id for c in remaining_cands)

    confirmed_mems = client.get("persona/memories", headers=headers_a).json()
    assert len(confirmed_mems) == 1
    assert "WAL" in confirmed_mems[0]["content"]


def test_auto_confirm_direct_writes_and_dirty_input_422(client, monkeypatch):
    _, headers = register(client)

    async def one_memory(_raw: str, _log_type: str | None = None):
        return [
            {
                "memory_type": "TECH_LEARNING",
                "content": "初步了解 Raft 选举超时配置",
                "skill_tags": ["Raft"],
                "evidence_weight": 0.8,
                "temporal_mode": "ONGOING",
            }
        ]

    async def offline_embed(_text: str) -> list[float]:
        raise llm_gateway.LLMUnavailable("offline")

    monkeypatch.setattr(llm_gateway, "extract_memories_from_log", one_memory)
    monkeypatch.setattr(llm_gateway, "embed_text", offline_embed)

    # 1. Profile intake with auto_confirm=True applies directly & bumps revision
    intake_res = client.post(
        "persona/intake",
        headers=headers,
        json={
            "school": "北京邮电大学",
            "bio": "喜欢把工程里的每一次卡壳都写成清晰的复盘",
            "auto_confirm": True,
        },
    )
    assert intake_res.status_code == 201
    assert intake_res.json()["candidates"] == []
    assert intake_res.json()["revision"] == 1

    prof = client.get("persona", headers=headers).json()
    assert prof["school"] == "北京邮电大学"
    assert prof["bio"] == "喜欢把工程里的每一次卡壳都写成清晰的复盘"
    assert prof["pending_count"] == 0

    # 2. Project creation with auto_confirm=True applies directly
    proj_res = client.post(
        "persona/projects",
        headers=headers,
        json={
            "name": "Meridian 成长空间",
            "description": "个人成长记录与技术作品集系统",
            "tech_stack": ["FastAPI", "React"],
            "actions": ["设计个人成长时间轴与去任务化交互"],
            "auto_confirm": True,
        },
    )
    assert proj_res.status_code == 201
    assert proj_res.json()["candidate"]["confirmation_status"] == "CONFIRMED"
    prof2 = client.get("persona", headers=headers).json()
    assert prof2["revision"] == 2
    assert len(prof2["projects"]) == 1
    assert prof2["pending_count"] == 0

    # 3. Memory SUPERSEDE & RETRACT with auto_confirm=True apply directly
    log_id = client.post("persona/logs", headers=headers, json={"raw_content": "记一条 Raft 笔记"}).json()["id"]
    _poll_until(
        lambda: b
        if (b := client.get(f"persona/logs/{log_id}", headers=headers).json())["extraction_status"] == "DONE"
        else None
    )
    q = client.get("persona/candidates", headers=headers).json()
    mem_cand = next(c for c in q["candidates"] if c["kind"] == "MEMORY")
    assert (
        client.post(
            "persona/decisions",
            headers=headers,
            json={"revision": q["revision"], "decisions": [{"id": mem_cand["id"], "kind": "MEMORY", "action": "CONFIRM"}]},
        ).status_code
        == 200
    )
    mem_id = client.get("persona/memories", headers=headers).json()[0]["id"]

    sup_res = client.post(
        f"persona/memories/{mem_id}/changes",
        headers=headers,
        json={
            "change_type": "SUPERSEDE",
            "reason": "已手写验证 Raft 选举超时与 PreVote",
            "replacement": {
                "memory_type": "TECH_LEARNING",
                "content": "已掌握 Raft PreVote 防止网络分区导致任期膨胀",
                "skill_tags": ["Raft", "共识算法"],
            },
            "auto_confirm": True,
        },
    )
    assert sup_res.status_code == 201
    assert sup_res.json()["confirmation_status"] == "CONFIRMED"
    active_mems = client.get("persona/memories", headers=headers).json()
    assert len(active_mems) == 1
    assert "PreVote" in active_mems[0]["content"]

    ret_res = client.post(
        f"persona/memories/{active_mems[0]['id']}/changes",
        headers=headers,
        json={"change_type": "RETRACT", "reason": "不再需要", "auto_confirm": True},
    )
    assert ret_res.status_code == 201
    assert ret_res.json()["confirmation_status"] == "CONFIRMED"
    assert client.get("persona/memories", headers=headers).json() == []

    # 4. Dirty inputs -> 422
    assert (
        client.post(
            "persona/intake",
            headers=headers,
            json={"bio": "a" * 241, "auto_confirm": True},
        ).status_code
        == 422
    )
    assert client.patch(f"persona/logs/{log_id}", headers=headers, json={}).status_code == 422
    assert (
        client.patch(f"persona/logs/{log_id}", headers=headers, json={"raw_content": "   "}).status_code
        == 422
    )
    assert (
        client.patch(
            f"persona/logs/{log_id}",
            headers=headers,
            json={"raw_content": "正常内容", "unknown_field": 123},
        ).status_code
        == 422
    )


def test_list_interviews_tenant_isolation_and_jd_updated_at(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    monkeypatch.setattr(resume, "render", lambda items: (b"%PDF-test", 1))
    _, headers_a = register(client)
    _, headers_b = register(client)

    async def fake_interview_json(_prompt: str, payload: dict) -> dict:
        return {"question": f"请展开讲讲「{payload['topic']}」的核心实现。"}

    async def fake_extract_jd(_raw: str) -> dict:
        return {
            "company_name": "星辰科技",
            "job_title": "后端开发实习生",
            "required": ["Go", "Python", "PostgreSQL"],
            "preferred": ["Redis"],
            "focus": ["高并发微服务架构"],
        }

    monkeypatch.setattr(llm_gateway, "interview_json", fake_interview_json)
    monkeypatch.setattr(llm_gateway, "extract_jd", fake_extract_jd)

    # Create project directly with auto_confirm, generate master resume, start & end interview
    assert (
        client.post(
            "persona/projects",
            headers=headers_a,
            json={
                "name": "分布式调度器",
                "description": "高并发任务编排",
                "tech_stack": ["Go", "Redis"],
                "actions": ["实现分片调度"],
                "auto_confirm": True,
            },
        ).status_code
        == 201
    )
    master = client.post("resumes", headers=headers_a, json={"resume_type": "MASTER"})
    assert master.status_code == 201
    started = client.post(
        "interviews",
        headers=headers_a,
        json={"session_mode": "BASELINE_AUDIT", "resume_version_id": master.json()["id"]},
    )
    assert started.status_code == 201
    sid = started.json()["id"]
    assert client.post(f"interviews/{sid}/end", headers=headers_a).status_code == 200

    list_a = client.get("interviews", headers=headers_a)
    assert list_a.status_code == 200
    assert len(list_a.json()) == 1
    assert list_a.json()[0]["id"] == sid
    assert list_a.json()[0]["ended_at"] is not None

    # Tenant B sees empty list
    list_b = client.get("interviews", headers=headers_b)
    assert list_b.status_code == 200
    assert list_b.json() == []

    # JD updated_at refreshes on status patch
    prev = client.post(
        "jds/preview",
        headers=headers_a,
        json={
            "source_type": "TEXT",
            "company_name": "星辰科技",
            "job_title": "后端开发实习生",
            "raw_text": "负责高并发微服务架构设计与核心链路优化，熟悉 Go/Python、PostgreSQL 与 Redis，具备良好工程素养。",
        },
    )
    assert prev.status_code == 200
    p = prev.json()
    saved = client.post(
        "jds",
        headers=headers_a,
        json={
            "preview_id": p["preview_id"],
            "source_type": "TEXT",
            "company_name": p["company_name"],
            "job_title": p["job_title"],
            "raw_text": p["raw_text"],
            "parsed_requirements": p["parsed_requirements"],
        },
    )
    assert saved.status_code == 201
    jd_id = saved.json()["id"]
    assert saved.json()["updated_at"] is not None

    patched_jd = client.patch(f"jds/{jd_id}", headers=headers_a, json={"application_status": "INTERVIEWING"})
    assert patched_jd.status_code == 200
    assert patched_jd.json()["application_status"] == "INTERVIEWING"
    assert patched_jd.json()["updated_at"] >= saved.json()["created_at"]
