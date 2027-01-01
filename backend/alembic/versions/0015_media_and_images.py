from alembic import op

revision = "0015_media_and_images"
down_revision = "0014_personal_space"


def upgrade():
    op.execute("""
        CREATE TABLE user_media (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            user_id uuid NOT NULL REFERENCES users(id),
            purpose text NOT NULL CHECK (
                purpose IN ('LOG_ATTACHMENT', 'PROFILE_AVATAR', 'PROFILE_COVER', 'PROJECT_COVER')
            ),
            storage_key text NOT NULL UNIQUE,
            mime_type varchar(32) NOT NULL CHECK (
                mime_type IN ('image/png', 'image/jpeg', 'image/webp')
            ),
            byte_size integer NOT NULL CHECK (byte_size > 0 AND byte_size <= 5242880),
            width smallint CHECK (width IS NULL OR width > 0),
            height smallint CHECK (height IS NULL OR height > 0),
            created_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE (user_id, id)
        )
    """)
    op.execute("""
        CREATE INDEX idx_user_media_user_purpose_created
        ON user_media (user_id, purpose, created_at DESC)
    """)

    op.execute("""
        ALTER TABLE user_profiles
            ADD COLUMN avatar_media_id uuid,
            ADD COLUMN cover_media_id uuid
    """)
    op.execute("""
        ALTER TABLE user_profiles
            ADD CONSTRAINT fk_user_profiles_avatar_media
                FOREIGN KEY (user_id, avatar_media_id)
                REFERENCES user_media (user_id, id)
                ON DELETE RESTRICT,
            ADD CONSTRAINT fk_user_profiles_cover_media
                FOREIGN KEY (user_id, cover_media_id)
                REFERENCES user_media (user_id, id)
                ON DELETE RESTRICT
    """)
    op.execute("""
        CREATE INDEX idx_user_profiles_avatar_media
        ON user_profiles (user_id, avatar_media_id)
        WHERE avatar_media_id IS NOT NULL
    """)
    op.execute("""
        CREATE INDEX idx_user_profiles_cover_media
        ON user_profiles (user_id, cover_media_id)
        WHERE cover_media_id IS NOT NULL
    """)

    op.execute("ALTER TABLE projects ADD COLUMN cover_media_id uuid")
    op.execute("""
        ALTER TABLE projects
            ADD CONSTRAINT fk_projects_cover_media
                FOREIGN KEY (user_id, cover_media_id)
                REFERENCES user_media (user_id, id)
                ON DELETE RESTRICT
    """)
    op.execute("""
        CREATE INDEX idx_projects_cover_media
        ON projects (user_id, cover_media_id)
        WHERE cover_media_id IS NOT NULL
    """)

    op.execute("""
        ALTER TABLE prep_logs
            ADD COLUMN image_media_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[]
            CHECK (coalesce(array_length(image_media_ids, 1), 0) <= 9)
    """)


def downgrade():
    op.execute("ALTER TABLE prep_logs DROP COLUMN image_media_ids")

    op.execute("ALTER TABLE projects DROP CONSTRAINT fk_projects_cover_media")
    op.execute("DROP INDEX IF EXISTS idx_projects_cover_media")
    op.execute("ALTER TABLE projects DROP COLUMN cover_media_id")

    op.execute("ALTER TABLE user_profiles DROP CONSTRAINT fk_user_profiles_cover_media")
    op.execute("ALTER TABLE user_profiles DROP CONSTRAINT fk_user_profiles_avatar_media")
    op.execute("DROP INDEX IF EXISTS idx_user_profiles_cover_media")
    op.execute("DROP INDEX IF EXISTS idx_user_profiles_avatar_media")
    op.execute("""
        ALTER TABLE user_profiles
            DROP COLUMN cover_media_id,
            DROP COLUMN avatar_media_id
    """)

    op.execute("DROP TABLE user_media")
