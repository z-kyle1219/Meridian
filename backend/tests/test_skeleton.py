import asyncio
import os
import socket

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from backend.app.core.config import database_url
from backend.app.core.database import create_pool
from backend.app.main import app


def test_unavailable(monkeypatch):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        monkeypatch.setenv("MERIDIAN_DATABASE_URL",
                           f"postgresql+asyncpg://127.0.0.1:{port}/meridian_test")
        with TestClient(app) as client:
            response = client.get("/health")
            assert response.status_code == 503
            assert response.json() == {"status": "unavailable", "database": "down"}


@pytest.fixture
def test_db():
    if not os.getenv("MERIDIAN_DATABASE_URL") or database_url().database != "meridian_test":
        pytest.skip("requires migrated meridian_test database")


def test_health(test_db):
    with TestClient(app) as client:
        response = client.get("/health")
        assert response.status_code == 200
        assert response.json() == {"status": "ok", "database": "up"}


def test_schema(test_db):
    async def check():
        engine = create_pool()
        try:
            async with engine.connect() as conn:
                assert await conn.scalar(text("SELECT current_database()")) == "meridian_test"
                assert await conn.scalar(text("SELECT vector_dims('[1,2]'::vector)")) == 2
                await conn.execute(text(
                    "SELECT id, email, password_hash, nickname, created_at FROM users LIMIT 0"
                ))
        finally:
            await engine.dispose()

    asyncio.run(check())
