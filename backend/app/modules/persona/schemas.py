from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, StringConstraints, field_validator, model_validator

Entry = Annotated[str, StringConstraints(min_length=1, max_length=500)]
MetricKey = Annotated[str, StringConstraints(min_length=1, max_length=100)]
MetricVal = Annotated[str, StringConstraints(min_length=1, max_length=200)]


class DTO(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, frozen=True)


MediaPurpose = Literal["LOG_ATTACHMENT", "PROFILE_AVATAR", "PROFILE_COVER", "PROJECT_COVER"]


class MediaAsset(DTO):
    id: UUID
    purpose: MediaPurpose
    mime_type: str
    byte_size: int
    width: int | None = None
    height: int | None = None
    url: str
    created_at: datetime


_NULLABLE_PROFILE_FIELDS = frozenset({"companion_name", "avatar_media_id", "cover_media_id"})


class Fields(DTO):
    school: str | None = Field(None, min_length=1, max_length=64)
    major: str | None = Field(None, min_length=1, max_length=64)
    grade: str | None = Field(None, min_length=1, max_length=64)
    city: str | None = Field(None, min_length=1, max_length=32)
    github_url: HttpUrl | None = None
    bio: str | None = Field(None, min_length=1, max_length=240)
    companion_name: str | None = Field(None, min_length=1, max_length=24)
    avatar_media_id: UUID | None = None
    cover_media_id: UUID | None = None
    target_directions: list[Entry] = Field(default_factory=list, max_length=12)
    campus_experiences: list[Entry] = Field(default_factory=list, max_length=30)


class Patch(Fields):
    @model_validator(mode="after")
    def nonempty(self):
        if not self.model_fields_set or any(
            getattr(self, k) is None
            for k in self.model_fields_set
            if k not in _NULLABLE_PROFILE_FIELDS
        ):
            raise ValueError("请填写至少一项")
        return self


