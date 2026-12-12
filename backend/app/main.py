from __future__ import annotations

from contextlib import asynccontextmanager
import os
import re
from time import perf_counter
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from .db import init_db
from .routers import health_router, router
from .tracing import logger, request_id


def _cors_origin_pattern() -> str:
    configured_origins = [
        origin.strip()
        for origin in os.getenv("CORS_ORIGINS", "").split(",")
        if origin.strip()
    ]
    local_frontend = r"https?://(?:localhost|127\.0\.0\.1)(?::\d+)?"
    if configured_origins:
        allowed_origins = "|".join(re.escape(origin) for origin in configured_origins)
        return rf"^(?:{allowed_origins})$"
    return rf"^(?:{local_frontend})$"


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="AI-Job-Hunter API",
    version="0.1.0",
    description="Minimal FastAPI foundation for the hackathon MVP.",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=_cors_origin_pattern(),
    # PUT 是 /profiles/{id}/personal-info 用的；Authorization 是登录后每个请求都要带的
    allow_methods=["GET", "POST", "PUT", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
    expose_headers=["X-Request-ID"],
)


@app.middleware("http")
async def trace_request(request: Request, call_next):
    correlation_id = uuid4().hex
    token = request_id.set(correlation_id)
    started = perf_counter()
    status = 500
    try:
        response = await call_next(request)
        status = response.status_code
        response.headers["X-Request-ID"] = correlation_id
        return response
    finally:
        route = request.scope.get("route")
        logger.info(
            "http request_id=%s method=%s route=%s status=%s duration_ms=%.1f",
            correlation_id, request.method, getattr(route, "path", "-"),
            status, (perf_counter() - started) * 1000,
        )
        request_id.reset(token)


app.include_router(router, prefix="/api/v1", tags=["resources"])
app.include_router(health_router)
