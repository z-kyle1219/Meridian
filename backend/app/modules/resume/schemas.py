from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class DTO(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)


class Generate(DTO):
    resume_type: Literal["MASTER", "TAILORED"]
    parent_version_id: UUID | None = None
    target_jd_id: UUID | None = None
    project_ids: list[UUID] | None = Field(default=None, max_length=100)


class Edit(DTO):
    item_id: UUID
    text: str = Field(min_length=1, max_length=24000)
    is_locked: bool = False


class Bullet(Edit):
    source_type: Literal["PROFILE", "PROJECT", "REPO_SCAN"]
    source_id: UUID
    project_id: UUID | None = None
    section: Literal["header", "education", "projects", "campus"] | None = None


class Save(DTO):
    items: list[Edit] = Field(min_length=1, max_length=200)
    unlocked_item_ids: set[UUID] = Field(default_factory=set, max_length=200)


class Version(DTO):
    id: UUID
    resume_type: Literal["MASTER", "TAILORED"]
    parent_version_id: UUID | None
    target_jd_id: UUID | None = None
    match_score: int | None = Field(default=None, ge=0, le=100)
    gaps: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)
    items: list[Bullet]
    page_count: int
    created_at: datetime
