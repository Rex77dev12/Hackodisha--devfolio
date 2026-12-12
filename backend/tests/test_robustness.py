"""The current screenshot often arrives at another size or as a JPEG. Results should hold."""

import io
import json

import pytest
from PIL import Image

from app.pipeline import analyze
from tests.conftest import PAIRS


def _variant(data: bytes, scale: float, quality: int) -> bytes:
    im = Image.open(io.BytesIO(data)).convert("RGB")
    im = im.resize((int(im.width * scale), int(im.height * scale)), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=quality)
    return buf.getvalue()


@pytest.mark.parametrize("scale,quality", [(0.75, 80), (1.5, 90)])
def test_pairs_survive_resize_and_jpeg(settings, scale, quality):
    for d in sorted(PAIRS.iterdir()):
        case = json.loads((d / "case.json").read_text(encoding="utf-8"))
        new = _variant((d / "new.png").read_bytes(), scale, quality)
        a = analyze((d / "old.png").read_bytes(), new, case["instruction"], settings)
        by_old = {m.old_text: m for m in a.mappings}
        for exp in case["expected"]:
            m = by_old[exp["old"]]
            got = a.new_by_id[m.chosen_new_element_id].visible_text if m.chosen_new_element_id else None
            assert got == exp["new"], d.name
            assert m.mapping_type in exp["types"], d.name
            assert m.confidence_label not in exp.get("confidence_not", []), d.name
