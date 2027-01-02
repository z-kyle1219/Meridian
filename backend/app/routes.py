import asyncio
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from fastapi.responses import StreamingResponse
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from .core import auth, redis_bus, storage
from .modules.resume import jd_schemas as jd_dto, jd_service
from .modules.persona import companion as companion_service, media as media_service, repos, scanner, service
from .modules.resume import schemas as resume_dto, service as resume_service
from .modules.interview import schemas as interview_dto, service as interview_service
from .modules.persona.schemas import (
    ActivitySummary,
    Batch,
    ChatEnvelope,
    ChatIntake,
    ChatResult,
    CompanionCardDecision,
    CompanionChatRequest,
    CompanionChatTurn,
    CompanionMessage,
    GrowthPortrait,
    Intake,
    IntakePatch,
    LogCreate,
    LogUpdate,
    MediaAsset,
    Memory,
    MemoryChangeRequest,
    PrepLog,
    Profile,
    Project,
    ProjectCreate,
    ProjectPatch,
    Queue,
    RawTextIntake,
    RepoAccepted,
    RepoStatus,
    ResumePreview,
    Spot,
    SpotVerifyRequest,
    WorkspaceProfile,
)

router = APIRouter()


class ResumeRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def route(request: Request):
            try:
                return await handler(request)
            except RequestValidationError as exc:
                raise HTTPException(422, "请检查简历条目和所选项目，条目内容不能为空") from exc

        return route


class JDRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def route(request: Request):
            try:
                return await handler(request)
            except RequestValidationError as exc:
                raise HTTPException(422, "请填写岗位名称、完整职位描述及有效的投递状态") from exc

        return route


resume_router = APIRouter(route_class=ResumeRoute)
jd_router = APIRouter(route_class=JDRoute)
DB = Annotated[AsyncSession, Depends(auth.session_dependency)]
User = Annotated[auth.Actor, Depends(auth.actor)]


@resume_router.post("/resumes", status_code=201)
async def generate_resume(request: Request, user: User, data: resume_dto.Generate) -> resume_dto.Version:
    return await resume_service.generate(request.app.state.session_factory, user, data)


@resume_router.post("/resumes/{id}/versions", status_code=201)
async def save_resume(id: UUID, request: Request, user: User, data: resume_dto.Save) -> resume_dto.Version:
    return await resume_service.save(request.app.state.session_factory, user, id, data)


@resume_router.get("/resumes")
async def list_resumes(db: DB, user: User) -> list[resume_dto.Version]:
    return await resume_service.history(db, user)


@resume_router.get("/resumes/{id}")
async def read_resume(id: UUID, db: DB, user: User) -> resume_dto.Version:
    return await resume_service.get_version(db, user, id)


@resume_router.get("/resumes/{id}/pdf")
async def download_resume(id: UUID, request: Request, user: User) -> Response:
    pdf = await resume_service.download(request.app.state.session_factory, user, id)
    return Response(pdf, media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="meridian-{id}.pdf"',
        "Cache-Control": "private, no-store",
    })


router.include_router(resume_router)


@jd_router.post("/jds/preview")
async def preview_jd(request: Request, user: User) -> jd_dto.Preview:
    content_type = request.headers.get("content-type", "")
    if content_type.startswith("multipart/form-data"):
        async with request.form(max_files=1, max_fields=4) as form:
            upload = form.get("file")
            try:
                data = jd_dto.PreviewRequest(source_type="SCREENSHOT", company_name=form.get("company_name"),
                                             job_title=form.get("job_title"))
            except ValidationError as exc:
                raise HTTPException(422, "请检查岗位和公司名称") from exc
            if not hasattr(upload, "read"):
                raise HTTPException(422, "请选择职位描述截图")
            if upload.content_type not in {"image/png", "image/jpeg", "image/webp"}:
                raise HTTPException(415, "只支持 PNG、JPG 或 WEBP 截图")
            image = await upload.read(10 * 1024 * 1024 + 1)
        if len(image) > 10 * 1024 * 1024:
            raise HTTPException(413, "截图不能超过 10 MB")
        return await jd_service.preview_image(request.app.state.session_factory, user, data, image)
    try:
        data = jd_dto.PreviewRequest.model_validate(await request.json())
    except Exception as exc:
        raise HTTPException(422, "JD 预览请求格式无效") from exc
    return await jd_service.preview_text(request.app.state.session_factory, user, data)


