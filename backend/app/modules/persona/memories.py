import logging
import math
import re
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import text

from ...core import llm_gateway
from ...core.auth import Actor
from . import media as media_repo
from .schemas import Evidence, LogCreate, LogUpdate, Memory, MemoryFields, PrepLog

logger = logging.getLogger(__name__)
MAX_EMBED_ATTEMPTS = 3


def _format_pgvector(vec: list[float]) -> str:
    if len(vec) != 1024 or not all(math.isfinite(float(v)) for v in vec):
        raise llm_gateway.LLMUnavailable("向量格式无效")
    return "[" + ",".join(f"{float(v):.6f}" for v in vec) + "]"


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
        embedding_status=row.get("embedding_status"),
        evidence=Evidence(
            source_type=row["source_type"],
            source_id=row["source_id"],
            item_key=row["item_key"],
        ),
        created_at=row["created_at"],
    )


async def _hydrate_logs(db, user: Actor, rows: list[dict[str, Any]]) -> list[PrepLog]:
    all_ids: list[UUID] = []
    for r in rows:
        all_ids.extend(r.get("image_media_ids") or [])
    media_map = await media_repo.get_media_map(db, user, all_ids)
    result: list[PrepLog] = []
    for r in rows:
        item = dict(r)
        img_ids = list(item.pop("image_media_ids", None) or [])
        item["images"] = [media_map[mid] for mid in img_ids if mid in media_map]
        result.append(PrepLog.model_validate(item))
    return result


async def create_log(db, user: Actor, data: LogCreate, image_ids: list[UUID] | None = None) -> PrepLog:
    row = (
        await db.execute(
            text("""
                INSERT INTO prep_logs(
                    user_id, log_type, raw_content, mood_tag, is_pinned,
                    image_media_ids, related_jd_id, happened_at
                )
                VALUES (
                    :uid, :log_type, :raw_content, :mood_tag, :is_pinned,
                    CAST(:image_media_ids AS uuid[]), :jd_id, COALESCE(:happened_at, now())
                )
                RETURNING id, log_type, raw_content, mood_tag, is_pinned, image_media_ids,
                          related_jd_id, extraction_status, happened_at, created_at
            """),
            {
                "uid": user.user_id,
                "log_type": data.log_type,
                "raw_content": data.raw_content,
                "mood_tag": data.mood_tag,
                "is_pinned": data.is_pinned,
                "image_media_ids": image_ids if image_ids is not None else [],
                "jd_id": data.related_jd_id,
                "happened_at": data.happened_at,
            },
        )
    ).mappings().one()
    return (await _hydrate_logs(db, user, [dict(row)]))[0]


async def list_logs(db, user: Actor, limit: int = 50) -> list[PrepLog]:
    rows = (
        await db.execute(
            text("""
                SELECT id, log_type, raw_content, mood_tag, is_pinned, image_media_ids,
                       related_jd_id, extraction_status, happened_at, created_at
                FROM prep_logs
                WHERE user_id=:uid
                ORDER BY happened_at DESC, created_at DESC
                LIMIT :limit
            """),
            {"uid": user.user_id, "limit": limit},
        )
    ).mappings().all()
    return await _hydrate_logs(db, user, [dict(r) for r in rows])


