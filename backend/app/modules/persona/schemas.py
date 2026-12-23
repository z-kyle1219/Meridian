from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, StringConstraints, model_validator

Entry = Annotated[str, StringConstraints(min_length=1, max_length=500)]


class DTO(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, frozen=True)


class Fields(DTO):
    school: str | None = Field(None, min_length=1, max_length=64)
    major: str | None = Field(None, min_length=1, max_length=64)
    grade: str | None = Field(None, min_length=1, max_length=64)
    city: str | None = Field(None, min_length=1, max_length=32)
    github_url: HttpUrl | None = None
    target_directions: list[Entry] = Field(default_factory=list, max_length=12)
    campus_experiences: list[Entry] = Field(default_factory=list, max_length=30)

class Patch(Fields):
    @model_validator(mode="after")
    def nonempty(self):
        if not self.model_fields_set or any(getattr(self, k) is None for k in self.model_fields_set):
            raise ValueError("请填写至少一项")
        return self


class Profile(Fields):
    revision: int
    persona_snapshot: dict
    pending_count: int


class Evidence(DTO):
    source_type: Literal["INTAKE"]
    source_id: UUID
    item_key: str


class Candidate(DTO):
    id: UUID
    kind: Literal["PROFILE"]
    evidence: Evidence
    payload: dict
    confirmation_status: Literal["PENDING_USER"]
    base_revision: int


class Queue(DTO):
    revision: int
    candidates: list[Candidate]


class Intake(Queue):
    intake_id: UUID


class Decision(DTO):
    id: UUID
    kind: Literal["PROFILE"]
    action: Literal["CONFIRM", "REJECT"]
    edited_payload: Patch | None = None


class Batch(DTO):
    revision: int = Field(ge=0)
    decisions: list[Decision] = Field(min_length=1, max_length=50)
