import asyncio
import json
import logging

from sqlalchemy import text

from ..modules.persona.scanner import ScanError, scan, upload_path

logger = logging.getLogger(__name__)


async def run_scan_once(factory):
    async with factory.begin() as db:
        job = (
            await db.execute(
                text("""
                    UPDATE project_repos SET scan_status='PROCESSING',
                        lease_until=now()+interval '120 seconds', attempts=attempts+1
                    WHERE id=(SELECT id FROM project_repos WHERE scan_status='PENDING'
                        OR (scan_status='PROCESSING' AND lease_until<=now())
                        ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED)
                    RETURNING id, source_type, repo_url, attempts
                """)
            )
        ).first()
    if job is None:
        return False

    facts, flags = [], []
    failed = False
    try:
        if job.attempts > 3:
            raise ScanError("RETRY_LIMIT", "扫描多次中断，请重新绑定仓库")
        facts, flags = await asyncio.to_thread(scan, job.id, job.source_type, job.repo_url)
    except ScanError as exc:
        failed = True
        flags = [{"code": exc.code, "message": str(exc)}]
    except Exception:
        failed = True
        flags = [{"code": "SCAN_FAILED", "message": "无法读取仓库或 ZIP，请检查来源后重试"}]

    async with factory.begin() as db:
        saved = await db.scalar(
            text("""
                UPDATE project_repos SET scan_status=:status, lease_until=NULL,
                    scanned_at=now(), ast_skeleton=CAST(:facts AS jsonb),
                    code_red_flags=CAST(:flags AS jsonb)
                WHERE id=:id AND attempts=:attempts AND lease_until>now()
                RETURNING id
            """),
            dict(
                id=job.id,
                attempts=job.attempts,
                status="FAILED" if failed else "DONE",
                facts=json.dumps(facts),
                flags=json.dumps(flags),
            ),
        )
    if saved and job.source_type == "ZIP_UPLOAD":
        upload_path(job.id).unlink(missing_ok=True)
    return True


async def run_worker(factory, stop):
    while not stop.is_set():
        try:
            if await run_scan_once(factory):
                continue
        except Exception:
            logger.warning("Repository scan worker could not complete its current operation")
        try:
            await asyncio.wait_for(stop.wait(), timeout=1)
        except TimeoutError:
            pass
