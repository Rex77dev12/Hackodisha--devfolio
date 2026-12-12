"""Export approved guide updates as one self-contained HTML file (prints to PDF from any
browser) or as JSON. Nothing is exported until a person has accepted or edited a step."""

from __future__ import annotations

import base64
import html
import json

from .schemas import Box, ElementMapping, InterfaceElement
from .sessions import Guide, GuideSession

STATUS_WORDS = {
    "accepted": "Accepted ORYN's wording",
    "edited": "Edited by the reviewer",
    "rejected": "Rejected by the reviewer, original step kept",
    "pending": "Not reviewed yet, original step kept",
}


class NotApproved(RuntimeError):
    pass


def _is_approved(s: GuideSession) -> bool:
    r = s.analysis.revised
    return r.review_status in ("accepted", "edited") and bool(r.accepted_text)


def _approved_text(s: GuideSession) -> str:
    if not _is_approved(s):
        raise NotApproved("Accept or edit the revised step before exporting the guide.")
    return s.analysis.revised.accepted_text or ""


def _svg_boxes(boxes: list[tuple[Box, str]], w: int, h: int) -> str:
    rects = []
    for box, label in boxes:
        rects.append(
            f'<rect x="{box.x - 4}" y="{box.y - 4}" width="{box.w + 8}" height="{box.h + 8}" '
            'rx="6" fill="none" stroke="#d9480f" stroke-width="4"/>'
            f'<text x="{box.x}" y="{max(14, box.y - 10)}" font-size="18" font-family="sans-serif" '
            f'fill="#d9480f" font-weight="700">{html.escape(label)}</text>'
        )
    return (f'<svg viewBox="0 0 {w} {h}" xmlns="http://www.w3.org/2000/svg" '
            f'class="overlay" aria-hidden="true">{"".join(rects)}</svg>')


def _figure(png: bytes, w: int, h: int, boxes, caption: str) -> str:
    b64 = base64.b64encode(png).decode()
    return (f'<figure><div class="shot"><img alt="{html.escape(caption)}" '
            f'src="data:image/png;base64,{b64}">{_svg_boxes(boxes, w, h)}</div>'
            f"<figcaption>{html.escape(caption)}</figcaption></figure>")


def _decision(m: ElementMapping) -> str:
    return {"accepted": "Accepted by reviewer", "rejected": "Rejected by reviewer"}.get(
        m.human_decision, "Not individually reviewed (step reviewed as a whole)")


def _history_table(s: GuideSession) -> str:
    rows = "".join(f"<tr><td>{html.escape(h['at'])}</td><td>{html.escape(h['event'])}</td>"
                   f"<td>{html.escape(h.get('detail', ''))}</td></tr>" for h in s.history)
    return ("<details><summary>Change history</summary><table><thead><tr><th>When (UTC)</th>"
            f"<th>What</th><th>Detail</th></tr></thead><tbody>{rows}</tbody></table></details>")


def _step_section(s: GuideSession, number: int | None, show_images: bool = True) -> str:
    a = s.analysis
    r = a.revised
    approved = _is_approved(s)
    heading = f"Step {number}" if number else "Updated step"
    old_by: dict[str, InterfaceElement] = {e.id: e for e in a.old_elements}
    new_by = a.new_by_id
    old_boxes, new_boxes, rows = [], [], []
    for i, m in enumerate(a.mappings, start=1):
        o = old_by.get(m.old_element_id)
        if o:
            old_boxes.append((o.bounding_box, str(i)))
        n = new_by.get(m.chosen_new_element_id or "")
        if n:
            new_boxes.append((n.bounding_box, str(i)))
        ev = "".join(f"<li><b>Observed:</b> {html.escape(x)}</li>" for x in m.observed)
        ev += "".join(f"<li><b>Inferred:</b> {html.escape(x)}</li>" for x in m.inferred)
        rows.append(
            f"<tr><td>{i}</td><td>{html.escape(m.old_text)}</td>"
            f"<td>{html.escape(n.visible_text if n else 'Not found')}</td>"
            f"<td>{html.escape(m.mapping_type)}</td><td>{html.escape(m.confidence_label)}</td>"
            f"<td><ul>{ev}</ul></td><td>{html.escape(_decision(m))}</td></tr>"
        )
    if approved:
        main = (f'<p class="step">{html.escape(r.accepted_text or "")}</p>'
                f'<p><span class="old">{html.escape(a.instruction)}</span> (original step)</p>')
    else:
        main = (f'<p class="step kept">{html.escape(a.instruction)}</p>'
                f'<p class="warn">{html.escape(STATUS_WORDS[r.review_status])}.</p>')
    figures = ""
    if show_images:
        figures = (
            '<div class="grid">'
            + _figure(a.old.png_bytes, a.old.width, a.old.height, old_boxes, "Old screenshot")
            + _figure(a.new.png_bytes, a.new.width, a.new.height, new_boxes,
                      "Current screenshot")
            + "</div>"
        )
    table = ""
    if rows:
        table = ("<table><thead><tr><th>#</th><th>Old control</th><th>Current control</th>"
                 "<th>Change</th><th>Confidence</th><th>Evidence</th><th>Review</th></tr>"
                 f"</thead><tbody>{''.join(rows)}</tbody></table>")
    status = html.escape(STATUS_WORDS[r.review_status])
    return (f'<section><h2>{heading}</h2><p class="meta">{status}</p>'
            f"{main}{figures}{table}{_history_table(s)}</section>")


