from io import BytesIO
import os

from PIL import Image
import pymupdf
import pytest

from backend.app.core import llm_gateway
from backend.tests.test_persona import client, register


def test_screenshot_confirmation_preserves_original(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_JD_DIR", str(tmp_path))
    _, headers = register(client)
    image = BytesIO()
    Image.new("RGB", (32, 32), "white").save(image, format="PNG")

    async def extract(_):
        return "示例公司招聘 Python 后端工程师，负责接口开发和数据库维护。"

    async def parse(text):
        assert "Python" in text
        return {"job_title": "Python 后端工程师", "required": ["Python"], "company_name": ["脏数据"]}

    monkeypatch.setattr(llm_gateway, "transcribe_jd_image", extract)
    monkeypatch.setattr(llm_gateway, "extract_jd", parse)
    preview = client.post("jds/preview", headers=headers,
                          files={"file": ("jd.png", image.getvalue(), "image/png")})
    assert preview.status_code == 200
    assert preview.json()["parsed_requirements"]["required"] == ["Python"]
    assert preview.json()["job_title"] == "Python 后端工程师"
    assert preview.json()["company_name"] is None
    assert list(tmp_path.iterdir()) == []
    saved = client.post("jds", headers=headers, json=preview.json())
    assert saved.status_code == 201
    assert saved.json()["source_type"] == "SCREENSHOT"
    assert [path.read_bytes() for path in tmp_path.iterdir()] == [image.getvalue()]


def test_jd_preview_confirm_status_and_tenant_isolation(client, monkeypatch):
    _, headers = register(client)
    _, other = register(client)
    raw = "后端工程师，要求 Python 和 FastAPI，熟悉 Redis，参与高并发服务设计。"

    async def extracted(_):
        return {"company_name": "示例公司", "job_title": "后端工程师",
                "required": ["Python", "FastAPI", "Kafka"], "preferred": ["Redis"], "focus": ["高并发"]}

    monkeypatch.setattr(llm_gateway, "extract_jd", extracted)
    preview = client.post("jds/preview", headers=headers, json={
        "source_type": "TEXT", "raw_text": raw,
    })
    assert preview.status_code == 200
    body = preview.json()
    assert body["parsed_requirements"]["required"] == ["Python", "FastAPI"]
    assert body["parsed_requirements"]["preferred"] == ["Redis"]
    assert client.get("jds", headers=headers).json() == []
    saved = client.post("jds", headers=headers, json={**body, "company_name": "   "})
    assert saved.status_code == 201
    jd = saved.json()
    assert jd["company_name"] is None
    assert client.get(f"jds/{jd['id']}", headers=headers).json()["company_name"] is None
    assert client.get(f"jds/{jd['id']}", headers=other).status_code == 404
    assert client.patch(f"jds/{jd['id']}", headers=other, json={
        "application_status": "APPLIED",
    }).status_code == 404
    assert client.patch(f"jds/{jd['id']}", headers=headers, json={
        "application_status": "APPLIED",
    }).json()["application_status"] == "APPLIED"
    assert client.post("jds", headers=headers, json=body).status_code == 404


def test_tailored_resume_requires_owned_jd_and_master(client, monkeypatch):
    from backend.app.modules.resume import service as resume_service

    monkeypatch.setattr(resume_service, "render", lambda items: (b"%PDF-test", 1))
    _, headers = register(client)
    _, other = register(client)
    project = client.post("persona/projects", headers=headers, json={"name": "Redis 服务"})
    candidate = project.json()["candidate"]
    revision = client.get("persona", headers=headers).json()["revision"]
    assert client.post("persona/decisions", headers=headers, json={"revision": revision,
        "decisions": [{"id": candidate["id"], "kind": "PROJECT", "action": "CONFIRM"}],
    }).status_code == 200
    master = client.post("resumes", headers=headers, json={"resume_type": "MASTER"}).json()
    raw = "Python 工程师要求 Python 和 Redis，具备高并发服务经验。"

    async def extracted(_):
        return {"job_title": "Python 工程师", "required": ["Python", "Redis", "Kafka"]}

    monkeypatch.setattr(llm_gateway, "extract_jd", extracted)
    preview = client.post("jds/preview", headers=headers, json={"source_type": "TEXT", "raw_text": raw}).json()
    jd = client.post("jds", headers=headers, json=preview).json()
    assert client.post("resumes", headers=other, json={
        "resume_type": "TAILORED", "target_jd_id": jd["id"], "parent_version_id": master["id"],
    }).status_code == 404
    tailored = client.post("resumes", headers=headers, json={
        "resume_type": "TAILORED", "target_jd_id": jd["id"], "parent_version_id": master["id"],
    })
    assert tailored.status_code == 201
    assert tailored.json()["parent_version_id"] == master["id"]
    assert tailored.json()["target_jd_id"] == jd["id"]
    assert tailored.json()["match_score"] == 50
    assert tailored.json()["gaps"] == ["Python"]
    assert tailored.json()["risks"]
    project = client.post("persona/projects", headers=headers, json={"name": "Python 项目"})
    candidate = project.json()["candidate"]
    revision = client.get("persona", headers=headers).json()["revision"]
    assert client.post("persona/decisions", headers=headers, json={"revision": revision,
        "decisions": [{"id": candidate["id"], "kind": "PROJECT", "action": "CONFIRM"}],
    }).status_code == 200
    updated = client.post("resumes", headers=headers, json={
        "resume_type": "TAILORED", "target_jd_id": jd["id"], "parent_version_id": master["id"],
    })
    assert updated.status_code == 201
    assert updated.json()["match_score"] == 100
    assert updated.json()["gaps"] == []
    assert any("Python 项目" in item["text"] for item in updated.json()["items"])
    kept = [
        {"item_id": item["item_id"], "text": item["text"], "is_locked": item["is_locked"]}
        for item in updated.json()["items"]
        if "Python" not in item["text"]
    ]
    edited = client.post(f"resumes/{updated.json()['id']}/versions", headers=headers, json={
        "items": kept, "unlocked_item_ids": [],
    })
    assert edited.status_code == 201
    assert edited.json()["match_score"] == 50
    assert edited.json()["gaps"] == ["Python"]
    assert edited.json()["risks"]


def test_transparent_png_composited_on_white_and_jd_422_message(client):
    from backend.app.modules.resume.jd_service import prepare_image

    rgba = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    rgba.putpixel((0, 0), (0, 0, 0, 255))
    raw = BytesIO()
    rgba.save(raw, format="PNG")
    out = prepare_image(raw.getvalue())
    with Image.open(BytesIO(out)) as prepared:
        assert prepared.mode == "RGB"
        assert prepared.getpixel((8, 8)) == (255, 255, 255)
        assert prepared.getpixel((0, 0)) == (0, 0, 0)

    _, headers = register(client)
    bad = client.post("jds", headers=headers, json={
        "preview_id": "00000000-0000-0000-0000-000000000001",
        "source_type": "TEXT",
        "job_title": "",
        "raw_text": "缺少岗位名称的职位描述测试文本超过二十个字",
    })
    assert bad.status_code == 422
    assert "岗位名称" in bad.json()["message"]
    assert "邮箱" not in bad.json()["message"]


@pytest.mark.skipif(os.getenv("MERIDIAN_TEST_JD_LIVE") != "1", reason="requires live DeepSeek and Typst")
def test_live_jd_to_chinese_pdf(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))
    _, headers = register(client)
    project = client.post("persona/projects", headers=headers, json={"name": "校园项目", "tech_stack": ["Python"]})
    candidate = project.json()["candidate"]
    assert client.post("persona/decisions", headers=headers, json={"revision": 0,
        "decisions": [{"id": candidate["id"], "kind": "PROJECT", "action": "CONFIRM"}],
    }).status_code == 200
    master = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert master.status_code == 201
    preview = client.post("jds/preview", headers=headers, json={"source_type": "TEXT",
        "raw_text": "岗位：后端开发工程师。必需条件：Python、Kubernetes。岗位重点：维护部署服务和接口。"})
    assert preview.status_code == 200
    draft = preview.json()
    assert draft["parsed_requirements"]["required"]
    draft["parsed_requirements"]["required"] = ["Python", "Kubernetes"]
    saved = client.post("jds", headers=headers, json=draft)
    assert saved.status_code == 201
    tailored = client.post("resumes", headers=headers, json={"resume_type": "TAILORED",
        "target_jd_id": saved.json()["id"], "parent_version_id": master.json()["id"]})
    assert tailored.status_code == 201
    version = tailored.json()
    assert version["match_score"] == 50
    assert version["gaps"] == ["Kubernetes"]
    pdf = client.get(f"resumes/{version['id']}/pdf", headers=headers)
    assert pdf.status_code == 200
    with pymupdf.open(stream=pdf.content, filetype="pdf") as document:
        assert "校园项目" in document[0].get_text()
