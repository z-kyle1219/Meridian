from alembic import op

revision = "0004_project_repos"
down_revision = "0003_projects"


def upgrade():
    op.execute("""
        CREATE TABLE project_repos (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid NOT NULL REFERENCES users(id),
            project_id uuid NOT NULL,
            project_name varchar(100) NOT NULL,
            source_type varchar(20) NOT NULL CHECK (source_type IN ('GITHUB_URL','ZIP_UPLOAD')),
            repo_url text NOT NULL,
            scan_status text NOT NULL DEFAULT 'PENDING'
                CHECK (scan_status IN ('PENDING','PROCESSING','DONE','FAILED')),
            ast_skeleton jsonb NOT NULL DEFAULT '[]',
            code_red_flags jsonb NOT NULL DEFAULT '[]',
            scanned_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT now(),
            confirmation_status confirmation_status NOT NULL DEFAULT 'PENDING_USER',
            lease_until timestamptz,
            attempts int NOT NULL DEFAULT 0,
            UNIQUE (user_id, id),
            FOREIGN KEY (user_id, project_id) REFERENCES projects(user_id, id) ON DELETE RESTRICT
        )
    """)
    op.execute("CREATE INDEX ix_project_repos_owner ON project_repos(user_id,project_id,confirmation_status)")
    op.execute("CREATE INDEX ix_project_repos_queue ON project_repos(scan_status,lease_until)")


def downgrade():
    op.drop_table("project_repos")
