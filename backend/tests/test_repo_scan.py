import io
import os
import time
from uuid import UUID
from zipfile import ZipFile

from sqlalchemy import text

from backend.app.core.auth import Actor
from backend.app.core.security import read_token
from backend.app.main import app
from backend.app.modules.persona import scanner
from backend.app.modules.persona.schemas import Context
from backend.app.modules.persona.service import get_context
from backend.tests.test_persona import client, register  # noqa: F401


def make_zip(files: dict[str, str]) -> bytes:
    buffer = io.BytesIO()
    with ZipFile(buffer, "w") as source:
        for filename, contents in files.items():
            source.writestr(filename, contents)
    return buffer.getvalue()


def test_github_url_normalization_and_guards():
    assert (
        scanner.github_url("https://github.com/Z-Kyle1219/Aurora/tree/main?tab=readme-ov-file#readme")
        == "https://github.com/z-kyle1219/aurora"
    )
    assert (
        scanner.github_url("https://github.com/pallets/click.git/")
        == "https://github.com/pallets/click"
    )
    for bad in (
        "http://github.com/owner/repo",
        "https://gitlab.com/owner/repo",
        "https://token@github.com/owner/repo",
        "https://github.com/owner",
        "https://github.com/owner/-flag",
        "https://github.com/owner/repo/issues/1",
    ):
        try:
            scanner.github_url(bad)
            raise AssertionError(f"Expected ScanError for {bad}")
        except scanner.ScanError:
            pass


