from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import text

from .scanner import ROLE_LABELS, _is_aux_path, build_scan_summary, classify_tier


def _clean_skeleton_for_view(ast_skeleton: list[dict]) -> list[dict]:
    """Ensure even legacy scanned rows strip _private symbols and auxiliary clutter when core exists."""
    core = [f for f in ast_skeleton if not _is_aux_path(f.get("path", ""))]
    working = core if core else list(ast_skeleton)
    cleaned: list[dict] = []
    for item in working:
        path = item.get("path", "")
        if not path:
            continue
        public_syms = [str(s) for s in (item.get("symbols") or []) if not str(s).startswith("_")]
        if not public_syms and path.endswith("__init__.py"):
            continue
        cleaned.append(
            {
                "path": path,
                "role": item.get("role") or ROLE_LABELS[classify_tier(path)],
                "symbols": public_syms or ["模块入口"],
                "stack": item.get("stack") or [],
                "tags": item.get("tags") or ["python"],
            }
        )
    return cleaned


async def check_capacity(db, user):
    count = await db.scalar(
        text("""
            SELECT count(*) FROM project_repos WHERE user_id=:uid
                AND created_at>now()-interval '1 minute'
        """),
        {"uid": user.user_id},
    )
    if count >= 5:
        raise HTTPException(429, "提交扫描过于频繁，请稍后重试")


async def create(db, user, project_id, source_type, source):
    return await db.scalar(
        text("""
            INSERT INTO project_repos(user_id,project_id,project_name,source_type,repo_url)
            SELECT user_id,id,name,:kind,:source FROM projects WHERE user_id=:uid AND id=:project
            RETURNING id
        """),
        dict(uid=user.user_id, project=project_id, kind=source_type, source=source),
    )


async def statuses(db, user, repo_id=None):
    query = """
        SELECT r.id AS repo_id, r.project_id, p.name AS project_name, p.tech_stack AS project_tech_stack,
               r.source_type, r.repo_url, r.scan_status, r.confirmation_status, r.scanned_at,
               r.ast_skeleton, r.code_red_flags,
               CASE WHEN r.scan_status='FAILED' THEN r.code_red_flags->0 END AS error
        FROM project_repos r
        JOIN projects p ON p.user_id = r.user_id AND p.id = r.project_id
        WHERE r.user_id=:uid
    """
    params = {"uid": user.user_id}
    if repo_id is not None:
        query += " AND r.id=:id"
        params["id"] = repo_id
    rows = (
        await db.execute(text(query + " ORDER BY r.created_at DESC, r.id DESC"), params)
    ).mappings().all()

    result = []
    for row in rows:
        skeleton = _clean_skeleton_for_view(row["ast_skeleton"] or [])
        summary = (
            build_scan_summary(
                row["ast_skeleton"] or [],
                row["project_tech_stack"] or [],
                row["code_red_flags"] or [],
            )
            if row["scan_status"] == "DONE"
            else None
        )
        result.append(
            {
                "repo_id": row["repo_id"],
                "project_id": row["project_id"],
                "project_name": row["project_name"],
                "source_type": row["source_type"],
                "repo_url": row["repo_url"],
                "scan_status": row["scan_status"],
                "confirmation_status": row["confirmation_status"],
                "scanned_at": row["scanned_at"],
                "summary": summary,
                "ast_skeleton": skeleton,
                "error": row["error"],
            }
        )
    return result


async def pending(db, user, ids=None):
    if ids is not None and len(ids) == 0:
        return []
    query = """
        SELECT r.id, r.project_id, p.name AS project_name, p.tech_stack AS project_tech_stack,
               r.source_type, r.repo_url, r.ast_skeleton, r.code_red_flags
        FROM project_repos r
        JOIN projects p ON p.user_id = r.user_id AND p.id = r.project_id
        WHERE r.user_id=:uid AND r.scan_status='DONE'
            AND r.confirmation_status='PENDING_USER'
    """
    params = {"uid": user.user_id}
    if ids is not None:
        query += " AND r.id=ANY(CAST(:ids AS uuid[])) ORDER BY r.id FOR UPDATE OF r"
        params["ids"] = ids
    else:
        query += " ORDER BY r.created_at ASC, r.id ASC"
    rows = (await db.execute(text(query), params)).mappings().all()

    result = []
    for row in rows:
        skeleton = _clean_skeleton_for_view(row["ast_skeleton"] or [])
        summary = build_scan_summary(
            row["ast_skeleton"] or [],
            row["project_tech_stack"] or [],
            row["code_red_flags"] or [],
        )
        result.append(
            {
                "id": row["id"],
                "kind": "REPO_SCAN",
                "confirmation_status": "PENDING_USER",
                "base_revision": None,
                "evidence": {
                    "source_type": "REPO_SCAN",
                    "source_id": row["id"],
                    "item_key": "scan",
                },
                "payload": {
                    "project_id": str(row["project_id"]),
                    "project_name": row["project_name"],
                    "source_type": row["source_type"],
                    "repo_url": row["repo_url"],
                    "summary": summary,
                    "ast_skeleton": skeleton,
                },
            }
        )
    return result


async def decide(db, user, repo_id, status):
    await db.execute(
        text("""
            UPDATE project_repos SET confirmation_status=CAST(:status AS confirmation_status)
            WHERE user_id=:uid AND id=:id AND scan_status='DONE'
                AND confirmation_status='PENDING_USER'
        """),
        dict(uid=user.user_id, id=repo_id, status=status),
    )


async def confirmed(db, user, project_ids: list[UUID] | None = None):
    return (
        await db.execute(
            text("""
                SELECT DISTINCT ON (project_id,source_type,repo_url)
                    project_id, id, source_type, repo_url, ast_skeleton, code_red_flags
                FROM project_repos WHERE user_id=:uid AND scan_status='DONE'
                    AND confirmation_status='CONFIRMED'
                    AND (CAST(:ids AS uuid[]) IS NULL OR project_id=ANY(CAST(:ids AS uuid[])))
                ORDER BY project_id,source_type,repo_url,scanned_at DESC,id DESC
            """),
            dict(uid=user.user_id, ids=project_ids),
        )
    ).mappings().all()
