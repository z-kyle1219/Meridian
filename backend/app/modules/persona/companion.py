from __future__ import annotations

import json
from typing import Any
from uuid import UUID, uuid4

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import text

from ...core import llm_gateway
from ...core.auth import Actor
from . import media as media_repo, memories as memory_repo, service as persona_service, spots as spot_repo
from .schemas import (
    CompanionActionCard,
    CompanionCardDecision,
    CompanionChatRequest,
    CompanionChatTurn,
    CompanionMessage,
    IntakePatch,
    LogCreate,
    Patch,
    ProjectCreate,
    ProjectFields,
    ProjectPatch,
)

DEFAULT_COMPANION_NAME = "拾光"
MAX_HISTORY_FOR_LLM = 8
MAX_ACTION_CARDS = 5
VALID_LOG_TYPES = frozenset({"DAILY_PREP", "REAL_INTERVIEW", "CODE_UPDATE", "REFLECTION"})
VALID_MOOD_TAGS = frozenset({"BREAKTHROUGH", "REFLECTION", "CONFUSED", "CHARGING", "CALM"})

_DEFAULT_SUMMARY = {
    "GROWTH_LOG": "记入成长时间轴",
    "PROFILE_UPDATE": "更新个人名片",
    "PROJECT_ADD": "新增作品集项目",
    "PROJECT_UPDATE": "更新作品集项目",
}


