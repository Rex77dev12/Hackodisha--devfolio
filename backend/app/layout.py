"""Layout reading from OCR boxes: element types, plain-words regions, vertical lists (menus)
and the control that opens each menu."""

from __future__ import annotations

import statistics

from PIL import Image

from .imaging import looks_like_button
from .ocr import OcrLine
from .schemas import Box, ElementGroup, ImageVersion, InterfaceElement
from .text import clean_label, concepts, is_initials


def region_phrase(box: Box, width: int, height: int) -> str:
    cx, cy = box.cx / width, box.cy / height
    if cx < 0.22 and cy > 0.11:
        if cy > 0.78:
            return "at the bottom of the left sidebar"
        if cy < 0.35:
            return "near the top of the left sidebar"
        return "in the left sidebar"
    if cy < 0.09:
        if cx > 0.72:
            return "in the top-right corner"
        if cx < 0.28:
            return "in the top-left corner"
        return "in the top bar"
    v = "top" if cy < 0.33 else ("bottom" if cy > 0.72 else "middle")
    h = "left" if cx < 0.33 else ("right" if cx > 0.67 else "centre")
    if v == "middle" and h == "centre":
        return "in the middle of the page"
    if v == "middle":
        return f"on the {h} side of the page"
    if h == "centre":
        return f"near the {v} of the page"
    return f"near the {v} {h} of the page"


def build_elements(
    lines: list[OcrLine], img: Image.Image, version: ImageVersion
) -> list[InterfaceElement]:
    w, h = img.size
    heights = [ln.h for ln in lines] or [1]
    median_h = statistics.median(heights)
    prefix = "o" if version == "old" else "n"
    out: list[InterfaceElement] = []
    for i, ln in enumerate(sorted(lines, key=lambda ln: (ln.y, ln.x)), start=1):
        box = Box(x=ln.x, y=ln.y, w=max(1, ln.w), h=max(1, ln.h))
        label = clean_label(ln.text)
        n_words = len(label.split())
        if n_words >= 5:
            etype = "text"
        elif box.cy / h < 0.09:
            etype = "toolbar item"
        elif ln.h > 1.45 * median_h:
            etype = "heading"
        elif looks_like_button(img, box):
            etype = "button"
        else:
            etype = "label"
        if is_initials(label) and box.cy / h < 0.12:
            etype = "avatar"
        out.append(InterfaceElement(
            id=f"{prefix}{i}", image_version=version, visible_text=label, raw_text=ln.text,
            element_type=etype, bounding_box=box, ocr_confidence=round(ln.confidence, 3),
            region=region_phrase(box, w, h),
        ))
    return out


def find_groups(
    elements: list[InterfaceElement], width: int, height: int, version: ImageVersion
) -> list[ElementGroup]:
    """Vertical lists: three or more short labels sharing a left edge with even spacing."""
    tol_x = max(6, 0.008 * width)
    max_gap = 0.09 * height
    short = [e for e in elements if len(e.visible_text.split()) <= 4 and e.element_type != "text"]
    used: set[str] = set()
    groups: list[ElementGroup] = []
    for seed in sorted(short, key=lambda e: (e.bounding_box.x, e.bounding_box.y)):
        if seed.id in used:
            continue
        col = sorted(
            [e for e in short if abs(e.bounding_box.x - seed.bounding_box.x) <= tol_x
             and e.id not in used],
            key=lambda e: e.bounding_box.y,
        )
        # split the column into runs with even, small gaps
        runs: list[list[InterfaceElement]] = [[col[0]]] if col else []
        for e in col[1:]:
            prev = runs[-1][-1]
            gap = e.bounding_box.cy - prev.bounding_box.cy
            run = runs[-1]
            if len(run) >= 2:
                ref = run[-1].bounding_box.cy - run[-2].bounding_box.cy
                even = abs(gap - ref) <= 0.4 * ref
            else:
                even = True
            if 0 < gap <= max_gap and even:
                run.append(e)
            else:
                runs.append([e])
        for run in runs:
            if len(run) < 3:
                continue
            gid = f"{'og' if version == 'old' else 'ng'}{len(groups) + 1}"
            x0 = min(e.bounding_box.x for e in run)
            y0 = min(e.bounding_box.y for e in run)
            x1 = max(e.bounding_box.x + e.bounding_box.w for e in run)
            y1 = max(e.bounding_box.y + e.bounding_box.h for e in run)
            for e in run:
                used.add(e.id)
                e.group_id = gid
                if e.element_type in ("label", "button"):
                    e.element_type = "menu item"
            groups.append(ElementGroup(
                id=gid, image_version=version, element_ids=[e.id for e in run],
                bounding_box=Box(x=x0, y=y0, w=x1 - x0, h=y1 - y0),
            ))
    by_id = {e.id: e for e in elements}
    for g in groups:
        g.trigger_element_id = _find_trigger(g, elements, height)
        g.kind = _group_kind(g, by_id)
    return groups


def _find_trigger(g: ElementGroup, elements: list[InterfaceElement], height: int) -> str | None:
    gb = g.bounding_box
    reach = 0.35 * max(gb.w, 120)
    best, best_d = None, None
    for e in elements:
        if e.id in g.element_ids or len(e.visible_text.split()) > 3:
            continue
        b = e.bounding_box
        above = b.y + b.h <= gb.y + 2
        vertical = gb.y - (b.y + b.h)
        overlaps = b.x <= gb.x + gb.w + reach and b.x + b.w >= gb.x - reach
        if above and 0 <= vertical <= 0.11 * height and overlaps:
            dx = max(0, gb.x - (b.x + b.w), b.x - (gb.x + gb.w))
            d = vertical + 0.5 * dx
            if best_d is None or d < best_d:
                best, best_d = e.id, d
    return best


def _group_kind(g: ElementGroup, by_id: dict[str, InterfaceElement]) -> str:
    items = [by_id[i].visible_text for i in g.element_ids]
    item_concepts = set().union(*(concepts(t) for t in items))
    trigger = by_id.get(g.trigger_element_id) if g.trigger_element_id else None
    if trigger is None:
        return "list"
    if trigger.element_type == "avatar" or "signout" in item_concepts or (
        "profile" in item_concepts and "signout" in item_concepts
    ):
        return "profile menu"
    t_concepts = concepts(trigger.visible_text)
    if "settings" in t_concepts:
        return "Settings menu"
    return "menu"


def neighbours(el: InterfaceElement, elements: list[InterfaceElement], k: int = 4):
    """Same-group members first, then the nearest other short labels."""
    same = [e for e in elements if e.id != el.id and el.group_id and e.group_id == el.group_id]
    others = sorted(
        (e for e in elements if e.id != el.id and e not in same
         and len(e.visible_text.split()) <= 4),
        key=lambda e: (e.bounding_box.cx - el.bounding_box.cx) ** 2
        + (e.bounding_box.cy - el.bounding_box.cy) ** 2,
    )
    return (same + others)[:k]
