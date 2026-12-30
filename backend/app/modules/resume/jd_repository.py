from sqlalchemy import text

from .jd_schemas import JD, Status


async def store_preview(db, actor, preview, image):
    await db.execute(text("DELETE FROM jd_previews WHERE expires_at <= now()"))
    await db.execute(text("""
        INSERT INTO jd_previews(id,user_id,source_type,image)
        VALUES (:id,:uid,:source,:image)
    """), {"id": preview.preview_id, "uid": actor.user_id, "source": preview.source_type, "image": image})


async def consume_preview(db, actor, preview_id):
    return (await db.execute(text("""
        DELETE FROM jd_previews WHERE id=:id AND user_id=:uid AND expires_at > now()
        RETURNING source_type,image
    """), {"id": preview_id, "uid": actor.user_id})).first()


async def create(db, actor, data, screenshot=None):
    row = (await db.execute(text("""
        INSERT INTO target_jds(user_id,company_name,job_title,source_type,raw_text,parsed_requirements,screenshot_url)
        VALUES (:uid,:company,:title,:source,:raw,CAST(:requirements AS jsonb),:screenshot)
        RETURNING id,company_name,job_title,source_type,raw_text,parsed_requirements,application_status,created_at,updated_at
    """), {
        "uid": actor.user_id, "company": data.company_name, "title": data.job_title,
        "source": data.source_type, "raw": data.raw_text,
        "requirements": data.parsed_requirements.model_dump_json(),
        "screenshot": screenshot,
    })).mappings().one()
    return JD.model_validate({
        "id": row["id"], "preview_id": data.preview_id, "source_type": row["source_type"],
        "company_name": row["company_name"], "job_title": row["job_title"],
        "raw_text": row["raw_text"], "parsed_requirements": data.parsed_requirements,
        "application_status": row["application_status"],
        "created_at": row["created_at"], "updated_at": row["updated_at"],
    })


async def list_owned(db, actor, jd_id=None):
    query = """SELECT id,company_name,job_title,source_type,raw_text,parsed_requirements,application_status,created_at,updated_at
        FROM target_jds WHERE user_id=:uid"""
    params = {"uid": actor.user_id}
    if jd_id:
        query += " AND id=:id"
        params["id"] = jd_id
    rows = (await db.execute(text(query + " ORDER BY created_at DESC,id DESC"), params)).mappings().all()
    return [JD.model_validate(row) for row in rows]


async def update_status(db, actor, jd_id, status):
    return await db.scalar(text("""
        UPDATE target_jds SET application_status=:status, updated_at=now() WHERE user_id=:uid AND id=:id RETURNING id
    """), {"uid": actor.user_id, "id": jd_id, "status": status})


async def set_status(db, actor, jd_id, status: Status):
    return await update_status(db, actor, jd_id, status.application_status)
