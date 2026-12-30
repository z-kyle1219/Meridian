from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from ..persona.schemas import Evidence


class DTO(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)


class Start(DTO):
    session_mode: Literal["BASELINE_AUDIT", "JD_TARGETED", "REGRESSION_DRILL"]
    resume_version_id: UUID | None = None
    target_jd_id: UUID | None = None
    spot_ids: list[UUID] = Field(default_factory=list, max_length=4)


class Answer(DTO):
    turn_index: int = Field(ge=1, le=12)
    user_answer: str = Field(min_length=1, max_length=12000)


class Verdict(DTO):
    result: Literal["PASS", "INTERCEPT", "SKIP"]
    is_rote: bool
    diagnosis: str = Field(min_length=1, max_length=2000)
    score: int | None = Field(ge=0, le=100)
    evidence: list[Evidence] = Field(default_factory=list)


class Turn(DTO):
    id: UUID
    turn_index: int
    skill_topic: str
    probe_depth: int
    interviewer_question: str
    user_answer: str | None = None
    critic_verdict: Verdict | None = None
    answered_at: datetime | None = None
    eval_attempts: int = 0
    eval_error: str | None = None


class Session(DTO):
    id: UUID
    session_mode: Literal["BASELINE_AUDIT", "JD_TARGETED", "REGRESSION_DRILL"]
    resume_version_id: UUID | None = None
    target_jd_id: UUID | None = None
    target_spot_ids: list[UUID] = Field(default_factory=list)
    initial_topics: list[str]
    started_at: datetime
    ended_at: datetime | None = None
    extraction_status: str | None = None
    overall_score: int | None = None
    summary: str | None = None
    turns: list[Turn] = Field(default_factory=list)


class TurnEvidence(DTO):
    turn_id: UUID
    turn_index: int
    skill_topic: str
    probe_depth: int
    interviewer_question: str
    user_answer: str | None = None
    verdict: Verdict | None = None


class Review(DTO):
    session_id: UUID
    summary: str
    turns: list[TurnEvidence] = Field(default_factory=list)


class SessionSummary(DTO):
    id: UUID
    session_mode: Literal["BASELINE_AUDIT", "JD_TARGETED", "REGRESSION_DRILL"]
    target_jd_id: UUID | None = None
    started_at: datetime
    ended_at: datetime | None = None
    overall_score: int | None = None
    summary: str | None = None
    passed_topics: list[str] = Field(default_factory=list)
