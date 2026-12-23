import os

from sqlalchemy import URL, make_url


def database_url() -> URL:
    raw = os.getenv("MERIDIAN_DATABASE_URL")
    if raw:
        url = make_url(raw)
        if url.drivername != "postgresql+asyncpg" or not url.database:
            raise ValueError("Expected a postgresql+asyncpg database URL")
        return url
    return URL.create(
        "postgresql+asyncpg", username="meridian",
        password=os.environ["POSTGRES_PASSWORD"],
        host="127.0.0.1", port=int(os.getenv("MERIDIAN_PG_PORT", "5432")), database="meridian",
    )
