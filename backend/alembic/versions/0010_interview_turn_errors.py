from alembic import op

revision = "0010_interview_turn_errors"
down_revision = "0009_blind_spots"


def upgrade():
    op.execute("""
        ALTER TABLE interview_turns
        ADD COLUMN eval_attempts integer NOT NULL DEFAULT 0 CHECK (eval_attempts >= 0),
        ADD COLUMN eval_error text
    """)


def downgrade():
    op.execute("""
        ALTER TABLE interview_turns
        DROP COLUMN eval_error,
        DROP COLUMN eval_attempts
    """)
