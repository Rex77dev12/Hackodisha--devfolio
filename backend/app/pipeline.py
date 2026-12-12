"""Upload -> validate -> OCR -> visual comparison -> candidate mapping -> (optional vision
reasoning) -> revised step. Pure function of its inputs; storage lives in sessions.py."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field

from pydantic import ValidationError

from . import ocr, vision
from .config import Settings
from .imaging import LoadedImage, changed_regions, load_image
from .instruction import Clause, match_clauses
from .layout import build_elements, find_groups
from .mapping import classify, link_menu_triggers, score_candidates
from .rewrite import revise
from .schemas import (
    ChangedRegions,
    ElementGroup,
    ElementMapping,
    InterfaceElement,
    RevisedStep,
    StepClause,
)
from .text import text_similarity

_OCR_CACHE: dict[tuple[str, str], list] = {}
_OCR_CACHE_MAX = 32


def _read(engine, img: LoadedImage) -> list:
    """OCR with a small in-memory cache, so steps that reuse a screenshot are fast."""
    key = (engine.name, hashlib.sha256(img.png_bytes).hexdigest())
    if key not in _OCR_CACHE:
        if len(_OCR_CACHE) >= _OCR_CACHE_MAX:
            _OCR_CACHE.pop(next(iter(_OCR_CACHE)))
        _OCR_CACHE[key] = engine.read(img.image)
    return _OCR_CACHE[key]


class InputError(ValueError):
    """Plain-language problem with the user's input."""


@dataclass
class Analysis:
    old: LoadedImage
    new: LoadedImage
    instruction: str
    old_elements: list[InterfaceElement]
    new_elements: list[InterfaceElement]
    old_groups: list[ElementGroup]
    new_groups: list[ElementGroup]
    regions: ChangedRegions
    layout_similarity: float
    redesign: bool
    clauses: list[Clause]
    mappings: list[ElementMapping]
    revised: RevisedStep
    ocr_engine: str
    vision_used: bool = False
    vision_note: str | None = None
    notices: list[str] = field(default_factory=list)

    @property
    def new_by_id(self) -> dict[str, InterfaceElement]:
        return {e.id: e for e in self.new_elements}

    def step_clauses(self) -> list[StepClause]:
        by_step = {m.step_index: m.id for m in self.mappings}
        return [StepClause(index=c.index, text=c.text,
                           old_element_id=c.element.id if c.element else None,
                           mapping_id=by_step.get(c.index)) for c in self.clauses]

    def rewrite(self) -> None:
        self.revised = revise(self.instruction, self.clauses, self.mappings, self.new_by_id,
                              self.new_groups)


def layout_similarity(old_els, new_els, dims) -> float:
    wa, ha, wb, hb = dims
    short = [e for e in old_els if len(e.visible_text.split()) <= 4]
    if not short:
        return 0.0
    hits = 0
    for o in short:
        for n in new_els:
            if text_similarity(o.visible_text, n.visible_text) >= 0.9:
                dx = o.bounding_box.cx / wa - n.bounding_box.cx / wb
                dy = o.bounding_box.cy / ha - n.bounding_box.cy / hb
                if (dx * dx + dy * dy) ** 0.5 < 0.06:
                    hits += 1
                    break
    return round(hits / len(short), 3)


def analyze(
    old_bytes: bytes,
    new_bytes: bytes,
    instruction: str,
    settings: Settings,
    *,
    use_vision: bool = False,
    vision_client=None,
) -> Analysis:
    instruction = " ".join((instruction or "").split())
    if not instruction:
        raise InputError("Please paste the tutorial step you want to update.")
    if len(instruction) > settings.max_instruction_chars:
        raise InputError(
            f"The tutorial step is longer than {settings.max_instruction_chars} characters. "
            "Paste one step at a time."
        )
    old = load_image(old_bytes, max_bytes=settings.max_upload_bytes,
                     max_side=settings.max_image_side, label="old")
    new = load_image(new_bytes, max_bytes=settings.max_upload_bytes,
                     max_side=settings.max_image_side, label="current")

    engine = ocr.get_engine(settings.ocr_engine)
    old_els = build_elements(_read(engine, old), old.image, "old")
    new_els = build_elements(_read(engine, new), new.image, "new")
    notices: list[str] = []
    if not old_els:
        raise InputError("ORYN could not read any text in the old screenshot. Try a sharper, "
                         "full-size screenshot.")
    if not new_els:
        notices.append("No text was read in the current screenshot, so no control can be "
                       "matched.")
    old_groups = find_groups(old_els, old.width, old.height, "old")
    new_groups = find_groups(new_els, new.width, new.height, "new")
    regions = changed_regions(old, new)
    dims = (old.width, old.height, new.width, new.height)
    sim = layout_similarity(old_els, new_els, dims)
    redesign = sim < 0.3 and (regions.changed_fraction > 0.2 or not regions.aligned)
    if redesign:
        notices.append(
            f"The layout changed substantially (only {round(sim * 100)}% of the old labels are "
            "still in the same place). ORYN did not use position as evidence."
        )

    clauses = match_clauses(instruction, old_els)
    old_by_id = {e.id: e for e in old_els}
    new_by_id = {e.id: e for e in new_els}
    mappings: list[ElementMapping] = []
    for c in clauses:
        if c.element is None:
            notices.append(f'No control in the old screenshot matches "{c.text}". That part of '
                           "the step is kept as written.")
            continue
        cands = score_candidates(c.element, old_els, new_els, dims, redesign)
        mappings.append(classify(f"m{c.index + 1}", c, cands, c.element, new_by_id, dims,
                                 redesign))
    link_menu_triggers(clauses, {m.step_index: m for m in mappings}, old_groups, new_groups,
                       old_by_id, new_by_id)

    analysis = Analysis(
        old=old, new=new, instruction=instruction, old_elements=old_els, new_elements=new_els,
        old_groups=old_groups, new_groups=new_groups, regions=regions, layout_similarity=sim,
        redesign=redesign, clauses=clauses, mappings=mappings,
        revised=RevisedStep(original_text=instruction, proposed_text=None),
        ocr_engine=engine.name, notices=notices,
    )
    analysis.rewrite()

    if use_vision:
        ok, note = vision.available(settings) if vision_client is None else (True, "test client")
        analysis.vision_note = note
        if ok and mappings:
            try:
                msgs = vision.build_messages(old.png_bytes, new.png_bytes, instruction, old_els,
                                             new_els, mappings)
                result = vision.call_claude(settings, msgs, client=vision_client)
                analysis.notices += vision.merge(result, mappings, set(old_by_id), new_by_id)
                analysis.vision_used = True
                analysis.rewrite()
                proposed = result.revised_instruction
                if (proposed and analysis.revised.proposed_text
                        and vision.wording_is_grounded(proposed, new_els, instruction)):
                    analysis.revised.proposed_text = proposed.strip()
                    analysis.revised.wording_source = "claude-vision"
                elif proposed:
                    analysis.notices.append(
                        "Claude's wording named a control ORYN could not find in the current "
                        "screenshot, so ORYN kept its own wording."
                    )
                analysis.vision_note = "Claude vision reviewed this comparison."
            except (ValidationError, ValueError) as exc:
                analysis.vision_note = ("Claude vision returned output that failed validation "
                                        f"({type(exc).__name__}); the deterministic result is "
                                        "shown.")
            except Exception as exc:  # noqa: BLE001 - network, auth, refusal: fall back
                analysis.vision_note = (f"Claude vision was not reachable ({type(exc).__name__});"
                                        " the deterministic result is shown.")
    return analysis
