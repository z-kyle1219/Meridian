import json
from sqlalchemy import text


async def initialize(db, user):
    await db.execute(text("INSERT INTO user_profiles(user_id) VALUES (:uid)"),
                     {"uid": user.user_id})


async def profile(db, user, lock=False):
    query = """
        SELECT school,major,grade,city,github_url,target_directions,campus_experiences,
               revision,persona_snapshot,
               (SELECT count(*) FROM profile_changes
                WHERE user_id=:uid AND confirmation_status='PENDING_USER') AS pending_count
        FROM user_profiles WHERE user_id=:uid
    """
    if lock:
        query += " FOR UPDATE"
    return (await db.execute(text(query), {"uid": user.user_id})).mappings().first()


async def pending(db, user, ids=None):
    query = """
        SELECT id,kind,payload,confirmation_status,base_revision,
               jsonb_build_object('source_type',source_type,'source_id',source_id,
                                  'item_key',item_key) AS evidence
        FROM profile_changes WHERE user_id=:uid AND confirmation_status='PENDING_USER'
    """
    if ids is not None:
        query += " AND id=ANY(CAST(:ids AS uuid[])) ORDER BY id FOR UPDATE"
    else:
        query += " ORDER BY created_at,id"
    return (await db.execute(text(query), {"uid": user.user_id, "ids": ids})).mappings().all()


async def insert(db, user, source, revision, payload):
    return await db.scalar(text("""
        INSERT INTO profile_changes(user_id,kind,source_type,source_id,item_key,base_revision,payload)
        VALUES (:uid,'PROFILE','INTAKE',:source,'profile',:rev,CAST(:data AS jsonb))
        RETURNING id
    """), dict(uid=user.user_id, source=source, rev=revision, data=json.dumps(payload)))


async def resolve(db, user, candidate, status, payload):
    await db.execute(text("""
        UPDATE profile_changes SET confirmation_status=:status, decided_at=now(),
            payload=CAST(:data AS jsonb) WHERE user_id=:uid AND id=:id
    """), dict(uid=user.user_id, id=candidate, status=status, data=json.dumps(payload)))


async def save(db, user, merged):
    await db.execute(text("""
        UPDATE user_profiles SET school=:school,major=:major,grade=:grade,city=:city,
            github_url=:github_url,target_directions=:target_directions,
            campus_experiences=CAST(:experiences AS jsonb),
            persona_snapshot=CAST(:snapshot AS jsonb),revision=revision+1,updated_at=now()
        WHERE user_id=:uid
    """), dict(**merged, uid=user.user_id, experiences=json.dumps(merged["campus_experiences"]),
               snapshot=json.dumps({"profile": merged})))