def test_repo_scan_summary_priority_and_lifecycle(client, monkeypatch, tmp_path):
    monkeypatch.setenv("MERIDIAN_SCAN_DIR", str(tmp_path))
    _, headers = register(client)
    _, other = register(client)

    # Create and confirm a project claiming FastAPI + Redis
    project_res = client.post(
        "persona/projects",
        headers=headers,
        json={
            "name": "Aurora 伴学后端",
            "tech_stack": ["FastAPI", "Redis"],
            "actions": ["实现鉴权与对话服务"],
        },
    )
    cand = project_res.json()["candidate"]
    profile = client.post(
        "persona/decisions",
        headers=headers,
        json={
            "revision": 0,
            "decisions": [{"id": cand["id"], "kind": "PROJECT", "action": "CONFIRM"}],
        },
    ).json()
    project_id = UUID(profile["projects"][0]["id"])
    path = f"persona/projects/{project_id}/repos"

    # Guards: cross-account 404, non-GitHub URL 422, non-ZIP file 415 synchronous rejection
    assert client.post(path, headers=other, json={"github_url": "https://github.com/owner/repo"}).status_code == 404
    assert client.post(path, headers=headers, json={"github_url": "https://example.org/owner/repo"}).status_code == 422
    bad_file = client.post(
        path,
        headers=headers,
        data={"github_url": ""},
        files={"file": ("resume.pdf", b"%PDF-1.4 not a zip", "application/pdf")},
    )
    assert bad_file.status_code == 415

    # Submit 1) structured repo with aux scripts + _private helpers, 2) second valid repo,
    # 3) empty __init__.py-only repo (must FAIL), 4) Zip-Slip repo (must FAIL)
    structured_zip = make_zip(
        {
            "src/aurora/__init__.py": "",
            "src/aurora/api.py": (
                "import fastapi\nimport pydantic\n"
                "MAX_LIMIT = 100\n"
                "app = fastapi.FastAPI()\n"
                "def _bare_host(): pass\n"
                "class MessageInput: pass\n"
                "def create_app(): pass\n"
            ),
            "src/aurora/chat_service.py": (
                "import sqlite3\n"
                "def _generate_title(): pass\n"
                "class ChatService:\n"
                "    def ask(self): pass\n"
            ),
            "src/aurora/redis.py": "def ping():\n    return 'pong'\n",
            "scripts/demo_eval.py": "def main(): pass\n",
            "tests/test_api.py": "def test_ok(): pass\n",
        }
    )
    second_zip = make_zip({"worker.py": "import httpx\nasync def run_sync(): pass\n"})
    empty_init_zip = make_zip({"pkg/__init__.py": ""})
    unsafe_zip = make_zip({"../unsafe.py": "def pwn(): pass\n"})

    uploads = [
        ("aurora.zip", structured_zip),
        ("worker.zip", second_zip),
        ("empty.zip", empty_init_zip),
        ("unsafe.zip", unsafe_zip),
    ]
    ids: list[str] = []
    for fname, payload_bytes in uploads:
        r = client.post(path, headers=headers, files={"file": (fname, payload_bytes, "application/zip")})
        assert r.status_code == 202, r.text
        ids.append(r.json()["repo_id"])

    live = os.getenv("MERIDIAN_TEST_GITHUB") == "1"
    if live:
        live_url = os.getenv("MERIDIAN_TEST_GITHUB_URL", "https://github.com/z-kyle1219/aurora/tree/main")
        r = client.post(path, headers=headers, json={"github_url": live_url})
        assert r.status_code == 202, r.text
        ids.append(r.json()["repo_id"])

    expected = ["DONE", "DONE", "FAILED", "FAILED"] + (["DONE"] if live else [])
    deadline = time.monotonic() + (45 if live else 12)
    workspace = {}
    while time.monotonic() < deadline:
        workspace = client.get("persona", headers=headers).json()
        statuses = {item["repo_id"]: item["scan_status"] for item in workspace["project_repos"]}
        if [statuses.get(item) for item in ids] == expected:
            break
        time.sleep(0.1)
    else:
        raise AssertionError(f"Timed out waiting for scans: {statuses}")

    # Inspect the 3-second summary card on aurora.zip candidate
    queue = client.get("persona/candidates", headers=headers).json()
    aurora_cand = next(item for item in queue["candidates"] if item["id"] == ids[0])
    assert aurora_cand["base_revision"] is None
    summary = aurora_cand["payload"]["summary"]
    assert summary["primary_dir"] == "src/aurora"
    assert summary["core_file_count"] == 3  # empty __init__.py, scripts/, tests/ filtered; redis.py kept as module
    assert summary["skipped_aux_count"] == 2
    assert "FastAPI" in summary["detected_stack"]
    assert "SQLite" in summary["detected_stack"]
    assert "Redis" not in summary["detected_stack"]
    assert summary["verified_stack"] == ["FastAPI"]
    assert summary["unverified_stack"] == ["Redis"]  # src/aurora/redis.py without `import redis` must NOT verify Redis!
    # Top modules must prioritize api.py (接口/路由) before chat_service.py (核心业务), with NO _private symbols!
    assert summary["top_modules"][0]["display_name"] == "api.py"
    assert summary["top_modules"][0]["role"] == "接口/路由"
    all_highlights = [sym for m in summary["top_modules"] for sym in m["highlights"]]
    assert "_bare_host" not in all_highlights
    assert "_generate_title" not in all_highlights
    assert "create_app" in all_highlights and "ChatService" in all_highlights

    actor = Actor(user_id=read_token(headers["Authorization"].split()[1]))

    async def recall(tags: list[str] | None = None) -> Context:
        async with app.state.session_factory() as db:
            return await get_context(db, actor, [project_id], tags)

    ready_ids = [repo_id for repo_id, status in zip(ids, expected) if status == "DONE"]
    assert workspace["pending_count"] == len(ready_ids)
    assert client.portal.call(recall, ["python"]).code == []
    assert client.get(f"persona/repos/{ids[0]}", headers=other).status_code == 404

    # Confirm all ready scans one by one (verifying no base_revision deadlock & no edited_payload allowed)
    for repo_id in ready_ids:
        cur_queue = client.get("persona/candidates", headers=headers).json()
        decision = {"id": repo_id, "kind": "REPO_SCAN", "action": "CONFIRM"}
        bad_edit = client.post(
            "persona/decisions",
            headers=headers,
            json={"revision": cur_queue["revision"], "decisions": [decision | {"edited_payload": {}}]},
        )
        assert bad_edit.status_code == 422
        ok = client.post(
            "persona/decisions",
            headers=headers,
            json={"revision": cur_queue["revision"], "decisions": [decision]},
        )
        assert ok.status_code == 200

    workspace = client.get("persona", headers=headers).json()
    assert workspace["pending_count"] == 0
    assert len(workspace["project_repos"]) == len(ids)

    # Recall via Context DTO by specific framework tag ("FastAPI") AND general ("python")
    ctx_all = client.portal.call(recall, ["python"])
    assert isinstance(ctx_all, Context)
    assert {str(fact.evidence.source_id) for fact in ctx_all.code} == set(ready_ids)

    ctx_fastapi = client.portal.call(recall, ["FastAPI"])
    fastapi_paths = [fact.evidence.item_key for fact in ctx_fastapi.code]
    assert "src/aurora/api.py" in fastapi_paths
    assert "worker.py" not in fastapi_paths

    # Verify expired lease recovery
    async def expire_lease():
        async with app.state.session_factory.begin() as db:
            await db.execute(
                text("""
                    UPDATE project_repos SET scan_status='PROCESSING',
                        confirmation_status='PENDING_USER', attempts=1,
                        lease_until=now()-interval '1 second'
                    WHERE id=:id
                """),
                {"id": UUID(ids[1])},
            )
            (tmp_path / f"{ids[1]}.zip").write_bytes(make_zip({"recovered.py": "class Recovered: pass\n"}))

    client.portal.call(expire_lease)
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        status = client.get(f"persona/repos/{ids[1]}", headers=headers).json()
        if status["scan_status"] == "DONE":
            assert status["ast_skeleton"][0]["path"] == "recovered.py"
            break
        time.sleep(0.1)
    else:
        raise AssertionError("expired scan lease was not recovered")