@jd_router.post("/jds", status_code=201)
async def save_jd(request: Request, user: User, data: jd_dto.SavePreview) -> jd_dto.JD:
    return await jd_service.save(request.app.state.session_factory, user, data)


@jd_router.get("/jds")
async def list_jds(db: DB, user: User) -> list[jd_dto.JD]:
    return await jd_service.list_all(db, user)


@jd_router.get("/jds/{id}")
async def read_jd(id: UUID, db: DB, user: User) -> jd_dto.JD:
    return await jd_service.get_jd(db, user, id)


@jd_router.patch("/jds/{id}")
async def patch_jd(id: UUID, db: DB, user: User, data: jd_dto.Status) -> jd_dto.JD:
    await jd_service.update_status(db, user, id, data)
    return await jd_service.get_jd(db, user, id)


router.include_router(jd_router)


class InterviewRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def route(request: Request):
            try:
                return await handler(request)
            except RequestValidationError as exc:
                raise HTTPException(422, "请检查面试设置、题号和答案，答案不能为空") from exc

        return route


interview_router = APIRouter(route_class=InterviewRoute)


@interview_router.get("/interviews")
async def list_interviews(db: DB, user: User) -> list[interview_dto.SessionSummary]:
    return await interview_service.list_session_summaries(db, user)


@interview_router.post("/interviews", status_code=201)
async def start_interview(db: DB, user: User, data: interview_dto.Start) -> interview_dto.Session:
    return await interview_service.start(db, user, data)


@interview_router.get("/interviews/{id}")
async def get_interview(id: UUID, db: DB, user: User) -> interview_dto.Session:
    return await interview_service.get(db, user, id)


@interview_router.post("/interviews/{id}/answers", status_code=202)
async def answer_interview(id: UUID, request: Request, user: User,
                          data: interview_dto.Answer) -> interview_dto.Session:
    try:
        key = UUID(request.headers.get("Idempotency-Key", ""))
    except ValueError:
        raise HTTPException(422, "Idempotency-Key 必须是 UUID") from None
    async with request.app.state.session_factory.begin() as db:
        session = await interview_service.answer(db, user, id, data, key)
    await redis_bus.enqueue_interview_turn(
        getattr(request.app.state, "arq_pool", None), user.user_id, id, data.turn_index
    )
    await redis_bus.publish_interview_event(
        getattr(request.app.state, "redis", None), id, "answered", data.turn_index
    )
    return session


@interview_router.post("/interviews/{id}/retry", status_code=202)
async def retry_interview_turn(id: UUID, request: Request, user: User) -> interview_dto.Session:
    async with request.app.state.session_factory.begin() as db:
        session = await interview_service.retry_turn(db, user, id)
    if session.turns:
        turn_index = session.turns[-1].turn_index
        await redis_bus.enqueue_interview_turn(
            getattr(request.app.state, "arq_pool", None), user.user_id, id, turn_index
        )
        await redis_bus.publish_interview_event(
            getattr(request.app.state, "redis", None), id, "answered", turn_index
        )
    return session


@interview_router.post("/interviews/{id}/end")
async def end_interview(id: UUID, request: Request, user: User) -> interview_dto.Session:
    async with request.app.state.session_factory.begin() as db:
        session = await interview_service.end(db, user, id)
    if session.turns:
        await redis_bus.publish_interview_event(
            getattr(request.app.state, "redis", None), id, "closed", session.turns[-1].turn_index
        )
    await redis_bus.enqueue_interview_review(
        getattr(request.app.state, "arq_pool", None), user.user_id, id
    )
    return session


