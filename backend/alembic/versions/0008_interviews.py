from alembic import op

revision = "0008_interviews"
down_revision = "0007_jd_preview_constraints"


def upgrade():
    op.execute("""
        CREATE TABLE mock_sessions (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid NOT NULL REFERENCES users(id),
            session_mode varchar(20) NOT NULL CHECK (session_mode IN ('BASELINE_AUDIT','JD_TARGETED')),
            resume_version_id uuid NOT NULL,
            target_jd_id uuid,
            langgraph_thread_id text NOT NULL UNIQUE,
            initial_topics jsonb NOT NULL DEFAULT '[]'::jsonb,
            overall_score smallint CHECK (overall_score BETWEEN 0 AND 100),
            summary text,
            started_at timestamptz NOT NULL DEFAULT now(),
            ended_at timestamptz,
            extraction_status varchar(20),
            UNIQUE(user_id, id),
            FOREIGN KEY(user_id, resume_version_id) REFERENCES resume_versions(user_id, id),
            FOREIGN KEY(user_id, target_jd_id) REFERENCES target_jds(user_id, id),
            CHECK ((session_mode='BASELINE_AUDIT' AND target_jd_id IS NULL)
                OR (session_mode='JD_TARGETED' AND target_jd_id IS NOT NULL)),
            CHECK (ended_at IS NULL OR ended_at >= started_at)
        )
    """)
    op.execute("""
        CREATE TABLE interview_turns (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            session_id uuid NOT NULL REFERENCES mock_sessions(id) ON DELETE CASCADE,
            turn_index smallint NOT NULL CHECK (turn_index BETWEEN 1 AND 12),
            skill_topic text NOT NULL,
            probe_depth smallint NOT NULL CHECK (probe_depth BETWEEN 1 AND 3),
            interviewer_question text NOT NULL,
            user_answer text,
            critic_verdict jsonb,
            answer_key uuid,
            created_at timestamptz NOT NULL DEFAULT now(),
            answered_at timestamptz,
            UNIQUE(session_id, turn_index),
            UNIQUE(session_id, answer_key),
            CHECK (critic_verdict IS NULL OR answered_at IS NOT NULL),
            CHECK ((user_answer IS NULL AND answer_key IS NULL AND answered_at IS NULL)
                OR (user_answer IS NOT NULL AND answer_key IS NOT NULL AND answered_at IS NOT NULL))
        )
    """)
    op.execute("CREATE UNIQUE INDEX uq_interview_open_turn ON interview_turns(session_id) WHERE answered_at IS NULL")
    op.execute("CREATE INDEX ix_mock_sessions_user_started ON mock_sessions(user_id, started_at)")


def downgrade():
    op.drop_index("uq_interview_open_turn")
    op.drop_table("interview_turns")
    op.drop_table("mock_sessions")
