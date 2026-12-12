"""Map each control named in the old step to its likely equivalent in the current screenshot.

Every signal is computed from what OCR read and where it sits. The rules below decide the
mapping type and the confidence label; the label is a rule-based summary of the evidence, not a
measured probability.
"""

from __future__ import annotations

import itertools
import math

from .instruction import Clause
from .layout import neighbours
from .schemas import (
    Candidate,
    CandidateSignals,
    Confidence,
    ElementGroup,
    ElementMapping,
    InterfaceElement,
)
from .text import synonym_similarity, text_similarity

MIN_LEXICAL = 0.5        # below this a candidate is not defensible
EXACT = 0.9
MISSING_MESSAGE = (
    "The original control was not found in the current screenshot. The workflow may have "
    "changed. Please inspect the current product or provide another screenshot."
)


def _norm_dist(a: InterfaceElement, b: InterfaceElement, wa, ha, wb, hb) -> float:
    ax, ay = a.bounding_box.cx / wa, a.bounding_box.cy / ha
    bx, by = b.bounding_box.cx / wb, b.bounding_box.cy / hb
    return math.hypot(ax - bx, ay - by)


def _lexical(old: InterfaceElement, new: InterfaceElement) -> tuple[float, float, float, list]:
    t = text_similarity(old.visible_text, new.visible_text)
    syn, shared = synonym_similarity(old.visible_text, new.visible_text)
    return max(t, 0.82 * syn), t, syn, shared


def score_candidates(
    old: InterfaceElement,
    old_elements: list[InterfaceElement],
    new_elements: list[InterfaceElement],
    dims: tuple[int, int, int, int],
    redesign: bool,
) -> list[Candidate]:
    wa, ha, wb, hb = dims
    old_nb = neighbours(old, old_elements)
    out: list[Candidate] = []
    for new in new_elements:
        if len(new.visible_text.split()) > 6:
            continue
        lex, t, syn, shared = _lexical(old, new)
        if lex < MIN_LEXICAL:
            continue
        dist = _norm_dist(old, new, wa, ha, wb, hb)
        pos = max(0.0, 1.0 - dist / 0.5)
        new_nb = neighbours(new, new_elements)
        ctx_hits = 0
        for o in old_nb:
            if any(_lexical(o, n)[0] >= 0.8 for n in new_nb):
                ctx_hits += 1
        ctx = ctx_hits / len(old_nb) if old_nb else 0.0
        etype = 1.0 if old.element_type == new.element_type else 0.0
        if redesign:
            score = 0.65 * lex + 0.2 * ctx + 0.1 * etype + 0.05 * 0.5
        else:
            score = 0.6 * lex + 0.15 * ctx + 0.15 * pos + 0.1 * etype
        reasons = []
        if t >= EXACT:
            reasons.append(f'Same label: OCR read "{new.raw_text}" in the current screenshot.')
        elif t >= 0.6:
            reasons.append(f'Similar label: "{old.visible_text}" and "{new.visible_text}" '
                           f"share most of their letters ({round(t * 100)}% text match).")
        if syn > 0 and t < EXACT:
            reasons.append(
                f'Known interface synonym: both labels belong to the "{", ".join(shared)}" '
                "group in ORYN's built-in synonym list."
            )
        if not redesign:
            reasons.append(
                "Close to the old position." if dist < 0.06
                else f"Position changed: now {new.region}."
            )
        if ctx >= 0.5:
            reasons.append(f"{ctx_hits} of {len(old_nb)} nearby labels also appear next to it.")
        out.append(Candidate(
            new_element_id=new.id, text=new.visible_text, score=round(score, 3),
            signals=CandidateSignals(text=t, synonym=syn, position=round(pos, 3),
                                     context=round(ctx, 3), element_type=etype),
            reasons=reasons,
        ))
    out.sort(key=lambda c: c.score, reverse=True)
    return out[:4]


