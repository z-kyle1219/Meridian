from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from .core import auth
from .modules.persona import service
from .modules.persona.schemas import (
    Batch,
    ChatEnvelope,
    ChatIntake,
    ChatResult,
    Intake,
    Patch,
    Profile,
    ProjectFields,
    Queue,
    RawTextIntake,
    ResumePreview,
)

router = APIRouter()
DB = Annotated[AsyncSession, Depends(auth.session_dependency)]
User = Annotated[auth.Actor, Depends(auth.actor)]


@router.post("/auth/register", status_code=201)
async def register(db: DB, data: auth.Registration) -> auth.Token:
    user = await auth.register(db, data)
    await service.initialize(db, user)
    return auth.token(user)


@router.post("/auth/login")
async def login(db: DB, data: auth.Credentials) -> auth.Token:
    return auth.token(await auth.login(db, data))


@router.get("/persona")
async def profile(db: DB, user: User) -> Profile:
    return await service.get_profile(db, user)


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
        patch = Patch.model_validate(payload)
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
async def project_intake(db: DB, user: User, data: ProjectFields):
    source, candidate = await service.project_candidate(db, user, data)
    return {"intake_id": source, "candidate": candidate}


@router.get("/persona/candidates")
async def candidates(db: DB, user: User) -> Queue:
    return await service.candidates(db, user)


@router.post("/persona/decisions")
async def decide(db: DB, user: User, data: Batch) -> Profile:
    return await service.decide(db, user, data)
