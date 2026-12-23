import asyncio
from concurrent.futures import ThreadPoolExecutor
import os
from uuid import uuid4

from fastapi.testclient import TestClient
import pymupdf as fitz
import pytest
from sqlalchemy import text

from backend.app.core import llm_gateway
from backend.app.core.auth import Credentials, Registration, clean_email
from backend.app.core.config import database_url
from backend.app.core.database import create_pool, create_session_factory
from backend.app.core.security import read_token
from backend.app.main import app
from backend.app.modules.persona import service as persona_service
from backend.app.modules.persona.schemas import ChatIntake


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
    result = api.post("persona/intake", json=fields, headers=headers)
    assert result.status_code == 201
    body = result.json()
    candidate = body["candidates"][0]
    assert candidate["payload"] == fields
    assert candidate["evidence"]["source_id"] == body["intake_id"]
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
    assert saved["projects"] == []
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
    assert (
        client.post("persona/decisions", headers=headers, json={"revision": 1, "decisions": [stale]}).status_code
        == 409
    )
    assert client.get("persona", headers=headers).json()["revision"] == 1


def test_unified_chat_two_turns_to_confirmed_profile_and_projects(client, monkeypatch):
    _, headers = register(client)
    uid = read_token(headers["Authorization"].split()[1])

    async def fake_extract(message: str):
        if "北邮" in message:
            return {
                "profile": {
                    "school": "北京邮电大学",
                    "major": "软件工程",
                    "grade": "大三",
                    "city": "北京",
                    "github_url": "github.com/bupt-dev",
                    "target_directions": "后端开发、分布式系统",
                },
                "projects": [],
            }
        return {
            "profile": {},
            "projects": [
                {
                    "name": "校园高并发选课网关",
                    "role": "后端负责人",
                    "description": "负责选课高峰流量削峰与幂等选课接口",
                    "tech_stack": ["Go", "Redis", "PostgreSQL"],
                    "actions": ["设计 Redis Lua 预扣名额", "实现异步落库与失败补偿"],
                    "metrics": {"峰值 QPS": "3200"},
                }
            ],
        }

    monkeypatch.setattr(persona_service, "extract_intake", fake_extract)

    turn1 = client.post(
        "persona/intake",
        headers=headers,
        json={"chat": {"turn": 1, "message": "我是北邮软件工程大三学生，想找北京后端开发实习"}},
    )
    assert turn1.status_code == 201
    t1_body = turn1.json()
    assert len(t1_body["candidates"]) == 1
    prof_cand = t1_body["candidates"][0]
    assert prof_cand["kind"] == "PROFILE"
    assert prof_cand["evidence"]["source_type"] == "CHAT"
    assert prof_cand["payload"]["github_url"] == "https://github.com/bupt-dev"
    assert prof_cand["payload"]["target_directions"] == ["后端开发", "分布式系统"]

    turn2 = client.post(
        "persona/intake",
        headers=headers,
        json={"chat": {"turn": 2, "message": "我做过校园高并发选课网关，用 Go 和 Redis 支撑 3200 QPS"}},
    )
    assert turn2.status_code == 201
    t2_body = turn2.json()
    assert len(t2_body["candidates"]) == 1
    proj_cand = t2_body["candidates"][0]
    assert proj_cand["kind"] == "PROJECT"
    assert proj_cand["evidence"]["source_type"] == "CHAT"
    assert proj_cand["evidence"]["item_key"] == "project:0"

    # Before confirmation, formal profile and projects must stay empty
    before = client.get("persona", headers=headers).json()
    assert before["school"] is None
    assert before["projects"] == []
    assert before["pending_count"] == 2

    # Confirm both PROFILE and edited PROJECT in one atomic batch
    confirmed = client.post(
        "persona/decisions",
        headers=headers,
        json={
            "revision": 0,
            "decisions": [
                {
                    "id": prof_cand["id"],
                    "kind": "PROFILE",
                    "action": "CONFIRM",
                    "edited_payload": {"city": "上海"},
                },
                {
                    "id": proj_cand["id"],
                    "kind": "PROJECT",
                    "action": "CONFIRM",
                    "edited_payload": {
                        "name": "校园高并发选课网关 v2",
                        "metrics": {"峰值 QPS": "3500"},
                    },
                },
            ],
        },
    )
    assert confirmed.status_code == 200
    profile = confirmed.json()
    assert profile["revision"] == 1
    assert profile["pending_count"] == 0
    assert profile["school"] == "北京邮电大学"
    assert profile["city"] == "上海"
    assert len(profile["projects"]) == 1
    project = profile["projects"][0]
    assert project["name"] == "校园高并发选课网关 v2"
    assert project["tech_stack"] == ["Go", "Redis", "PostgreSQL"]
    assert project["metrics"] == {"峰值 QPS": "3500"}
    assert profile["persona_snapshot"]["projects"][0]["name"] == "校园高并发选课网关 v2"

    # Verify DB foreign key source_change_id links project -> profile_changes
    async def check_fk():
        engine = create_pool()
        try:
            factory = create_session_factory(engine)
            async with factory() as db:
                row = (
                    await db.execute(
                        text(
                            "SELECT p.source_change_id, c.target_id, c.confirmation_status "
                            "FROM projects p JOIN profile_changes c "
                            "ON p.user_id = c.user_id AND p.source_change_id = c.id "
                            "WHERE p.user_id = :uid"
                        ),
                        {"uid": uid},
                    )
                ).mappings().one()
                assert str(row["source_change_id"]) == proj_cand["id"]
                assert str(row["target_id"]) == project["id"]
                assert row["confirmation_status"] == "CONFIRMED"
        finally:
            await engine.dispose()

    asyncio.run(check_fk())


