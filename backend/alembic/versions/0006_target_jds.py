from alembic import op

revision = "0006_target_jds"
down_revision = "0005_resume_versions"


def upgrade():
    op.execute("""
        CREATE TABLE target_jds (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid NOT NULL REFERENCES users(id),
            company_name varchar(100),
            job_title varchar(100) NOT NULL,
            source_type varchar(20) NOT NULL CHECK (source_type IN ('TEXT','SCREENSHOT')),
            screenshot_url text,
            raw_text text NOT NULL,
            parsed_requirements jsonb NOT NULL DEFAULT '{}'::jsonb,
            application_status varchar(20) NOT NULL DEFAULT 'SAVED'
                CHECK (application_status IN ('SAVED','APPLIED','INTERVIEWING','REJECTED','OFFER')),
            created_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE(user_id,id),
            CHECK (source_type <> 'SCREENSHOT' OR screenshot_url IS NOT NULL)
        )
    """)
    op.execute("ALTER TABLE resume_versions ADD COLUMN target_jd_id uuid")
    op.execute("ALTER TABLE resume_versions ADD COLUMN match_score smallint CHECK (match_score BETWEEN 0 AND 100)")
    op.execute("ALTER TABLE resume_versions ADD COLUMN gap_and_risk_report jsonb NOT NULL DEFAULT '{}'::jsonb")
    op.execute("ALTER TABLE resume_versions DROP CONSTRAINT resume_versions_resume_type_check")
    op.execute("ALTER TABLE resume_versions ADD CONSTRAINT ck_resume_versions_type CHECK (resume_type IN ('MASTER','TAILORED'))")
    op.execute("ALTER TABLE resume_versions ADD CONSTRAINT fk_resume_versions_target_jd FOREIGN KEY(user_id,target_jd_id) REFERENCES target_jds(user_id,id)")
    op.execute("""
        ALTER TABLE resume_versions ADD CONSTRAINT ck_resume_versions_jd
        CHECK ((resume_type='MASTER' AND target_jd_id IS NULL AND match_score IS NULL)
            OR (resume_type='TAILORED' AND target_jd_id IS NOT NULL AND match_score IS NOT NULL))
    """)


def downgrade():
    op.execute("ALTER TABLE resume_versions DROP CONSTRAINT ck_resume_versions_jd")
    op.execute("ALTER TABLE resume_versions DROP CONSTRAINT fk_resume_versions_target_jd")
    op.execute("ALTER TABLE resume_versions DROP CONSTRAINT ck_resume_versions_type")
    op.execute("UPDATE resume_versions SET parent_version_id = NULL WHERE resume_type = 'TAILORED'")
    op.execute("DELETE FROM resume_versions WHERE resume_type = 'TAILORED'")
    op.execute("ALTER TABLE resume_versions ADD CONSTRAINT resume_versions_resume_type_check CHECK (resume_type='MASTER')")
    op.execute("ALTER TABLE resume_versions DROP COLUMN gap_and_risk_report, DROP COLUMN match_score, DROP COLUMN target_jd_id")
    op.drop_table("target_jds")
