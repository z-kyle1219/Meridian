from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, StringConstraints, field_validator, model_validator

Entry = Annotated[str, StringConstraints(min_length=1, max_length=500)]
MetricKey = Annotated[str, StringConstraints(min_length=1, max_length=100)]
MetricVal = Annotated[str, StringConstraints(min_length=1, max_length=200)]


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


class ChatIntake(DTO):
    turn: int = Field(ge=1, le=2)
    message: str = Field(min_length=2, max_length=8000)


class ProjectFields(DTO):
    name: str = Field(min_length=1, max_length=100)
    role: str | None = Field(None, max_length=200)
    description: str = Field(default="", max_length=4000)
    tech_stack: list[Entry] = Field(default_factory=list, max_length=30)
    actions: list[Entry] = Field(default_factory=list, max_length=30)
    metrics: dict[MetricKey, MetricVal] = Field(default_factory=dict, max_length=30)

    @field_validator("role", mode="before")
    @classmethod
    def empty_role_to_none(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value


class ProjectPatch(DTO):
    name: str | None = Field(None, min_length=1, max_length=100)
    role: str | None = Field(None, max_length=200)
    description: str | None = Field(None, max_length=4000)
    tech_stack: list[Entry] | None = Field(None, max_length=30)
    actions: list[Entry] | None = Field(None, max_length=30)
    metrics: dict[MetricKey, MetricVal] | None = Field(None, max_length=30)

    @field_validator("role", mode="before")
    @classmethod
    def empty_role_to_none(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @model_validator(mode="after")
    def nonempty(self):
        if not self.model_fields_set:
            raise ValueError("请填写至少一项项目字段")
        for key in ("name", "description", "tech_stack", "actions", "metrics"):
            if key in self.model_fields_set and getattr(self, key) is None:
                raise ValueError("项目必填结构字段不能为空")
        return self


class ChatResult(DTO):
    turn: int
    extracted: Fields
    projects: list[ProjectFields] = Field(default_factory=list)
    candidates: list["Candidate"] = Field(default_factory=list)
    intake_id: UUID | None = None
    revision: int | None = None
    note: str


class Project(DTO):
    id: UUID
    name: str
    role: str | None
    description: str
    tech_stack: list[str]
    actions: list[str]
    metrics: dict[str, str]


class Profile(Fields):
    projects: list[Project] = Field(default_factory=list)
    revision: int
    persona_snapshot: dict
    pending_count: int


class Evidence(DTO):
    source_type: Literal["INTAKE", "CHAT", "RESUME_PDF", "MANUAL_PROJECT"]
    source_id: UUID
    item_key: str


class Candidate(DTO):
    id: UUID
    kind: Literal["PROFILE", "PROJECT"]
    evidence: Evidence
    payload: dict
    confirmation_status: Literal["PENDING_USER"]
    base_revision: int


class ResumePreview(DTO):
    intake_id: UUID
    revision: int
    extracted_text: str
    candidates: list[Candidate]
    used_ocr: bool
    note: str


class Queue(DTO):
    revision: int
    candidates: list[Candidate]


class Intake(Queue):
    intake_id: UUID
    extracted_text: str | None = None
    used_ocr: bool = False
    turn: int | None = None
    note: str | None = None


class RawTextIntake(DTO):
    raw_text: str = Field(min_length=2, max_length=30000)
    source_type: Literal["CHAT", "RESUME_PDF"] = "RESUME_PDF"


class ChatEnvelope(DTO):
    chat: ChatIntake


class Decision(DTO):
    id: UUID
    kind: Literal["PROFILE", "PROJECT"]
    action: Literal["CONFIRM", "REJECT"]
    edited_payload: dict[str, Any] | None = None

    @model_validator(mode="after")
    def validate_payload_by_kind(self):
        if self.action == "REJECT":
            if self.edited_payload is not None:
                raise ValueError("拒绝时不能编辑")
            return self
        if self.edited_payload is not None:
            if self.kind == "PROFILE":
                validated = Patch.model_validate(self.edited_payload)
                object.__setattr__(
                    self,
                    "edited_payload",
                    validated.model_dump(mode="json", exclude_unset=True),
                )
            else:
                validated = ProjectPatch.model_validate(self.edited_payload)
                object.__setattr__(
                    self,
                    "edited_payload",
                    validated.model_dump(mode="json", exclude_unset=True),
                )
        return self


class Batch(DTO):
    revision: int = Field(ge=0)
    decisions: list[Decision] = Field(min_length=1, max_length=50)
