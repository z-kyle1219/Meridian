import asyncio
import time
from uuid import UUID

from sqlalchemy import text

from backend.app.core import llm_gateway
from backend.app.core.auth import Actor
from backend.app.core.database import create_pool, create_session_factory
from backend.app.modules.persona import memories as memory_repo
from backend.app.modules.persona.schemas import Evidence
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
    assert "微日记" in blank.json()["message"]
    assert "邮箱" not in blank.json()["message"]

    bad_type = client.post(
        "persona/logs",
        headers=headers,
        json={"raw_content": "今天学了异步编程", "log_type": "UNKNOWN_TYPE"},
    )
    assert bad_type.status_code == 422
    assert "微日记" in bad_type.json()["message"]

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
