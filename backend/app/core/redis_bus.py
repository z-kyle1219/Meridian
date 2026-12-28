import json
import logging
import os
from uuid import UUID

from arq import create_pool as create_arq_redis_pool
from arq.connections import ArqRedis, RedisSettings
from redis.asyncio import Redis

from .config import load_env

logger = logging.getLogger(__name__)


def redis_url() -> str:
    load_env()
    return os.getenv("MERIDIAN_REDIS_URL", "redis://127.0.0.1:6379/0")


def redis_settings() -> RedisSettings:
    return RedisSettings.from_dsn(redis_url())


def create_redis() -> Redis:
    return Redis.from_url(redis_url(), decode_responses=True, socket_connect_timeout=2)


async def create_arq_pool() -> ArqRedis | None:
    try:
        return await create_arq_redis_pool(redis_settings())
    except Exception as exc:
        logger.warning("ARQ Redis pool unavailable (%s); falling back to DB compensation", type(exc).__name__)
        return None


def interview_channel(session_id: UUID) -> str:
    return f"meridian:interview:{session_id}"


async def enqueue_interview_turn(
    arq_pool: ArqRedis | None, user_id: UUID, session_id: UUID, turn_index: int
) -> bool:
    if arq_pool is None:
        return False
    job_id = f"interview:{session_id}:turn:{turn_index}"
    try:
        await arq_pool.enqueue_job(
            "evaluate_interview_turn",
            str(user_id),
            str(session_id),
            _job_id=job_id,
        )
        return True
    except Exception as exc:
        logger.warning("Failed to enqueue ARQ job %s (%s)", job_id, type(exc).__name__)
        return False


async def enqueue_interview_review(
    arq_pool: ArqRedis | None, user_id: UUID, session_id: UUID
) -> bool:
    if arq_pool is None:
        return False
    job_id = f"interview-review:{session_id}"
    try:
        await arq_pool.enqueue_job(
            "extract_interview_review",
            str(user_id),
            str(session_id),
            _job_id=job_id,
        )
        return True
    except Exception as exc:
        logger.warning("Failed to enqueue ARQ review job %s (%s)", job_id, type(exc).__name__)
        return False


async def publish_interview_event(
    redis_client: Redis | None, session_id: UUID, event_type: str, turn_index: int
) -> bool:
    if redis_client is None:
        return False
    payload = json.dumps(
        {"session_id": str(session_id), "turn_index": turn_index, "type": event_type}
    )
    try:
        await redis_client.publish(interview_channel(session_id), payload)
        return True
    except Exception as exc:
        logger.warning("Failed to publish Redis event for %s (%s)", session_id, type(exc).__name__)
        return False
