"""Write the revised tutorial step from the mappings. Only clauses whose control changed are
rewritten; nothing is written for a control without a defensible match."""

from __future__ import annotations

from .instruction import Clause
from .mapping import MISSING_MESSAGE
from .schemas import ElementGroup, ElementMapping, InterfaceElement, RevisedStep
from .text import is_initials


def _cap(s: str) -> str:
    return s[:1].upper() + s[1:] if s else s


def _opener_phrase(el: InterfaceElement, groups_by_trigger: dict[str, ElementGroup]) -> str:
    g = groups_by_trigger.get(el.id)
    if g and g.kind == "profile menu":
        what = f'the "{el.visible_text}" avatar' if is_initials(el.visible_text) \
            else f"{el.visible_text}"
        return f"open your profile menu ({what} {el.region})"
    if is_initials(el.visible_text):
        return f'click the "{el.visible_text}" avatar {el.region}'
    return f"click {el.visible_text} {el.region}"


def _clause_text(
    clause: Clause,
    m: ElementMapping | None,
    new_by_id: dict[str, InterfaceElement],
    groups_by_trigger: dict[str, ElementGroup],
    prev_opened_menu: bool,
) -> str | None:
    if m is None or m.mapping_type == "unchanged":
        return clause.text
    if m.chosen_new_element_id is None:
        return None
    new = new_by_id[m.chosen_new_element_id]
    if new.id in groups_by_trigger:
        return _opener_phrase(new, groups_by_trigger)
    verb = clause.verb or "click"
    if m.mapping_type == "renamed" and clause.span and not any(
        "moved" in s for s in m.inferred
    ) and "page layout changed" not in " ".join(m.inferred):
        a, b = clause.span
        return clause.text[:a] + new.visible_text + clause.text[b:]
    if prev_opened_menu:
        return f"{'select' if verb == 'click' else verb} {new.visible_text}"
    return f"{verb} {new.visible_text} {new.region}"


def revise(
    instruction: str,
    clauses: list[Clause],
    mappings: list[ElementMapping],
    new_by_id: dict[str, InterfaceElement],
    new_groups: list[ElementGroup],
) -> RevisedStep:
    by_step = {m.step_index: m for m in mappings}
    groups_by_trigger = {g.trigger_element_id: g for g in new_groups if g.trigger_element_id}
    if not any(c.element for c in clauses):
        return RevisedStep(
            original_text=instruction, proposed_text=None, needs_input=True,
            message="ORYN could not find any control named in this step in the old screenshot. "
                    "Check that the step and the old screenshot belong together, or name the "
                    "control exactly as it appears on screen.",
        )
    parts: list[str] = []
    blocked: list[str] = []
    prev_opened_menu = False
    for c in clauses:
        m = by_step.get(c.index)
        text = _clause_text(c, m, new_by_id, groups_by_trigger, prev_opened_menu)
        if text is None:
            assert m is not None
            blocked.append(m.mapping_type)
        else:
            parts.append(text.strip().rstrip("."))
        chosen = m.chosen_new_element_id if m else None
        prev_opened_menu = bool(chosen and chosen in groups_by_trigger)
    if blocked:
        msg = MISSING_MESSAGE if "missing" in blocked else (
            "Choose which current control matches before ORYN writes the new step."
        )
        return RevisedStep(original_text=instruction, proposed_text=None, needs_input=True,
                           message=msg)
    changed = any(m.mapping_type != "unchanged" for m in mappings)
    proposed = _cap(", then ".join(parts)) + "."
    return RevisedStep(
        original_text=instruction,
        proposed_text=proposed if changed else instruction,
        message=None if changed else "Nothing named in this step changed. The step can stay.",
    )
