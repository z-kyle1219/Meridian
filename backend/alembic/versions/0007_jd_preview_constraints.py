from alembic import op

revision = "0007_jd_preview_constraints"
down_revision = "0006_target_jds"


def upgrade():
    op.execute("""
        CREATE TABLE jd_previews (
            id uuid PRIMARY KEY,
            user_id uuid NOT NULL REFERENCES users(id),
            source_type varchar(20) NOT NULL CHECK (source_type IN ('TEXT','SCREENSHOT')),
            image bytea CHECK (octet_length(image) <= 10485760),
            expires_at timestamptz NOT NULL DEFAULT now() + interval '1 hour',
            UNIQUE(user_id,id),
            CHECK ((source_type = 'SCREENSHOT') = (image IS NOT NULL))
        )
    """)
    op.create_index("ix_jd_previews_expires", "jd_previews", ["expires_at"])
    op.create_index("ix_target_jds_application", "target_jds", ["user_id", "application_status", "created_at"])
    op.create_check_constraint("ck_tailored_parent", "resume_versions",
                               "resume_type <> 'TAILORED' OR parent_version_id IS NOT NULL")


def downgrade():
    op.drop_constraint("ck_tailored_parent", "resume_versions", type_="check")
    op.drop_index("ix_target_jds_application", table_name="target_jds")
    op.drop_table("jd_previews")
