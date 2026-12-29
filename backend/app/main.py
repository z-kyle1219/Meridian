import asyncio
import os
from uuid import uuid4
from contextlib import asynccontextmanager

from asyncpg import PostgresError
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from .core.database import create_pool, create_session_factory
from .core import redis_bus
from .routes import router
from .workers.repo_scan import run_worker
from .workers.interview import run_interviews
from .workers.memory_extract import run_memory_extractor


@asynccontextmanager
async def lifespan(app: FastAPI):
    engine = create_pool()
    redis_client = redis_bus.create_redis()
    arq_pool = await redis_bus.create_arq_pool()
    app.state.engine = engine
    app.state.session_factory = create_session_factory(engine)
    app.state.redis = redis_client
    app.state.arq_pool = arq_pool
    stop = asyncio.Event()
    tasks = [asyncio.create_task(run_worker(app.state.session_factory, stop))]
    if os.getenv("MERIDIAN_EMBEDDED_WORKER", "1") != "0":
        tasks.append(asyncio.create_task(
            run_interviews(
                app.state.session_factory,
                stop,
                redis_client=redis_client,
                arq_pool=arq_pool,
            )
        ))
        tasks.append(asyncio.create_task(
            run_memory_extractor(app.state.session_factory, stop)
        ))
    try:
        yield
    finally:
        stop.set()
        await asyncio.gather(*tasks)
        if arq_pool is not None:
            await arq_pool.aclose()
        await redis_client.aclose()
        await engine.dispose()


app = FastAPI(title="Meridian", lifespan=lifespan)
app.include_router(router, prefix="/api/v1")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:18141",
        "http://localhost:18141",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_methods=["GET", "POST", "PUT", "PATCH", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
)


@app.exception_handler(RequestValidationError)
@app.exception_handler(HTTPException)
async def api_error(request: Request, exc: Exception):
    if isinstance(exc, HTTPException):
        status, message = exc.status_code, exc.detail
    else:
        status, message = 422, "请检查邮箱、密码长度及资料格式"
    return JSONResponse(status_code=status, content={
        "code": f"HTTP_{status}", "message": message, "request_id": str(uuid4())
    })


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
