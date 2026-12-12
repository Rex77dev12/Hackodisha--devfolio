"""Typed shapes shared by the pipeline, the API and the export. Mirrors the blueprint's data model
(GuideSession, InterfaceElement, ElementMapping, RevisedStep)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ImageVersion = Literal["old", "new"]
MappingType = Literal["unchanged", "moved", "renamed", "replaced", "missing", "uncertain"]
Confidence = Literal["High", "Medium", "Low", "No match"]
ReviewStatus = Literal["pending", "accepted", "edited", "rejected"]
Decision = Literal["pending", "accepted", "rejected"]


class Box(BaseModel):
    """Pixel box in the coordinate space of the image it belongs to."""

    x: int
    y: int
    w: int
    h: int

    @property
    def cx(self) -> float:
        return self.x + self.w / 2

    @property
    def cy(self) -> float:
        return self.y + self.h / 2


class InterfaceElement(BaseModel):
    id: str
    image_version: ImageVersion
    visible_text: str          # cleaned for display (spacing fixed); see raw_text
    raw_text: str              # exactly what OCR returned
    element_type: str          # toolbar item, menu item, button, heading, label, text
    bounding_box: Box
    ocr_confidence: float
    region: str                # plain-words location, e.g. "in the top-right corner"
    group_id: str | None = None  # vertical list / menu this element belongs to


class ElementGroup(BaseModel):
    id: str
    image_version: ImageVersion
    element_ids: list[str]
    trigger_element_id: str | None = None
    kind: str = "list"         # list | menu | profile menu | settings menu
    bounding_box: Box


class CandidateSignals(BaseModel):
    text: float = 0.0
    synonym: float = 0.0
    position: float = 0.0
    context: float = 0.0
    element_type: float = 0.0
    structural: float = 0.0


class Candidate(BaseModel):
    new_element_id: str
    text: str
    score: float
    signals: CandidateSignals
    reasons: list[str] = Field(default_factory=list)


class ElementMapping(BaseModel):
    id: str
    step_index: int
    old_element_id: str | None
    old_text: str
    instruction_fragment: str
    candidates: list[Candidate] = Field(default_factory=list)
    chosen_new_element_id: str | None = None
    mapping_type: MappingType
    confidence_label: Confidence
    observed: list[str] = Field(default_factory=list)   # facts read from the images
    inferred: list[str] = Field(default_factory=list)   # conclusions drawn from those facts
    unresolved_questions: list[str] = Field(default_factory=list)
    source: Literal["deterministic", "claude-vision"] = "deterministic"
    human_decision: Decision = "pending"


class StepClause(BaseModel):
    index: int
    text: str
    old_element_id: str | None
    mapping_id: str | None


class RevisedStep(BaseModel):
    original_text: str
    proposed_text: str | None
    accepted_text: str | None = None
    review_status: ReviewStatus = "pending"
    needs_input: bool = False
    message: str | None = None
    wording_source: Literal["deterministic", "claude-vision"] = "deterministic"


class ChangedRegions(BaseModel):
    aligned: bool
    changed_fraction: float
    old: list[Box]
    new: list[Box]
    note: str


class EngineInfo(BaseModel):
    ocr: str
    reasoning: Literal["deterministic", "deterministic + claude-vision"]
    vision_note: str | None = None


class ImageInfo(BaseModel):
    width: int
    height: int
    url: str


class HistoryEvent(BaseModel):
    at: str
    event: str
    detail: str = ""


class AnalysisResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_id: str
    created_at: str
    expires_at: str
    engine: EngineInfo
    images: dict[str, ImageInfo]
    elements: dict[str, list[InterfaceElement]]
    groups: dict[str, list[ElementGroup]]
    changed_regions: ChangedRegions
    layout_similarity: float
    redesign_detected: bool
    clauses: list[StepClause]
    mappings: list[ElementMapping]
    revised_step: RevisedStep
    notices: list[str] = Field(default_factory=list)
    prepared_example: str | None = None
    guide_id: str | None = None
    history: list[HistoryEvent] = Field(default_factory=list)


# ---- requests ---------------------------------------------------------------------------------

class GuideStepSummary(BaseModel):
    number: int
    session_id: str
    original_text: str
    proposed_text: str | None
    accepted_text: str | None
    review_status: str
    needs_input: bool
    reuses_previous_screenshots: bool


class GuideResult(BaseModel):
    guide_id: str
    title: str
    created_at: str
    expires_at: str
    steps: list[GuideStepSummary]
    approved_count: int
    max_steps: int
    prepared_example: str | None = None


class CreateGuideRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(default="", max_length=120)


class MoveStepRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    session_id: str = Field(max_length=40)
    direction: Literal["up", "down"]


class ChooseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mapping_id: str = Field(max_length=40)
    new_element_id: str | None = Field(default=None, max_length=40)


class MappingDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mapping_id: str = Field(max_length=40)
    decision: Decision


class ReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["accept", "edit", "reject"]
    text: str | None = Field(default=None, max_length=600)
    mapping_decisions: list[MappingDecision] = Field(default_factory=list, max_length=20)
