"""Initialize Meridian on PostgreSQL 16."""

from alembic import op

revision = "0001_users"
down_revision = None


def upgrade():
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.execute("""
        CREATE TABLE users (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            email VARCHAR(120) NOT NULL UNIQUE
                CHECK (email <> '' AND email = lower(btrim(email))),
            password_hash VARCHAR(255) NOT NULL,
            nickname VARCHAR(64),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    """)


def downgrade():
    op.drop_table("users")
