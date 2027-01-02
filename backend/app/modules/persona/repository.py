import json
from sqlalchemy import text


async def initialize(db, user):
    await db.execute(
        text("INSERT INTO user_profiles(user_id) VALUES (:uid)"),
        {"uid": user.user_id},
    )


async def profile(db, user, lock=False):
    query = """
        SELECT school,major,grade,city,github_url,bio,companion_name,avatar_media_id,cover_media_id,
               target_directions,campus_experiences,
               revision,persona_snapshot,
               (SELECT count(*) FROM profile_changes
                WHERE user_id=:uid AND confirmation_status='PENDING_USER') +
               (SELECT count(*) FROM project_repos WHERE user_id=:uid
                AND scan_status='DONE' AND confirmation_status='PENDING_USER') +
               (SELECT count(*) FROM blind_spots WHERE user_id=:uid
                AND confirmation_status='PENDING_USER') +
               (SELECT count(*) FROM prep_memories WHERE user_id=:uid
                AND confirmation_status='PENDING_USER') AS pending_count
        FROM user_profiles WHERE user_id=:uid
    """
    if lock:
        query += " FOR UPDATE"
    return (await db.execute(text(query), {"uid": user.user_id})).mappings().first()


async def list_projects(db, user):
    rows = (
        await db.execute(
            text("""
                SELECT id, name, role, description, tech_stack, actions, metrics, cover_media_id, created_at
                FROM projects
                WHERE user_id=:uid
                ORDER BY created_at ASC, id ASC
            """),
            {"uid": user.user_id},
        )
    ).mappings().all()
    return [dict(row) for row in rows]


async def get_project(db, user, project_id, lock=False):
    query = """
        SELECT id, name, role, description, tech_stack, actions, metrics, cover_media_id, created_at
        FROM projects
        WHERE user_id=:uid AND id=:id
    """
    if lock:
        query += " FOR UPDATE"
    row = (await db.execute(text(query), {"uid": user.user_id, "id": project_id})).mappings().first()
    return dict(row) if row else None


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


async def insert_candidate(
    db,
    user,
    *,
    kind: str,
    source_type: str,
    source_id,
    item_key: str,
    revision: int,
    payload: dict,
    target_id=None,
):
    return await db.scalar(
        text("""
            INSERT INTO profile_changes(
                user_id, kind, target_id, source_type, source_id, item_key, base_revision, payload
            )
            VALUES (
                :uid, :kind, :target_id, :source_type, :source, :item_key, :rev, CAST(:data AS jsonb)
            )
            RETURNING id
        """),
        dict(
            uid=user.user_id,
            kind=kind,
            target_id=target_id,
            source_type=source_type,
            source=source_id,
            item_key=item_key,
            rev=revision,
            data=json.dumps(payload),
        ),
    )


async def propose_candidate(
    db,
    user,
    *,
    kind: str,
    source_type: str,
    source_id,
    item_key: str,
    revision: int,
    payload: dict,
    target_id=None,
) -> dict:
    """Idempotently propose a profile_changes candidate keyed by (user_id, source_type, source_id, item_key)."""
    existing = (
        await db.execute(
            text("""
                SELECT id, kind, target_id, payload, confirmation_status, base_revision,
                       source_type, source_id, item_key
                FROM profile_changes
                WHERE user_id=:uid AND source_type=:stype AND source_id=:sid AND item_key=:ikey
            """),
            {"uid": user.user_id, "stype": source_type, "sid": source_id, "ikey": item_key},
        )
    ).mappings().first()
    if existing:
        return dict(existing)

    inserted = (
        await db.execute(
            text("""
                INSERT INTO profile_changes(
                    user_id, kind, target_id, source_type, source_id, item_key, base_revision, payload
                )
                VALUES (
                    :uid, :kind, :target_id, :stype, :sid, :ikey, :rev, CAST(:data AS jsonb)
                )
                ON CONFLICT (user_id, source_type, source_id, item_key) DO NOTHING
                RETURNING id, kind, target_id, payload, confirmation_status, base_revision,
                          source_type, source_id, item_key
            """),
            {
                "uid": user.user_id,
                "kind": kind,
                "target_id": target_id,
                "stype": source_type,
                "sid": source_id,
                "ikey": item_key,
                "rev": revision,
                "data": json.dumps(payload),
            },
        )
    ).mappings().first()
    if inserted:
        return dict(inserted)

    row = (
        await db.execute(
            text("""
                SELECT id, kind, target_id, payload, confirmation_status, base_revision,
                       source_type, source_id, item_key
                FROM profile_changes
                WHERE user_id=:uid AND source_type=:stype AND source_id=:sid AND item_key=:ikey
            """),
            {"uid": user.user_id, "stype": source_type, "sid": source_id, "ikey": item_key},
        )
    ).mappings().one()
    return dict(row)


