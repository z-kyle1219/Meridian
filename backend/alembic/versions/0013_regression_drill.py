from alembic import op

revision = "0013_regression_drill"
down_revision = "0012_memory_embed_changes"


def upgrade():
    op.execute("ALTER TABLE mock_sessions DROP CONSTRAINT mock_sessions_session_mode_check")
    op.execute("ALTER TABLE mock_sessions DROP CONSTRAINT mock_sessions_check")
    op.execute("ALTER TABLE mock_sessions ALTER COLUMN resume_version_id DROP NOT NULL")
    op.execute("""
        ALTER TABLE mock_sessions
        ADD COLUMN target_spot_ids jsonb NOT NULL DEFAULT '[]'::jsonb
    """)
    op.execute("""
        ALTER TABLE mock_sessions ADD CONSTRAINT mock_sessions_session_mode_check
        CHECK (session_mode IN ('BASELINE_AUDIT', 'JD_TARGETED', 'REGRESSION_DRILL'))
    """)
    op.execute("""
        ALTER TABLE mock_sessions ADD CONSTRAINT mock_sessions_check
        CHECK (
            (session_mode = 'BASELINE_AUDIT' AND target_jd_id IS NULL AND resume_version_id IS NOT NULL)
            OR (session_mode = 'JD_TARGETED' AND target_jd_id IS NOT NULL AND resume_version_id IS NOT NULL)
            OR (session_mode = 'REGRESSION_DRILL' AND target_jd_id IS NULL)
        )
    """)

    op.execute("ALTER TABLE profile_changes DROP CONSTRAINT profile_changes_kind_check")
    op.execute("""
        ALTER TABLE profile_changes ADD CONSTRAINT profile_changes_kind_check
        CHECK (kind IN ('PROFILE', 'PROJECT', 'MEMORY_CHANGE', 'SPOT_UPDATE'))
    """)
    op.execute("ALTER TABLE profile_changes DROP CONSTRAINT profile_changes_source_type_check")
    op.execute("""
        ALTER TABLE profile_changes ADD CONSTRAINT profile_changes_source_type_check
        CHECK (
            source_type IN (
                'INTAKE',
                'CHAT',
                'RESUME_PDF',
                'MANUAL_PROJECT',
                'MEMORY_CHANGE',
                'SPOT_VERIFY',
                'INTERVIEW_REVIEW'
            )
        )
    """)


def downgrade():
    op.execute(
        "DELETE FROM profile_changes WHERE kind = 'SPOT_UPDATE' OR source_type IN ('SPOT_VERIFY', 'INTERVIEW_REVIEW')"
    )
    op.execute("ALTER TABLE profile_changes DROP CONSTRAINT profile_changes_source_type_check")
    op.execute("""
        ALTER TABLE profile_changes ADD CONSTRAINT profile_changes_source_type_check
        CHECK (source_type IN ('INTAKE', 'CHAT', 'RESUME_PDF', 'MANUAL_PROJECT', 'MEMORY_CHANGE'))
    """)
    op.execute("ALTER TABLE profile_changes DROP CONSTRAINT profile_changes_kind_check")
    op.execute("""
        ALTER TABLE profile_changes ADD CONSTRAINT profile_changes_kind_check
        CHECK (kind IN ('PROFILE', 'PROJECT', 'MEMORY_CHANGE'))
    """)

    op.execute("DELETE FROM mock_sessions WHERE session_mode = 'REGRESSION_DRILL'")
    op.execute("ALTER TABLE mock_sessions DROP CONSTRAINT mock_sessions_check")
    op.execute("ALTER TABLE mock_sessions DROP CONSTRAINT mock_sessions_session_mode_check")
    op.execute("ALTER TABLE mock_sessions DROP COLUMN target_spot_ids")
    op.execute("ALTER TABLE mock_sessions ALTER COLUMN resume_version_id SET NOT NULL")
    op.execute("""
        ALTER TABLE mock_sessions ADD CONSTRAINT mock_sessions_session_mode_check
        CHECK (session_mode IN ('BASELINE_AUDIT', 'JD_TARGETED'))
    """)
    op.execute("""
        ALTER TABLE mock_sessions ADD CONSTRAINT mock_sessions_check
        CHECK (
            (session_mode = 'BASELINE_AUDIT' AND target_jd_id IS NULL)
            OR (session_mode = 'JD_TARGETED' AND target_jd_id IS NOT NULL)
        )
    """)
