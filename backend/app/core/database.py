from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from .config import database_url


def create_pool() -> AsyncEngine:
    return create_async_engine(
        database_url(), pool_size=3, max_overflow=2, pool_timeout=3,
        pool_pre_ping=True, connect_args={"timeout": 3},
    )
