"""Compare ORYN with a simple baseline on the six screenshot pairs and write
docs/eval_results.md.

Baseline: look for the old label, word for word, in the current screenshot's OCR text. If it is
there, say "same control"; if not, say "missing". This is what a find-in-page check would do.

Run from the backend folder:  uv run python ../scripts/run_eval.py
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app import ocr
from app.config import get_settings
from app.imaging import load_image
from app.layout import build_elements
from app.pipeline import analyze
from app.text import squash

PAIRS = ROOT / "fixtures" / "pairs"
OUT = ROOT / "docs" / "eval_results.md"


def baseline(old_png: bytes, new_png: bytes, expected: list[dict], settings) -> list[dict]:
    new = load_image(new_png, max_bytes=settings.max_upload_bytes, max_side=4096, label="new")
    els = build_elements(ocr.get_engine(settings.ocr_engine).read(new.image), new.image, "new")
    out = []
    for exp in expected:
        hit = next((e for e in els if squash(e.visible_text) == squash(exp["old"])), None)
        out.append({"old": exp["old"], "new": hit.visible_text if hit else None,
                    "type": "unchanged" if hit else "missing",
                    "confidence": "High" if hit else "No match"})
    return out


def judge(pred: dict, exp: dict) -> tuple[bool, bool]:
    """(right control and right kind of change, overclaimed: wrong answer stated as High)."""
    right = pred["new"] == exp["new"] and pred["type"] in exp["types"]
    if "confidence" in exp:
        right = right and pred["confidence"] in exp["confidence"]
    if any(pred["confidence"] == bad for bad in exp.get("confidence_not", [])):
        right = False
    over = (not right) and pred["confidence"] == "High"
    return right, over


def main() -> None:
    settings = get_settings()
    rows, totals = [], {"base": [0, 0], "oryn": [0, 0]}
    n = 0
    timings = []
    for d in sorted(PAIRS.iterdir()):
        case = json.loads((d / "case.json").read_text(encoding="utf-8"))
        old, new = (d / "old.png").read_bytes(), (d / "new.png").read_bytes()
        t0 = time.perf_counter()
        a = analyze(old, new, case["instruction"], settings)
        timings.append(time.perf_counter() - t0)
        by_old = {m.old_text: m for m in a.mappings}
        base = baseline(old, new, case["expected"], settings)
        for exp, b in zip(case["expected"], base, strict=True):
            m = by_old.get(exp["old"])
            o = {"old": exp["old"], "new": None, "type": "none", "confidence": "No match"}
            if m:
                o = {"old": exp["old"],
                     "new": (a.new_by_id[m.chosen_new_element_id].visible_text
                             if m.chosen_new_element_id else None),
                     "type": m.mapping_type, "confidence": m.confidence_label}
            br, bo = judge(b, exp)
            orr, oo = judge(o, exp)
            totals["base"][0] += br
            totals["base"][1] += bo
            totals["oryn"][0] += orr
            totals["oryn"][1] += oo
            n += 1
            want = exp["new"] or ("ask the reviewer" if "uncertain" in exp["types"] else "none (missing)")
            rows.append((d.name, exp["old"], want,
                         f'{b["new"] or "none"} / {b["type"]} / {b["confidence"]}',
                         "right" if br else "wrong",
                         f'{o["new"] or "none"} / {o["type"]} / {o["confidence"]}',
                         "right" if orr else "wrong"))
    lines = [
        "# Evaluation results",
        "",
        ("Made by `scripts/run_eval.py` on the six synthetic screenshot pairs in "
        "`fixtures/pairs/`. These pairs were drawn for this project, so this shows that the "
        "engine behaves as designed on known cases. It is not a measure of accuracy on real "
        "products. The engine's rules and thresholds were tuned while these pairs were "
        "being built, so a full score here is expected and proves little on its own. Real "
        "screenshots will do worse."),
        "",
        "Baseline: search the current screenshot's OCR text for the old label word for word.",
        "",
        ("| Pair | Old control | Expected | Baseline (control / change / confidence) | | "
        "ORYN (control / change / confidence) | |"),
        "|---|---|---|---|---|---|---|",
    ]
    lines += ["| " + " | ".join(r) + " |" for r in rows]
    lines += [
        "",
        "| | Baseline | ORYN |",
        "|---|---|---|",
        f"| Controls handled right | {totals['base'][0]} of {n} | {totals['oryn'][0]} of {n} |",
        f"| Wrong answers stated as High confidence | {totals['base'][1]} | {totals['oryn'][1]} |",
        "",
        (f"Average time per pair (OCR of both images included, CPU only): "
        f"{sum(timings) / len(timings):.1f} s."),
        f"OCR engine: {ocr.engine_name(settings.ocr_engine)}.",
        "",
    ]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("\n".join(lines), encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
