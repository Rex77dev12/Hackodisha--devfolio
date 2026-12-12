"""Several steps in one guide: reuse screenshots, order, approval-only export."""

import pytest
from fastapi.testclient import TestClient

from app.instruction import split_clauses
from app.main import app
from tests.conftest import load_case


@pytest.fixture(scope="module")
def client():
    return TestClient(app)


def test_split_on_and_before_a_verb():
    assert split_clauses("Open the Settings menu and choose Profile.") == [
        "Open the Settings menu", "choose Profile"]
    assert split_clauses("Click Save and Close.") == ["Click Save and Close"]


def test_example_guide(client):
    g = client.post("/api/examples/guides/demo_guide").json()
    assert g["prepared_example"] and len(g["steps"]) == 3
    s1, s2, s3 = g["steps"]
    assert "Plans & payments" in s1["proposed_text"]
    assert "Your profile" in s2["proposed_text"] and s2["reuses_previous_screenshots"]
    assert s3["proposed_text"] is None and s3["needs_input"]  # Security is gone: no invention
    gid = g["guide_id"]
    assert client.get(f"/api/guides/{gid}/export.html").status_code == 409
    client.post(f"/api/sessions/{s1['session_id']}/review", json={"action": "accept"})
    h = client.get(f"/api/guides/{gid}/export.html")
    assert h.status_code == 200
    assert "1 of 3 steps" in h.text
    assert "Not reviewed yet, original step kept" in h.text
    assert h.text.count("<img") == 2  # the shared screenshots appear once
    j = client.get(f"/api/guides/{gid}/export.json").json()
    assert [s["review_status"] for s in j["steps"]] == ["accepted", "pending", "pending"]
    assert j["steps"][1]["updated_step"] is None


def test_build_a_guide_by_hand(client):
    old, new, _ = load_case("moved_control")
    gid = client.post("/api/guides", json={"title": "Export help"}).json()["guide_id"]
    a = client.post("/api/compare", data={"instruction": "Click Export in the top toolbar.",
                                          "guide_id": gid},
                    files={"old_image": ("o.png", old, "image/png"),
                           "new_image": ("n.png", new, "image/png")}).json()
    b = client.post("/api/compare", data={"instruction": "Click Reports.", "guide_id": gid,
                                          "reuse_images_from": a["session_id"]})
    assert b.status_code == 200 and b.json()["guide_id"] == gid
    g = client.get(f"/api/guides/{gid}").json()
    assert [s["original_text"] for s in g["steps"]] == ["Click Export in the top toolbar.",
                                                        "Click Reports."]
    g = client.post(f"/api/guides/{gid}/move",
                    json={"session_id": b.json()["session_id"], "direction": "up"}).json()
    assert g["steps"][0]["original_text"] == "Click Reports."
    g = client.delete(f"/api/guides/{gid}/steps/{a['session_id']}").json()
    assert len(g["steps"]) == 1
    assert client.delete(f"/api/guides/{gid}").json()["deleted"] is True
    assert client.get(f"/api/guides/{gid}").status_code == 404


def test_reuse_needs_both_screenshots(client):
    r = client.post("/api/compare", data={"instruction": "Click Reports."})
    assert r.status_code == 400 and "both screenshots" in r.json()["error"]


def test_history_is_recorded(client):
    sid = client.post("/api/examples/renamed_control/compare").json()["session_id"]
    j = client.post(f"/api/sessions/{sid}/review", json={"action": "accept"}).json()
    assert [h["event"] for h in j["history"]] == ["compared", "accepted"]
    assert "Change history" in client.get(f"/api/sessions/{sid}/export.html").text