def sanitize_companion_response(
    raw: Any,
    existing_project_ids: set[str],
    attached_image_ids: list[UUID] | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    """Validate & sanitize untrusted LLM output into (reply_text, action_cards_json)."""
    if not isinstance(raw, dict):
        return "我收到你的消息了，你可以告诉我你想记录的事情，或者问我关于空间和记忆的任何问题。", []

    raw_reply = raw.get("reply")
    reply = str(raw_reply).strip()[:4000] if isinstance(raw_reply, str) and raw_reply.strip() else ""
    raw_cards = raw.get("action_cards")
    cards: list[dict[str, Any]] = []

    if isinstance(raw_cards, list):
        for item in raw_cards:
            if len(cards) >= MAX_ACTION_CARDS or not isinstance(item, dict):
                continue
            intent = str(item.get("intent") or "").strip().upper()
            payload = item.get("payload")
            if not isinstance(payload, dict):
                continue
            summary = str(item.get("summary") or "").strip()[:120] or _DEFAULT_SUMMARY.get(intent, "")
            if not summary:
                continue

            if intent == "GROWTH_LOG":
                raw_content = str(payload.get("raw_content") or "").strip()
                if len(raw_content) < 2:
                    continue
                log_type = str(payload.get("log_type") or "").strip().upper()
                mood_tag = str(payload.get("mood_tag") or "").strip().upper()
                clean_log: dict[str, Any] = {
                    "raw_content": raw_content[:4000],
                    "is_pinned": bool(payload.get("is_pinned", False)),
                }
                if log_type in VALID_LOG_TYPES:
                    clean_log["log_type"] = log_type
                if mood_tag in VALID_MOOD_TAGS:
                    clean_log["mood_tag"] = mood_tag
                if attached_image_ids:
                    clean_log["image_media_ids"] = [str(mid) for mid in attached_image_ids[:9]]
                try:
                    validated = LogCreate.model_validate(clean_log).model_dump(
                        mode="json", exclude_none=True
                    )
                except ValidationError:
                    continue
                cards.append(
                    {
                        "card_id": str(uuid4()),
                        "intent": "GROWTH_LOG",
                        "summary": summary,
                        "payload": validated,
                        "status": "PENDING",
                        "target_project_id": None,
                    }
                )
            elif intent == "PROFILE_UPDATE":
                bio_raw = payload.get("bio")
                cleaned_bundle = llm_gateway.sanitize_extraction({"profile": payload, "projects": []})
                prof_data = dict(cleaned_bundle["profile"])
                if isinstance(bio_raw, str) and bio_raw.strip():
                    prof_data["bio"] = bio_raw.strip()[:240]
                prof_data = {
                    k: v for k, v in prof_data.items() if v is not None and v != [] and v != ""
                }
                if not prof_data:
                    continue
                try:
                    validated = Patch.model_validate(prof_data).model_dump(
                        mode="json", exclude_unset=True
                    )
                except ValidationError:
                    continue
                cards.append(
                    {
                        "card_id": str(uuid4()),
                        "intent": "PROFILE_UPDATE",
                        "summary": summary,
                        "payload": validated,
                        "status": "PENDING",
                        "target_project_id": None,
                    }
                )
            elif intent == "PROJECT_ADD":
                cleaned_bundle = llm_gateway.sanitize_extraction({"profile": {}, "projects": [payload]})
                if not cleaned_bundle["projects"]:
                    continue
                try:
                    validated = ProjectFields.model_validate(cleaned_bundle["projects"][0]).model_dump(
                        mode="json"
                    )
                except ValidationError:
                    continue
                if validated.get("cover_media_id") is None:
                    validated.pop("cover_media_id", None)
                cards.append(
                    {
                        "card_id": str(uuid4()),
                        "intent": "PROJECT_ADD",
                        "summary": summary,
                        "payload": validated,
                        "status": "PENDING",
                        "target_project_id": None,
                    }
                )
            elif intent == "PROJECT_UPDATE":
                target_id_raw = item.get("target_project_id") or payload.get("target_project_id")
                target_id_str = str(target_id_raw or "").strip()
                if not target_id_str or target_id_str not in existing_project_ids:
                    continue
                cleaned_patch: dict[str, Any] = {}
                for k in ("name", "role", "description", "tech_stack", "actions", "metrics"):
                    if k in payload and payload[k] is not None:
                        cleaned_patch[k] = payload[k]
                if not cleaned_patch:
                    continue
                try:
                    validated = ProjectPatch.model_validate(cleaned_patch).model_dump(
                        mode="json", exclude_unset=True
                    )
                except ValidationError:
                    continue
                cards.append(
                    {
                        "card_id": str(uuid4()),
                        "intent": "PROJECT_UPDATE",
                        "summary": summary,
                        "payload": validated,
                        "status": "PENDING",
                        "target_project_id": target_id_str,
                    }
                )

    if not reply:
        reply = (
            "我已经帮你整理好了下方的草稿卡片，确认无误后点击即可生效。"
            if cards
            else "我收到你的消息了，可以继续和我聊聊你的想法、经历或最近进展。"
        )
    return reply, cards


async def _hydrate_messages(db, user: Actor, rows: list[dict[str, Any]]) -> list[CompanionMessage]:
    all_ids: list[UUID] = []
    for row in rows:
        all_ids.extend(row.get("image_media_ids") or [])
    media_map = await media_repo.get_media_map(db, user, all_ids)
    result: list[CompanionMessage] = []
    for row in rows:
        img_ids = list(row.get("image_media_ids") or [])
        raw_cards = row.get("action_cards") or []
        cards = [CompanionActionCard.model_validate(c) for c in raw_cards if isinstance(c, dict)]
        result.append(
            CompanionMessage(
                id=row["id"],
                role=row["role"],
                content=row["content"],
                images=[media_map[mid] for mid in img_ids if mid in media_map],
                action_cards=cards,
                created_at=row["created_at"],
            )
        )
    return result


async def list_messages(db, user: Actor, limit: int = 40) -> list[CompanionMessage]:
    if not 1 <= limit <= 100:
        raise HTTPException(422, "消息条数限制须在 1 至 100 之间")
    rows = (
        await db.execute(
            text("""
                SELECT id, role, content, image_media_ids, action_cards, created_at
                FROM companion_messages
                WHERE user_id=:uid
                ORDER BY created_at DESC, (CASE WHEN role = 'assistant' THEN 1 ELSE 0 END) DESC, id DESC
                LIMIT :limit
            """),
            {"uid": user.user_id, "limit": limit},
        )
    ).mappings().all()
    ordered = [dict(r) for r in reversed(rows)]
    return await _hydrate_messages(db, user, ordered)


async def send_message(
    db,
    user: Actor,
    data: CompanionChatRequest,
    *,
    responder=None,
) -> CompanionChatTurn:
    active_responder = responder or llm_gateway.companion_respond
    image_ids = await media_repo.assert_owned_media_ids(db, user, data.image_media_ids)

    profile = await persona_service.get_profile(db, user, lock=False)
    recent_rows = (
        await db.execute(
            text("""
                SELECT role, content
                FROM companion_messages
                WHERE user_id=:uid
                ORDER BY created_at DESC, (CASE WHEN role = 'assistant' THEN 1 ELSE 0 END) DESC, id DESC
                LIMIT :limit
            """),
            {"uid": user.user_id, "limit": MAX_HISTORY_FOR_LLM},
        )
    ).mappings().all()
    history = [{"role": r["role"], "content": r["content"][:800]} for r in reversed(recent_rows)]

    recalled_memories = await memory_repo.recall(db, user, data.message, limit=8)
    recent_logs = await memory_repo.list_logs(db, user, limit=5)
    active_spots = await spot_repo.confirmed(db, user, active_only=True)

    context_payload = {
        "companion_name": profile.companion_name or DEFAULT_COMPANION_NAME,
        "user_message": data.message,
        "attached_image_count": len(image_ids),
        "recent_conversation": history,
        "profile": {
            "school": profile.school,
            "major": profile.major,
            "grade": profile.grade,
            "city": profile.city,
            "bio": profile.bio,
            "target_directions": profile.target_directions,
            "campus_experiences": profile.campus_experiences[:6],
        },
        "projects": [
            {
                "id": str(p.id),
                "name": p.name,
                "role": p.role,
                "description": p.description[:300],
                "tech_stack": p.tech_stack[:10],
            }
            for p in profile.projects[:12]
        ],
        "recalled_memories": [
            {"type": m.memory_type, "content": m.content, "tags": m.skill_tags[:5]}
            for m in recalled_memories
        ],
        "recent_logs": [
            {
                "date": log.happened_at.isoformat()[:10],
                "type": log.log_type,
                "content": log.raw_content[:240],
            }
            for log in recent_logs
        ],
        "unresolved_blind_spots": [
            {"skill": s["skill_tag"], "severity": s["severity"]} for s in active_spots[:6]
        ],
    }

    try:
        raw_response = await active_responder(context_payload)
    except llm_gateway.LLMUnavailable as exc:
        raise HTTPException(503, str(exc)) from None

    existing_project_ids = {str(p.id) for p in profile.projects}
    reply_text, action_cards = sanitize_companion_response(
        raw_response,
        existing_project_ids,
        attached_image_ids=image_ids,
    )

    user_row = (
        await db.execute(
            text("""
                INSERT INTO companion_messages(user_id, role, content, image_media_ids, action_cards)
                VALUES (:uid, 'user', :content, CAST(:image_ids AS uuid[]), '[]'::jsonb)
                RETURNING id, role, content, image_media_ids, action_cards, created_at
            """),
            {"uid": user.user_id, "content": data.message, "image_ids": image_ids},
        )
    ).mappings().one()

    assistant_row = (
        await db.execute(
            text("""
                INSERT INTO companion_messages(
                    user_id, role, content, image_media_ids, action_cards, created_at
                )
                VALUES (
                    :uid, 'assistant', :content, ARRAY[]::uuid[], CAST(:cards AS jsonb),
                    now() + interval '1 millisecond'
                )
                RETURNING id, role, content, image_media_ids, action_cards, created_at
            """),
            {
                "uid": user.user_id,
                "content": reply_text,
                "cards": json.dumps(action_cards, ensure_ascii=False),
            },
        )
    ).mappings().one()

    hydrated = await _hydrate_messages(db, user, [dict(user_row), dict(assistant_row)])
    return CompanionChatTurn(user_message=hydrated[0], assistant_message=hydrated[1])


async def decide_card(
    db,
    user: Actor,
    message_id: UUID,
    card_id: UUID,
    decision: CompanionCardDecision,
) -> CompanionMessage:
    row = (
        await db.execute(
            text("""
                SELECT id, role, content, image_media_ids, action_cards, created_at
                FROM companion_messages
                WHERE user_id=:uid AND id=:mid AND role='assistant'
                FOR UPDATE
            """),
            {"uid": user.user_id, "mid": message_id},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(404, "伴侣消息不存在")

    cards: list[dict[str, Any]] = [dict(c) for c in (row["action_cards"] or []) if isinstance(c, dict)]
    target_idx = next((i for i, c in enumerate(cards) if str(c.get("card_id")) == str(card_id)), None)
    if target_idx is None:
        raise HTTPException(404, "动作卡不存在")

    card = cards[target_idx]
    if card.get("status") != "PENDING":
        raise HTTPException(409, "该动作卡已处理，请勿重复操作")

    if decision.action == "DISMISS":
        card["status"] = "DISMISSED"
    else:
        intent = card.get("intent")
        merged = dict(card.get("payload") or {})
        if decision.edited_payload:
            merged.update(decision.edited_payload)

        try:
            if intent == "GROWTH_LOG":
                log_input = LogCreate.model_validate(merged)
                await persona_service.create_log(db, user, log_input)
            elif intent == "PROFILE_UPDATE":
                patch_input = IntakePatch.model_validate({**merged, "auto_confirm": True})
                await persona_service.intake(db, user, patch_input)
            elif intent == "PROJECT_ADD":
                proj_input = ProjectCreate.model_validate({**merged, "auto_confirm": True})
                await persona_service.project_candidate(db, user, proj_input)
            elif intent == "PROJECT_UPDATE":
                target_pid = card.get("target_project_id")
                if not target_pid:
                    raise HTTPException(404, "目标项目不存在")
                patch_proj = ProjectPatch.model_validate(merged)
                await persona_service.update_project(db, user, UUID(str(target_pid)), patch_proj)
            else:
                raise HTTPException(422, "不支持的动作卡类型")
        except ValidationError:
            raise HTTPException(422, "动作卡内容格式无效，请检查字段长度与格式") from None

        card["payload"] = merged
        card["status"] = "APPLIED"

    cards[target_idx] = card
    updated_row = (
        await db.execute(
            text("""
                UPDATE companion_messages
                SET action_cards=CAST(:cards AS jsonb)
                WHERE user_id=:uid AND id=:mid
                RETURNING id, role, content, image_media_ids, action_cards, created_at
            """),
            {"uid": user.user_id, "mid": message_id, "cards": json.dumps(cards, ensure_ascii=False)},
        )
    ).mappings().one()
    return (await _hydrate_messages(db, user, [dict(updated_row)]))[0]


async def clear_messages(db, user: Actor) -> None:
    rows = (
        await db.execute(
            text("""
                DELETE FROM companion_messages
                WHERE user_id=:uid
                RETURNING image_media_ids
            """),
            {"uid": user.user_id},
        )
    ).scalars().all()
    all_image_ids: list[UUID] = []
    for arr in rows:
        if arr:
            all_image_ids.extend(arr)
    if all_image_ids:
        await media_repo.cleanup_orphaned_media(db, user, all_image_ids)
