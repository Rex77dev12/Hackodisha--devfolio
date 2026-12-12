import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
PAIRS = ROOT / "fixtures" / "pairs"


def load_case(name: str):
    d = PAIRS / name
    case = json.loads((d / "case.json").read_text(encoding="utf-8"))
    return (d / "old.png").read_bytes(), (d / "new.png").read_bytes(), case


@pytest.fixture(scope="session")
def settings():
    from app.config import get_settings

    return get_settings()


@pytest.fixture(scope="session")
def analyses(settings):
    """Run the real pipeline once per fixture pair (OCR is the slow part)."""
    from app.pipeline import analyze

    out = {}
    for d in sorted(PAIRS.iterdir()):
        old, new, case = load_case(d.name)
        out[d.name] = (analyze(old, new, case["instruction"], settings), case)
    return out
