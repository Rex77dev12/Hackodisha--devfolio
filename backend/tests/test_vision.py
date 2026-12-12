"""The optional Claude vision step, tested with a fake client (no network, no key)."""

import json
from types import SimpleNamespace

from app.pipeline import analyze
from tests.conftest import load_case


class FakeClient:
    def __init__(self, payload=None, stop_reason="end_turn", raise_exc=None):
        self.payload, self.stop_reason, self.raise_exc = payload, stop_reason, raise_exc
        self.calls = []
        self.messages = SimpleNamespace(create=self._create)

    def _create(self, **kw):
        self.calls.append(kw)
        if self.raise_exc:
            raise self.raise_exc
        text = self.payload if isinstance(self.payload, str) else json.dumps(self.payload)
        return SimpleNamespace(stop_reason=self.stop_reason,
                               content=[SimpleNamespace(type="text", text=text)])


def _run(settings, client, case="renamed_control"):
    old, new, c = load_case(case)
    return analyze(old, new, c["instruction"], settings, use_vision=True, vision_client=client)


def _base(settings, case="renamed_control"):
    old, new, c = load_case(case)
    return analyze(old, new, c["instruction"], settings)


def test_network_error_falls_back(settings):
    a = _run(settings, FakeClient(raise_exc=ConnectionError("down")))
    assert not a.vision_used
    assert "deterministic result" in a.vision_note
    assert a.revised.proposed_text


def test_refusal_and_bad_json_fall_back(settings):
    for client in (FakeClient(payload={}, stop_reason="refusal"), FakeClient(payload="not json")):
        a = _run(settings, client)
        assert not a.vision_used and a.mappings[0].source == "deterministic"


def test_invented_ids_and_wording_are_ignored(settings):
    base = _base(settings)
    m = base.mappings[0]
    payload = {
        "observed_changes": ["The sidebar changed."],
        "mappings": [{"old_element_id": m.old_element_id, "new_element_id": "n9999",
                      "mapping_type": "renamed", "confidence": "High", "evidence": ["x"]},
                     {"old_element_id": "o9999", "new_element_id": None,
                      "mapping_type": "missing", "confidence": "Low", "evidence": []}],
        "revised_instruction": "Click the Quantum Logout Portal in the header.",
        "unresolved_questions": [],
    }
    a = _run(settings, FakeClient(payload))
    am = a.mappings[0]
    assert am.chosen_new_element_id == m.chosen_new_element_id  # unknown id dropped
    assert am.confidence_label != "High"  # model alone can't raise a renamed match to High
    assert "Quantum" not in (a.revised.proposed_text or "")
    assert a.revised.wording_source == "deterministic"


def test_agreeing_vision_is_merged(settings):
    base = _base(settings)
    m = base.mappings[0]
    target = base.new_by_id[m.chosen_new_element_id].visible_text
    payload = {
        "observed_changes": ["Log out became Sign out."],
        "mappings": [{"old_element_id": m.old_element_id, "new_element_id": m.chosen_new_element_id,
                      "mapping_type": "renamed", "confidence": "Medium",
                      "evidence": ["Same place at the bottom of the sidebar."]}],
        "revised_instruction": f"Click {target} at the bottom of the sidebar.",
        "unresolved_questions": [],
    }
    client = FakeClient(payload)
    a = _run(settings, client)
    assert a.vision_used and a.mappings[0].source == "claude-vision"
    assert a.revised.proposed_text == f"Click {target} at the bottom of the sidebar."
    sent = client.calls[0]
    assert "output_config" in sent and sent["messages"][0]["content"][0]["type"] in ("image", "text")
