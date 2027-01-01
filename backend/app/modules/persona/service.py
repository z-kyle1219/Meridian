import io
import re
from datetime import date, timedelta
from typing import Any
from uuid import UUID, uuid4

from fastapi import HTTPException
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool

from ...core.llm_gateway import (
    LLMUnavailable,
    extract_intake,
    extract_profile_images,
    sanitize_extraction,
)
from . import media as media_repo, memories as memory_repo, repos, repository as repo, scanner, spots as spot_repo
from .schemas import (
    ActivityDay,
    ActivitySummary,
    Batch,
    BlindSpotFields,
    Candidate,
    ChatIntake,
    ChatResult,
    CodeFact,
    Context,
    Decision,
    Evidence,
    Fields,
    GrowthPortrait,
    Intake,
    IntakePatch,
    LogCreate,
    LogUpdate,
    Memory,
    MemoryChangeRequest,
    MemoryEvolution,
    MemoryFields,
    Patch,
    PrepLog,
    Profile,
    Project,
    ProjectCreate,
    ProjectFields,
    ProjectPatch,
    Queue,
    ResumePreview,
    SelfReportedPortrait,
    Spot,
    SpotVerifyRequest,
    VerifiedPortrait,
)

MAX_TEXT_PDF_BYTES = 10 * 1024 * 1024
MAX_TEXT_PDF_PAGES = 20
MAX_OCR_PDF_BYTES = 5 * 1024 * 1024
MAX_OCR_PDF_PAGES = 8
OCR_TEXT_THRESHOLD = 50
_MEANINGFUL_CHAR_RE = re.compile(r"[A-Za-z0-9\u4e00-\u9fff]")


def _meaningful_char_count(text: str) -> int:
    cleaned = re.sub(r"\(cid:\d+\)", "", text)
    return len(_MEANINGFUL_CHAR_RE.findall(cleaned))


def _parse_extracted_bundle(raw: Any) -> tuple[dict[str, Any], list[dict[str, Any]], str | None]:
    """Validate and split raw extractor output into (profile_payload, project_payloads, ocr_text)."""
    normalized = sanitize_extraction(raw)
    try:
        fields = Fields.model_validate(normalized["profile"])
    except ValidationError as exc:
        raise LLMUnavailable("AI 提取的基础资料格式异常，请手动补充") from exc

    profile_payload = {
        k: v
        for k, v in fields.model_dump(mode="json").items()
        if v is not None and v != [] and v != ""
    }

    project_payloads: list[dict[str, Any]] = []
    for item in normalized["projects"]:
        try:
            validated_proj = ProjectFields.model_validate(item)
            proj_dict = validated_proj.model_dump(mode="json")
            if proj_dict.get("cover_media_id") is None:
                proj_dict.pop("cover_media_id", None)
            project_payloads.append(proj_dict)
        except ValidationError:
            continue

    return profile_payload, project_payloads, normalized.get("extracted_text")


async def _persist_extracted_candidates(
    db,
    user,
    *,
    source_type: str,
    profile_payload: dict[str, Any],
    project_payloads: list[dict[str, Any]],
) -> tuple[Any, int, list[Candidate]]:
    profile = await get_profile(db, user, lock=True)
    source = uuid4()
    created_ids = []

    if profile_payload:
        cid = await repo.insert(
            db,
            user,
            source,
            profile.revision,
            profile_payload,
            source_type=source_type,
            item_key="profile",
        )
        created_ids.append(cid)

    for idx, proj in enumerate(project_payloads):
        pid = await repo.insert_project_candidate(
            db,
            user,
            source,
            profile.revision,
            proj,
            source_type=source_type,
            item_key=f"project:{idx}",
        )
        created_ids.append(pid)

    rows = await repo.pending(db, user, created_ids) if created_ids else []
    candidates = [Candidate.model_validate(dict(r)) for r in rows]
    return source, profile.revision, candidates


def _build_extraction_note(candidates: list[Candidate], *, used_ocr: bool = False) -> str:
    if not candidates:
        return "未识别到明确的档案字段或项目经历，请补充更具体的信息或在右侧手动填写。"
    prof_cnt = sum(1 for c in candidates if c.kind == "PROFILE")
    proj_cnt = sum(1 for c in candidates if c.kind == "PROJECT")
    parts = []
    if prof_cnt:
        parts.append(f"{prof_cnt} 组基础资料")
    if proj_cnt:
        parts.append(f"{proj_cnt} 张项目卡片")
    prefix = "已通过视觉 OCR 识别扫描件，生成 " if used_ocr else "已提取并生成 "
    return f"{prefix}{'、'.join(parts)}待核对候选。资料确认前不会写入正式档案。"