async def get_log(db, user: Actor, log_id: UUID) -> PrepLog:
    row = (
        await db.execute(
            text("""
                SELECT id, log_type, raw_content, mood_tag, is_pinned, image_media_ids,
                       related_jd_id, extraction_status, happened_at, created_at
                FROM prep_logs
                WHERE user_id=:uid AND id=:id
            """),
            {"uid": user.user_id, "id": log_id},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(404, "成长记录不存在")
    return (await _hydrate_logs(db, user, [dict(row)]))[0]


async def update_log(
    db, user: Actor, log_id: UUID, data: LogUpdate, image_ids: list[UUID] | None = None
) -> tuple[PrepLog, list[UUID]]:
    existing_images = await db.scalar(
        text("""
            SELECT image_media_ids
            FROM prep_logs
            WHERE user_id=:uid AND id=:id
            FOR UPDATE
        """),
        {"uid": user.user_id, "id": log_id},
    )
    if existing_images is None:
        raise HTTPException(404, "成长记录不存在")

    allowed = ("raw_content", "log_type", "mood_tag", "related_jd_id", "happened_at", "is_pinned")
    sets: list[str] = []
    params: dict[str, Any] = {"uid": user.user_id, "id": log_id}
    for col in allowed:
        if col in data.model_fields_set:
            sets.append(f"{col}=:{col}")
            params[col] = getattr(data, col)
    removed_ids: list[UUID] = []
    if "image_media_ids" in data.model_fields_set:
        new_ids = image_ids if image_ids is not None else []
        sets.append("image_media_ids=CAST(:image_media_ids AS uuid[])")
        params["image_media_ids"] = new_ids
        new_set = set(new_ids)
        removed_ids = [mid for mid in (existing_images or []) if mid not in new_set]
    row = (
        await db.execute(
            text(f"""
                UPDATE prep_logs
                SET {", ".join(sets)}
                WHERE user_id=:uid AND id=:id
                RETURNING id, log_type, raw_content, mood_tag, is_pinned, image_media_ids,
                          related_jd_id, extraction_status, happened_at, created_at
            """),
            params,
        )
    ).mappings().first()
    if not row:
        raise HTTPException(404, "成长记录不存在")
    hydrated = (await _hydrate_logs(db, user, [dict(row)]))[0]
    return hydrated, removed_ids


async def delete_log(db, user: Actor, log_id: UUID) -> list[UUID]:
    await db.execute(
        text("""
            DELETE FROM prep_memories
            WHERE user_id=:uid
              AND source_type='PREP_LOG'
              AND source_id=:id
              AND confirmation_status='PENDING_USER'
        """),
        {"uid": user.user_id, "id": log_id},
    )
    deleted = (
        await db.execute(
            text("""
                DELETE FROM prep_logs
                WHERE user_id=:uid AND id=:id
                RETURNING id, image_media_ids
            """),
            {"uid": user.user_id, "id": log_id},
        )
    ).mappings().first()
    if deleted is None:
        raise HTTPException(404, "成长记录不存在")
    return list(deleted["image_media_ids"] or [])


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
                    temporal_mode=:temporal_mode,
                    embedding_status='PENDING',
                    embedding_attempts=0,
                    embedding_lease_until=NULL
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
    elif status == "CONFIRMED":
        await db.execute(
            text("""
                UPDATE prep_memories
                SET confirmation_status='CONFIRMED',
                    embedding_status='PENDING',
                    embedding_attempts=0,
                    embedding_lease_until=NULL
                WHERE user_id=:uid AND id=:id
            """),
            {"uid": user.user_id, "id": memory_id},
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


async def pending_embeddings(db) -> list[tuple[Actor, UUID]]:
    rows = (
        await db.execute(
            text("""
                SELECT user_id, id
                FROM prep_memories
                WHERE confirmation_status='CONFIRMED'
                  AND NOT is_retracted
                  AND superseded_by IS NULL
                  AND embedding_attempts < :max_attempts
                  AND (
                      embedding_status='PENDING'
                      OR (embedding_status='PROCESSING' AND embedding_lease_until < now())
                  )
                ORDER BY created_at ASC
                LIMIT 16
            """),
            {"max_attempts": MAX_EMBED_ATTEMPTS},
        )
    ).all()
    return [(Actor(user_id=uid), mid) for uid, mid in rows]


async def embed_memory(factory, user: Actor, memory_id: UUID, *, embedder=None) -> bool:
    """Idempotently compute and persist 1024-d embedding for a confirmed memory."""
    active_embedder = embedder or llm_gateway.embed_text
    async with factory.begin() as db:
        claimed = (
            await db.execute(
                text("""
                    UPDATE prep_memories
                    SET embedding_status='PROCESSING',
                        embedding_attempts=embedding_attempts + 1,
                        embedding_lease_until=now() + interval '60 seconds'
                    WHERE user_id=:uid
                      AND id=:id
                      AND confirmation_status='CONFIRMED'
                      AND NOT is_retracted
                      AND superseded_by IS NULL
                      AND embedding_attempts < :max_attempts
                      AND (
                          embedding_status='PENDING'
                          OR (embedding_status='PROCESSING' AND embedding_lease_until < now())
                      )
                    RETURNING embedding_attempts, content, skill_tags
                """),
                {"uid": user.user_id, "id": memory_id, "max_attempts": MAX_EMBED_ATTEMPTS},
            )
        ).mappings().first()
    if not claimed:
        return False

    attempt = claimed["embedding_attempts"]
    tags = list(claimed["skill_tags"] or [])
    embed_input = claimed["content"] + (f"\n技能标签：{'、'.join(tags)}" if tags else "")
    try:
        vec = await active_embedder(embed_input)
        vec_literal = _format_pgvector(vec)
        async with factory.begin() as db:
            updated = await db.scalar(
                text("""
                    UPDATE prep_memories
                    SET embedding=CAST(:vec AS vector(1024)),
                        embedding_status='DONE',
                        embedding_lease_until=NULL
                    WHERE user_id=:uid AND id=:id AND embedding_attempts=:attempt
                    RETURNING id
                """),
                {"uid": user.user_id, "id": memory_id, "attempt": attempt, "vec": vec_literal},
            )
        return updated is not None
    except Exception:
        logger.warning(
            "Memory embedding failed (memory_id=%s, attempt=%s); tag fallback remains available",
            memory_id,
            attempt,
        )
        async with factory.begin() as db:
            await db.execute(
                text("""
                    UPDATE prep_memories
                    SET embedding_status='FAILED',
                        embedding_lease_until=NULL
                    WHERE user_id=:uid AND id=:id AND embedding_attempts=:attempt
                """),
                {"uid": user.user_id, "id": memory_id, "attempt": attempt},
            )
        return False


async def get_active_memory(db, user: Actor, memory_id: UUID, *, lock: bool = False) -> dict[str, Any]:
    query = """
        SELECT id, memory_type, content, skill_tags, evidence_weight, temporal_mode,
               valid_from, valid_until, embedding_status, source_type, source_id, item_key,
               created_at, confirmation_status, is_retracted, superseded_by
        FROM prep_memories
        WHERE user_id=:uid AND id=:id
    """
    if lock:
        query += " FOR UPDATE"
    row = (await db.execute(text(query), {"uid": user.user_id, "id": memory_id})).mappings().first()
    if not row or row["confirmation_status"] != "CONFIRMED":
        raise HTTPException(404, "记忆记录不存在")
    if row["is_retracted"] or row["superseded_by"] is not None:
        raise HTTPException(409, "该记忆已撤回或已被替代")
    return dict(row)


async def apply_memory_change(db, user: Actor, change_id: UUID, payload: dict[str, Any]) -> None:
    target_id = UUID(str(payload["target_memory_id"]))
    old = await get_active_memory(db, user, target_id, lock=True)
    change_type = payload["change_type"]
    if change_type == "RETRACT":
        await db.execute(
            text("""
                UPDATE prep_memories
                SET is_retracted=true
                WHERE user_id=:uid AND id=:id
            """),
            {"uid": user.user_id, "id": target_id},
        )
        return
    if change_type == "SUPERSEDE":
        rep = MemoryFields.model_validate(payload["replacement"])
        new_id = await db.scalar(
            text("""
                INSERT INTO prep_memories(
                    user_id, memory_type, content, skill_tags,
                    source_type, source_id, item_key,
                    evidence_weight, temporal_mode, valid_from, valid_until,
                    confirmation_status, embedding_status
                )
                VALUES (
                    :uid, :memory_type, :content, :skill_tags,
                    'MEMORY_CHANGE', :source_id, :item_key,
                    :weight, :tmode, COALESCE(:valid_from, now()), :valid_until,
                    'CONFIRMED', 'PENDING'
                )
                RETURNING id
            """),
            {
                "uid": user.user_id,
                "memory_type": rep.memory_type,
                "content": rep.content,
                "skill_tags": rep.skill_tags,
                "source_id": change_id,
                "item_key": f"supersede:{target_id}",
                "weight": rep.evidence_weight,
                "tmode": rep.temporal_mode,
                "valid_from": rep.valid_from,
                "valid_until": rep.valid_until,
            },
        )
        if new_id == old["id"]:
            raise HTTPException(409, "记忆替代不能指向自身")
        await db.execute(
            text("""
                UPDATE prep_memories
                SET superseded_by=:new_id,
                    valid_until=GREATEST(now(), valid_from + interval '1 microsecond')
                WHERE user_id=:uid AND id=:old_id
            """),
            {"uid": user.user_id, "old_id": target_id, "new_id": new_id},
        )
        return
    raise HTTPException(422, "不支持的记忆变更类型")


async def confirmed(db, user: Actor, skill_tags=None, limit: int = 50) -> list[Memory]:
    query = """
        SELECT id, memory_type, content, skill_tags, evidence_weight, temporal_mode,
               valid_from, valid_until, embedding_status, source_type, source_id, item_key, created_at
        FROM prep_memories
        WHERE user_id=:uid
          AND confirmation_status='CONFIRMED'
          AND NOT is_retracted
          AND superseded_by IS NULL
          AND valid_from <= now()
          AND (valid_until IS NULL OR valid_until > now())
    """
    params: dict[str, Any] = {"uid": user.user_id, "limit": limit}
    if skill_tags:
        wanted = [str(t).strip() for t in skill_tags if str(t).strip()]
        if wanted:
            query += " AND skill_tags && CAST(:tags AS text[])"
            params["tags"] = wanted
    query += " ORDER BY valid_from DESC, created_at DESC LIMIT :limit"
    rows = (await db.execute(text(query), params)).mappings().all()
    return [_row_to_memory(dict(r)) for r in rows]


async def recall(
    db, user: Actor, query: str, limit: int = 10, *, embedder=None
) -> list[Memory]:
    """Retrieve active confirmed memories by 1024-d cosine similarity with tag/keyword fallback."""
    cleaned_q = (query or "").strip()
    capped = max(1, min(int(limit), 50))
    if not cleaned_q:
        return await confirmed(db, user, limit=capped)

    active_embedder = embedder or llm_gateway.embed_text
    try:
        vec = await active_embedder(cleaned_q)
        vec_literal = _format_pgvector(vec)
        rows = (
            await db.execute(
                text("""
                    SELECT id, memory_type, content, skill_tags, evidence_weight, temporal_mode,
                           valid_from, valid_until, embedding_status, source_type, source_id, item_key, created_at
                    FROM prep_memories
                    WHERE user_id=:uid
                      AND confirmation_status='CONFIRMED'
                      AND NOT is_retracted
                      AND superseded_by IS NULL
                      AND valid_from <= now()
                      AND (valid_until IS NULL OR valid_until > now())
                      AND embedding IS NOT NULL
                    ORDER BY embedding <=> CAST(:qvec AS vector(1024)) ASC, valid_from DESC
                    LIMIT :limit
                """),
                {"uid": user.user_id, "qvec": vec_literal, "limit": capped},
            )
        ).mappings().all()
        if rows:
            return [_row_to_memory(dict(r)) for r in rows]
    except Exception:
        logger.debug("Falling back to tag/keyword memory recall for query=%s", cleaned_q[:40])

    tokens = [tok for tok in re.split(r"[\s,，、/]+", cleaned_q) if tok][:8]
    patterns = [f"%{tok}%" for tok in tokens] or [f"%{cleaned_q}%"]
    rows = (
        await db.execute(
            text("""
                SELECT id, memory_type, content, skill_tags, evidence_weight, temporal_mode,
                       valid_from, valid_until, embedding_status, source_type, source_id, item_key, created_at
                FROM prep_memories
                WHERE user_id=:uid
                  AND confirmation_status='CONFIRMED'
                  AND NOT is_retracted
                  AND superseded_by IS NULL
                  AND valid_from <= now()
                  AND (valid_until IS NULL OR valid_until > now())
                  AND (
                      content ILIKE ANY(CAST(:patterns AS text[]))
                      OR EXISTS (
                          SELECT 1 FROM unnest(skill_tags) AS t
                          WHERE t ILIKE ANY(CAST(:patterns AS text[]))
                      )
                  )
                ORDER BY valid_from DESC, created_at DESC
                LIMIT :limit
            """),
            {"uid": user.user_id, "patterns": patterns, "limit": capped},
        )
    ).mappings().all()
    return [_row_to_memory(dict(r)) for r in rows]


async def list_evolutions(db, user: Actor, limit: int = 10) -> list[dict[str, Any]]:
    """Return superseded -> replacement memory chains for cognitive evolution recall."""
    rows = (
        await db.execute(
            text("""
                SELECT old.id AS old_id,
                       old.content AS old_content,
                       old.valid_from AS old_date,
                       nxt.id AS new_id,
                       nxt.content AS new_content,
                       nxt.valid_from AS new_date,
                       nxt.skill_tags AS skill_tags
                FROM prep_memories old
                JOIN prep_memories nxt
                  ON nxt.user_id = old.user_id AND nxt.id = old.superseded_by
                WHERE old.user_id = :uid
                  AND old.confirmation_status = 'CONFIRMED'
                  AND nxt.confirmation_status = 'CONFIRMED'
                  AND NOT nxt.is_retracted
                ORDER BY nxt.valid_from DESC, nxt.created_at DESC
                LIMIT :limit
            """),
            {"uid": user.user_id, "limit": limit},
        )
    ).mappings().all()
    return [dict(r) for r in rows]


async def resolve_local_dates(db, tz_name: str, timestamps: list) -> tuple[Any, list]:
    """Validate IANA timezone in PostgreSQL and convert timestamps to local dates."""
    valid = await db.scalar(
        text("SELECT name FROM pg_timezone_names WHERE name = :tz"),
        {"tz": tz_name},
    )
    if not valid:
        raise HTTPException(422, "无效的时区名称，请使用标准 IANA 时区（如 Asia/Shanghai）")
    today_local = await db.scalar(
        text("SELECT (now() AT TIME ZONE :tz)::date"),
        {"tz": tz_name},
    )
    if not timestamps:
        return today_local, []
    converted = (
        await db.execute(
            text("""
                SELECT (ts AT TIME ZONE :tz)::date
                FROM unnest(CAST(:ts_arr AS timestamptz[])) WITH ORDINALITY AS u(ts, ord)
                ORDER BY ord
            """),
            {"tz": tz_name, "ts_arr": timestamps},
        )
    ).scalars().all()
    return today_local, list(converted)