_STYLE = """
body{font-family:system-ui,sans-serif;max-width:1100px;margin:2rem auto;padding:0 1rem;
color:#1b1b1f;line-height:1.5}
h1{font-size:1.5rem} h2{font-size:1.2rem;margin-top:2rem}
.step{font-size:1.2rem;padding:1rem;border-left:6px solid #2f6f4e;background:#eef6f1}
.step.kept{border-left-color:#888;background:#f3f3f3} .warn{color:#8a4b00}
.old{color:#555;text-decoration:line-through}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:1rem} figure{margin:0}
.shot{position:relative} .shot img{width:100%;display:block;border:1px solid #ccc}
.overlay{position:absolute;inset:0;width:100%;height:100%}
table{border-collapse:collapse;width:100%;font-size:.9rem;margin-top:.75rem}
td,th{border:1px solid #ccc;padding:.4rem;vertical-align:top;text-align:left}
ul{margin:0;padding-left:1rem} .meta{color:#555;font-size:.85rem}
details{margin-top:.75rem} section{break-inside:avoid-page}
@media print{section{break-before:page} section:first-of-type{break-before:auto}}
@media (max-width:700px){.grid{grid-template-columns:1fr}}
"""


def _page(title: str, intro: str, body: str, ocr_name: str) -> str:
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)} - ORYN</title><style>{_STYLE}</style></head><body>
<h1>{html.escape(title)}</h1>
<p class="meta">{intro}</p>
{body}
<p class="meta">Made with ORYN. Confidence labels are rule-based (High, Medium, Low, No match),
not measured probabilities. OCR: {html.escape(ocr_name)}. To save as PDF, use your browser's
Print command and choose "Save as PDF".</p>
</body></html>"""


def to_html(s: GuideSession) -> str:
    _approved_text(s)
    intro = f"Reviewed by a person. Last change {html.escape(s.history[-1]['at'])} (UTC)."
    return _page("Updated guide step", intro, _step_section(s, None), s.analysis.ocr_engine)


def _step_json(s: GuideSession) -> dict:
    a = s.analysis
    new_by = a.new_by_id
    return {
        "original_step": a.instruction,
        "updated_step": a.revised.accepted_text if _is_approved(s) else None,
        "review_status": a.revised.review_status,
        "mappings": [{
            "old_control": m.old_text,
            "current_control": (new_by[m.chosen_new_element_id].visible_text
                                if m.chosen_new_element_id else None),
            "change": m.mapping_type,
            "confidence": m.confidence_label,
            "observed": m.observed,
            "inferred": m.inferred,
            "reviewer_decision": m.human_decision,
        } for m in a.mappings],
        "history": s.history,
    }


def to_json(s: GuideSession) -> str:
    _approved_text(s)
    return json.dumps({"tool": "ORYN", "last_change_utc": s.history[-1]["at"], **_step_json(s)},
                      indent=2)


def _check_guide(steps: list[GuideSession]) -> None:
    if not any(_is_approved(s) for s in steps):
        raise NotApproved("Accept or edit at least one step before exporting the guide.")


def guide_html(g: Guide, steps: list[GuideSession]) -> str:
    _check_guide(steps)
    done = sum(_is_approved(s) for s in steps)
    intro = (f"{done} of {len(steps)} steps updated and approved by a person. Steps that were "
             "not approved keep their original wording and are marked.")
    body, last_pair = [], None
    for i, s in enumerate(steps, start=1):
        # Steps that reuse the same screenshots don't repeat them.
        pair = (s.analysis.old.png_bytes, s.analysis.new.png_bytes)
        body.append(_step_section(s, i, show_images=pair != last_pair))
        last_pair = pair
    return _page(g.title or "Updated guide", intro, "".join(body), steps[0].analysis.ocr_engine)


def guide_json(g: Guide, steps: list[GuideSession]) -> str:
    _check_guide(steps)
    return json.dumps({"tool": "ORYN", "guide_title": g.title,
                       "steps": [{"number": i, **_step_json(s)}
                                 for i, s in enumerate(steps, start=1)]}, indent=2)
