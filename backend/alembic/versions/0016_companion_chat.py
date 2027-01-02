from alembic import op

revision = "0016_companion_chat"
down_revision = "0015_media_and_images"


def upgrade():
    op.execute("ALTER TABLE user_profiles ADD COLUMN companion_name varchar(24)")
    op.execute("""
        CREATE TABLE companion_messages (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid NOT NULL REFERENCES users(id),
            role varchar(16) NOT NULL CHECK (role IN ('user', 'assistant')),
            content text NOT NULL CHECK (length(btrim(content)) > 0),
            image_media_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[]
                CHECK (coalesce(array_length(image_media_ids, 1), 0) <= 9),
            action_cards jsonb NOT NULL DEFAULT '[]'::jsonb,
            created_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE (user_id, id)
        )
    """)
    op.execute("""
        CREATE INDEX idx_companion_messages_user_created
        ON companion_messages (user_id, created_at DESC)
    """)


def downgrade():
    op.execute("DROP TABLE companion_messages")
    op.execute("ALTER TABLE user_profiles DROP COLUMN companion_name")