@interview_router.get("/interviews/{id}/events")
async def interview_events(id: UUID, request: Request, user: User):
    factory = request.app.state.session_factory
    async with factory() as db:
        await interview_service.get(db, user, id)

    async def events():
        seen = set()
        pubsub = None
        redis_client = getattr(request.app.state, "redis", None)
        channel = redis_bus.interview_channel(id)
        if redis_client is not None:
            try:
                pubsub = redis_client.pubsub()
                await pubsub.subscribe(channel)
            except Exception:
                if pubsub is not None:
                    await pubsub.aclose()
                pubsub = None
        try:
            for _ in range(30):
                if await request.is_disconnected():
                    return
                async with factory() as db:
                    session = await interview_service.get(db, user, id)
                signals = [("question", turn.turn_index) for turn in session.turns]
                signals += [("answered", turn.turn_index) for turn in session.turns if turn.answered_at]
                signals += [
                    ("eval_failed", turn.turn_index)
                    for turn in session.turns
                    if turn.answered_at
                    and turn.critic_verdict is None
                    and turn.eval_attempts >= interview_service.MAX_EVAL_ATTEMPTS
                ]
                if session.ended_at and session.turns:
                    signals.append(("closed", session.turns[-1].turn_index))
                if session.extraction_status == "DONE" and session.turns:
                    signals.append(("review_ready", session.turns[-1].turn_index))
                for kind, index in signals:
                    if (kind, index) not in seen:
                        seen.add((kind, index))
                        yield (f"id: {id}/{index}/{kind}\nevent: {kind}\n"
                               f'data: {{"session_id":"{id}","turn_index":{index},"type":"{kind}"}}\n\n')
                if session.ended_at:
                    return
                if pubsub is not None:
                    try:
                        msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
                        if msg is None:
                            yield ": heartbeat\n\n"
                    except Exception:
                        await pubsub.aclose()
                        pubsub = None
                        yield ": heartbeat\n\n"
                        await asyncio.sleep(1)
                else:
                    yield ": heartbeat\n\n"
                    await asyncio.sleep(1)
        except Exception:
            req_id = str(uuid4())
            yield f'event: error\ndata: {{"code":"STREAM_ERROR","request_id":"{req_id}"}}\n\n'
        finally:
            if pubsub is not None:
                try:
                    await pubsub.unsubscribe(channel)
                except Exception:
                    pass
                await pubsub.aclose()

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


router.include_router(interview_router)


@router.post("/auth/register", status_code=201)
async def register(db: DB, data: auth.Registration) -> auth.Token:
    user = await auth.register(db, data)
    await service.initialize(db, user)
    return auth.token(user)


@router.post("/auth/login")
async def login(db: DB, data: auth.Credentials) -> auth.Token:
    return auth.token(await auth.login(db, data))


@router.get("/persona")
async def profile(db: DB, user: User) -> WorkspaceProfile:
    current = await service.get_profile(db, user, lock=False)
    return WorkspaceProfile(**current.model_dump(), project_repos=await repos.statuses(db, user))


@router.post("/persona/projects/{id}/repos", status_code=202)
async def bind_repo(id: UUID, request: Request, db: DB, user: User) -> RepoAccepted:
    content_type = (request.headers.get("content-type") or "").lower()
    if "multipart/form-data" in content_type:
        async with request.form(max_files=1, max_fields=5) as form:
            file = form.get("file")
            if not hasattr(file, "read"):
                raise HTTPException(422, "请上传 ZIP 压缩包")
            filename = getattr(file, "filename", "") or ""
            data = await file.read(scanner.MAX_UPLOAD + 1)
            if len(data) > scanner.MAX_UPLOAD:
                raise HTTPException(413, "ZIP 文件超过 20 MB")
            if not filename.lower().endswith(".zip") or not scanner.is_valid_zip_bytes(data):
                raise HTTPException(415, "请上传有效的 ZIP 压缩包（.zip）")
            repo_id = await service.bind_repo(db, user, id, scanner.zip_label(filename), data)
    else:
        try:
            payload = await request.json()
            if not isinstance(payload, dict) or set(payload) != {"github_url"}:
                raise ValueError()
            url = scanner.github_url(payload["github_url"])
        except scanner.ScanError as exc:
            raise HTTPException(422, str(exc)) from None
        except Exception as exc:
            raise HTTPException(422, "请输入公开的 GitHub HTTPS 仓库地址") from exc
        repo_id = await service.bind_repo(db, user, id, url)
    return RepoAccepted(repo_id=repo_id)


@router.get("/persona/repos/{id}")
async def repo_status(id: UUID, db: DB, user: User) -> RepoStatus:
    rows = await repos.statuses(db, user, id)
    if not rows:
        raise HTTPException(404, "扫描记录不存在")
    return RepoStatus.model_validate(rows[0])