class IntakePatch(Fields):
    auto_confirm: bool = False

    @model_validator(mode="after")
    def nonempty(self):
        field_keys = self.model_fields_set - {"auto_confirm"}
        if not field_keys or any(
            getattr(self, k) is None
            for k in field_keys
            if k not in _NULLABLE_PROFILE_FIELDS
        ):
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
    cover_media_id: UUID | None = None

    @field_validator("role", mode="before")
    @classmethod
    def empty_role_to_none(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value


class ProjectCreate(ProjectFields):
    auto_confirm: bool = False


class ProjectPatch(DTO):
    name: str | None = Field(None, min_length=1, max_length=100)
    role: str | None = Field(None, max_length=200)
    description: str | None = Field(None, max_length=4000)
    tech_stack: list[Entry] | None = Field(None, max_length=30)
    actions: list[Entry] | None = Field(None, max_length=30)
    metrics: dict[MetricKey, MetricVal] | None = Field(None, max_length=30)
    cover_media_id: UUID | None = None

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
    cover_media_id: UUID | None = None
    cover_url: str | None = None
    created_at: datetime | None = None


class Profile(Fields):
    avatar_url: str | None = None
    cover_url: str | None = None
    projects: list[Project] = Field(default_factory=list)
    revision: int
    persona_snapshot: dict
    pending_count: int


class Evidence(DTO):
    source_type: Literal[
        "INTAKE",
        "CHAT",
        "RESUME_PDF",
        "MANUAL_PROJECT",
        "REPO_SCAN",
        "INTERVIEW_REVIEW",
        "PREP_LOG",
        "MEMORY_CHANGE",
        "SPOT_VERIFY",
    ]
    source_id: UUID
    item_key: str


class TopModule(DTO):
    path: str
    display_name: str
    role: str
    highlights: list[str]


class RepoScanSummary(DTO):
    primary_dir: str
    core_file_count: int
    skipped_aux_count: int = 0
    detected_stack: list[str] = Field(default_factory=list)
    verified_stack: list[str] = Field(default_factory=list)
    unverified_stack: list[str] = Field(default_factory=list)
    top_modules: list[TopModule] = Field(default_factory=list)


class RepoStatus(DTO):
    repo_id: UUID
    project_id: UUID
    project_name: str
    source_type: Literal["GITHUB_URL", "ZIP_UPLOAD"]
    repo_url: str
    scan_status: Literal["PENDING", "PROCESSING", "DONE", "FAILED"]
    confirmation_status: Literal["PENDING_USER", "CONFIRMED", "REJECTED"]
    scanned_at: Any
    summary: RepoScanSummary | None = None
    ast_skeleton: list[dict]
    error: dict | None


class WorkspaceProfile(Profile):
    project_repos: list[RepoStatus] = Field(default_factory=list)


class RepoAccepted(DTO):
    repo_id: UUID
    scan_status: Literal["PENDING"] = "PENDING"


BlindSpotCategory = Literal["TECH_DEPTH", "ARCHITECTURE", "PROJECT_TRUTH", "EXPRESSION"]


class BlindSpotFields(DTO):
    skill_tag: str = Field(min_length=1, max_length=120)
    category: BlindSpotCategory = "TECH_DEPTH"
    severity: int = Field(ge=1, le=5)
    failure_quote: str = Field(min_length=1, max_length=2000)
    expected_standard: str = Field(min_length=1, max_length=1000)
    action_item: str = Field(min_length=1, max_length=1000)


class BlindSpotPatch(DTO):
    skill_tag: str | None = Field(None, min_length=1, max_length=120)
    category: BlindSpotCategory | None = None
    severity: int | None = Field(None, ge=1, le=5)
    failure_quote: str | None = Field(None, min_length=1, max_length=2000)
    expected_standard: str | None = Field(None, min_length=1, max_length=1000)
    action_item: str | None = Field(None, min_length=1, max_length=1000)

    @model_validator(mode="after")
    def nonempty(self):
        if not self.model_fields_set or any(getattr(self, k) is None for k in self.model_fields_set):
            raise ValueError("请填写至少一项盲区修改字段")
        return self


class SpotVerifyRequest(DTO):
    note: str | None = Field(None, min_length=1, max_length=500)


class Spot(DTO):
    id: UUID
    skill_tag: str
    category: BlindSpotCategory = "TECH_DEPTH"
    severity: int = Field(ge=1, le=5)
    status: str
    hit_count: int = 1
    failure_quote: str = ""
    expected_standard: str
    action_item: str
    resolved_at: datetime | None = None
    resolution_note: str | None = None
    evidence: Evidence


LogType = Literal["DAILY_PREP", "REAL_INTERVIEW", "CODE_UPDATE", "REFLECTION"]
MemoryType = Literal["TECH_LEARNING", "INTERVIEW_LESSON", "PROJECT_UPDATE", "SELF_REFLECTION", "GOAL"]
TemporalMode = Literal["POINT", "INTERVAL", "ONGOING"]


class LogCreate(DTO):
    raw_content: str = Field(min_length=2, max_length=4000)
    log_type: LogType | None = None
    mood_tag: str | None = Field(None, min_length=1, max_length=32)
    related_jd_id: UUID | None = None
    happened_at: datetime | None = None
    is_pinned: bool = False
    image_media_ids: list[UUID] = Field(default_factory=list, max_length=9)


class LogUpdate(DTO):
    raw_content: str | None = Field(None, min_length=2, max_length=4000)
    log_type: LogType | None = None
    mood_tag: str | None = Field(None, max_length=32)
    related_jd_id: UUID | None = None
    happened_at: datetime | None = None
    is_pinned: bool | None = None
    image_media_ids: list[UUID] | None = Field(None, max_length=9)

    @field_validator("mood_tag", mode="before")
    @classmethod
    def empty_mood_to_none(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @model_validator(mode="after")
    def nonempty(self):
        if not self.model_fields_set:
            raise ValueError("请填写至少一项需要修改的字段")
        for key in ("raw_content", "happened_at", "is_pinned", "image_media_ids"):
            if key in self.model_fields_set and getattr(self, key) is None:
                raise ValueError("必填字段不能为空")
        return self


class PrepLog(DTO):
    id: UUID
    log_type: LogType | None = None
    raw_content: str
    mood_tag: str | None = None
    is_pinned: bool = False
    related_jd_id: UUID | None = None
    images: list[MediaAsset] = Field(default_factory=list)
    extraction_status: Literal["PENDING", "PROCESSING", "DONE", "FAILED"]
    happened_at: datetime
    created_at: datetime


class MemoryFields(DTO):
    memory_type: MemoryType = "TECH_LEARNING"
    content: str = Field(min_length=1, max_length=1000)
    skill_tags: list[Entry] = Field(default_factory=list, max_length=10)
    evidence_weight: Decimal = Decimal("0.5")
    temporal_mode: TemporalMode = "POINT"
    valid_from: datetime | None = None
    valid_until: datetime | None = None

    @field_validator("evidence_weight", mode="before")
    @classmethod
    def check_weight(cls, value: Any) -> Decimal:
        dec = Decimal(str(value)).quantize(Decimal("0.1"))
        if dec not in {Decimal("1.0"), Decimal("0.8"), Decimal("0.5"), Decimal("0.2")}:
            raise ValueError("evidence_weight 须为 1.0/0.8/0.5/0.2")
        return dec

    @model_validator(mode="after")
    def check_valid_window(self):
        if self.valid_from and self.valid_until and self.valid_until <= self.valid_from:
            raise ValueError("valid_until 必须晚于 valid_from")
        return self


class MemoryPatch(DTO):
    memory_type: MemoryType | None = None
    content: str | None = Field(None, min_length=1, max_length=1000)
    skill_tags: list[Entry] | None = Field(None, max_length=10)
    temporal_mode: TemporalMode | None = None

    @model_validator(mode="after")
    def nonempty(self):
        if not self.model_fields_set or any(getattr(self, k) is None for k in self.model_fields_set):
            raise ValueError("请填写至少一项记忆修改字段")
        return self


class MemoryChangeRequest(DTO):
    change_type: Literal["RETRACT", "SUPERSEDE"]
    reason: str | None = Field(None, min_length=1, max_length=500)
    replacement: MemoryFields | None = None
    auto_confirm: bool = False

    @model_validator(mode="after")
    def validate_replacement(self):
        if self.change_type == "SUPERSEDE" and self.replacement is None:
            raise ValueError("替代记忆时必须提供新记忆内容")
        if self.change_type == "RETRACT" and self.replacement is not None:
            raise ValueError("撤回记忆时不能提供替代内容")
        return self


class Memory(DTO):
    id: UUID
    memory_type: MemoryType
    content: str
    skill_tags: list[str] = Field(default_factory=list)
    evidence_weight: Decimal
    temporal_mode: TemporalMode
    valid_from: datetime
    valid_until: datetime | None = None
    embedding_status: str | None = None
    evidence: Evidence
    created_at: datetime


class ActivityDay(DTO):
    date: str
    log_count: int = 0
    interview_count: int = 0
    memory_count: int = 0
    total: int = 0
    highlights: list[str] = Field(default_factory=list)


class ActivitySummary(DTO):
    timezone: str
    days: int
    streak_days: int
    active_days: int
    total_logs: int
    total_interviews: int
    total_memories: int
    daily: list[ActivityDay] = Field(default_factory=list)


class MemoryEvolution(DTO):
    old_id: UUID
    old_content: str
    old_date: datetime
    new_id: UUID
    new_content: str
    new_date: datetime
    skill_tags: list[str] = Field(default_factory=list)


class SelfReportedPortrait(DTO):
    directions: list[str] = Field(default_factory=list)
    project_skills: list[str] = Field(default_factory=list)
    verified_code_skills: list[str] = Field(default_factory=list)
    memory_themes: list[str] = Field(default_factory=list)
    project_count: int = 0


class VerifiedPortrait(DTO):
    has_samples: bool
    status_label: str
    interview_count: int = 0
    average_score: int | None = None
    passed_skills: list[str] = Field(default_factory=list)
    mastered_spots_count: int = 0
    unresolved_spots_count: int = 0


class GrowthPortrait(DTO):
    self_reported: SelfReportedPortrait
    verified: VerifiedPortrait
    evolutions: list[MemoryEvolution] = Field(default_factory=list)


class CodeFact(DTO):
    project_id: UUID
    evidence: Evidence
    content: str
    skill_tags: list[str]


class Context(DTO):
    profile: Profile
    spots: list[Spot] = Field(default_factory=list)
    code: list[CodeFact] = Field(default_factory=list)
    memories: list[Memory] = Field(default_factory=list)


class Candidate(DTO):
    id: UUID
    kind: Literal[
        "PROFILE",
        "PROJECT",
        "REPO_SCAN",
        "BLIND_SPOT",
        "MEMORY",
        "MEMORY_CHANGE",
        "SPOT_UPDATE",
    ]
    evidence: Evidence
    payload: dict
    confirmation_status: Literal["PENDING_USER", "CONFIRMED"]
    base_revision: int | None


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
    kind: Literal[
        "PROFILE",
        "PROJECT",
        "REPO_SCAN",
        "BLIND_SPOT",
        "MEMORY",
        "MEMORY_CHANGE",
        "SPOT_UPDATE",
    ]
    action: Literal["CONFIRM", "REJECT"]
    edited_payload: dict[str, Any] | None = None

    @model_validator(mode="after")
    def validate_payload_by_kind(self):
        if self.kind in {"REPO_SCAN", "MEMORY_CHANGE", "SPOT_UPDATE"} and self.edited_payload is not None:
            raise ValueError("此类型候选不可直接编辑")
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
            elif self.kind == "BLIND_SPOT":
                validated = BlindSpotPatch.model_validate(self.edited_payload)
                object.__setattr__(
                    self,
                    "edited_payload",
                    validated.model_dump(mode="json", exclude_unset=True),
                )
            elif self.kind == "MEMORY":
                validated = MemoryPatch.model_validate(self.edited_payload)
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


CompanionIntent = Literal["GROWTH_LOG", "PROFILE_UPDATE", "PROJECT_ADD", "PROJECT_UPDATE"]
CompanionCardStatus = Literal["PENDING", "APPLIED", "DISMISSED"]


class CompanionActionCard(DTO):
    card_id: UUID
    intent: CompanionIntent
    summary: str = Field(min_length=1, max_length=120)
    payload: dict[str, Any] = Field(default_factory=dict)
    status: CompanionCardStatus = "PENDING"
    target_project_id: UUID | None = None


class CompanionMessage(DTO):
    id: UUID
    role: Literal["user", "assistant"]
    content: str
    images: list[MediaAsset] = Field(default_factory=list)
    action_cards: list[CompanionActionCard] = Field(default_factory=list)
    created_at: datetime


class CompanionChatRequest(DTO):
    message: str = Field(min_length=1, max_length=4000)
    image_media_ids: list[UUID] = Field(default_factory=list, max_length=9)


class CompanionChatTurn(DTO):
    user_message: CompanionMessage
    assistant_message: CompanionMessage


class CompanionCardDecision(DTO):
    action: Literal["APPLY", "DISMISS"]
    edited_payload: dict[str, Any] | None = None

    @model_validator(mode="after")
    def check_dismiss_payload(self):
        if self.action == "DISMISS" and self.edited_payload is not None:
            raise ValueError("忽略动作卡时不能附带修改内容")
        return self
