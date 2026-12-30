from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import text


def _row_to_candidate_dict(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "kind": "BLIND_SPOT",
        "confirmation_status": row["confirmation_status"],
        "base_revision": None,
        "evidence": {
            "source_type": row["source_type"],
            "source_id": row["source_id"],
            "item_key": row["item_key"],
        },
        "payload": {
            "skill_tag": row["skill_tag"],
            "category": row["category"],
            "severity": row["severity"],
            "failure_quote": row["failure_quote"],
            "expected_standard": row["expected_standard"],
            "action_item": row["action_item"],
        },
    }


async def propose(db, user, evidence, payload: dict[str, Any]) -> dict[str, Any]:
    """Idempotently propose a blind spot keyed by (user_id, source_type, source_id, item_key).

    Rejected or previously created proposals are never re-queued.
    """
    existing = (
        await db.execute(
            text("""
                SELECT id, skill_tag, category, status, severity, hit_count,
                       source_type, source_id, item_key,
                       failure_quote, expected_standard, action_item, confirmation_status
                FROM blind_spots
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

    inserted = (
        await db.execute(
            text("""
                INSERT INTO blind_spots(
                    user_id, skill_tag, category, severity,
                    source_type, source_id, item_key,
                    failure_quote, expected_standard, action_item
                )
                VALUES (
                    :uid, :skill_tag, :category, :severity,
                    :stype, :sid, :ikey,
                    :failure_quote, :expected_standard, :action_item
                )
                ON CONFLICT (user_id, source_type, source_id, item_key) DO NOTHING
                RETURNING id, skill_tag, category, status, severity, hit_count,
                          source_type, source_id, item_key,
                          failure_quote, expected_standard, action_item, confirmation_status
            """),
            {
                "uid": user.user_id,
                "skill_tag": payload["skill_tag"],
                "category": payload["category"],
                "severity": payload["severity"],
                "stype": evidence.source_type,
                "sid": evidence.source_id,
                "ikey": evidence.item_key,
                "failure_quote": payload["failure_quote"],
                "expected_standard": payload["expected_standard"],
                "action_item": payload["action_item"],
            },
        )
    ).mappings().first()
    if inserted:
        return dict(inserted)

    row = (
        await db.execute(
            text("""
                SELECT id, skill_tag, category, status, severity, hit_count,
                       source_type, source_id, item_key,
                       failure_quote, expected_standard, action_item, confirmation_status
                FROM blind_spots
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


async def pending(db, user, ids=None) -> list[dict[str, Any]]:
    query = """
        SELECT id, skill_tag, category, status, severity, hit_count,
               source_type, source_id, item_key,
               failure_quote, expected_standard, action_item, confirmation_status
        FROM blind_spots
        WHERE user_id=:uid AND confirmation_status='PENDING_USER'
    """
    params: dict[str, Any] = {"uid": user.user_id}
    if ids is not None:
        query += " AND id=ANY(CAST(:ids AS uuid[])) ORDER BY id FOR UPDATE"
        params["ids"] = ids
    else:
        query += " ORDER BY severity DESC, created_at ASC, id ASC"
    rows = (await db.execute(text(query), params)).mappings().all()
    return [_row_to_candidate_dict(dict(r)) for r in rows]


async def decide(db, user, spot_id, status: str, merged_payload: dict[str, Any] | None = None) -> None:
    if status == "CONFIRMED" and merged_payload:
        await db.execute(
            text("""
                UPDATE blind_spots
                SET confirmation_status='CONFIRMED',
                    skill_tag=:skill_tag,
                    category=:category,
                    severity=:severity,
                    failure_quote=:failure_quote,
                    expected_standard=:expected_standard,
                    action_item=:action_item,
                    updated_at=now()
                WHERE user_id=:uid AND id=:id
            """),
            {
                "uid": user.user_id,
                "id": spot_id,
                "skill_tag": merged_payload["skill_tag"],
                "category": merged_payload["category"],
                "severity": merged_payload["severity"],
                "failure_quote": merged_payload["failure_quote"],
                "expected_standard": merged_payload["expected_standard"],
                "action_item": merged_payload["action_item"],
            },
        )
    else:
        await db.execute(
            text("""
                UPDATE blind_spots
                SET confirmation_status=:status,
                    updated_at=now()
                WHERE user_id=:uid AND id=:id
            """),
            {"uid": user.user_id, "id": spot_id, "status": status},
        )


async def confirmed(db, user, *, active_only: bool = False, skill_tags=None) -> list[dict[str, Any]]:
    query = """
        SELECT id, skill_tag, category, status, severity, hit_count,
               source_type, source_id, item_key,
               failure_quote, expected_standard, action_item,
               resolved_at, resolution_note
        FROM blind_spots
        WHERE user_id=:uid AND confirmation_status='CONFIRMED'
    """
    params: dict[str, Any] = {"uid": user.user_id}
    if active_only:
        query += " AND status IN ('UNRESOLVED','VERIFYING')"
    if skill_tags:
        wanted = [str(tag).strip().lower() for tag in skill_tags if str(tag).strip()]
        if wanted:
            query += " AND lower(skill_tag) = ANY(CAST(:tags AS text[]))"
            params["tags"] = wanted
    query += " ORDER BY severity DESC, created_at ASC, id ASC"
    rows = (await db.execute(text(query), params)).mappings().all()
    return [dict(r) for r in rows]


async def get_confirmed(db, user, spot_id, *, lock: bool = False) -> dict[str, Any]:
    query = """
        SELECT id, skill_tag, category, status, severity, hit_count,
               source_type, source_id, item_key,
               failure_quote, expected_standard, action_item,
               resolved_at, resolution_note
        FROM blind_spots
        WHERE user_id=:uid AND id=:id AND confirmation_status='CONFIRMED'
    """
    if lock:
        query += " FOR UPDATE"
    row = (await db.execute(text(query), {"uid": user.user_id, "id": spot_id})).mappings().first()
    if not row:
        raise HTTPException(404, "知识盲区不存在")
    return dict(row)


async def apply_status_update(db, user, payload: dict[str, Any]) -> UUID:
    spot_id = UUID(str(payload["spot_id"]))
    target_status = str(payload.get("target_status") or "").strip().upper()
    row = await get_confirmed(db, user, spot_id, lock=True)
    current = row["status"]

    if target_status == "VERIFYING":
        if current == "MASTERED":
            raise HTTPException(409, "该盲区已掌握，无需重复复测")
        if current == "RETRACTED":
            raise HTTPException(409, "该盲区已撤回，无法进入复测")
        await db.execute(
            text("""
                UPDATE blind_spots
                SET status='VERIFYING',
                    resolution_note=COALESCE(:note, resolution_note),
                    updated_at=now()
                WHERE user_id=:uid AND id=:id
            """),
            {"uid": user.user_id, "id": spot_id, "note": payload.get("note")},
        )
        return spot_id

    if target_status == "MASTERED":
        if current != "VERIFYING":
            raise HTTPException(409, "仅处于复测中（VERIFYING）的盲区可标记为已掌握")
        src_type = payload.get("resolved_by_source_type")
        src_id = payload.get("resolved_by_source_id")
        if not src_type or not src_id:
            raise HTTPException(422, "标记已掌握必须提供复测证据来源")
        await db.execute(
            text("""
                UPDATE blind_spots
                SET status='MASTERED',
                    resolved_by_source_type=:stype,
                    resolved_by_source_id=:sid,
                    resolution_note=:note,
                    resolved_at=now(),
                    updated_at=now()
                WHERE user_id=:uid AND id=:id
            """),
            {
                "uid": user.user_id,
                "id": spot_id,
                "stype": str(src_type),
                "sid": UUID(str(src_id)),
                "note": payload.get("note") or "盲区专项复测通过",
            },
        )
        return spot_id

    raise HTTPException(422, f"不支持的盲区状态变更: {target_status}")
