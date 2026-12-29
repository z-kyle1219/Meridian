import asyncio
import logging

from sqlalchemy import text

from ..modules.persona import memories

logger = logging.getLogger(__name__)


async def run_memory_extractor(factory, stop: asyncio.Event):
    """Embedded worker loop extracting memory candidates from pending prep_logs."""
    while not stop.is_set():
        pending = []
        try:
            async with factory() as db:
                exists = await db.scalar(text("SELECT to_regclass('prep_logs') IS NOT NULL"))
                if exists:
                    pending = await memories.pending_logs(db)
            for actor, log_id in pending:
                if stop.is_set():
                    return
                try:
                    await memories.extract_log(factory, actor, log_id)
                except Exception:
                    logger.exception("Prep log extraction loop error for %s", log_id)
        except Exception:
            logger.exception("Prep log worker poll failed")
        try:
            await asyncio.wait_for(stop.wait(), timeout=0.4 if pending else 1.5)
        except TimeoutError:
            pass
