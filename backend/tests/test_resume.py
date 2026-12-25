import os

import pymupdf
import pytest

from backend.app.modules.resume import service
from backend.tests.test_persona import client, register


@pytest.fixture(autouse=True)
def private_storage(monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_RESUME_DIR", str(tmp_path))


def confirm_project(client, headers, name):
    candidate = client.post("persona/projects", headers=headers, json={"name": name}).json()["candidate"]
    revision = client.get("persona", headers=headers).json()["revision"]
    response = client.post("persona/decisions", headers=headers, json={
        "revision": revision,
        "decisions": [{"id": candidate["id"], "kind": "PROJECT", "action": "CONFIRM"}],
    })
    assert response.status_code == 200
    return next(project["id"] for project in response.json()["projects"] if project["name"] == name)


def test_immutable_master_resume(client, monkeypatch):
    monkeypatch.setattr(service, "render", lambda items: (b"%PDF-test", 2))
    _, headers = register(client)
    _, other = register(client)
    project = client.post("persona/projects", headers=headers, json={"name": "校园项目"})
    candidate = project.json()["candidate"]
    assert client.post("resumes", headers=headers, json={"resume_type": "MASTER"}).status_code == 422
    decision = client.post("persona/decisions", headers=headers, json={
        "revision": 0,
        "decisions": [{"id": candidate["id"], "kind": "PROJECT", "action": "CONFIRM"}],
    })
    assert decision.status_code == 200
    generated = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert generated.status_code == 201
    first = generated.json()
    assert first["page_count"] == 2
    assert first["items"][0]["text"] == "校园项目"
    edit = {"item_id": first["items"][0]["item_id"], "text": "修改后的项目", "is_locked": True}
    path = f"resumes/{first['id']}"
    saved = client.post(f"{path}/versions", headers=headers, json={"items": [edit]})
    assert saved.status_code == 201
    second = saved.json()
    assert second["parent_version_id"] == first["id"]
    regenerated = client.post("resumes", headers=headers, json={
        "resume_type": "MASTER", "parent_version_id": second["id"],
    })
    assert regenerated.status_code == 201
    assert regenerated.json()["items"] == second["items"]
    assert client.get(path, headers=headers).json() == first
    assert client.get(f"{path}/pdf", headers=headers).content == b"%PDF-test"
    assert client.get(f"{path}/pdf", headers=other).status_code == 404
    assert len(client.get("resumes", headers=headers).json()) == 3
    second_path = f"resumes/{second['id']}/versions"
    modified = edit | {"text": "解锁后修改并重新锁定"}
    assert client.post(second_path, headers=headers, json={"items": [modified]}).status_code == 409
    assert client.post(second_path, headers=headers, json={
        "items": [modified], "unlocked_item_ids": [edit["item_id"]],
    }).status_code == 201
    other_project = confirm_project(client, headers, "第二项目")
    combined = client.post("resumes", headers=headers, json={
        "resume_type": "MASTER", "parent_version_id": second["id"],
    }).json()
    remaining = [item for item in combined["items"] if item["item_id"] != edit["item_id"]]
    remaining = [{key: item[key] for key in ("item_id", "text", "is_locked")} for item in remaining]
    assert client.post(f"resumes/{combined['id']}/versions", headers=headers, json={
        "items": remaining,
    }).status_code == 409
    filtered = client.post("resumes", headers=headers, json={
        "resume_type": "MASTER", "parent_version_id": second["id"], "project_ids": [other_project],
    }).json()
    assert [item["text"] for item in filtered["items"]] == ["第二项目"]
    assert client.post(second_path, headers=headers, json={
        "items": [{"item_id": filtered["items"][0]["item_id"], "text": "第二项目"}],
    }).status_code == 422
    assert client.post("resumes", headers=other, json={
        "resume_type": "MASTER", "parent_version_id": second["id"],
    }).status_code == 404
    assert client.post("resumes", headers=other, json={
        "resume_type": "MASTER", "project_ids": [other_project],
    }).status_code == 404


def test_resume_render_failure_leaves_no_version(client, monkeypatch):
    _, headers = register(client)
    confirm_project(client, headers, "校园项目")

    def fail(items):
        raise service.RenderUnavailable()

    monkeypatch.setattr(service, "render", fail)
    assert client.post("resumes", headers=headers, json={"resume_type": "MASTER"}).status_code == 503
    assert client.get("resumes", headers=headers).json() == []


def test_resume_real_typst_download(client, monkeypatch):
    if os.getenv("MERIDIAN_TEST_TYPST") != "1":
        monkeypatch.setattr(service, "render", lambda items: (b"%PDF-test", 2))
    _, headers = register(client)
    confirm_project(client, headers, "校园项目")
    created = client.post("resumes", headers=headers, json={"resume_type": "MASTER"})
    assert created.status_code == 201
    version = created.json()
    if os.getenv("MERIDIAN_TEST_TYPST") == "1":
        saved = client.post(f"resumes/{version['id']}/versions", headers=headers, json={
            "items": [{"item_id": version["items"][0]["item_id"], "text": "校园项目\n" * 100}],
        })
        assert saved.status_code == 201
        version = saved.json()
        assert version["page_count"] >= 2
    result = client.get(f"resumes/{version['id']}/pdf", headers=headers)
    assert result.status_code == 200
    assert result.headers["content-type"] == "application/pdf"
    if os.getenv("MERIDIAN_TEST_TYPST") == "1":
        with pymupdf.open(stream=result.content, filetype="pdf") as pdf:
            assert pdf.page_count == version["page_count"]
            assert "校园项目" in pdf[0].get_text()