def test_pdf_text_and_scanned_ocr_end_to_end_via_http(client, monkeypatch):
    _, headers = register(client)

    # 1. Text PDF (>= 50 chars) should use text_extractor, never vision
    doc = fitz.open()
    page = doc.new_page()
    page.insert_htmlbox(
        fitz.Rect(40, 40, 520, 300),
        "华中科技大学计算机科学与技术专业大三学生，求职深圳后端开发实习。"
        "代表项目 Meridian 智能求职工作台：使用 Python、FastAPI 与 PostgreSQL 构建异步服务与候选确认状态机。",
    )
    text_pdf = doc.tobytes()
    doc.close()

    async def fake_text_extractor(extracted: str):
        assert len(extracted.strip()) >= 50
        return {
            "profile": {"school": "华中科技大学", "city": "深圳"},
            "projects": [
                {
                    "name": "Meridian 智能求职工作台",
                    "role": "核心开发",
                    "description": "异步求职档案与面试复盘平台",
                    "tech_stack": "Python, FastAPI, PostgreSQL",
                    "actions": ["实现候选确认事务与乐观并发锁"],
                    "metrics": {},
                }
            ],
        }

    async def forbid_vision(_images):
        raise AssertionError("text PDF must not invoke vision API")

    monkeypatch.setattr(persona_service, "extract_intake", fake_text_extractor)
    monkeypatch.setattr(persona_service, "extract_profile_images", forbid_vision)

    res_text = client.post(
        "persona/intake",
        headers=headers,
        files={"file": ("resume.pdf", text_pdf, "application/pdf")},
    )
    assert res_text.status_code == 201
    body_text = res_text.json()
    assert body_text["used_ocr"] is False
    assert "华中科技大学" in body_text["extracted_text"]
    assert {c["kind"] for c in body_text["candidates"]} == {"PROFILE", "PROJECT"}

    # 2. Scanned/blank PDF (< 50 chars) must fall back to page-by-page vision API
    blank_doc = fitz.open()
    blank_doc.new_page()
    blank_doc.new_page()
    scanned_pdf = blank_doc.tobytes()
    blank_doc.close()

    async def fake_vision_extractor(images: list[bytes]):
        assert len(images) == 2
        assert all(img.startswith(b"\x89PNG") for img in images)
        return {
            "extracted_text": "扫描件识别原文：上海交通大学 软件工程",
            "profile": {"school": "上海交通大学", "major": "软件工程"},
            "projects": [],
        }

    monkeypatch.setattr(persona_service, "extract_profile_images", fake_vision_extractor)

    res_ocr = client.post(
        "persona/intake",
        headers=headers,
        files={"file": ("scanned.pdf", scanned_pdf, "application/pdf")},
    )
    assert res_ocr.status_code == 201
    body_ocr = res_ocr.json()
    assert body_ocr["used_ocr"] is True
    assert body_ocr["extracted_text"] == "扫描件识别原文：上海交通大学 软件工程"
    assert body_ocr["candidates"][0]["payload"]["school"] == "上海交通大学"

    # 3. User edits OCR text in UI and triggers re-extraction
    res_reextract = client.post(
        "persona/intake",
        headers=headers,
        json={
            "raw_text": "修正后的简历原文，超过五十个字符的详细描述用于重新提取档案与项目卡片信息，华中科技大学计算机科学与技术专业大三学生。",
            "source_type": "RESUME_PDF",
        },
    )
    assert res_reextract.status_code == 201
    assert len(res_reextract.json()["candidates"]) == 2


