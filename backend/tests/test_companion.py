import io
import os
from uuid import uuid4

from fastapi.testclient import TestClient
from PIL import Image
import pytest

from backend.app.core import llm_gateway
from backend.app.core.config import database_url
from backend.app.main import app


def _make_png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (24, 24), color=(34, 184, 207)).save(buf, format="PNG")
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


def _upload_png(api: TestClient, headers: dict[str, str]) -> dict:
    res = api.post(
        "media/images",
        headers=headers,
        files={"file": ("shot.png", _make_png(), "image/png")},
        data={"purpose": "LOG_ATTACHMENT"},
    )
    assert res.status_code == 201
    return res.json()


def test_companion_multi_intent_routing_and_card_decisions(client, monkeypatch):
    headers = _register(client)
    img = _upload_png(client, headers)

    async def fake_multi_intent(_ctx):
        return {
            "reply": "已帮你拆分成 3 张草稿卡片，确认后即可分别写入时间轴、名片和作品集。",
            "action_cards": [
                {
                    "intent": "GROWTH_LOG",
                    "summary": "记入成长时间轴",
                    "payload": {
                        "raw_content": "今天彻底搞懂了 Redis 分布式锁的看门狗续期机制。",
                        "log_type": "DAILY_PREP",
                        "mood_tag": "BREAKTHROUGH",
                    },
                },
                {
                    "intent": "PROFILE_UPDATE",
                    "summary": "更新个人名片",
                    "payload": {
                        "city": "杭州",
                        "bio": "热爱写代码的独立开发者",
                    },
                },
                {
                    "intent": "PROJECT_ADD",
                    "summary": "新增作品集项目",
                    "payload": {
                        "name": "Meridian 伴侣",
                        "role": "全栈作者",
                        "description": "支持意图分流的个人空间伴侣",
                        "tech_stack": ["FastAPI", "React"],
                    },
                },
            ],
        }

    monkeypatch.setattr(llm_gateway, "companion_respond", fake_multi_intent)

    res = client.post(
        "persona/companion/messages",
        headers=headers,
        json={
            "message": "今天搞懂了 Redis 看门狗，另外我在杭州，签名改成热爱写代码的独立开发者，还做了 Meridian 伴侣项目",
            "image_media_ids": [img["id"]],
        },
    )
    assert res.status_code == 201, res.text
    turn = res.json()
    assert len(turn["user_message"]["images"]) == 1
    assistant_msg = turn["assistant_message"]
    cards = assistant_msg["action_cards"]
    assert len(cards) == 3
    assert all(c["status"] == "PENDING" for c in cards)

    # Verify persisted GET order keeps user before assistant
    persisted = client.get("persona/companion/messages", headers=headers).json()
    assert [m["role"] for m in persisted[:2]] == ["user", "assistant"]

    # Gate check: nothing written to formal tables before explicit APPLY
    assert client.get("persona/logs", headers=headers).json() == []
    prof_before = client.get("persona", headers=headers).json()
    assert prof_before["city"] is None
    assert prof_before["projects"] == []

    # APPLY card 1 (GROWTH_LOG) -> creates prep_log with attached image
    log_card = next(c for c in cards if c["intent"] == "GROWTH_LOG")
    r1 = client.post(
        f"persona/companion/messages/{assistant_msg['id']}/cards/{log_card['card_id']}",
        headers=headers,
        json={"action": "APPLY"},
    )
    assert r1.status_code == 200
    logs = client.get("persona/logs", headers=headers).json()
    assert len(logs) == 1
    assert [i["id"] for i in logs[0]["images"]] == [img["id"]]

    # Duplicate APPLY on already-APPLIED card -> 409
    dup = client.post(
        f"persona/companion/messages/{assistant_msg['id']}/cards/{log_card['card_id']}",
        headers=headers,
        json={"action": "APPLY"},
    )
    assert dup.status_code == 409

    # APPLY card 2 (PROFILE_UPDATE) with edited_payload -> updates profile & increments revision
    prof_card = next(c for c in cards if c["intent"] == "PROFILE_UPDATE")
    r2 = client.post(
        f"persona/companion/messages/{assistant_msg['id']}/cards/{prof_card['card_id']}",
        headers=headers,
        json={"action": "APPLY", "edited_payload": {"city": "上海"}},
    )
    assert r2.status_code == 200
    prof_after = client.get("persona", headers=headers).json()
    assert prof_after["city"] == "上海"
    assert prof_after["bio"] == "热爱写代码的独立开发者"
    assert prof_after["revision"] == 1

    # DISMISS card 3 (PROJECT_ADD) -> formal projects stay empty
    proj_card = next(c for c in cards if c["intent"] == "PROJECT_ADD")
    r3 = client.post(
        f"persona/companion/messages/{assistant_msg['id']}/cards/{proj_card['card_id']}",
        headers=headers,
        json={"action": "DISMISS"},
    )
    assert r3.status_code == 200
    updated_cards = {c["card_id"]: c["status"] for c in r3.json()["action_cards"]}
    assert updated_cards[log_card["card_id"]] == "APPLIED"
    assert updated_cards[prof_card["card_id"]] == "APPLIED"
    assert updated_cards[proj_card["card_id"]] == "DISMISSED"
    assert client.get("persona", headers=headers).json()["projects"] == []

    # Test PROJECT_UPDATE card targeting an existing confirmed project
    proj_create = client.post(
        "persona/projects",
        headers=headers,
        json={"name": "旧项目名", "description": "初版描述", "auto_confirm": True},
    )
    assert proj_create.status_code == 201
    proj_id = client.get("persona", headers=headers).json()["projects"][0]["id"]

    async def fake_project_update(_ctx):
        return {
            "reply": "已为你准备好项目更新草稿。",
            "action_cards": [
                {
                    "intent": "PROJECT_UPDATE",
                    "summary": "更新项目描述",
                    "target_project_id": proj_id,
                    "payload": {"description": "升级后的架构描述", "tech_stack": ["Python", "PostgreSQL"]},
                }
            ],
        }

    monkeypatch.setattr(llm_gateway, "companion_respond", fake_project_update)
    t2 = client.post(
        "persona/companion/messages",
        headers=headers,
        json={"message": "帮我把旧项目描述改成升级后的架构描述，加上 Python 和 PostgreSQL"},
    )
    assert t2.status_code == 201
    upd_msg = t2.json()["assistant_message"]
    upd_card = upd_msg["action_cards"][0]
    assert upd_card["target_project_id"] == proj_id

    r4 = client.post(
        f"persona/companion/messages/{upd_msg['id']}/cards/{upd_card['card_id']}",
        headers=headers,
        json={"action": "APPLY"},
    )
    assert r4.status_code == 200
    proj_now = client.get("persona", headers=headers).json()["projects"][0]
    assert proj_now["description"] == "升级后的架构描述"
    assert proj_now["tech_stack"] == ["Python", "PostgreSQL"]