async def chat_intake(
    data: ChatIntake,
    extractor=None,
    *,
    db=None,
    user=None,
) -> ChatResult:
    """Extract structured facts from chat; when db and user are provided, persist candidates."""
    active_extractor = extractor or extract_intake
    try:
        raw = await active_extractor(data.message)
        profile_payload, project_payloads, _ = _parse_extracted_bundle(raw)
    except LLMUnavailable as exc:
        raise HTTPException(503, str(exc)) from None

    fields = Fields.model_validate(profile_payload)
    projects = [ProjectFields.model_validate(p) for p in project_payloads]

    if db is not None and user is not None:
        source, revision, candidates = await _persist_extracted_candidates(
            db,
            user,
            source_type="CHAT",
            profile_payload=profile_payload,
            project_payloads=project_payloads,
        )
        return ChatResult(
            turn=data.turn,
            extracted=fields,
            projects=projects,
            candidates=candidates,
            intake_id=source,
            revision=revision,
            note=_build_extraction_note(candidates),
        )

    return ChatResult(
        turn=data.turn,
        extracted=fields,
        projects=projects,
        note="请核对提取内容。资料不会在确认前写入正式档案。",
    )


async def chat_intake_to_queue(
    db,
    user,
    data: ChatIntake,
    extractor=None,
) -> Intake:
    result = await chat_intake(data, extractor, db=db, user=user)
    return Intake(
        intake_id=result.intake_id or uuid4(),
        revision=result.revision or 0,
        candidates=result.candidates,
        extracted_text=data.message,
        used_ocr=False,
        turn=data.turn,
        note=result.note,
    )


async def text_intake_to_queue(
    db,
    user,
    raw_text: str,
    *,
    source_type: str = "RESUME_PDF",
    extractor=None,
) -> Intake:
    active_extractor = extractor or extract_intake
    try:
        raw = await active_extractor(raw_text)
        profile_payload, project_payloads, _ = _parse_extracted_bundle(raw)
    except LLMUnavailable as exc:
        raise HTTPException(503, str(exc)) from None

    source, revision, candidates = await _persist_extracted_candidates(
        db,
        user,
        source_type=source_type,
        profile_payload=profile_payload,
        project_payloads=project_payloads,
    )
    return Intake(
        intake_id=source,
        revision=revision,
        candidates=candidates,
        extracted_text=raw_text,
        used_ocr=False,
        note=_build_extraction_note(candidates),
    )


async def resume_preview(
    db,
    user,
    filename: str,
    contents: bytes,
    text_extractor=None,
    image_extractor=None,
) -> ResumePreview:
    active_text_extractor = text_extractor or extract_intake
    active_image_extractor = image_extractor or extract_profile_images
    if len(contents) > MAX_TEXT_PDF_BYTES:
        raise HTTPException(413, "简历文件不能超过 10 MB")
    if not filename.lower().endswith(".pdf") or not contents.startswith(b"%PDF"):
        raise HTTPException(415, "请上传 PDF 文件")

    from pdfplumber import open as open_pdf

    try:
        with open_pdf(io.BytesIO(contents)) as pdf:
            page_count = len(pdf.pages)
            if page_count == 0:
                raise HTTPException(422, "PDF 内容为空，请手动填写档案")
            if page_count > MAX_TEXT_PDF_PAGES:
                raise HTTPException(413, f"PDF 不能超过 {MAX_TEXT_PDF_PAGES} 页")
            text = "\n\n".join((page.extract_text() or "").strip() for page in pdf.pages).strip()
            used_ocr = _meaningful_char_count(text) < OCR_TEXT_THRESHOLD
            images: list[bytes] = []
            if used_ocr:
                import pymupdf as fitz

                if len(contents) > MAX_OCR_PDF_BYTES:
                    raise HTTPException(413, "扫描版 PDF 不能超过 5 MB")
                if page_count > MAX_OCR_PDF_PAGES:
                    raise HTTPException(413, f"扫描版 PDF 最多支持 {MAX_OCR_PDF_PAGES} 页")
                document = fitz.open(stream=contents, filetype="pdf")
                try:
                    for page in document:
                        pixmap = page.get_pixmap(matrix=fitz.Matrix(1.5, 1.5), alpha=False)
                        images.append(pixmap.tobytes("png"))
                finally:
                    document.close()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(422, "PDF 无法读取，请手动填写档案") from None

    try:
        raw = await (active_image_extractor(images) if used_ocr else active_text_extractor(text))
        profile_payload, project_payloads, ocr_text = _parse_extracted_bundle(raw)
    except LLMUnavailable as exc:
        raise HTTPException(503, str(exc)) from None

    final_text = text if not used_ocr else (ocr_text or text)
    source, revision, candidates = await _persist_extracted_candidates(
        db,
        user,
        source_type="RESUME_PDF",
        profile_payload=profile_payload,
        project_payloads=project_payloads,
    )
    return ResumePreview(
        intake_id=source,
        revision=revision,
        extracted_text=final_text,
        candidates=candidates,
        used_ocr=used_ocr,
        note=_build_extraction_note(candidates, used_ocr=used_ocr),
    )