async def insert(db, user, source, revision, payload, source_type="INTAKE", item_key="profile"):
    return await insert_candidate(
        db,
        user,
        kind="PROFILE",
        source_type=source_type,
        source_id=source,
        item_key=item_key,
        revision=revision,
        payload=payload,
    )


async def insert_project_candidate(
    db,
    user,
    source,
    revision,
    payload,
    source_type="MANUAL_PROJECT",
    item_key="project",
):
    return await insert_candidate(
        db,
        user,
        kind="PROJECT",
        source_type=source_type,
        source_id=source,
        item_key=item_key,
        revision=revision,
        payload=payload,
    )


async def resolve(db, user, candidate, status, payload, target_id=None):
    await db.execute(
        text("""
            UPDATE profile_changes
            SET confirmation_status=:status,
                decided_at=now(),
                target_id=COALESCE(:target_id, target_id),
                payload=CAST(:data AS jsonb)
            WHERE user_id=:uid AND id=:id
        """),
        dict(
            uid=user.user_id,
            id=candidate,
            status=status,
            target_id=target_id,
            data=json.dumps(payload),
        ),
    )


async def create_project(db, user, payload, source_change_id):
    return await db.scalar(
        text("""
            INSERT INTO projects(
                user_id, name, role, description, tech_stack, actions, metrics, cover_media_id, source_change_id
            )
            VALUES (
                :uid, :name, :role, :description, :tech_stack,
                CAST(:actions AS jsonb), CAST(:metrics AS jsonb), :cover_media_id, :source_change_id
            )
            RETURNING id
        """),
        dict(
            uid=user.user_id,
            name=payload["name"],
            role=payload.get("role"),
            description=payload.get("description", ""),
            tech_stack=payload.get("tech_stack", []),
            actions=json.dumps(payload.get("actions", [])),
            metrics=json.dumps(payload.get("metrics", {})),
            cover_media_id=payload.get("cover_media_id"),
            source_change_id=source_change_id,
        ),
    )


async def update_project(db, user, project_id, updates: dict):
    sets: list[str] = []
    params: dict = {"uid": user.user_id, "id": project_id}
    for col in ("name", "role", "description", "tech_stack", "cover_media_id"):
        if col in updates:
            sets.append(f"{col}=:{col}")
            params[col] = updates[col]
    for json_col in ("actions", "metrics"):
        if json_col in updates:
            sets.append(f"{json_col}=CAST(:{json_col} AS jsonb)")
            params[json_col] = json.dumps(updates[json_col])
    sets.append("updated_at=now()")
    row = (
        await db.execute(
            text(f"""
                UPDATE projects
                SET {", ".join(sets)}
                WHERE user_id=:uid AND id=:id
                RETURNING id, name, role, description, tech_stack, actions, metrics, cover_media_id, created_at
            """),
            params,
        )
    ).mappings().first()
    return dict(row) if row else None


async def save_formal_state(
    db,
    user,
    merged_profile: dict,
    projects_snapshot: list[dict],
    repos_snapshot: list[dict] | None = None,
    spots_snapshot: list[dict] | None = None,
    memories_snapshot: list[dict] | None = None,
):
    snapshot = {"profile": merged_profile, "projects": projects_snapshot}
    if repos_snapshot is not None:
        snapshot["repos"] = repos_snapshot
    if spots_snapshot is not None:
        snapshot["blind_spots"] = spots_snapshot
    if memories_snapshot is not None:
        snapshot["memories"] = memories_snapshot
    await db.execute(
        text("""
            UPDATE user_profiles
            SET school=:school,
                major=:major,
                grade=:grade,
                city=:city,
                github_url=:github_url,
                bio=:bio,
                companion_name=:companion_name,
                avatar_media_id=:avatar_media_id,
                cover_media_id=:cover_media_id,
                target_directions=:target_directions,
                campus_experiences=CAST(:experiences AS jsonb),
                persona_snapshot=CAST(:snapshot AS jsonb),
                revision=revision+1,
                updated_at=now()
            WHERE user_id=:uid
        """),
        dict(
            **merged_profile,
            uid=user.user_id,
            experiences=json.dumps(merged_profile["campus_experiences"]),
            snapshot=json.dumps(snapshot),
        ),
    )
