from alembic import op

revision = "0012_memory_embed_changes"
down_revision = "0011_prep_logs_and_memories"


def upgrade():
    op.execute("""
        ALTER TABLE prep_memories
        ADD COLUMN embedding_lease_until timestamptz,
        ADD COLUMN embedding_attempts integer NOT NULL DEFAULT 0 CHECK (embedding_attempts >= 0)
    """)
    op.execute("""
        CREATE INDEX ix_prep_memories_embedding
        ON prep_memories(embedding_status, embedding_lease_until)
        WHERE confirmation_status = 'CONFIRMED'
    """)
    op.execute("ALTER TABLE profile_changes DROP CONSTRAINT profile_changes_kind_check")
    op.execute("""
        ALTER TABLE profile_changes ADD CONSTRAINT profile_changes_kind_check
        CHECK (kind IN ('PROFILE', 'PROJECT', 'MEMORY_CHANGE'))
    """)
    op.execute("ALTER TABLE profile_changes DROP CONSTRAINT profile_changes_source_type_check")
    op.execute("""
        ALTER TABLE profile_changes ADD CONSTRAINT profile_changes_source_type_check
        CHECK (source_type IN ('INTAKE', 'CHAT', 'RESUME_PDF', 'MANUAL_PROJECT', 'MEMORY_CHANGE'))
    """)


def downgrade():
    op.execute("DELETE FROM profile_changes WHERE kind = 'MEMORY_CHANGE' OR source_type = 'MEMORY_CHANGE'")
    op.execute("ALTER TABLE profile_changes DROP CONSTRAINT profile_changes_source_type_check")
    op.execute("""
        ALTER TABLE profile_changes ADD CONSTRAINT profile_changes_source_type_check
        CHECK (source_type IN ('INTAKE', 'CHAT', 'RESUME_PDF', 'MANUAL_PROJECT'))
    """)
    op.execute("ALTER TABLE profile_changes DROP CONSTRAINT profile_changes_kind_check")
    op.execute("""
        ALTER TABLE profile_changes ADD CONSTRAINT profile_changes_kind_check
        CHECK (kind IN ('PROFILE', 'PROJECT'))
    """)
    op.drop_index("ix_prep_memories_embedding", table_name="prep_memories")
    op.execute("""
        ALTER TABLE prep_memories
        DROP COLUMN embedding_attempts,
        DROP COLUMN embedding_lease_until
    """)