def _hydrate_project_row(row: dict[str, Any]) -> dict[str, Any]:
    item = dict(row)
    item["cover_url"] = media_repo.media_url(item.get("cover_media_id"))
    return item


async def _rebuild_and_save_formal_state(db, user, merged_fields: dict[str, Any]) -> None:
    all_projects = await repo.list_projects(db, user)
    projects_snapshot = [
        {
            **p,
            "id": str(p["id"]),
            "cover_media_id": str(p["cover_media_id"]) if p.get("cover_media_id") else None,
            "created_at": p["created_at"].isoformat() if p.get("created_at") else None,
        }
        for p in all_projects
    ]
    confirmed_repos = await repos.confirmed(db, user)
    repos_snapshot = [
        {
            "repo_id": str(r["id"]),
            "project_id": str(r["project_id"]),
            "source_type": r["source_type"],
            "repo_url": r["repo_url"],
            "summary": scanner.build_scan_summary(
                r["ast_skeleton"] or [],
                None,
                r["code_red_flags"] or [],
            ),
        }
        for r in confirmed_repos
    ]
    confirmed_spots = await spot_repo.confirmed(db, user, active_only=False)
    spots_snapshot = [
        {
            "id": str(s["id"]),
            "skill_tag": s["skill_tag"],
            "category": s["category"],
            "status": s["status"],
            "severity": s["severity"],
            "expected_standard": s["expected_standard"],
            "action_item": s["action_item"],
        }
        for s in confirmed_spots
    ]
    confirmed_memories = await memory_repo.confirmed(db, user)
    memories_snapshot = [
        {
            "id": str(m.id),
            "memory_type": m.memory_type,
            "content": m.content,
            "skill_tags": m.skill_tags,
            "temporal_mode": m.temporal_mode,
        }
        for m in confirmed_memories[:30]
    ]
    await repo.save_formal_state(
        db, user, merged_fields, projects_snapshot, repos_snapshot, spots_snapshot, memories_snapshot
    )


async def project_candidate(db, user, project: ProjectFields | ProjectCreate):
    profile = await get_profile(db, user, lock=True)
    if project.cover_media_id is not None:
        await media_repo.assert_owned_media_ids(db, user, [project.cover_media_id])
    source = uuid4()
    auto_confirm = bool(getattr(project, "auto_confirm", False))
    payload = project.model_dump(mode="json", exclude={"auto_confirm"})
    candidate_id = await repo.insert_project_candidate(
        db,
        user,
        source,
        profile.revision,
        payload,
    )
    row = (await repo.pending(db, user, [candidate_id]))[0]
    candidate = Candidate.model_validate(dict(row))
    if auto_confirm:
        await decide(
            db,
            user,
            Batch(
                revision=profile.revision,
                decisions=[Decision(id=candidate_id, kind="PROJECT", action="CONFIRM")],
            ),
        )
        candidate = candidate.model_copy(update={"confirmation_status": "CONFIRMED"})
    return source, candidate


async def update_project(db, user, project_id: UUID, data: ProjectPatch) -> Project:
    profile = await get_profile(db, user, lock=True)
    existing = await repo.get_project(db, user, project_id, lock=True)
    if not existing:
        raise HTTPException(404, "项目不存在")

    if "cover_media_id" in data.model_fields_set and data.cover_media_id is not None:
        await media_repo.assert_owned_media_ids(db, user, [data.cover_media_id])

    updates = data.model_dump(mode="json", exclude_unset=True)
    old_cover_id = existing.get("cover_media_id")
    updated_row = await repo.update_project(db, user, project_id, updates)
    if not updated_row:
        raise HTTPException(404, "项目不存在")

    audit_id = await repo.insert_candidate(
        db,
        user,
        kind="PROJECT",
        source_type="MANUAL_PROJECT",
        source_id=uuid4(),
        item_key=f"project_edit:{project_id}",
        revision=profile.revision,
        payload=updates,
        target_id=project_id,
    )
    await repo.resolve(db, user, audit_id, "CONFIRMED", updates, target_id=project_id)

    merged_fields = profile.model_dump(mode="json", include=set(Fields.model_fields))
    await _rebuild_and_save_formal_state(db, user, merged_fields)

    if "cover_media_id" in data.model_fields_set and old_cover_id and old_cover_id != data.cover_media_id:
        await media_repo.cleanup_orphaned_media(db, user, [old_cover_id])

    return Project.model_validate(_hydrate_project_row(updated_row))


