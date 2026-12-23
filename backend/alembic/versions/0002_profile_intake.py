"""Add profiles and confirmed-intake candidates."""

from alembic import op

revision = "0002_profile_intake"
down_revision = "0001_users"


def upgrade():
    op.execute("CREATE TYPE confirmation_status AS ENUM ('PENDING_USER','CONFIRMED','REJECTED')")
    op.execute("""
        CREATE TABLE user_profiles (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID NOT NULL UNIQUE REFERENCES users(id),
            UNIQUE (user_id, id),
            school VARCHAR(64),
            major VARCHAR(64),
            grade VARCHAR(64),
            github_url TEXT,
            city VARCHAR(32),
            target_directions TEXT[] NOT NULL DEFAULT '{}',
            campus_experiences JSONB NOT NULL DEFAULT '[]',
            persona_snapshot JSONB NOT NULL DEFAULT '{}',
            revision BIGINT NOT NULL DEFAULT 0,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    """)
    op.execute("""
        CREATE TABLE profile_changes (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID NOT NULL REFERENCES users(id),
            kind TEXT NOT NULL CHECK (kind IN ('PROFILE')),
            target_id UUID,
            payload JSONB NOT NULL,
            source_type TEXT NOT NULL CHECK (source_type = 'INTAKE'),
            source_id UUID NOT NULL,
            item_key TEXT NOT NULL,
            base_revision BIGINT NOT NULL,
            confirmation_status confirmation_status NOT NULL DEFAULT 'PENDING_USER',
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            decided_at TIMESTAMPTZ,
            UNIQUE (user_id, id),
            UNIQUE (user_id, source_type, source_id, item_key)
        )
    """)
    op.execute("""
        CREATE INDEX ix_profile_changes_pending
        ON profile_changes (user_id, confirmation_status, created_at)
    """)


def downgrade():
    op.drop_table("profile_changes")
    op.drop_table("user_profiles")
    op.execute("DROP TYPE confirmation_status")
