import logging
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import text

from ...core import llm_gateway
from ...core.auth import Actor
from .schemas import Evidence, LogCreate, Memory, MemoryFields, PrepLog

logger = logging.getLogger(__name__)


def _row_to_candidate_dict(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "kind": "MEMORY",
        "confirmation_status": row["confirmation_status"],
        "base_revision": None,
        "evidence": {
            "source_type": row["source_type"],
            "source_id": row["source_id"],
            "item_key": row["item_key"],
        },
        "payload": {
            "memory_type": row["memory_type"],
            "content": row["content"],
            "skill_tags": list(row["skill_tags"] or []),
            "evidence_weight": float(row["evidence_weight"]),
            "temporal_mode": row["temporal_mode"],
            "valid_from": row["valid_from"].isoformat() if row["valid_from"] else None,
            "valid_until": row["valid_until"].isoformat() if row["valid_until"] else None,
        },
    }


def _row_to_memory(row: dict[str, Any]) -> Memory:
    return Memory(
        id=row["id"],
        memory_type=row["memory_type"],
        content=row["content"],
        skill_tags=list(row["skill_tags"] or []),
        evidence_weight=row["evidence_weight"],
        temporal_mode=row["temporal_mode"],
        valid_from=row["valid_from"],
        valid_until=row["valid_until"],
        evidence=Evidence(
            source_type=row["source_type"],
            source_id=row["source_id"],
            item_key=row["item_key"],
        ),
        created_at=row["created_at"],
    )


async def create_log(db, user: Actor, data: LogCreate) -> PrepLog:
    row = (
        await db.execute(
            text("""
                INSERT INTO prep_logs(user_id, log_type, raw_content, mood_tag, related_jd_id, happened_at)
                VALUES (:uid, :log_type, :raw_content, :mood_tag, :jd_id, COALESCE(:happened_at, now()))
                RETURNING id, log_type, raw_content, mood_tag, related_jd_id,
                          extraction_status, happened_at, created_at
            """),
            {
                "uid": user.user_id,
                "log_type": data.log_type,
                "raw_content": data.raw_content,
                "mood_tag": data.mood_tag,
                "jd_id": data.related_jd_id,
                "happened_at": data.happened_at,
            },
        )
    ).mappings().one()
    return PrepLog.model_validate(dict(row))


async def list_logs(db, user: Actor, limit: int = 50) -> list[PrepLog]:
    rows = (
        await db.execute(
            text("""
                SELECT id, log_type, raw_content, mood_tag, related_jd_id,
                       extraction_status, happened_at, created_at
                FROM prep_logs
                WHERE user_id=:uid
                ORDER BY happened_at DESC, created_at DESC
                LIMIT :limit
            """),
            {"uid": user.user_id, "limit": limit},
        )
    ).mappings().all()
    return [PrepLog.model_validate(dict(r)) for r in rows]