async def initialize(db, user):
    await repo.initialize(db, user)


async def get_profile(db, user, lock=False) -> Profile:
    row = await repo.profile(db, user, lock)
    if not row:
        raise HTTPException(401, "请重新登录")
    projects = [_hydrate_project_row(p) for p in await repo.list_projects(db, user)]
    data = dict(row)
    data["avatar_url"] = media_repo.media_url(data.get("avatar_media_id"))
    data["cover_url"] = media_repo.media_url(data.get("cover_media_id"))
    data["projects"] = projects
    return Profile.model_validate(data)


async def intake(db, user, data: Patch | IntakePatch) -> Intake:
    profile = await get_profile(db, user, lock=True)
    media_to_check = [
        mid
        for mid in (
            data.avatar_media_id if "avatar_media_id" in data.model_fields_set else None,
            data.cover_media_id if "cover_media_id" in data.model_fields_set else None,
        )
        if mid is not None
    ]
    if media_to_check:
        await media_repo.assert_owned_media_ids(db, user, media_to_check)
    source = uuid4()
    auto_confirm = bool(getattr(data, "auto_confirm", False))
    payload = data.model_dump(mode="json", exclude_unset=True, exclude={"auto_confirm"})
    candidate_id = await repo.insert(db, user, source, profile.revision, payload)
    if auto_confirm:
        updated = await decide(
            db,
            user,
            Batch(
                revision=profile.revision,
                decisions=[Decision(id=candidate_id, kind="PROFILE", action="CONFIRM")],
            ),
        )
        return Intake(
            intake_id=source,
            revision=updated.revision,
            candidates=[],
            note="个人资料已保存生效。",
        )
    rows = await repo.pending(db, user, [candidate_id])
    return Intake(
        intake_id=source,
        revision=profile.revision,
        candidates=[Candidate.model_validate(dict(r)) for r in rows],
        note="手填资料已加入待核对列表。",
    )


async def candidates(db, user) -> Queue:
    profile = await get_profile(db, user, lock=False)
    rows = [
        *await repo.pending(db, user),
        *await repos.pending(db, user),
        *await spot_repo.pending(db, user),
        *await memory_repo.pending(db, user),
    ]
    return Queue(
        revision=profile.revision,
        candidates=[Candidate.model_validate(dict(r)) for r in rows],
    )


async def propose(db, user, evidence: Evidence, kind: str, payload: dict[str, Any]) -> dict[str, Any]:
    if kind == "BLIND_SPOT":
        validated = BlindSpotFields.model_validate(payload).model_dump(mode="json")
        return await spot_repo.propose(db, user, evidence, validated)
    if kind == "MEMORY":
        return await memory_repo.propose(db, user, evidence, payload)
    if kind == "SPOT_UPDATE":
        profile = await get_profile(db, user, lock=False)
        target_id = payload.get("spot_id")
        return await repo.propose_candidate(
            db,
            user,
            kind="SPOT_UPDATE",
            source_type=evidence.source_type,
            source_id=evidence.source_id,
            item_key=evidence.item_key,
            revision=profile.revision,
            payload=payload,
            target_id=target_id,
        )
    raise HTTPException(422, f"不支持的提议类型: {kind}")


async def propose_spot_verify(db, user, spot_id, data: SpotVerifyRequest) -> Candidate:
    profile = await get_profile(db, user, lock=True)
    spot = await spot_repo.get_confirmed(db, user, spot_id, lock=True)
    if spot["status"] == "MASTERED":
        raise HTTPException(409, "该盲区已掌握，无需再次申请复测")
    if spot["status"] == "RETRACTED":
        raise HTTPException(409, "该盲区已撤回，无法申请复测")
    if spot["status"] == "VERIFYING":
        raise HTTPException(409, "该盲区已处于复测中，可直接开启盲区专项复测")

    source = uuid4()
    payload: dict[str, Any] = {
        "spot_id": str(spot_id),
        "skill_tag": spot["skill_tag"],
        "from_status": spot["status"],
        "target_status": "VERIFYING",
        "note": data.note or "完成针对性复盘，申请进入盲区专项复测",
    }
    candidate_id = await repo.insert_candidate(
        db,
        user,
        kind="SPOT_UPDATE",
        source_type="SPOT_VERIFY",
        source_id=source,
        item_key=f"verify:{spot_id}",
        revision=profile.revision,
        payload=payload,
        target_id=spot_id,
    )
    row = (await repo.pending(db, user, [candidate_id]))[0]
    return Candidate.model_validate(dict(row))