def test_dirty_llm_output_sanitization_never_500s(client, monkeypatch):
    _, headers = register(client)

    async def dirty_extractor(_msg: str):
        return {
            "profile": {
                "school": "  浙江大学  ",
                "major": "无",
                "grade": "",
                "city": "null",
                "github_url": "not a valid url at all",
                "target_directions": ["后端开发", "", "无", "后端开发"],
                "campus_experiences": "ACM 校赛金奖\n\n开源社团负责人",
            },
            "projects": [
                {"name": "", "description": "缺少名字的脏项目应被跳过"},
                {
                    "title": "分布式任务调度器",
                    "role": "暂无",
                    "summary": "基于 Redis Stream 的轻量任务队列",
                    "tech_stack": "Python、Redis",
                    "responsibilities": ["实现消费者组与死信重试"],
                    "metrics": ["吞吐量: 1800 jobs/s", "无效格式项"],
                },
            ],
        }

    monkeypatch.setattr(persona_service, "extract_intake", dirty_extractor)
    res = client.post(
        "persona/intake",
        headers=headers,
        json={"turn": 1, "message": "浙大同学介绍"},
    )
    assert res.status_code == 201
    candidates = res.json()["candidates"]
    assert len(candidates) == 2
    prof = next(c for c in candidates if c["kind"] == "PROFILE")["payload"]
    proj = next(c for c in candidates if c["kind"] == "PROJECT")["payload"]

    assert prof == {
        "school": "浙江大学",
        "target_directions": ["后端开发"],
        "campus_experiences": ["ACM 校赛金奖", "开源社团负责人"],
    }
    assert proj == {
        "name": "分布式任务调度器",
        "role": None,
        "description": "基于 Redis Stream 的轻量任务队列",
        "tech_stack": ["Python", "Redis"],
        "actions": ["实现消费者组与死信重试"],
        "metrics": {"吞吐量": "1800 jobs/s"},
    }

    # Completely vague message producing zero facts must not create empty unconfirmable candidate
    async def empty_extractor(_msg: str):
        return {"profile": {"school": "未知"}, "projects": []}

    monkeypatch.setattr(persona_service, "extract_intake", empty_extractor)
    empty_res = client.post(
        "persona/intake",
        headers=headers,
        json={"turn": 1, "message": "你好呀"},
    )
    assert empty_res.status_code == 201
    assert empty_res.json()["candidates"] == []


def test_chat_without_model_returns_manual_fallback(monkeypatch):
    async def unavailable(_message):
        raise llm_gateway.LLMUnavailable("请手动填写")

    from fastapi import HTTPException

    with pytest.raises(HTTPException) as error:
        asyncio.run(persona_service.chat_intake(ChatIntake(turn=1, message="我是软件工程学生"), unavailable))
    assert error.value.status_code == 503


def test_project_rejection_and_kind_guard(client):
    _, headers = register(client)
    response = client.post(
        "persona/projects",
        headers=headers,
        json={"name": "Aurora", "tech_stack": ["Python"], "actions": ["实现鉴权"]},
    )
    assert response.status_code == 201
    candidate = response.json()["candidate"]
    assert candidate["kind"] == "PROJECT"

    # Mismatched kind (e.g. PROFILE sent for PROJECT candidate) must fail with 422
    wrong_kind = client.post(
        "persona/decisions",
        headers=headers,
        json={
            "revision": 0,
            "decisions": [{"id": candidate["id"], "kind": "PROFILE", "action": "CONFIRM"}],
        },
    )
    assert wrong_kind.status_code == 422

    # Rejecting project must not increment revision or write project row
    decision = client.post(
        "persona/decisions",
        headers=headers,
        json={
            "revision": 0,
            "decisions": [{"id": candidate["id"], "kind": "PROJECT", "action": "REJECT"}],
        },
    )
    assert decision.status_code == 200
    assert decision.json()["revision"] == 0
    assert decision.json()["projects"] == []


def test_email_normalization_and_typo_rejection(client):
    from pydantic import ValidationError

    typos = (
        "",
        "   ",
        "test",
        "123456",
        "abc@",
        "@.com",
        "a@.com",
        "test@.",
        "a@b.",
        "a@b..",
        "a@@b.com",
        "a b@c.com",
        "a@b.c",
        "a@b.c0m",
        "a@b..com",
        "a@-b.com",
        "a@b-.com",
        ".a@b.com",
        "a.@b.com",
        "a..b@c.com",
        "a@b.com/x",
    )
    for bad in typos:
        with pytest.raises(ValidationError):
            Registration(email=bad, password="example-password")
        with pytest.raises(ValidationError):
            Credentials(email=bad, password="example-password")

    for good in (
        "  Buyer@Example.COM ",
        "first.last+tag@sub.example.org",
        "张三@例子.公司",
    ):
        assert clean_email(good) == good.strip().lower()

    assert client.post("auth/register", json={"email": "a@.com", "password": uuid4().hex}).status_code == 422
    password = uuid4().hex
    mixed_email = f"  Student.{uuid4().hex[:8]}@Example.ORG  "
    reg = client.post("auth/register", json={"email": mixed_email, "password": password})
    assert reg.status_code == 201
    login = client.post("auth/login", json={"email": mixed_email.strip().lower(), "password": password})
    assert login.status_code == 200
