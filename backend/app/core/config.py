import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import URL, make_url

_REPO_ROOT = Path(__file__).resolve().parents[3]


def load_env() -> None:
    """Load .env and .env.meridian.local defaults without overriding explicit env vars."""
    for name in (".env", ".env.meridian.local"):
        env_file = _REPO_ROOT / name
        if env_file.is_file():
            load_dotenv(env_file, override=False)


def database_url() -> URL:
    raw = os.getenv("MERIDIAN_DATABASE_URL")
    if raw:
        url = make_url(raw)
        if url.drivername != "postgresql+asyncpg" or not url.database:
            raise ValueError("Expected a postgresql+asyncpg database URL")
        return url
    load_env()
    return URL.create(
        "postgresql+asyncpg",
        username="meridian",
        password=os.environ["POSTGRES_PASSWORD"],
        host="127.0.0.1",
        port=int(os.getenv("MERIDIAN_PG_PORT", "5432")),
        database="meridian",
    )


def auth_secret() -> str:
    load_env()
    secret = os.getenv("MERIDIAN_AUTH_SECRET")
    if not secret or len(secret) < 32:
        raise ValueError("MERIDIAN_AUTH_SECRET must contain at least 32 characters")
    return secret
