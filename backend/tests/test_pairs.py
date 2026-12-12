"""The six screenshot pairs must give the expected mapping and confidence."""

import pytest

from app.mapping import MISSING_MESSAGE
from tests.conftest import PAIRS

CASES = sorted(d.name for d in PAIRS.iterdir())


def _chosen_text(analysis, m):
    if m.chosen_new_element_id is None:
        return None
    return analysis.new_by_id[m.chosen_new_element_id].visible_text


@pytest.mark.parametrize("name", CASES)
def test_expected_mappings(analyses, name):
    a, case = analyses[name]
    by_old = {m.old_text: m for m in a.mappings}
    for exp in case["expected"]:
        m = by_old.get(exp["old"])
        assert m is not None, f"{name}: no mapping for {exp['old']}"
        assert _chosen_text(a, m) == exp["new"]
        assert m.mapping_type in exp["types"]
        if "confidence" in exp:
            assert m.confidence_label in exp["confidence"]
        for bad in exp.get("confidence_not", []):
            assert m.confidence_label != bad
        if "min_candidates" in exp:
            assert len(m.candidates) >= exp["min_candidates"]


def test_demo_rewrite(analyses):
    a, case = analyses["demo_settings_billing"]
    text = a.revised.proposed_text
    for part in case["revised_must_include"]:
        assert part in text
    assert "Billing" not in text and "gear" not in text


def test_missing_control_uses_exact_message(analyses):
    a, _ = analyses["removed_control"]
    assert a.revised.proposed_text is None
    assert a.revised.needs_input
    assert a.revised.message == MISSING_MESSAGE
    assert a.mappings[0].unresolved_questions == [MISSING_MESSAGE]


def test_ambiguous_is_not_presented_as_fact(analyses):
    a, _ = analyses["ambiguous_match"]
    m = a.mappings[0]
    assert m.chosen_new_element_id is None
    assert m.confidence_label == "Low"
    assert a.revised.proposed_text is None


def test_redesign_is_flagged(analyses):
    a, _ = analyses["major_redesign"]
    assert a.redesign
    assert any("layout changed" in n for n in a.notices)


def test_low_confidence_never_high_without_exact_text(analyses):
    for a, _ in analyses.values():
        for m in a.mappings:
            if m.confidence_label == "High":
                assert m.mapping_type in ("unchanged", "moved")


def test_every_chosen_control_exists(analyses):
    """ORYN never names a control that OCR did not read in the current screenshot."""
    for a, _ in analyses.values():
        for m in a.mappings:
            if m.chosen_new_element_id:
                assert m.chosen_new_element_id in a.new_by_id
