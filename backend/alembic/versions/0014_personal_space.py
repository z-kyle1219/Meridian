from alembic import op

revision = "0014_personal_space"
down_revision = "0013_regression_drill"


def upgrade():
    op.execute("ALTER TABLE user_profiles ADD COLUMN bio text")
    op.execute("ALTER TABLE prep_logs ADD COLUMN is_pinned boolean NOT NULL DEFAULT false")
    op.execute("ALTER TABLE target_jds ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now()")
    op.execute("UPDATE target_jds SET updated_at = created_at")


def downgrade():
    op.execute("ALTER TABLE target_jds DROP COLUMN updated_at")
    op.execute("ALTER TABLE prep_logs DROP COLUMN is_pinned")
    op.execute("ALTER TABLE user_profiles DROP COLUMN bio")
