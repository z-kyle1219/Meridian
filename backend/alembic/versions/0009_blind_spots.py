from alembic import op

revision = "0009_blind_spots"
down_revision = "0008_interviews"


def upgrade():
    op.execute("""
        CREATE TABLE blind_spots (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid NOT NULL REFERENCES users(id),
            skill_tag text NOT NULL,
            category varchar(32) NOT NULL CHECK (
                category IN ('TECH_DEPTH','ARCHITECTURE','PROJECT_TRUTH','EXPRESSION')
            ),
            status varchar(20) NOT NULL DEFAULT 'UNRESOLVED' CHECK (
                status IN ('UNRESOLVED','VERIFYING','MASTERED','RETRACTED')
            ),
            severity smallint NOT NULL CHECK (severity BETWEEN 1 AND 5),
            hit_count integer NOT NULL DEFAULT 1 CHECK (hit_count > 0),
            source_type text NOT NULL,
            source_id uuid NOT NULL,
            item_key text NOT NULL,
            failure_quote text NOT NULL,
            expected_standard text NOT NULL,
            action_item text NOT NULL,
            resolved_by_source_type text,
            resolved_by_source_id uuid,
            resolution_note text,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            resolved_at timestamptz,
            confirmation_status confirmation_status NOT NULL DEFAULT 'PENDING_USER',
            UNIQUE(user_id, id),
            UNIQUE(user_id, source_type, source_id, item_key),
            CHECK (
                status <> 'MASTERED'
                OR (
                    resolved_by_source_type IS NOT NULL
                    AND resolved_by_source_id IS NOT NULL
                    AND resolved_at IS NOT NULL
                )
            )
        )
    """)
    op.execute("""
        CREATE INDEX ix_blind_spots_user_status_sev
        ON blind_spots(user_id, confirmation_status, status, severity DESC)
    """)
    op.execute("""
        ALTER TABLE mock_sessions
        ADD COLUMN extraction_lease_until timestamptz,
        ADD COLUMN extraction_attempts integer NOT NULL DEFAULT 0 CHECK (extraction_attempts >= 0)
    """)
    op.execute("""
        CREATE INDEX ix_mock_sessions_extraction
        ON mock_sessions(extraction_status, extraction_lease_until)
        WHERE ended_at IS NOT NULL
    """)


def downgrade():
    op.drop_index("ix_mock_sessions_extraction", table_name="mock_sessions")
    op.execute("""
        ALTER TABLE mock_sessions
        DROP COLUMN extraction_attempts,
        DROP COLUMN extraction_lease_until
    """)
    op.drop_index("ix_blind_spots_user_status_sev", table_name="blind_spots")
    op.drop_table("blind_spots")
