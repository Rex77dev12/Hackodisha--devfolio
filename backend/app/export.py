"""Export an approved guide update as one self-contained HTML file (prints to PDF from any
browser) or as JSON. Nothing is exported until a person has accepted or edited the step."""

from __future__ import annotations

import base64
import html
import json

from .schemas import Box, ElementMapping, InterfaceElement
from .sessions import GuideSession


class NotApproved(RuntimeError):
    pass


def _approved_text(s: GuideSession) -> str:
    r = s.analysis.revised
    if r.review_status not in ("accepted", "edited") or not r.accepted_text:
        raise NotApproved("Accept or edit the revised step before exporting the guide.")
    return r.accepted_text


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
        m.human_decision, "Not individually reviewed (step accepted as a whole)")


def to_html(s: GuideSession) -> str:
    text = _approved_text(s)
    a = s.analysis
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
    edited = a.revised.review_status == "edited"
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Updated guide step - ORYN</title>
<style>
body{{font-family:system-ui,sans-serif;max-width:1100px;margin:2rem auto;padding:0 1rem;
color:#1b1b1f;line-height:1.5}}
h1{{font-size:1.5rem}} .step{{font-size:1.25rem;padding:1rem;border-left:6px solid #2f6f4e;
background:#eef6f1}} .old{{color:#555;text-decoration:line-through}}
.grid{{display:grid;grid-template-columns:1fr 1fr;gap:1rem}} figure{{margin:0}}
.shot{{position:relative}} .shot img{{width:100%;display:block;border:1px solid #ccc}}
.overlay{{position:absolute;inset:0;width:100%;height:100%}}
table{{border-collapse:collapse;width:100%;font-size:.9rem}} td,th{{border:1px solid #ccc;
padding:.4rem;vertical-align:top;text-align:left}} ul{{margin:0;padding-left:1rem}}
.meta{{color:#555;font-size:.85rem}} @media print{{.grid{{grid-template-columns:1fr 1fr}}}}
@media (max-width:700px){{.grid{{grid-template-columns:1fr}}}}
</style></head><body>
<h1>Updated guide step</h1>
<p class="meta">Made with ORYN. Reviewed by a person on {html.escape(s.history[-1]["at"] if s.history else "")} (UTC).
{"The reviewer edited the wording." if edited else "The reviewer accepted ORYN's wording."}</p>
<p class="step">{html.escape(text)}</p>
<p><span class="old">{html.escape(a.instruction)}</span> (original step)</p>
<div class="grid">
{_figure(a.old.png_bytes, a.old.width, a.old.height, old_boxes, "Old screenshot")}
{_figure(a.new.png_bytes, a.new.width, a.new.height, new_boxes, "Current screenshot")}
</div>
<h2>How each control was matched</h2>
<table><thead><tr><th>#</th><th>Old control</th><th>Current control</th><th>Change</th>
<th>Confidence</th><th>Evidence</th><th>Review</th></tr></thead><tbody>{"".join(rows)}</tbody>
</table>
<p class="meta">Confidence labels are rule-based (High, Medium, Low, No match), not measured
probabilities. OCR: {html.escape(a.ocr_engine)}.</p>
</body></html>"""


def to_json(s: GuideSession) -> str:
    text = _approved_text(s)
    a = s.analysis
    new_by = a.new_by_id
    return json.dumps({
        "tool": "ORYN",
        "reviewed_at_utc": s.history[-1]["at"] if s.history else None,
        "original_step": a.instruction,
        "updated_step": text,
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
    }, indent=2)