async def create_log(db, user, data: LogCreate) -> PrepLog:
    if data.related_jd_id is not None:
        from ..resume import jd_service

        await jd_service.get_jd(db, user, data.related_jd_id)
    image_ids = await media_repo.assert_owned_media_ids(db, user, data.image_media_ids)
    return await memory_repo.create_log(db, user, data, image_ids=image_ids)


async def list_logs(db, user) -> list[PrepLog]:
    return await memory_repo.list_logs(db, user)


async def get_log(db, user, log_id) -> PrepLog:
    return await memory_repo.get_log(db, user, log_id)


async def update_log(db, user, log_id, data: LogUpdate) -> PrepLog:
    if "related_jd_id" in data.model_fields_set and data.related_jd_id is not None:
        from ..resume import jd_service

        await jd_service.get_jd(db, user, data.related_jd_id)
    image_ids = None
    if "image_media_ids" in data.model_fields_set:
        image_ids = await media_repo.assert_owned_media_ids(db, user, data.image_media_ids or [])
    updated, removed_ids = await memory_repo.update_log(db, user, log_id, data, image_ids=image_ids)
    if removed_ids:
        await media_repo.cleanup_orphaned_media(db, user, removed_ids)
    return updated


async def delete_log(db, user, log_id) -> None:
    deleted_image_ids = await memory_repo.delete_log(db, user, log_id)
    if deleted_image_ids:
        await media_repo.cleanup_orphaned_media(db, user, deleted_image_ids)


async def list_memories(db, user, query: str | None = None, limit: int = 20) -> list[Memory]:
    if query and query.strip():
        return await memory_repo.recall(db, user, query, limit=limit)
    return await memory_repo.confirmed(db, user, limit=limit)


async def recall(db, user, query: str, limit: int = 10, *, embedder=None) -> list[Memory]:
    return await memory_repo.recall(db, user, query, limit=limit, embedder=embedder)


async def propose_memory_change(db, user, memory_id, data: MemoryChangeRequest) -> Candidate:
    profile = await get_profile(db, user, lock=True)
    target = await memory_repo.get_active_memory(db, user, memory_id)
    source = uuid4()
    payload: dict[str, Any] = {
        "change_type": data.change_type,
        "target_memory_id": str(memory_id),
        "target_content": target["content"],
        "reason": data.reason,
        "replacement": data.replacement.model_dump(mode="json") if data.replacement else None,
    }
    candidate_id = await repo.insert_candidate(
        db,
        user,
        kind="MEMORY_CHANGE",
        source_type="MEMORY_CHANGE",
        source_id=source,
        item_key=f"{data.change_type.lower()}:{memory_id}",
        revision=profile.revision,
        payload=payload,
    )
    row = (await repo.pending(db, user, [candidate_id]))[0]
    candidate = Candidate.model_validate(dict(row))
    if data.auto_confirm:
        await decide(
            db,
            user,
            Batch(
                revision=profile.revision,
                decisions=[Decision(id=candidate_id, kind="MEMORY_CHANGE", action="CONFIRM")],
            ),
        )
        candidate = candidate.model_copy(update={"confirmation_status": "CONFIRMED"})
    return candidate