def test_companion_qa_dirty_llm_fallback_and_validation(client, monkeypatch):
    headers = _register(client)
    seen_contexts = []

    async def fake_qa(ctx):
        seen_contexts.append(ctx)
        return {
            "reply": "Meridian 共有我的空间、名片与作品集、简历与岗位、模拟面试四个房间。",
            "action_cards": [],
        }

    monkeypatch.setattr(llm_gateway, "companion_respond", fake_qa)
    r_qa = client.post(
        "persona/companion/messages",
        headers=headers,
        json={"message": "这个网站怎么用？"},
    )
    assert r_qa.status_code == 201
    assert r_qa.json()["assistant_message"]["action_cards"] == []
    assert seen_contexts[0]["companion_name"] == "拾光"

    # Dirty LLM output -> sanitized cleanly to safe text, never 500
    async def fake_dirty(_ctx):
        return {
            "reply": "",
            "action_cards": [
                {"intent": "UNKNOWN", "payload": {}},
                {"intent": "PROJECT_UPDATE", "target_project_id": str(uuid4()), "payload": {"name": "越权"}},
                {"intent": "GROWTH_LOG", "payload": {"raw_content": "a"}},
            ],
        }

    monkeypatch.setattr(llm_gateway, "companion_respond", fake_dirty)
    r_dirty = client.post(
        "persona/companion/messages",
        headers=headers,
        json={"message": "随便聊聊"},
    )
    assert r_dirty.status_code == 201
    assert r_dirty.json()["assistant_message"]["action_cards"] == []
    assert len(r_dirty.json()["assistant_message"]["content"]) > 0

    # LLM unavailable -> 503 and does NOT persist orphan user message
    count_before = len(client.get("persona/companion/messages", headers=headers).json())

    async def fake_down(_ctx):
        raise llm_gateway.LLMUnavailable("模型超时")

    monkeypatch.setattr(llm_gateway, "companion_respond", fake_down)
    r_down = client.post(
        "persona/companion/messages",
        headers=headers,
        json={"message": "这条消息在模型挂了时不应该残留"},
    )
    assert r_down.status_code == 503
    assert len(client.get("persona/companion/messages", headers=headers).json()) == count_before

    # Validation boundaries -> 422
    assert client.post("persona/companion/messages", headers=headers, json={"message": "   "}).status_code == 422
    assert client.get("persona/companion/messages?limit=0", headers=headers).status_code == 422
    assert client.get("persona/companion/messages?limit=101", headers=headers).status_code == 422
    assert (
        client.post(
            f"persona/companion/messages/{uuid4()}/cards/{uuid4()}",
            headers=headers,
            json={"action": "DISMISS", "edited_payload": {"city": "北京"}},
        ).status_code
        == 422
    )


