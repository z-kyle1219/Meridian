from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator


class DTO(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)


class PreviewRequest(DTO):
    source_type: Literal["TEXT", "SCREENSHOT"]
    raw_text: str = Field(default="", max_length=30000)
    company_name: str | None = Field(default=None, max_length=100)
    job_title: str | None = Field(default=None, max_length=100)

    @field_validator("company_name")
    @classmethod
    def normalize_company_name(cls, value: str | None) -> str | None:
        return value or None


Requirement = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]


class Requirements(DTO):
    required: list[Requirement] = Field(default_factory=list, max_length=100)
    preferred: list[Requirement] = Field(default_factory=list, max_length=100)
    focus: list[Requirement] = Field(default_factory=list, max_length=100)


class Preview(PreviewRequest):
    preview_id: UUID
    job_title: str
    parsed_requirements: Requirements


class SavePreview(PreviewRequest):
    preview_id: UUID
    job_title: str = Field(min_length=1, max_length=100)
    parsed_requirements: Requirements


class JD(SavePreview):
    id: UUID
    parsed_requirements: Requirements
    application_status: Literal["SAVED", "APPLIED", "INTERVIEWING", "REJECTED", "OFFER"]
    preview_id: UUID | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class Status(DTO):
    application_status: Literal["SAVED", "APPLIED", "INTERVIEWING", "REJECTED", "OFFER"]