@router.post("/persona/intake", status_code=201)
async def unified_intake(request: Request, db: DB, user: User) -> Intake:
    """Unified intake per 03_api_and_dto_contracts: chat text, PDF multipart, or hand-filled fields."""
    content_type = (request.headers.get("content-type") or "").lower()
    if "multipart/form-data" in content_type:
        form = await request.form()
        upload = form.get("file")
        if not hasattr(upload, "read"):
            raise HTTPException(422, "请上传 PDF 文件")
        if getattr(upload, "content_type", None) not in {
            "application/pdf",
            "application/octet-stream",
        }:
            raise HTTPException(415, "请上传 PDF 文件")
        contents = await upload.read(service.MAX_TEXT_PDF_BYTES + 1)
        preview = await service.resume_preview(
            db, user, getattr(upload, "filename", "") or "", contents
        )
        return Intake(
            intake_id=preview.intake_id,
            revision=preview.revision,
            candidates=preview.candidates,
            extracted_text=preview.extracted_text,
            used_ocr=preview.used_ocr,
            note=preview.note,
        )

    try:
        payload = await request.json()
    except Exception:
        raise HTTPException(422, "请求格式无效") from None

    if not isinstance(payload, dict):
        raise HTTPException(422, "请求格式无效")

    try:
        if "chat" in payload:
            envelope = ChatEnvelope.model_validate(payload)
            return await service.chat_intake_to_queue(db, user, envelope.chat)
        if "turn" in payload and "message" in payload:
            chat_data = ChatIntake.model_validate(payload)
            return await service.chat_intake_to_queue(db, user, chat_data)
        if "raw_text" in payload:
            raw_data = RawTextIntake.model_validate(payload)
            return await service.text_intake_to_queue(
                db, user, raw_data.raw_text, source_type=raw_data.source_type
            )
        patch = IntakePatch.model_validate(payload)
    except ValidationError:
        raise HTTPException(422, "请检查资料字段格式、网址和字数限制") from None

    return await service.intake(db, user, patch)


@router.post("/persona/chat-intake")
async def chat_intake(data: ChatIntake, db: DB, user: User) -> ChatResult:
    return await service.chat_intake(data, db=db, user=user)


@router.post("/persona/resume-preview")
async def resume_preview(
    db: DB, user: User, file: UploadFile = File(...)
) -> ResumePreview:
    if file.content_type not in {"application/pdf", "application/octet-stream"}:
        raise HTTPException(415, "请上传 PDF 文件")
    contents = await file.read(service.MAX_TEXT_PDF_BYTES + 1)
    return await service.resume_preview(db, user, file.filename or "", contents)


@router.post("/persona/projects", status_code=201)
async def project_intake(db: DB, user: User, data: ProjectCreate):
    source, candidate = await service.project_candidate(db, user, data)
    return {"intake_id": source, "candidate": candidate}


@router.get("/persona/candidates")
async def candidates(db: DB, user: User) -> Queue:
    return await service.candidates(db, user)


@router.post("/persona/decisions")
async def decide(db: DB, user: User, data: Batch) -> Profile:
    return await service.decide(db, user, data)


@router.get("/persona/spots")
async def persona_spots(db: DB, user: User) -> list[Spot]:
    return await service.list_spots(db, user)


@router.post("/persona/spots/{id}/verify", status_code=201)
async def verify_persona_spot(
    id: UUID,
    db: DB,
    user: User,
    data: SpotVerifyRequest | None = None,
) -> service.Candidate:
    return await service.propose_spot_verify(db, user, id, data or SpotVerifyRequest())


class PersonaLogRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def route(request: Request):
            try:
                return await handler(request)
            except RequestValidationError as exc:
                raise HTTPException(422, "请检查成长记录内容、分类、心情、发生时间或关联岗位") from exc

        return route


log_router = APIRouter(route_class=PersonaLogRoute)


@log_router.post("/persona/logs", status_code=201)
async def create_prep_log(db: DB, user: User, data: LogCreate) -> PrepLog:
    return await service.create_log(db, user, data)


@log_router.get("/persona/logs")
async def list_prep_logs(db: DB, user: User) -> list[PrepLog]:
    return await service.list_logs(db, user)


@log_router.get("/persona/logs/{id}")
async def get_prep_log(id: UUID, db: DB, user: User) -> PrepLog:
    return await service.get_log(db, user, id)


@log_router.patch("/persona/logs/{id}")
async def update_prep_log(id: UUID, db: DB, user: User, data: LogUpdate) -> PrepLog:
    return await service.update_log(db, user, id, data)


@log_router.delete("/persona/logs/{id}", status_code=204)
async def delete_prep_log(id: UUID, db: DB, user: User) -> Response:
    await service.delete_log(db, user, id)
    return Response(status_code=204)


