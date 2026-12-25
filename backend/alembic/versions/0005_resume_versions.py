from alembic import op

revision = "0005_resume_versions"
down_revision = "0004_project_repos"


def upgrade():
    op.execute("""
        CREATE TABLE resume_versions (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid NOT NULL REFERENCES users(id),
            resume_type varchar(20) NOT NULL CHECK (resume_type = 'MASTER'),
            parent_version_id uuid,
            structured_content jsonb NOT NULL,
            pdf_url text NOT NULL,
            page_count integer NOT NULL CHECK (page_count > 0),
            created_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE (user_id, id),
            FOREIGN KEY (user_id, parent_version_id) REFERENCES resume_versions(user_id, id)
        )
    """)
    op.execute("CREATE INDEX ix_resume_versions_history ON resume_versions(user_id, created_at DESC, id DESC)")


def downgrade():
    op.drop_table("resume_versions")
