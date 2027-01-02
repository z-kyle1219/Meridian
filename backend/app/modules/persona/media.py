from __future__ import annotations

from typing import Any
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import event, text
from starlette.concurrency import run_in_threadpool

from ...core import storage
from ...core.auth import Actor
from .schemas import MediaAsset

VALID_PURPOSES = frozenset({"LOG_ATTACHMENT", "PROFILE_AVATAR", "PROFILE_COVER", "PROJECT_COVER"})


def media_url(media_id: UUID | None) -> str | None:
    if media_id is None:
        return None
    return f"/api/v1/media/{media_id}"


def _row_to_asset(row: dict[str, Any]) -> MediaAsset:
    mid = row["id"]
    return MediaAsset(
        id=mid,
        purpose=row["purpose"],
        mime_type=row["mime_type"],
        byte_size=row["byte_size"],
        width=row.get("width"),
        height=row.get("height"),
        url=f"/api/v1/media/{mid}",
        created_at=row["created_at"],
    )


async def upload_image(db, user: Actor, data: bytes, purpose: str = "LOG_ATTACHMENT") -> MediaAsset:
    cleaned_purpose = (purpose or "LOG_ATTACHMENT").strip().upper()
    if cleaned_purpose not in VALID_PURPOSES:
        raise HTTPException(422, "不支持的图片用途类型")

    mime_type, ext, width, height = await run_in_threadpool(storage.validate_image_bytes, data)
    media_id = uuid4()
    storage_key = storage.build_storage_key(user.user_id, media_id, ext)

    await run_in_threadpool(storage.write_private_file, storage_key, data)
    try:
        row = (
            await db.execute(
                text("""
                    INSERT INTO user_media(
                        id, user_id, purpose, storage_key, mime_type, byte_size, width, height
                    )
                    VALUES (:id, :uid, :purpose, :key, :mime, :size, :w, :h)
                    RETURNING id, purpose, mime_type, byte_size, width, height, created_at
                """),
                {
                    "id": media_id,
                    "uid": user.user_id,
                    "purpose": cleaned_purpose,
                    "key": storage_key,
                    "mime": mime_type,
                    "size": len(data),
                    "w": width,
                    "h": height,
                },
            )
        ).mappings().one()
    except Exception:
        await run_in_threadpool(storage.delete_private_file, storage_key)
        raise

    return _row_to_asset(dict(row))


async def read_image(db, user: Actor, media_id: UUID) -> tuple[bytes, str]:
    row = (
        await db.execute(
            text("""
                SELECT storage_key, mime_type
                FROM user_media
                WHERE user_id=:uid AND id=:id
            """),
            {"uid": user.user_id, "id": media_id},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(404, "图片资源不存在")

    raw = await run_in_threadpool(storage.read_private_file, row["storage_key"])
    if raw is None:
        raise HTTPException(404, "图片文件已丢失或不存在")
    return raw, row["mime_type"]


async def _is_media_referenced(db, user: Actor, media_id: UUID) -> bool:
    referenced = await db.scalar(
        text("""
            SELECT (
                EXISTS(
                    SELECT 1 FROM user_profiles
                    WHERE user_id=:uid
                      AND (avatar_media_id=:mid OR cover_media_id=:mid)
                )
                OR EXISTS(
                    SELECT 1 FROM projects
                    WHERE user_id=:uid AND cover_media_id=:mid
                )
                OR EXISTS(
                    SELECT 1 FROM prep_logs
                    WHERE user_id=:uid AND :mid = ANY(image_media_ids)
                )
                OR EXISTS(
                    SELECT 1 FROM companion_messages
                    WHERE user_id=:uid AND :mid = ANY(image_media_ids)
                )
            )
        """),
        {"uid": user.user_id, "mid": media_id},
    )
    return bool(referenced)


def _schedule_file_delete(db, storage_key: str) -> None:
    """Defer private disk file removal until the current DB transaction commits."""
    sync_session = getattr(db, "sync_session", None)
    if sync_session is None or not sync_session.in_transaction():
        storage.delete_private_file(storage_key)
        return
    pending: list[str] = db.info.setdefault("_pending_media_deletes", [])
    pending.append(storage_key)
    if not db.info.get("_media_delete_hooks_bound"):
        db.info["_media_delete_hooks_bound"] = True

        def _after_commit(_session):
            keys = db.info.pop("_pending_media_deletes", [])
            for k in keys:
                storage.delete_private_file(k)

        def _after_rollback(_session):
            db.info.pop("_pending_media_deletes", None)

        event.listen(sync_session, "after_commit", _after_commit)
        event.listen(sync_session, "after_rollback", _after_rollback)


async def delete_image(db, user: Actor, media_id: UUID) -> None:
    row = (
        await db.execute(
            text("""
                SELECT id, storage_key
                FROM user_media
                WHERE user_id=:uid AND id=:id
                FOR UPDATE
            """),
            {"uid": user.user_id, "id": media_id},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(404, "图片资源不存在")

    if await _is_media_referenced(db, user, media_id):
        raise HTTPException(409, "该图片正在被使用，请先在对应内容中移除后再删除")

    await db.execute(
        text("DELETE FROM user_media WHERE user_id=:uid AND id=:id"),
        {"uid": user.user_id, "id": media_id},
    )
    _schedule_file_delete(db, row["storage_key"])


async def assert_owned_media_ids(db, user: Actor, media_ids: list[UUID]) -> list[UUID]:
    deduped = list(dict.fromkeys(media_ids))
    if not deduped:
        return []
    found = (
        await db.execute(
            text("""
                SELECT id
                FROM user_media
                WHERE user_id=:uid AND id = ANY(CAST(:ids AS uuid[]))
            """),
            {"uid": user.user_id, "ids": deduped},
        )
    ).scalars().all()
    if len(found) != len(deduped):
        raise HTTPException(404, "所选图片不存在或无权访问")
    return deduped


async def get_media_map(db, user: Actor, media_ids: list[UUID]) -> dict[UUID, MediaAsset]:
    deduped = list(dict.fromkeys(media_ids))
    if not deduped:
        return {}
    rows = (
        await db.execute(
            text("""
                SELECT id, purpose, mime_type, byte_size, width, height, created_at
                FROM user_media
                WHERE user_id=:uid AND id = ANY(CAST(:ids AS uuid[]))
            """),
            {"uid": user.user_id, "ids": deduped},
        )
    ).mappings().all()
    return {r["id"]: _row_to_asset(dict(r)) for r in rows}


async def cleanup_orphaned_media(db, user: Actor, candidate_ids: list[UUID | None]) -> list[str]:
    unique_ids = list(dict.fromkeys(mid for mid in candidate_ids if mid is not None))
    removed_keys: list[str] = []
    for mid in unique_ids:
        if await _is_media_referenced(db, user, mid):
            continue
        key = await db.scalar(
            text("""
                DELETE FROM user_media
                WHERE user_id=:uid AND id=:mid
                RETURNING storage_key
            """),
            {"uid": user.user_id, "mid": mid},
        )
        if key:
            removed_keys.append(key)
    for key in removed_keys:
        _schedule_file_delete(db, key)
    return removed_keys
