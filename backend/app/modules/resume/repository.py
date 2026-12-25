import json

from sqlalchemy import text

from .schemas import Version

COLUMNS = "id, resume_type, parent_version_id, structured_content AS items, page_count, created_at"


async def history(db, actor):
    rows = await db.execute(text(f"""
        SELECT {COLUMNS} FROM resume_versions WHERE user_id=:uid
        ORDER BY created_at DESC, id DESC
    """), {"uid": actor.user_id})
    return [Version.model_validate(row) for row in rows.mappings()]


async def get(db, actor, version_id):
    row = (await db.execute(text(f"""
        SELECT {COLUMNS} FROM resume_versions WHERE user_id=:uid AND id=:id
    """), {"uid": actor.user_id, "id": version_id})).mappings().first()
    return Version.model_validate(row) if row else None


async def pdf_reference(db, actor, version_id):
    return await db.scalar(text("""
        SELECT pdf_url FROM resume_versions WHERE user_id=:uid AND id=:id
    """), {"uid": actor.user_id, "id": version_id})


async def insert(db, actor, version_id, items, parent_id, pages):
    row = (await db.execute(text(f"""
        INSERT INTO resume_versions
            (id, user_id, resume_type, parent_version_id, structured_content, pdf_url, page_count)
        VALUES (:id, :uid, 'MASTER', :parent, CAST(:items AS jsonb), :url, :pages)
        RETURNING {COLUMNS}
    """), {
        "id": version_id, "uid": actor.user_id, "parent": parent_id,
        "url": f"{version_id}.pdf", "pages": pages,
        "items": json.dumps([item.model_dump(mode="json") for item in items], ensure_ascii=False),
    })).mappings().one()
    return Version.model_validate(row)
