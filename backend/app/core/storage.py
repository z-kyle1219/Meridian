from __future__ import annotations

import io
import os
from pathlib import Path
from uuid import UUID

from fastapi import HTTPException
from PIL import Image, UnidentifiedImageError

MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_IMAGE_DIMENSION = 32767

_REPO_ROOT = Path(__file__).resolve().parents[3]

_FORMAT_TO_MIME: dict[str, tuple[str, str]] = {
    "PNG": ("image/png", "png"),
    "JPEG": ("image/jpeg", "jpg"),
    "WEBP": ("image/webp", "webp"),
}


def media_root() -> Path:
    configured = os.getenv("MERIDIAN_MEDIA_DIR", "").strip()
    root = Path(configured) if configured else (_REPO_ROOT / ".tmp" / "meridian_media")
    root.mkdir(parents=True, exist_ok=True)
    return root.resolve()


def _detect_magic_format(data: bytes) -> str | None:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "PNG"
    if data.startswith(b"\xff\xd8\xff"):
        return "JPEG"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "WEBP"
    return None


def validate_image_bytes(data: bytes) -> tuple[str, str, int, int]:
    """Validate image magic header, size, and decodability.

    Returns (mime_type, ext, width, height).
    """
    if not data:
        raise HTTPException(415, "图片内容为空，请选择有效的 PNG、JPEG 或 WEBP 图片")
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "单张图片不能超过 5 MB")

    magic_fmt = _detect_magic_format(data)
    if magic_fmt is None:
        raise HTTPException(415, "仅支持 PNG、JPEG 或 WEBP 格式的图片")

    try:
        with Image.open(io.BytesIO(data)) as img:
            detected_fmt = (img.format or "").upper()
            if detected_fmt != magic_fmt or detected_fmt not in _FORMAT_TO_MIME:
                raise HTTPException(415, "图片格式与文件头不匹配，仅支持 PNG、JPEG 或 WEBP")
            img.verify()
        with Image.open(io.BytesIO(data)) as img:
            img.load()
            width, height = img.size
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError):
        raise HTTPException(415, "图片文件已损坏或无法解析，请重新选择") from None

    if width <= 0 or height <= 0 or width > MAX_IMAGE_DIMENSION or height > MAX_IMAGE_DIMENSION:
        raise HTTPException(422, "图片尺寸超出支持范围")

    mime_type, ext = _FORMAT_TO_MIME[magic_fmt]
    return mime_type, ext, int(width), int(height)


def build_storage_key(user_id: UUID, media_id: UUID, ext: str) -> str:
    return f"{user_id.hex}/{media_id.hex}.{ext}"


def _resolve_safe_path(storage_key: str) -> Path:
    root = media_root()
    candidate = (root / storage_key).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        raise HTTPException(404, "图片资源不存在") from None
    return candidate


def write_private_file(storage_key: str, data: bytes) -> None:
    target = _resolve_safe_path(storage_key)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)


def read_private_file(storage_key: str) -> bytes | None:
    target = _resolve_safe_path(storage_key)
    if not target.is_file():
        return None
    return target.read_bytes()


def delete_private_file(storage_key: str) -> None:
    target = _resolve_safe_path(storage_key)
    try:
        if target.is_file():
            target.unlink()
    except OSError:
        pass
