import asyncio
import logging

from sqlalchemy import text

from ..modules.interview import service

logger = logging.getLogger(__name__)


async def run_interviews(factory, stop):
    while not stop.is_set():
        pending = []
        try:
            async with factory() as db:
                exists = await db.scalar(text("SELECT to_regclass('interview_turns') IS NOT NULL"))
                pending = await service.pending(db) if exists else []
            for actor, sid in pending:
                if stop.is_set():
                    return
                try:
                    await service.process(factory, actor, sid)
                except Exception:
                    logger.warning("Interview evaluation retry pending for %s", sid)
        except Exception as exc:
            logger.warning("Interview worker poll failed (%s)", type(exc).__name__)
        try:
            await asyncio.wait_for(stop.wait(), timeout=2 if not pending else 5)
        except TimeoutError:
            pass