async def get_activity(
    db, user, *, tz_name: str = "Asia/Shanghai", days: int = 84
) -> ActivitySummary:
    if not 7 <= days <= 366:
        raise HTTPException(422, "日期范围须在 7 至 366 天之间")

    from ..interview import service as interview_service

    logs = await memory_repo.list_logs(db, user, limit=500)
    mems = await memory_repo.confirmed(db, user, limit=500)
    sessions = await interview_service.list_session_summaries(db, user)

    all_ts = [
        *(log.happened_at for log in logs),
        *(sess.started_at for sess in sessions),
        *(mem.valid_from for mem in mems),
    ]
    today_local, local_dates = await memory_repo.resolve_local_dates(db, tz_name, all_ts)
    log_dates = local_dates[: len(logs)]
    sess_dates = local_dates[len(logs) : len(logs) + len(sessions)]
    mem_dates = local_dates[len(logs) + len(sessions) :]

    start_day = today_local - timedelta(days=days - 1)
    buckets: dict[date, dict[str, Any]] = {}
    for offset in range(days):
        d = start_day + timedelta(days=offset)
        buckets[d] = {"log_count": 0, "interview_count": 0, "memory_count": 0, "highlights": []}

    total_logs = 0
    for log, day in zip(logs, log_dates):
        if day in buckets:
            buckets[day]["log_count"] += 1
            total_logs += 1
            if len(buckets[day]["highlights"]) < 4:
                buckets[day]["highlights"].append(f"成长记录：{log.raw_content[:36]}")

    total_interviews = 0
    for sess, day in zip(sessions, sess_dates):
        if day in buckets:
            buckets[day]["interview_count"] += 1
            total_interviews += 1
            if len(buckets[day]["highlights"]) < 4:
                mode_label = {
                    "JD_TARGETED": "岗位面",
                    "REGRESSION_DRILL": "盲区复测",
                }.get(sess.session_mode, "摸底面")
                score_text = f"（{sess.overall_score}分）" if sess.overall_score is not None else ""
                buckets[day]["highlights"].append(f"模拟面试 · {mode_label}{score_text}")

    total_memories = 0
    for mem, day in zip(mems, mem_dates):
        if day in buckets:
            buckets[day]["memory_count"] += 1
            total_memories += 1
            if len(buckets[day]["highlights"]) < 4:
                buckets[day]["highlights"].append(f"长期记忆：{mem.content[:36]}")

    daily: list[ActivityDay] = []
    for offset in range(days):
        d = start_day + timedelta(days=offset)
        b = buckets[d]
        total = b["log_count"] + b["interview_count"] + b["memory_count"]
        daily.append(
            ActivityDay(
                date=d.isoformat(),
                log_count=b["log_count"],
                interview_count=b["interview_count"],
                memory_count=b["memory_count"],
                total=total,
                highlights=b["highlights"],
            )
        )

    active_days = sum(1 for item in daily if item.total > 0)
    streak = 0
    cursor = today_local
    while cursor in buckets:
        b = buckets[cursor]
        if (b["log_count"] + b["interview_count"] + b["memory_count"]) > 0:
            streak += 1
            cursor -= timedelta(days=1)
        elif cursor == today_local:
            cursor -= timedelta(days=1)
        else:
            break

    return ActivitySummary(
        timezone=tz_name,
        days=days,
        streak_days=streak,
        active_days=active_days,
        total_logs=total_logs,
        total_interviews=total_interviews,
        total_memories=total_memories,
        daily=daily,
    )


async def get_growth_portrait(db, user) -> GrowthPortrait:
    from ..interview import service as interview_service

    context = await get_context(db, user)
    sessions = await interview_service.list_session_summaries(db, user)
    all_spots = await spot_repo.confirmed(db, user, active_only=False)
    evolutions_raw = await memory_repo.list_evolutions(db, user, limit=8)

    project_skills = list(
        dict.fromkeys(
            tech for proj in context.profile.projects for tech in proj.tech_stack if tech
        )
    )[:14]
    code_skills = list(
        dict.fromkeys(tag for fact in context.code for tag in fact.skill_tags if tag)
    )[:10]
    tag_counts: dict[str, int] = {}
    for mem in context.memories:
        for tag in mem.skill_tags:
            tag_counts[tag] = tag_counts.get(tag, 0) + 1
    memory_themes = [
        tag for tag, _ in sorted(tag_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:8]
    ]

    completed_sessions = [s for s in sessions if s.ended_at is not None]
    scores = [s.overall_score for s in completed_sessions if s.overall_score is not None]
    passed_skills = list(
        dict.fromkeys(topic for s in completed_sessions for topic in s.passed_topics)
    )[:10]
    mastered_count = sum(1 for s in all_spots if s["status"] == "MASTERED")
    unresolved_count = sum(1 for s in all_spots if s["status"] in {"UNRESOLVED", "VERIFYING"})
    has_samples = bool(scores or passed_skills or all_spots)

    return GrowthPortrait(
        self_reported=SelfReportedPortrait(
            directions=list(context.profile.target_directions),
            project_skills=project_skills,
            verified_code_skills=code_skills,
            memory_themes=memory_themes,
            project_count=len(context.profile.projects),
        ),
        verified=VerifiedPortrait(
            has_samples=has_samples,
            status_label="基于已确认面试复盘" if has_samples else "暂无实测",
            interview_count=len(completed_sessions),
            average_score=round(sum(scores) / len(scores)) if scores else None,
            passed_skills=passed_skills,
            mastered_spots_count=mastered_count,
            unresolved_spots_count=unresolved_count,
        ),
        evolutions=[MemoryEvolution.model_validate(row) for row in evolutions_raw],
    )


def _row_to_spot(row: dict[str, Any]) -> Spot:
    return Spot(
        id=row["id"],
        skill_tag=row["skill_tag"],
        category=row["category"],
        severity=row["severity"],
        status=row["status"],
        hit_count=row["hit_count"],
        failure_quote=row["failure_quote"],
        expected_standard=row["expected_standard"],
        action_item=row["action_item"],
        resolved_at=row.get("resolved_at"),
        resolution_note=row.get("resolution_note"),
        evidence=Evidence(
            source_type=row["source_type"],
            source_id=row["source_id"],
            item_key=row["item_key"],
        ),
    )


