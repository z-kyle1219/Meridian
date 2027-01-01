import io
import os
from uuid import uuid4

from fastapi.testclient import TestClient
from PIL import Image
import pytest

from backend.app.core import storage
from backend.app.core.config import database_url
from backend.app.main import app


def _make_image_bytes(fmt: str = "PNG", size: tuple[int, int] = (32, 24), color=(15, 89, 212)) -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", size, color=color)
    img.save(buf, format=fmt)
    return buf.getvalue()


@pytest.fixture
def client(monkeypatch, tmp_path):
    if not os.getenv("MERIDIAN_DATABASE_URL") or database_url().database != "meridian_test":
        pytest.skip("requires meridian_test")
    monkeypatch.setenv("MERIDIAN_AUTH_SECRET", uuid4().hex)
    monkeypatch.setenv("MERIDIAN_MEDIA_DIR", str(tmp_path / "media"))
    with TestClient(app, base_url="http://testserver/api/v1/") as api:
        yield api


def _register(api: TestClient) -> dict[str, str]:
    data = {"email": f"{uuid4()}@example.org", "password": uuid4().hex}
    res = api.post("auth/register", json=data)
    assert res.status_code == 201
    return {"Authorization": "Bearer " + res.json()["access_token"]}


def _upload(api: TestClient, headers: dict[str, str], fmt: str = "PNG", purpose: str = "LOG_ATTACHMENT") -> dict:
    raw = _make_image_bytes(fmt=fmt)
    ext = {"PNG": "png", "JPEG": "jpg", "WEBP": "webp"}[fmt]
    mime = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}[fmt]
    res = api.post(
        "media/images",
        headers=headers,
        files={"file": (f"sample.{ext}", raw, mime)},
        data={"purpose": purpose},
    )
    assert res.status_code == 201, res.text
    return res.json()


def test_media_upload_validation_and_dirty_inputs(client):
    headers = _register(client)

    # Valid PNG / JPEG / WEBP uploads
    for fmt, expected_mime in (("PNG", "image/png"), ("JPEG", "image/jpeg"), ("WEBP", "image/webp")):
        asset = _upload(client, headers, fmt=fmt)
        assert asset["mime_type"] == expected_mime
        assert asset["width"] == 32
        assert asset["height"] == 24
        assert asset["url"] == f"/api/v1/media/{asset['id']}"
        assert "storage_key" not in asset

        # Unauthenticated read rejected
        assert client.get(f"media/{asset['id']}").status_code == 401

        # Authenticated read returns exact image + safe headers
        fetched = client.get(f"media/{asset['id']}", headers=headers)
        assert fetched.status_code == 200
        assert fetched.headers["content-type"] == expected_mime
        assert fetched.headers["x-content-type-options"] == "nosniff"
        assert "private" in fetched.headers["cache-control"]
        assert len(fetched.content) == asset["byte_size"]

    # Dirty input 1: spoofed extension / plain text disguised as PNG -> 415
    spoofed = client.post(
        "media/images",
        headers=headers,
        files={"file": ("fake.png", b"not-a-real-png-at-all", "image/png")},
    )
    assert spoofed.status_code == 415

    # Dirty input 2: valid PNG magic bytes followed by corrupted body -> 415
    corrupted = client.post(
        "media/images",
        headers=headers,
        files={"file": ("broken.png", b"\x89PNG\r\n\x1a\n" + b"corrupt-bytes", "image/png")},
    )
    assert corrupted.status_code == 415

    # Dirty input 3: empty file -> 415
    empty = client.post(
        "media/images",
        headers=headers,
        files={"file": ("empty.png", b"", "image/png")},
    )
    assert empty.status_code == 415

    # Dirty input 4: oversized (> 5 MB) -> 413
    oversized = client.post(
        "media/images",
        headers=headers,
        files={"file": ("huge.png", b"\x89PNG\r\n\x1a\n" + (b"0" * (storage.MAX_IMAGE_BYTES + 16)), "image/png")},
    )
    assert oversized.status_code == 413

    # Dirty input 5: invalid purpose -> 422
    bad_purpose = client.post(
        "media/images",
        headers=headers,
        files={"file": ("ok.png", _make_image_bytes("PNG"), "image/png")},
        data={"purpose": "UNKNOWN_PURPOSE"},
    )
    assert bad_purpose.status_code == 422


