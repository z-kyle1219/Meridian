from alembic import op

revision = "0011_prep_logs_and_memories"
down_revision = "0010_interview_turn_errors"


def upgrade():
    op.execute("""
        CREATE TABLE prep_logs (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid NOT NULL REFERENCES users(id),
            log_type varchar(24) CHECK (
                log_type IS NULL OR log_type IN ('DAILY_PREP','REAL_INTERVIEW','CODE_UPDATE','REFLECTION')
            ),
            raw_content text NOT NULL CHECK (length(btrim(raw_content)) > 0),
            mood_tag varchar(32),
            related_jd_id uuid,
            extraction_status varchar(20) NOT NULL DEFAULT 'PENDING' CHECK (
                extraction_status IN ('PENDING','PROCESSING','DONE','FAILED')
            ),
            extraction_lease_until timestamptz,
            extraction_attempts integer NOT NULL DEFAULT 0 CHECK (extraction_attempts >= 0),
            happened_at timestamptz NOT NULL DEFAULT now(),
            created_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE(user_id, id),
            FOREIGN KEY (user_id, related_jd_id) REFERENCES target_jds(user_id, id)
        )
    """)
    op.execute("""
        CREATE INDEX ix_prep_logs_user_happened
        ON prep_logs(user_id, happened_at DESC)
    """)
    op.execute("""
        CREATE INDEX ix_prep_logs_extraction
        ON prep_logs(extraction_status, extraction_lease_until)
    """)

    op.execute("""
        CREATE TABLE prep_memories (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid NOT NULL REFERENCES users(id),
            memory_type varchar(32) NOT NULL CHECK (
                memory_type IN ('TECH_LEARNING','INTERVIEW_LESSON','PROJECT_UPDATE','SELF_REFLECTION','GOAL')
            ),
            content text NOT NULL CHECK (length(btrim(content)) > 0),
            embedding vector(1024),
            embedding_status varchar(20) CHECK (
                embedding_status IS NULL OR embedding_status IN ('PENDING','PROCESSING','DONE','FAILED')
            ),
            skill_tags text[] NOT NULL DEFAULT '{}'::text[],
            related_project uuid,
            source_type text NOT NULL,
            source_id uuid NOT NULL,
            item_key text NOT NULL,
            evidence_weight numeric(2,1) NOT NULL DEFAULT 0.5 CHECK (
                evidence_weight IN (1.0, 0.8, 0.5, 0.2)
            ),
            temporal_mode varchar(16) NOT NULL DEFAULT 'POINT' CHECK (
                temporal_mode IN ('POINT','INTERVAL','ONGOING')
            ),
            valid_from timestamptz NOT NULL DEFAULT now(),
            valid_until timestamptz,
            is_retracted boolean NOT NULL DEFAULT false,
            superseded_by uuid,
            created_at timestamptz NOT NULL DEFAULT now(),
            confirmation_status confirmation_status NOT NULL DEFAULT 'PENDING_USER',
            UNIQUE(user_id, id),
            UNIQUE(user_id, source_type, source_id, item_key),
            FOREIGN KEY (user_id, related_project) REFERENCES projects(user_id, id),
            FOREIGN KEY (user_id, superseded_by) REFERENCES prep_memories(user_id, id),
            CHECK (valid_until IS NULL OR valid_until > valid_from),
            CHECK (superseded_by IS NULL OR superseded_by <> id)
        )
    """)
    op.execute("""
        CREATE INDEX ix_prep_memories_user_status_valid
        ON prep_memories(user_id, confirmation_status, valid_from DESC)
    """)
    op.execute("""
        CREATE INDEX ix_prep_memories_skill_tags
        ON prep_memories USING GIN(skill_tags)
    """)


def downgrade():
    op.drop_index("ix_prep_memories_skill_tags", table_name="prep_memories")
    op.drop_index("ix_prep_memories_user_status_valid", table_name="prep_memories")
    op.drop_table("prep_memories")
    op.drop_index("ix_prep_logs_extraction", table_name="prep_logs")
    op.drop_index("ix_prep_logs_user_happened", table_name="prep_logs")
    op.drop_table("prep_logs")
