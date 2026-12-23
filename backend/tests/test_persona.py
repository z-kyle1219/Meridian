import os
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from backend.app.core.config import database_url
from backend.app.main import app


@pytest.fixture
def client(monkeypatch):
    if not os.getenv("MERIDIAN_DATABASE_URL") or database_url().database != "meridian_test":
        pytest.skip("requires meridian_test")
    monkeypatch.setenv("MERIDIAN_AUTH_SECRET", uuid4().hex)
    with TestClient(app, base_url="http://testserver/api/v1/") as api:
        yield api


def register(api):
    data = {"email": f"{uuid4()}@example.org", "password": uuid4().hex}
    result = api.post("auth/register", json=data)
    assert result.status_code == 201
    return data, {"Authorization": "Bearer " + result.json()["access_token"]}


def propose(api, headers, **fields):
    result = api.post("persona/intake", json=fields, headers=headers).json()
    candidate = result["candidates"][0]
    assert candidate["payload"] == fields
    assert candidate["evidence"]["source_id"] == result["intake_id"]
    return {"kind": "PROFILE", "id": candidate["id"], "action": "CONFIRM"}


def test_account_and_review(client):
    data, a = register(client)
    _, b = register(client)
    assert client.get("persona").status_code == 401
    assert client.post("auth/register", json=data).status_code == 409
    assert client.post("auth/login", json=data | {"password": uuid4().hex}).status_code == 401
    token = client.post("auth/login", json=data).json()["access_token"]
    assert client.get("persona", headers={"Authorization": "Bearer " + token}).json()["revision"] == 0
    item = propose(client, a, city="北京")
    batch = {"revision": 0, "decisions": [item]}
    assert client.get("persona", headers=a).json()["city"] is None
    assert client.get("persona/candidates", headers=b).json()["candidates"] == []
    assert client.post("persona/decisions", headers=b, json=batch).status_code == 404
    item["edited_payload"] = {"city": "深圳"}
    saved = client.post("persona/decisions", headers=a, json=batch).json()
    assert saved["persona_snapshot"]["profile"]["city"] == saved["city"] == "深圳"
    assert client.post("persona/decisions", headers=a, json=batch).status_code == 409
    reject = propose(client, a, city="上海") | {"action": "REJECT"}
    result = client.post("persona/decisions", headers=a, json={"revision": 1, "decisions": [reject]})
    assert result.json() == saved


def test_race_and_rollback(client):
    _, headers = register(client)
    items = [propose(client, headers, city=name) for name in ("北京", "杭州")]

    def send(group):
        return client.post("persona/decisions", headers=headers, json={"revision": 0, "decisions": group})

    assert send(items).status_code == 409
    assert client.get("persona", headers=headers).json()["pending_count"] == 2
    with ThreadPoolExecutor(2) as pool:
        assert sorted(r.status_code for r in pool.map(send, [[i] for i in items])) == [200, 409]
    remaining = client.get("persona/candidates", headers=headers).json()["candidates"][0]
    stale = {"kind": "PROFILE", "id": remaining["id"], "action": "CONFIRM"}
    assert client.post("persona/decisions", headers=headers,
                       json={"revision": 1, "decisions": [stale]}).status_code == 409
    assert client.get("persona", headers=headers).json()["revision"] == 1