@log_router.get("/persona/memories")
async def list_prep_memories(
    db: DB, user: User, q: str | None = None, limit: int = 20
) -> list[Memory]:
    return await service.list_memories(db, user, query=q, limit=limit)


@log_router.post("/persona/memories/{id}/changes", status_code=201)
async def propose_memory_change(
    id: UUID, db: DB, user: User, data: MemoryChangeRequest
) -> service.Candidate:
    return await service.propose_memory_change(db, user, id, data)


@log_router.get("/persona/activity")
async def get_persona_activity(
    db: DB, user: User, tz: str = "Asia/Shanghai", days: int = 84
) -> ActivitySummary:
    return await service.get_activity(db, user, tz_name=tz, days=days)


@log_router.get("/persona/portrait")
async def get_persona_portrait(db: DB, user: User) -> GrowthPortrait:
    return await service.get_growth_portrait(db, user)


router.include_router(log_router)


class MediaRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def route(request: Request):
            try:
                return await handler(request)
            except RequestValidationError as exc:
                raise HTTPException(422, "请检查图片上传参数、用途类型或资源编号") from exc

        return route


class PersonaProjectRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def route(request: Request):
            try:
                return await handler(request)
            except RequestValidationError as exc:
                raise HTTPException(422, "请检查项目名称、描述、封面图片或字段长度") from exc

        return route


class CompanionRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def route(request: Request):
            try:
                return await handler(request)
            except RequestValidationError as exc:
                raise HTTPException(422, "请检查对话内容、图片数量或动作卡参数") from exc

        return route


media_router = APIRouter(route_class=MediaRoute)
project_router = APIRouter(route_class=PersonaProjectRoute)
companion_router = APIRouter(route_class=CompanionRoute)


@media_router.post("/media/images", status_code=201)
async def upload_media_image(request: Request, db: DB, user: User) -> MediaAsset:
    content_type = (request.headers.get("content-type") or "").lower()
    if not content_type.startswith("multipart/form-data"):
        raise HTTPException(422, "请使用 multipart/form-data 上传图片文件")
    async with request.form(max_files=1, max_fields=4) as form:
        upload = form.get("file")
        if not hasattr(upload, "read"):
            raise HTTPException(422, "请选择要上传的图片文件")
        raw_purpose = form.get("purpose")
        purpose = str(raw_purpose) if raw_purpose is not None else "LOG_ATTACHMENT"
        data = await upload.read(storage.MAX_IMAGE_BYTES + 1)
    return await media_service.upload_image(db, user, data, purpose=purpose)


@media_router.get("/media/{id}")
async def read_media_image(id: UUID, db: DB, user: User) -> Response:
    raw, mime_type = await media_service.read_image(db, user, id)
    return Response(
        raw,
        media_type=mime_type,
        headers={
            "Cache-Control": "private, max-age=3600",
            "X-Content-Type-Options": "nosniff",
        },
    )


@media_router.delete("/media/{id}", status_code=204)
async def delete_media_image(id: UUID, db: DB, user: User) -> Response:
    await media_service.delete_image(db, user, id)
    return Response(status_code=204)


@project_router.patch("/persona/projects/{id}")
async def patch_persona_project(id: UUID, db: DB, user: User, data: ProjectPatch) -> Project:
    return await service.update_project(db, user, id, data)


@companion_router.get("/persona/companion/messages")
async def list_companion_messages(
    db: DB, user: User, limit: int = 40
) -> list[CompanionMessage]:
    return await companion_service.list_messages(db, user, limit=limit)


@companion_router.post("/persona/companion/messages", status_code=201)
async def post_companion_message(
    db: DB, user: User, data: CompanionChatRequest
) -> CompanionChatTurn:
    return await companion_service.send_message(db, user, data)


@companion_router.post("/persona/companion/messages/{message_id}/cards/{card_id}")
async def decide_companion_card(
    message_id: UUID,
    card_id: UUID,
    db: DB,
    user: User,
    data: CompanionCardDecision,
) -> CompanionMessage:
    return await companion_service.decide_card(db, user, message_id, card_id, data)


@companion_router.delete("/persona/companion/messages", status_code=204)
async def clear_companion_messages(db: DB, user: User) -> Response:
    await companion_service.clear_messages(db, user)
    return Response(status_code=204)


router.include_router(media_router)
router.include_router(project_router)
router.include_router(companion_router)