def classify(
    mapping_id: str,
    clause: Clause,
    candidates: list[Candidate],
    old: InterfaceElement,
    new_by_id: dict[str, InterfaceElement],
    dims: tuple[int, int, int, int],
    redesign: bool,
) -> ElementMapping:
    wa, ha, wb, hb = dims
    base = {"id": mapping_id, "step_index": clause.index, "old_element_id": old.id,
                "old_text": old.visible_text, "instruction_fragment": clause.text,
                "candidates": candidates}
    observed = [(f'Old screenshot: "{old.raw_text}" {old.region} '
                f"(OCR confidence {round(old.ocr_confidence * 100)}%).")]
    if not candidates:
        return ElementMapping(
            **base, chosen_new_element_id=None, mapping_type="missing",
            confidence_label="No match",
            observed=observed + [("No label in the current screenshot matches it by text or by "
                                 "a known synonym.")],
            inferred=[], unresolved_questions=[MISSING_MESSAGE],
        )
    top = candidates[0]
    lex_top = max(top.signals.text, 0.82 * top.signals.synonym)
    rivals = [c for c in candidates[1:]
              if max(c.signals.text, 0.82 * c.signals.synonym) >= lex_top - 0.1
              and top.score - c.score < 0.12]
    exact_top = top.signals.text >= EXACT
    exact_rivals = [c for c in candidates[1:] if c.signals.text >= EXACT]
    if (rivals and not exact_top) or exact_rivals:
        options = ", ".join(f'"{c.text}"' for c in [top] + (exact_rivals or rivals))
        return ElementMapping(
            **base, chosen_new_element_id=None, mapping_type="uncertain",
            confidence_label="Low",
            observed=observed + [f"Several current labels fit about equally well: {options}."],
            inferred=["ORYN cannot tell which one the tutorial means from these screenshots."],
            unresolved_questions=[(f'Which control replaces "{old.visible_text}"? Choose one of '
                                  f"{options}, or say that none of them does.")],
        )
    new = new_by_id[top.new_element_id]
    dist = _norm_dist(old, new, wa, ha, wb, hb)
    observed.append(f'Current screenshot: "{new.raw_text}" {new.region} '
                    f"(OCR confidence {round(new.ocr_confidence * 100)}%).")
    inferred: list[str] = []
    if exact_top:
        mtype = "unchanged" if dist < 0.06 and not redesign else "moved"
        conf: Confidence = "High" if new.ocr_confidence >= 0.8 else "Medium"
        if (len(candidates) > 1 and candidates[1].signals.text >= 0.8
                and candidates[1].score > top.score - 0.2):
            conf = "Medium"
        inferred.append("Same label, so this is very likely the same control"
                        + (" in a new place." if mtype == "moved" else "."))
    else:
        mtype = "renamed"
        strong = top.signals.synonym >= 0.99 or top.signals.text >= 0.7
        support = top.signals.context >= 0.5 or (dist < 0.08 and not redesign)
        conf = "Medium" if strong and (support or redesign) else "Low"
        if top.score < 0.55:
            conf = "Low"
        inferred.append(
            f'"{new.visible_text}" probably replaces "{old.visible_text}" (different words, '
            "related meaning). Check that it does the same job."
        )
        if dist >= 0.06 and not redesign:
            inferred.append("It also moved.")
    if redesign:
        inferred.append("The page layout changed a lot, so position was not used as evidence.")
        if conf == "High" and not exact_top:
            conf = "Medium"
    return ElementMapping(
        **base, chosen_new_element_id=new.id, mapping_type=mtype, confidence_label=conf,
        observed=observed, inferred=inferred, unresolved_questions=[],
    )


def link_menu_triggers(
    clauses: list[Clause],
    mappings: dict[int, ElementMapping],
    old_groups: list[ElementGroup],
    new_groups: list[ElementGroup],
    old_by_id: dict[str, InterfaceElement],
    new_by_id: dict[str, InterfaceElement],
) -> None:
    """If step N opens the menu that holds step N+1's control, and that control's equivalent now
    lives in a menu opened by something else, step N maps to the new menu's opener."""
    og = {g.id: g for g in old_groups}
    ng = {g.id: g for g in new_groups}
    for a, b in itertools.pairwise(clauses):
        ma, mb = mappings.get(a.index), mappings.get(b.index)
        if not (ma and mb and a.element and b.element and mb.chosen_new_element_id):
            continue
        old_child = b.element
        old_group = og.get(old_child.group_id or "")
        if not old_group or old_group.trigger_element_id != a.element.id:
            continue
        new_child = new_by_id[mb.chosen_new_element_id]
        new_group = ng.get(new_child.group_id or "")
        if not new_group or not new_group.trigger_element_id:
            continue
        opener = new_by_id[new_group.trigger_element_id]
        if ma.chosen_new_element_id == opener.id:
            continue
        chosen_inside_menu = (
            ma.chosen_new_element_id
            and new_by_id[ma.chosen_new_element_id].group_id == new_group.id
        )
        if ma.chosen_new_element_id and not chosen_inside_menu and ma.confidence_label == "High":
            continue  # a strong direct match wins over the structural guess
        structural = Candidate(
            new_element_id=opener.id, text=opener.visible_text, score=0.0,
            signals=CandidateSignals(structural=1.0),
            reasons=[
                (f'In the old screenshot, "{old_child.visible_text}" sits in the menu opened by '
                f'"{a.element.visible_text}".'),
                (f'Its likely equivalent, "{new_child.visible_text}", sits in the '
                f'{new_group.kind} opened by "{opener.visible_text}" {opener.region}.'),
            ],
        )
        alternatives = [c for c in ma.candidates if c.new_element_id != opener.id]
        for c in alternatives:
            if new_by_id[c.new_element_id].group_id == new_group.id:
                c.reasons.append("This one is inside that new menu, so it is probably not the "
                                 "control that opens it.")
        ma.candidates = [structural] + alternatives
        ma.chosen_new_element_id = opener.id
        ma.mapping_type = "replaced"
        ma.confidence_label = "Medium" if mb.confidence_label in ("High", "Medium") else "Low"
        ma.observed = ma.observed[:1] + [
            (f'Current screenshot: "{opener.raw_text}" {opener.region} opens a {new_group.kind} '
            f'that contains "{new_child.visible_text}".')
        ]
        ma.inferred = [
            (f'The menu that held "{old_child.visible_text}" is now opened from "{opener.visible_text}".'
            " This is inferred from the menu structure, not from the labels."),
        ]
        ma.unresolved_questions = []