def test_media_tenant_isolation_and_delete_protection(client):
    user_a = _register(client)
    user_b = _register(client)

    asset_a = _upload(client, user_a, fmt="PNG", purpose="LOG_ATTACHMENT")
    aid = asset_a["id"]

    # Cross-tenant read & delete return 404
    assert client.get(f"media/{aid}", headers=user_b).status_code == 404
    assert client.delete(f"media/{aid}", headers=user_b).status_code == 404

    # Cross-tenant binding to log / profile / project all return 404
    assert (
        client.post(
            "persona/logs",
            headers=user_b,
            json={"raw_content": "尝试越权绑定他人图片", "image_media_ids": [aid]},
        ).status_code
        == 404
    )
    assert (
        client.post(
            "persona/intake",
            headers=user_b,
            json={"avatar_media_id": aid, "auto_confirm": True},
        ).status_code
        == 404
    )
    assert (
        client.post(
            "persona/projects",
            headers=user_b,
            json={"name": "越权项目", "cover_media_id": aid, "auto_confirm": True},
        ).status_code
        == 404
    )

    # Referenced media cannot be deleted directly -> 409
    log_res = client.post(
        "persona/logs",
        headers=user_a,
        json={"raw_content": "绑定图片后禁止直接删除", "image_media_ids": [aid]},
    )
    assert log_res.status_code == 201
    assert client.delete(f"media/{aid}", headers=user_a).status_code == 409

    # Unreferenced media can be deleted -> 204 and then 404
    unused = _upload(client, user_a, fmt="JPEG")
    assert client.delete(f"media/{unused['id']}", headers=user_a).status_code == 204
    assert client.get(f"media/{unused['id']}", headers=user_a).status_code == 404


def test_prep_log_multi_images_limit_and_orphan_cleanup(client):
    headers = _register(client)
    uploaded = [_upload(client, headers, fmt="PNG") for _ in range(10)]
    ids = [item["id"] for item in uploaded]

    # Exceeding 9 images -> 422
    too_many = client.post(
        "persona/logs",
        headers=headers,
        json={"raw_content": "十张图片应该被拦截", "image_media_ids": ids},
    )
    assert too_many.status_code == 422

    # Non-existent media_id -> 404
    missing = client.post(
        "persona/logs",
        headers=headers,
        json={"raw_content": "引用不存在图片", "image_media_ids": [str(uuid4())]},
    )
    assert missing.status_code == 404

    # Valid 9-image log (first 9 ids)
    nine_ids = ids[:9]
    created = client.post(
        "persona/logs",
        headers=headers,
        json={"raw_content": "九宫格成长记录测试", "image_media_ids": nine_ids},
    )
    assert created.status_code == 201
    log_body = created.json()
    assert [img["id"] for img in log_body["images"]] == nine_ids

    # Verify list_logs preserves images
    listed = client.get("persona/logs", headers=headers).json()
    assert [img["id"] for img in listed[0]["images"]] == nine_ids

    # Patch log to remove last 2 images -> removed images cleaned up as orphans
    kept_ids = nine_ids[:7]
    removed_ids = nine_ids[7:]
    patched = client.patch(
        f"persona/logs/{log_body['id']}",
        headers=headers,
        json={"image_media_ids": kept_ids},
    )
    assert patched.status_code == 200
    assert [img["id"] for img in patched.json()["images"]] == kept_ids
    for rid in removed_ids:
        assert client.get(f"media/{rid}", headers=headers).status_code == 404
    assert client.get(f"media/{kept_ids[0]}", headers=headers).status_code == 200

    # Delete log -> all remaining images cleaned up
    assert client.delete(f"persona/logs/{log_body['id']}", headers=headers).status_code == 204
    for kid in kept_ids:
        assert client.get(f"media/{kid}", headers=headers).status_code == 404