async def get_log(db, user: Actor, log_id: UUID) -> PrepLog:
    row = (
        await db.execute(
            text("""
                SELECT id, log_type, raw_content, mood_tag, related_jd_id,
                       extraction_status, happened_at, created_at
                FROM prep_logs
                WHERE user_id=:uid AND id=:id
            """),
            {"uid": user.user_id, "id": log_id},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(404, "微日记不存在")
    return PrepLog.model_validate(dict(row))


async def pending_logs(db) -> list[tuple[Actor, UUID]]:
    rows = (
        await db.execute(
            text("""
                SELECT user_id, id
                FROM prep_logs
                WHERE extraction_status='PENDING'
                   OR (extraction_status='PROCESSING' AND extraction_lease_until < now())
                ORDER BY created_at ASC
                LIMIT 16
            """)
        )
    ).all()
    return [(Actor(user_id=uid), lid) for uid, lid in rows]


async def propose(db, user: Actor, evidence: Evidence, payload: dict[str, Any]) -> dict[str, Any]:
    """Idempotently propose a memory keyed by (user_id, source_type, source_id, item_key)."""
    existing = (
        await db.execute(
            text("""
                SELECT id, memory_type, content, skill_tags, evidence_weight, temporal_mode,
                       valid_from, valid_until, source_type, source_id, item_key, confirmation_status
                FROM prep_memories
                WHERE user_id=:uid AND source_type=:stype AND source_id=:sid AND item_key=:ikey
            """),
            {
                "uid": user.user_id,
                "stype": evidence.source_type,
                "sid": evidence.source_id,
                "ikey": evidence.item_key,
            },
        )
    ).mappings().first()
    if existing:
        return dict(existing)

    validated = MemoryFields.model_validate(payload)
    inserted = (
        await db.execute(
            text("""
                INSERT INTO prep_memories(
                    user_id, memory_type, content, skill_tags,
                    source_type, source_id, item_key,
                    evidence_weight, temporal_mode, valid_from, valid_until
                )
                VALUES (
                    :uid, :memory_type, :content, :skill_tags,
                    :stype, :sid, :ikey,
                    :weight, :tmode, COALESCE(:valid_from, now()), :valid_until
                )
                ON CONFLICT (user_id, source_type, source_id, item_key) DO NOTHING
                RETURNING id, memory_type, content, skill_tags, evidence_weight, temporal_mode,
                          valid_from, valid_until, source_type, source_id, item_key, confirmation_status
            """),
            {
                "uid": user.user_id,
                "memory_type": validated.memory_type,
                "content": validated.content,
                "skill_tags": validated.skill_tags,
                "stype": evidence.source_type,
                "sid": evidence.source_id,
                "ikey": evidence.item_key,
                "weight": validated.evidence_weight,
                "tmode": validated.temporal_mode,
                "valid_from": validated.valid_from,
                "valid_until": validated.valid_until,
            },
        )
    ).mappings().first()
    if inserted:
        return dict(inserted)

    row = (
        await db.execute(
            text("""
                SELECT id, memory_type, content, skill_tags, evidence_weight, temporal_mode,
                       valid_from, valid_until, source_type, source_id, item_key, confirmation_status
                FROM prep_memories
                WHERE user_id=:uid AND source_type=:stype AND source_id=:sid AND item_key=:ikey
            """),
            {
                "uid": user.user_id,
                "stype": evidence.source_type,
                "sid": evidence.source_id,
                "ikey": evidence.item_key,
            },
        )
    ).mappings().one()
    return dict(row)


async def extract_log(factory, user: Actor, log_id: UUID, *, extractor=None) -> bool:
    """Idempotently extract memory candidates from a prep_log using DB lease fencing."""
    active_extractor = extractor or llm_gateway.extract_memories_from_log
    async with factory.begin() as db:
        claimed = (
            await db.execute(
                text("""
                    UPDATE prep_logs
                    SET extraction_status='PROCESSING',
                        extraction_attempts=extraction_attempts + 1,
                        extraction_lease_until=now() + interval '60 seconds'
                    WHERE user_id=:uid
                      AND id=:id
                      AND (
                          extraction_status='PENDING'
                          OR (extraction_status='PROCESSING' AND extraction_lease_until < now())
                      )
                    RETURNING extraction_attempts, raw_content, log_type, happened_at
                """),
                {"uid": user.user_id, "id": log_id},
            )
        ).mappings().first()
    if not claimed:
        return False

    attempt = claimed["extraction_attempts"]
    try:
        extracted = await active_extractor(claimed["raw_content"], claimed["log_type"])
        async with factory.begin() as db:
            for idx, item in enumerate(extracted, start=1):
                payload = {**item, "valid_from": claimed["happened_at"]}
                await propose(
                    db,
                    user,
                    Evidence(source_type="PREP_LOG", source_id=log_id, item_key=f"mem:{idx}"),
                    payload,
                )
            updated = await db.scalar(
                text("""
                    UPDATE prep_logs
                    SET extraction_status='DONE',
                        extraction_lease_until=NULL
                    WHERE user_id=:uid AND id=:id AND extraction_attempts=:attempt
                    RETURNING id
                """),
                {"uid": user.user_id, "id": log_id, "attempt": attempt},
            )
        return updated is not None
    except Exception:
        logger.exception("Prep log extraction failed (log_id=%s, attempt=%s)", log_id, attempt)
        async with factory.begin() as db:
            await db.execute(
                text("""
                    UPDATE prep_logs
                    SET extraction_status='FAILED',
                        extraction_lease_until=NULL
                    WHERE user_id=:uid AND id=:id AND extraction_attempts=:attempt
                """),
                {"uid": user.user_id, "id": log_id, "attempt": attempt},
            )
        return False


async def pending(db, user: Actor, ids=None) -> list[dict[str, Any]]:
    query = """
        SELECT id, memory_type, content, skill_tags, evidence_weight, temporal_mode,
               valid_from, valid_until, source_type, source_id, item_key, confirmation_status
        FROM prep_memories
        WHERE user_id=:uid AND confirmation_status='PENDING_USER'
    """
    params: dict[str, Any] = {"uid": user.user_id}
    if ids is not None:
        query += " AND id=ANY(CAST(:ids AS uuid[])) ORDER BY id FOR UPDATE"
        params["ids"] = ids
    else:
        query += " ORDER BY valid_from DESC, created_at DESC, id ASC"
    rows = (await db.execute(text(query), params)).mappings().all()
    return [_row_to_candidate_dict(dict(r)) for r in rows]


async def decide(
    db, user: Actor, memory_id: UUID, status: str, merged_payload: dict[str, Any] | None = None
) -> None:
    if status == "CONFIRMED" and merged_payload:
        await db.execute(
            text("""
                UPDATE prep_memories
                SET confirmation_status='CONFIRMED',
                    memory_type=:memory_type,
                    content=:content,
                    skill_tags=:skill_tags,
                    temporal_mode=:temporal_mode
                WHERE user_id=:uid AND id=:id
            """),
            {
                "uid": user.user_id,
                "id": memory_id,
                "memory_type": merged_payload["memory_type"],
                "content": merged_payload["content"],
                "skill_tags": merged_payload["skill_tags"],
                "temporal_mode": merged_payload["temporal_mode"],
            },
        )
    else:
        await db.execute(
            text("""
                UPDATE prep_memories
                SET confirmation_status=:status
                WHERE user_id=:uid AND id=:id
            """),
            {"uid": user.user_id, "id": memory_id, "status": status},
        )


async def confirmed(db, user: Actor, skill_tags=None) -> list[Memory]:
    query = """
        SELECT id, memory_type, content, skill_tags, evidence_weight, temporal_mode,
               valid_from, valid_until, source_type, source_id, item_key, created_at
        FROM prep_memories
        WHERE user_id=:uid
          AND confirmation_status='CONFIRMED'
          AND NOT is_retracted
          AND superseded_by IS NULL
          AND valid_from <= now()
          AND (valid_until IS NULL OR valid_until > now())
    """
    params: dict[str, Any] = {"uid": user.user_id}
    if skill_tags:
        wanted = [str(t).strip() for t in skill_tags if str(t).strip()]
        if wanted:
            query += " AND skill_tags && CAST(:tags AS text[])"
            params["tags"] = wanted
    query += " ORDER BY valid_from DESC, created_at DESC"
    rows = (await db.execute(text(query), params)).mappings().all()
    return [_row_to_memory(dict(r)) for r in rows]
