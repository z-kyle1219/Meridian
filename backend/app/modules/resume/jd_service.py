import io
import os
import re
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException
from PIL import Image
from starlette.concurrency import run_in_threadpool

from ...core import llm_gateway
from . import jd_repository as repository
from .jd_schemas import Preview, Requirements, SavePreview

async def remember(factory, actor, preview, image=None):
    async with factory.begin() as db:
        await repository.store_preview(db, actor, preview, image)
    return preview


def clean_requirements(raw, source):
    result = {}
    for key in ("required", "preferred", "focus"):
        values = raw.get(key, []) if isinstance(raw, dict) else []
        cleaned, seen = [], set()
        for value in values[:100] if isinstance(values, list) else []:
            if isinstance(value, str):
                value = re.sub(r"\s+", " ", value).strip()[:240]
                if value and value.casefold() in source.casefold() and value.casefold() not in seen:
                    cleaned.append(value)
                    seen.add(value.casefold())
        result[key] = cleaned
    return Requirements.model_validate(result)


async def extract_text(raw_text):
    try:
        return await llm_gateway.extract_jd(raw_text)
    except llm_gateway.LLMUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc


def model_label(extracted, key):
    value = extracted.get(key)
    if isinstance(value, str):
        value = value.strip()
        if value.casefold() not in {"", "无", "未知", "暂无", "null", "none", "n/a", "-"}:
            return value[:100]
    return None


async def preview_text(factory, actor, data):
    if data.source_type != "TEXT" or len(data.raw_text.strip()) < 30:
        raise HTTPException(422, "请粘贴完整职位描述")
    extracted = await extract_text(data.raw_text)
    preview = Preview(
        preview_id=uuid4(), source_type="TEXT", company_name=data.company_name or model_label(extracted, "company_name"),
        job_title=data.job_title or model_label(extracted, "job_title") or "目标岗位",
        raw_text=data.raw_text.strip(), parsed_requirements=clean_requirements(extracted, data.raw_text),
    )
    return await remember(factory, actor, preview)


def prepare_image(image):
    try:
        with Image.open(io.BytesIO(image)) as source:
            if source.format not in {"PNG", "JPEG", "WEBP"} or source.width * source.height > 24_000_000:
                raise ValueError()
            source.verify()
        with Image.open(io.BytesIO(image)) as source:
            source.thumbnail((2200, 2200))
            if source.mode in {"RGBA", "LA"} or (source.mode == "P" and "transparency" in source.info):
                rgba = source.convert("RGBA")
                canvas = Image.new("RGB", rgba.size, (255, 255, 255))
                canvas.paste(rgba, mask=rgba.getchannel("A"))
                rgb = canvas
            else:
                rgb = source.convert("RGB")
            buffer = io.BytesIO()
            rgb.save(buffer, format="PNG")
        return buffer.getvalue()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "请上传有效的 PNG、JPG 或 WEBP 截图") from exc


async def preview_image(factory, actor, data, image):
    png = await run_in_threadpool(prepare_image, image)
    try:
        raw = await llm_gateway.transcribe_jd_image(png)
    except llm_gateway.LLMUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    if not isinstance(raw, str) or len(raw.strip()) < 20:
        raise HTTPException(422, "截图中未识别到足够的职位描述文字")
    raw = raw.strip()[:30000]
    extracted = await extract_text(raw)
    preview = Preview(
        preview_id=uuid4(), source_type="SCREENSHOT", company_name=data.company_name or model_label(extracted, "company_name"),
        job_title=data.job_title or model_label(extracted, "job_title") or "目标岗位", raw_text=raw,
        parsed_requirements=clean_requirements(extracted, raw),
    )
    return await remember(factory, actor, preview, image)


def write_image(target, image):
    target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    target.write_bytes(image)


async def save(factory, actor, data: SavePreview):
    if not data.job_title or len(data.raw_text.strip()) < 20:
        raise HTTPException(422, "请填写岗位名称和完整职位描述")
    target = None
    try:
        async with factory.begin() as db:
            entry = await repository.consume_preview(db, actor, data.preview_id)
            if entry is None:
                raise HTTPException(404, "JD 预览已失效，请重新解析")
            if entry.source_type != data.source_type:
                raise HTTPException(422, "JD 来源与预览不匹配")
            if entry.image is not None:
                root = Path(os.getenv("MERIDIAN_JD_DIR", ".tmp/meridian-jds"))
                target = root / f"{uuid4()}.image"
                await run_in_threadpool(write_image, target, entry.image)
            result = await repository.create(db, actor, data, target.name if target else None)
    except Exception:
        if target:
            await run_in_threadpool(target.unlink, missing_ok=True)
        raise
    return result


async def get_jd(db, actor, jd_id):
    rows = await repository.list_owned(db, actor, jd_id)
    if not rows:
        raise HTTPException(404, "目标岗位不存在")
    return rows[0]


async def update_status(db, actor, jd_id, status):
    if not await repository.set_status(db, actor, jd_id, status):
        raise HTTPException(404, "目标岗位不存在")


async def list_all(db, actor):
    return await repository.list_owned(db, actor)
