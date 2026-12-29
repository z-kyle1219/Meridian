import asyncio
import logging
from uuid import UUID

from arq import cron
from sqlalchemy import text

from ..core.auth import Actor
from ..core.database import create_pool, create_session_factory
from ..core.redis_bus import (
    create_redis,
    enqueue_interview_review,
    enqueue_interview_turn,
    redis_settings,
)
from ..modules.interview import service

logger = logging.getLogger(__name__)


async def evaluate_interview_turn(ctx: dict, user_id: str, session_id: str) -> None:
    """ARQ task: evaluate one pending interview turn and publish Redis Pub/Sub update."""
    await service.process(
        ctx["session_factory"],
        Actor(user_id=UUID(user_id)),
        UUID(session_id),
        redis_client=ctx.get("redis_client"),
        arq_pool=ctx.get("redis"),
    )


async def extract_interview_review(ctx: dict, user_id: str, session_id: str) -> None:
    """ARQ task: idempotently extract blind-spot candidates from a closed interview session."""
    await service.extract_review(
        ctx["session_factory"],
        Actor(user_id=UUID(user_id)),
        UUID(session_id),
        redis_client=ctx.get("redis_client"),
    )


async def requeue_pending_interviews(ctx: dict) -> int:
    """ARQ cron compensation: re-enqueue pending turns and closed sessions needing review extraction."""
    factory = ctx["session_factory"]
    arq_pool = ctx.get("redis")
    async with factory() as db:
        exists = await db.scalar(text("SELECT to_regclass('interview_turns') IS NOT NULL"))
        if not exists:
            return 0
        rows = (await db.execute(text("""
            SELECT s.user_id, s.id, t.turn_index
            FROM mock_sessions s JOIN interview_turns t ON t.session_id=s.id
            WHERE s.ended_at IS NULL
              AND t.answered_at IS NOT NULL
              AND t.critic_verdict IS NULL
              AND t.eval_attempts < :max_attempts
            ORDER BY t.answered_at LIMIT 16
        """), {"max_attempts": service.MAX_EVAL_ATTEMPTS})).all()
        reviews = await service.pending_reviews(db)
    count = 0
    for uid, sid, turn_index in rows:
        if await enqueue_interview_turn(arq_pool, uid, sid, turn_index):
            count += 1
    for actor, sid in reviews:
        if await enqueue_interview_review(arq_pool, actor.user_id, sid):
            count += 1
    return count


async def startup(ctx: dict) -> None:
    engine = create_pool()
    ctx["engine"] = engine
    ctx["session_factory"] = create_session_factory(engine)
    ctx["redis_client"] = create_redis()


async def shutdown(ctx: dict) -> None:
    redis_client = ctx.get("redis_client")
    if redis_client is not None:
        await redis_client.aclose()
    engine = ctx.get("engine")
    if engine is not None:
        await engine.dispose()


class WorkerSettings:
    """Run standalone ARQ worker via: python -m arq backend.app.workers.interview.WorkerSettings"""

    functions = [evaluate_interview_turn, extract_interview_review]
    cron_jobs = [cron(requeue_pending_interviews, second={0, 30})]
    on_startup = startup
    on_shutdown = shutdown
    redis_settings = redis_settings()


async def run_interviews(factory, stop, redis_client=None, arq_pool=None):
    """Embedded worker/compensator loop for single-process local dev and contract tests."""
    while not stop.is_set():
        pending = []
        reviews = []
        try:
            async with factory() as db:
                exists = await db.scalar(text("SELECT to_regclass('interview_turns') IS NOT NULL"))
                if exists:
                    pending = await service.pending(db)
                    spots_exists = await db.scalar(text("SELECT to_regclass('blind_spots') IS NOT NULL"))
                    reviews = await service.pending_reviews(db) if spots_exists else []
            for actor, sid in pending:
                if stop.is_set():
                    return
                try:
                    await service.process(
                        factory, actor, sid, redis_client=redis_client, arq_pool=arq_pool
                    )
                except Exception:
                    logger.warning("Interview evaluation attempt failed for %s", sid, exc_info=True)
            for actor, sid in reviews:
                if stop.is_set():
                    return
                try:
                    await service.extract_review(factory, actor, sid, redis_client=redis_client)
                except Exception:
                    logger.warning("Interview review extraction failed for %s", sid, exc_info=True)
        except Exception:
            logger.exception("Interview worker poll failed")
        try:
            await asyncio.wait_for(stop.wait(), timeout=0.3 if (pending or reviews) else 1.5)
        except TimeoutError:
            pass
