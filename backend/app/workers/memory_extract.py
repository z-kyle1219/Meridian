import asyncio
import logging

from sqlalchemy import text

from ..modules.persona import memories

logger = logging.getLogger(__name__)


async def run_memory_extractor(factory, stop: asyncio.Event):
    """Embedded worker loop extracting memory candidates and computing 1024-d embeddings."""
    while not stop.is_set():
        pending_logs = []
        pending_embeds = []
        try:
            async with factory() as db:
                logs_exists = await db.scalar(text("SELECT to_regclass('prep_logs') IS NOT NULL"))
                mems_exists = await db.scalar(text("SELECT to_regclass('prep_memories') IS NOT NULL"))
                if logs_exists:
                    pending_logs = await memories.pending_logs(db)
                if mems_exists:
                    pending_embeds = await memories.pending_embeddings(db)
            for actor, log_id in pending_logs:
                if stop.is_set():
                    return
                try:
                    await memories.extract_log(factory, actor, log_id)
                except Exception:
                    logger.exception("Prep log extraction loop error for %s", log_id)
            for actor, mem_id in pending_embeds:
                if stop.is_set():
                    return
                try:
                    await memories.embed_memory(factory, actor, mem_id)
                except Exception:
                    logger.exception("Memory embedding loop error for %s", mem_id)
        except Exception:
            logger.exception("Prep log worker poll failed")
        try:
            await asyncio.wait_for(
                stop.wait(), timeout=0.4 if (pending_logs or pending_embeds) else 1.5
            )
        except TimeoutError:
            pass
