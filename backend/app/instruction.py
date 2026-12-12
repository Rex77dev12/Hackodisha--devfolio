"""Split a tutorial step into clauses and find which old-screenshot control each clause names."""

from __future__ import annotations

import re
from dataclasses import dataclass

from .schemas import InterfaceElement
from .text import squash, text_similarity, words

_SPLIT = re.compile(
    r"\s*(?:,\s*(?:and\s+)?then\s+|\band\s+then\s+|\bthen\s+|;\s*|\s+>\s+|\s*→\s*"
    r"|\.\s+(?=[A-Z])"
    r"|,?\s+and\s+(?=(?:click|select|open|tap|choose|press|go to|navigate to|pick)\b))",
    flags=re.IGNORECASE,
)
VERBS = ("click", "select", "open", "tap", "choose", "press", "go to", "navigate to", "pick")


@dataclass
class Clause:
    index: int
    text: str
    verb: str | None
    element: InterfaceElement | None
    span: tuple[int, int] | None  # where the element's label sits in the clause text
    score: float


def split_clauses(instruction: str) -> list[str]:
    parts = [p.strip(" .") for p in _SPLIT.split(instruction.strip()) if p and p.strip(" .")]
    return parts or [instruction.strip()]


def _verb(text: str) -> str | None:
    low = text.lower()
    for v in VERBS:
        if low.startswith(v + " ") or low == v:
            return v
    return None


def _best_span(clause: str, label: str) -> tuple[float, tuple[int, int] | None]:
    """Best fuzzy match of `label` against any run of words in `clause`."""
    toks = [(m.group(0), m.start(), m.end()) for m in re.finditer(r"[\w&'-]+", clause)]
    n = max(1, len(words(label)))
    best, span = 0.0, None
    for size in {max(1, n - 1), n, n + 1}:
        for i in range(len(toks) - size + 1):
            chunk = toks[i : i + size]
            phrase = clause[chunk[0][1] : chunk[-1][2]]
            s = text_similarity(label, phrase)
            if squash(label) != squash(phrase) and s < 0.9:
                # partial containment in a longer phrase is weak evidence of a reference
                s = min(s, 0.75)
            if s > best:
                best, span = s, (chunk[0][1], chunk[-1][2])
    return best, span


def match_clauses(instruction: str, old_elements: list[InterfaceElement]) -> list[Clause]:
    candidates = [
        e for e in old_elements
        if 3 <= len(squash(e.visible_text)) and len(e.visible_text.split()) <= 4
    ]
    clauses: list[Clause] = []
    for idx, text in enumerate(split_clauses(instruction)):
        verb = _verb(text)
        best: tuple[float, InterfaceElement | None, tuple[int, int] | None] = (0.0, None, None)
        for e in candidates:
            s, span = _best_span(text, e.visible_text)
            if span is None or s < 0.8:
                continue
            # tutorial writers capitalise interface labels: "Click Archive to hide old projects"
            if text[span[0]].isupper() and span[0] > 0:
                s += 0.15
            # a longer exact label is more specific than a short one
            s += 0.01 * len(squash(e.visible_text))
            if s > best[0]:
                best = (s, e, span)
        clauses.append(Clause(index=idx, text=text, verb=verb, element=best[1], span=best[2],
                              score=round(best[0], 3)))
    return clauses
