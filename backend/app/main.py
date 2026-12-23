import asyncio
from contextlib import asynccontextmanager

from asyncpg import PostgresError
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from .core.database import create_pool


@asynccontextmanager
async def lifespan(app: FastAPI):
    engine = create_pool()
    app.state.engine = engine
    try:
        yield
    finally:
        await engine.dispose()


app = FastAPI(title="Meridian", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173",
                   "http://localhost:3000", "http://127.0.0.1:3000"],
    allow_methods=["GET", "POST", "PUT", "PATCH", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
)


@app.get("/health")
async def health(request: Request, response: Response):
    try:
        async with asyncio.timeout(5):
            async with request.app.state.engine.connect() as conn:
                if await conn.scalar(text("SELECT 1")) == 1:
                    return {"status": "ok", "database": "up"}
    except (OSError, SQLAlchemyError, PostgresError):
        pass
    response.status_code = 503
    return {"status": "unavailable", "database": "down"}