async def list_spots(db, user) -> list[Spot]:
    rows = await spot_repo.confirmed(db, user, active_only=False)
    return [_row_to_spot(row) for row in rows]


async def decide(db, user, batch: Batch) -> Profile:
    profile = await get_profile(db, user, lock=True)
    has_confirm = any(d.action == "CONFIRM" for d in batch.decisions)
    if (has_confirm or any(d.kind == "REPO_SCAN" for d in batch.decisions)) and profile.revision != batch.revision:
        raise HTTPException(409, "档案已更新，请重新核对")

    decisions = {d.id: d for d in batch.decisions}
    if len(decisions) != len(batch.decisions):
        raise HTTPException(422, "候选重复")

    scans = [d.id for d in batch.decisions if d.kind == "REPO_SCAN"]
    spot_ids = [d.id for d in batch.decisions if d.kind == "BLIND_SPOT"]
    memory_ids = [d.id for d in batch.decisions if d.kind == "MEMORY"]
    change_ids = [
        key for key in decisions if key not in scans and key not in spot_ids and key not in memory_ids
    ]
    rows = [
        *(await repo.pending(db, user, change_ids) if change_ids else []),
        *(await repos.pending(db, user, scans) if scans else []),
        *(await spot_repo.pending(db, user, spot_ids) if spot_ids else []),
        *(await memory_repo.pending(db, user, memory_ids) if memory_ids else []),
    ]
    if len(rows) != len(decisions):
        raise HTTPException(404, "待核对记录不存在")

    profile_changes: dict[str, Any] = {}
    confirmed_any = False

    for row in rows:
        row_id = row["id"]
        row_kind = row["kind"]
        decision = decisions[row_id]
        if decision.kind != row_kind:
            raise HTTPException(422, "候选类型不匹配")

        payload = dict(row["payload"])
        if row_kind == "REPO_SCAN":
            if decision.edited_payload is not None:
                raise HTTPException(422, "扫描结果不可编辑")
            confirmed = decision.action == "CONFIRM"
            await repos.decide(db, user, row_id, "CONFIRMED" if confirmed else "REJECTED")
            confirmed_any |= confirmed
            continue
        if row_kind == "BLIND_SPOT":
            if decision.action == "REJECT":
                await spot_repo.decide(db, user, row_id, "REJECTED")
                continue
            merged_spot = payload | (decision.edited_payload or {})
            try:
                validated_spot = BlindSpotFields.model_validate(merged_spot).model_dump(mode="json")
            except ValidationError:
                raise HTTPException(422, "盲区字段格式无效，请检查严重度与文案长度") from None
            await spot_repo.decide(db, user, row_id, "CONFIRMED", validated_spot)
            confirmed_any = True
            continue
        if row_kind == "MEMORY":
            if decision.action == "REJECT":
                await memory_repo.decide(db, user, row_id, "REJECTED")
                continue
            merged_mem = payload | (decision.edited_payload or {})
            try:
                validated_mem = MemoryFields.model_validate(merged_mem).model_dump(mode="json")
            except ValidationError:
                raise HTTPException(422, "长期记忆字段格式无效，请检查内容和标签") from None
            await memory_repo.decide(db, user, row_id, "CONFIRMED", validated_mem)
            confirmed_any = True
            continue
        if decision.action == "REJECT":
            await repo.resolve(db, user, row_id, "REJECTED", payload)
            continue

        if row_kind == "SPOT_UPDATE":
            if decision.edited_payload is not None:
                raise HTTPException(422, "盲区状态变更候选不可直接编辑")
            target_spot_id = await spot_repo.apply_status_update(db, user, payload)
            await repo.resolve(db, user, row_id, "CONFIRMED", payload, target_id=target_spot_id)
            confirmed_any = True
            continue

        if row["base_revision"] != profile.revision:
            raise HTTPException(409, "候选已过期，请重新提交资料")

        if decision.edited_payload:
            payload = payload | decision.edited_payload

        if row_kind == "MEMORY_CHANGE":
            if decision.edited_payload is not None:
                raise HTTPException(422, "记忆变更候选不可直接编辑")
            await memory_repo.apply_memory_change(db, user, row_id, payload)
            await repo.resolve(db, user, row_id, "CONFIRMED", payload)
            confirmed_any = True
            continue

        if row_kind == "PROJECT":
            try:
                validated_proj = ProjectFields.model_validate(payload).model_dump(mode="json")
            except ValidationError:
                raise HTTPException(422, "项目字段格式无效，请检查项目名称和字段长度") from None
            if validated_proj.get("cover_media_id") is not None:
                await media_repo.assert_owned_media_ids(
                    db, user, [UUID(str(validated_proj["cover_media_id"]))]
                )
            project_id = await repo.create_project(db, user, validated_proj, row_id)
            await repo.resolve(db, user, row_id, "CONFIRMED", validated_proj, target_id=project_id)
            confirmed_any = True
            continue

        try:
            validated_patch = Patch.model_validate(payload).model_dump(
                mode="json", exclude_unset=True
            )
        except ValidationError:
            raise HTTPException(422, "档案字段格式无效，请检查网址和字段长度") from None

        if profile_changes.keys() & validated_patch.keys():
            raise HTTPException(409, "同一字段有多个候选，请分开处理")

        patch_media_ids = [
            UUID(str(validated_patch[key]))
            for key in ("avatar_media_id", "cover_media_id")
            if validated_patch.get(key) is not None
        ]
        if patch_media_ids:
            await media_repo.assert_owned_media_ids(db, user, patch_media_ids)

        profile_changes.update(validated_patch)
        await repo.resolve(db, user, row_id, "CONFIRMED", validated_patch)
        confirmed_any = True

    if confirmed_any:
        old_media_candidates: list[UUID | None] = []
        if "avatar_media_id" in profile_changes and profile.avatar_media_id:
            new_avatar = (
                UUID(str(profile_changes["avatar_media_id"]))
                if profile_changes["avatar_media_id"] is not None
                else None
            )
            if new_avatar != profile.avatar_media_id:
                old_media_candidates.append(profile.avatar_media_id)
        if "cover_media_id" in profile_changes and profile.cover_media_id:
            new_cover = (
                UUID(str(profile_changes["cover_media_id"]))
                if profile_changes["cover_media_id"] is not None
                else None
            )
            if new_cover != profile.cover_media_id:
                old_media_candidates.append(profile.cover_media_id)

        merged_fields = profile.model_dump(mode="json", include=set(Fields.model_fields)) | profile_changes
        await _rebuild_and_save_formal_state(db, user, merged_fields)
        if old_media_candidates:
            await media_repo.cleanup_orphaned_media(db, user, old_media_candidates)

    return await get_profile(db, user)


