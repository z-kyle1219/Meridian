"""Add confirmed project assets."""

from alembic import op

revision = "0003_projects"
down_revision = "0002_profile_intake"


def upgrade():
    op.execute("""
        CREATE TABLE projects (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id UUID NOT NULL REFERENCES users(id),
            name VARCHAR(100) NOT NULL,
            role TEXT,
            description TEXT NOT NULL DEFAULT '',
            tech_stack TEXT[] NOT NULL DEFAULT '{}',
            actions JSONB NOT NULL DEFAULT '[]',
            metrics JSONB NOT NULL DEFAULT '{}',
            source_change_id UUID NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            UNIQUE (user_id, id),
            UNIQUE (user_id, source_change_id),
            FOREIGN KEY (user_id, source_change_id)
                REFERENCES profile_changes (user_id, id) ON DELETE RESTRICT
        )
    """)
    op.execute("CREATE INDEX ix_projects_updated ON projects (user_id, updated_at)")
    op.execute("ALTER TABLE profile_changes DROP CONSTRAINT profile_changes_kind_check")
    op.execute(
        "ALTER TABLE profile_changes ADD CONSTRAINT profile_changes_kind_check "
        "CHECK (kind IN ('PROFILE', 'PROJECT'))"
    )
    op.execute("ALTER TABLE profile_changes DROP CONSTRAINT profile_changes_source_type_check")
    op.execute(
        "ALTER TABLE profile_changes ADD CONSTRAINT profile_changes_source_type_check "
        "CHECK (source_type IN ('INTAKE', 'CHAT', 'RESUME_PDF', 'MANUAL_PROJECT'))"
    )


def downgrade():
    op.drop_table("projects")
    op.execute(
        "DELETE FROM profile_changes "
        "WHERE kind != 'PROFILE' OR source_type != 'INTAKE'"
    )
    op.execute("ALTER TABLE profile_changes DROP CONSTRAINT profile_changes_source_type_check")
    op.execute(
        "ALTER TABLE profile_changes ADD CONSTRAINT profile_changes_source_type_check "
        "CHECK (source_type = 'INTAKE')"
    )
    op.execute("ALTER TABLE profile_changes DROP CONSTRAINT profile_changes_kind_check")
    op.execute(
        "ALTER TABLE profile_changes ADD CONSTRAINT profile_changes_kind_check "
        "CHECK (kind IN ('PROFILE'))"
    )