def test_profile_avatar_cover_and_project_cover_lifecycle(client):
    user_a = _register(client)
    user_b = _register(client)

    avatar1 = _upload(client, user_a, fmt="PNG", purpose="PROFILE_AVATAR")
    avatar2 = _upload(client, user_a, fmt="WEBP", purpose="PROFILE_AVATAR")
    cover1 = _upload(client, user_a, fmt="JPEG", purpose="PROFILE_COVER")
    proj_cover1 = _upload(client, user_a, fmt="PNG", purpose="PROJECT_COVER")
    proj_cover2 = _upload(client, user_a, fmt="JPEG", purpose="PROJECT_COVER")

    # Set avatar1 + cover1 with auto_confirm=true
    res1 = client.post(
        "persona/intake",
        headers=user_a,
        json={
            "avatar_media_id": avatar1["id"],
            "cover_media_id": cover1["id"],
            "bio": "喜欢记录生活与代码",
            "auto_confirm": True,
        },
    )
    assert res1.status_code == 201
    prof1 = client.get("persona", headers=user_a).json()
    assert prof1["revision"] == 1
    assert prof1["avatar_media_id"] == avatar1["id"]
    assert prof1["avatar_url"] == f"/api/v1/media/{avatar1['id']}"
    assert prof1["cover_media_id"] == cover1["id"]
    assert prof1["cover_url"] == f"/api/v1/media/{cover1['id']}"

    # Replace avatar1 -> avatar2 and clear cover1 -> null; old files auto-cleaned
    res2 = client.post(
        "persona/intake",
        headers=user_a,
        json={
            "avatar_media_id": avatar2["id"],
            "cover_media_id": None,
            "auto_confirm": True,
        },
    )
    assert res2.status_code == 201
    prof2 = client.get("persona", headers=user_a).json()
    assert prof2["revision"] == 2
    assert prof2["avatar_media_id"] == avatar2["id"]
    assert prof2["cover_media_id"] is None
    assert prof2["cover_url"] is None
    assert client.get(f"media/{avatar1['id']}", headers=user_a).status_code == 404
    assert client.get(f"media/{cover1['id']}", headers=user_a).status_code == 404
    assert client.get(f"media/{avatar2['id']}", headers=user_a).status_code == 200

    # Create project with cover1 (auto_confirm=true)
    proj_res = client.post(
        "persona/projects",
        headers=user_a,
        json={
            "name": "Meridian 个人空间",
            "description": "个人成长档案与作品集",
            "cover_media_id": proj_cover1["id"],
            "auto_confirm": True,
        },
    )
    assert proj_res.status_code == 201
    prof3 = client.get("persona", headers=user_a).json()
    assert prof3["revision"] == 3
    proj_id = prof3["projects"][0]["id"]
    assert prof3["projects"][0]["cover_media_id"] == proj_cover1["id"]
    assert prof3["projects"][0]["cover_url"] == f"/api/v1/media/{proj_cover1['id']}"

    # Cross-tenant PATCH project -> 404
    assert (
        client.patch(
            f"persona/projects/{proj_id}",
            headers=user_b,
            json={"description": "越权修改"},
        ).status_code
        == 404
    )

    # Empty PATCH project -> 422 via PersonaProjectRoute
    assert client.patch(f"persona/projects/{proj_id}", headers=user_a, json={}).status_code == 422

    # Replace project cover1 -> cover2 -> revision increments & cover1 cleaned
    patched = client.patch(
        f"persona/projects/{proj_id}",
        headers=user_a,
        json={"description": "升级了视觉封面", "cover_media_id": proj_cover2["id"]},
    )
    assert patched.status_code == 200
    assert patched.json()["cover_media_id"] == proj_cover2["id"]
    assert patched.json()["cover_url"] == f"/api/v1/media/{proj_cover2['id']}"
    assert client.get("persona", headers=user_a).json()["revision"] == 4
    assert client.get(f"media/{proj_cover1['id']}", headers=user_a).status_code == 404

    # Clear project cover -> null & cover2 cleaned
    cleared = client.patch(
        f"persona/projects/{proj_id}",
        headers=user_a,
        json={"cover_media_id": None},
    )
    assert cleared.status_code == 200
    assert cleared.json()["cover_media_id"] is None
    assert cleared.json()["cover_url"] is None
    assert client.get("persona", headers=user_a).json()["revision"] == 5
    assert client.get(f"media/{proj_cover2['id']}", headers=user_a).status_code == 404