def _matches_skill_filter(fact: dict[str, Any], wanted_tags: set[str]) -> bool:
    if not wanted_tags:
        return True
    fact_tags = {str(t).lower() for t in (fact.get("tags") or ["python"])}
    fact_tags.update(str(s).lower() for s in (fact.get("stack") or []))
    fact_tags.add("python")
    if wanted_tags & fact_tags:
        return True
    tokens = set(re.split(r"[/._-]+", str(fact.get("path", "")).lower()))
    tokens.update(str(sym).lower() for sym in (fact.get("symbols") or []))
    for wanted in wanted_tags:
        if wanted in tokens or any(
            len(wanted) >= 3 and wanted in tok for tok in (fact_tags | tokens)
        ):
            return True
    return False


async def get_context(db, user, project_ids=None, skill_tags=None) -> Context:
    profile = await get_profile(db, user)
    wanted = {str(tag).strip().lower() for tag in (skill_tags or []) if str(tag).strip()}
    code: list[CodeFact] = []
    for row in await repos.confirmed(db, user, project_ids):
        cleaned_facts = repos._clean_skeleton_for_view(row["ast_skeleton"] or [])
        for fact in cleaned_facts:
            if not _matches_skill_filter(fact, wanted):
                continue
            symbols_text = ", ".join(fact["symbols"])
            role_label = fact.get("role")
            prefix = f"{fact['path']} [{role_label}]" if role_label else fact["path"]
            tags = list(dict.fromkeys(["python", *(str(t).lower() for t in (fact.get("tags") or []))]))
            code.append(
                CodeFact(
                    project_id=row["project_id"],
                    evidence=Evidence(
                        source_type="REPO_SCAN",
                        source_id=row["id"],
                        item_key=fact["path"],
                    ),
                    content=f"{prefix}: {symbols_text}",
                    skill_tags=tags,
                )
            )
    spot_rows = await spot_repo.confirmed(db, user, active_only=True, skill_tags=skill_tags)
    active_spots = [_row_to_spot(row) for row in spot_rows]
    active_memories = await memory_repo.confirmed(db, user, skill_tags=skill_tags)
    return Context(profile=profile, spots=active_spots, code=code, memories=active_memories)


async def bind_repo(db, user, project_id, source, contents=None):
    await get_profile(db, user, lock=True)
    await repos.check_capacity(db, user)
    kind = "ZIP_UPLOAD" if contents is not None else "GITHUB_URL"
    repo_id = await repos.create(db, user, project_id, kind, source)
    if repo_id is None:
        raise HTTPException(404, "项目不存在")
    if contents is not None:
        await run_in_threadpool(scanner.upload_path(repo_id).write_bytes, contents)
    return repo_id