def test_companion_diy_name_tenant_isolation_and_clear_cleanup(client, monkeypatch):
    user_a = _register(client)
    user_b = _register(client)

    # DIY companion_name + reset to null
    r_name = client.post(
        "persona/intake",
        headers=user_a,
        json={"companion_name": "星标", "auto_confirm": True},
    )
    assert r_name.status_code == 201
    assert client.get("persona", headers=user_a).json()["companion_name"] == "星标"

    r_reset = client.post(
        "persona/intake",
        headers=user_a,
        json={"companion_name": None, "auto_confirm": True},
    )
    assert r_reset.status_code == 201
    assert client.get("persona", headers=user_a).json()["companion_name"] is None

    # Upload 2 images: img_chat_only (only in chat), img_shared (chat + applied to prep_log)
    img_chat_only = _upload_png(client, user_a)
    img_shared = _upload_png(client, user_a)

    async def fake_log_card(_ctx):
        return {
            "reply": "已整理成成长记录草稿。",
            "action_cards": [
                {
                    "intent": "GROWTH_LOG",
                    "summary": "记入时间轴",
                    "payload": {"raw_content": "带图成长记录测试，清空对话后须保留。"},
                }
            ],
        }

    monkeypatch.setattr(llm_gateway, "companion_respond", fake_log_card)

    # Turn 1 with chat-only image
    t1 = client.post(
        "persona/companion/messages",
        headers=user_a,
        json={"message": "看看这张草图", "image_media_ids": [img_chat_only["id"]]},
    )
    assert t1.status_code == 201
    msg1_id = t1.json()["assistant_message"]["id"]
    card1_id = t1.json()["assistant_message"]["action_cards"][0]["card_id"]

    # Turn 2 with shared image -> APPLY to prep_log
    t2 = client.post(
        "persona/companion/messages",
        headers=user_a,
        json={"message": "把这张图记到时间轴", "image_media_ids": [img_shared["id"]]},
    )
    assert t2.status_code == 201
    msg2_id = t2.json()["assistant_message"]["id"]
    card2_id = t2.json()["assistant_message"]["action_cards"][0]["card_id"]
    assert (
        client.post(
            f"persona/companion/messages/{msg2_id}/cards/{card2_id}",
            headers=user_a,
            json={"action": "APPLY"},
        ).status_code
        == 200
    )

    # Media referenced by companion_messages cannot be deleted directly -> 409
    assert client.delete(f"media/{img_chat_only['id']}", headers=user_a).status_code == 409

    # Cross-tenant isolation -> 404 / empty list
    assert client.get("persona/companion/messages", headers=user_b).json() == []
    assert (
        client.post(
            "persona/companion/messages",
            headers=user_b,
            json={"message": "越权引用", "image_media_ids": [img_chat_only["id"]]},
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"persona/companion/messages/{msg1_id}/cards/{card1_id}",
            headers=user_b,
            json={"action": "APPLY"},
        ).status_code
        == 404
    )

    # Clear companion messages -> 204; chat-only image cleaned up, log-referenced image & log preserved
    assert client.delete("persona/companion/messages", headers=user_a).status_code == 204
    assert client.get("persona/companion/messages", headers=user_a).json() == []
    assert client.get(f"media/{img_chat_only['id']}", headers=user_a).status_code == 404
    assert client.get(f"media/{img_shared['id']}", headers=user_a).status_code == 200
    assert len(client.get("persona/logs", headers=user_a).json()) == 1
