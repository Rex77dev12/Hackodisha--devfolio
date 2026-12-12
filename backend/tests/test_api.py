import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.conftest import load_case


@pytest.fixture(scope="module")
def client():
    return TestClient(app)


def test_health(client):
    j = client.get("/api/health").json()
    assert j["ocr_ready"] is True
    assert "content-security-policy" in client.get("/api/health").headers


def test_full_review_flow(client):
    old, new, case = load_case("demo_settings_billing")
    r = client.post("/api/compare",
                    files={"old_image": ("old.png", old, "image/png"),
                           "new_image": ("new.png", new, "image/png")},
                    data={"instruction": case["instruction"], "use_vision": "false"})
    assert r.status_code == 200
    j = r.json()
    sid = j["session_id"]
    assert j["engine"]["reasoning"] == "deterministic"
    # nothing can be exported before a person approves it
    assert client.get(f"/api/sessions/{sid}/export.html").status_code == 409
    assert client.get(f"/api/sessions/{sid}/export.json").status_code == 409
    r = client.post(f"/api/sessions/{sid}/review", json={"action": "accept"})
    assert r.json()["revised_step"]["review_status"] == "accepted"
    h = client.get(f"/api/sessions/{sid}/export.html")
    assert h.status_code == 200 and "Plans &amp; payments" in h.text
    assert client.get(f"/api/sessions/{sid}/image/old").headers["content-type"] == "image/png"
    assert client.delete(f"/api/sessions/{sid}").json()["deleted"] is True
    assert client.get(f"/api/sessions/{sid}").status_code == 404


def test_edit_and_reject(client):
    sid = client.post("/api/examples/renamed_control/compare").json()["session_id"]
    r = client.post(f"/api/sessions/{sid}/review", json={"action": "edit", "text": "  Click  Sign out. "})
    assert r.json()["revised_step"]["accepted_text"] == "Click Sign out."
    assert client.get(f"/api/sessions/{sid}/export.json").status_code == 200
    r = client.post(f"/api/sessions/{sid}/review", json={"action": "reject"})
    assert r.json()["revised_step"]["review_status"] == "rejected"
    assert client.get(f"/api/sessions/{sid}/export.html").status_code == 409


def test_cannot_accept_missing(client):
    sid = client.post("/api/examples/removed_control/compare").json()["session_id"]
    r = client.post(f"/api/sessions/{sid}/review", json={"action": "accept"})
    assert r.status_code == 409


def test_choose_resolves_ambiguity(client):
    j = client.post("/api/examples/ambiguous_match/compare").json()
    m = j["mappings"][0]
    pick = next(c for c in m["candidates"] if c["text"] == "Share file")
    r = client.post(f"/api/sessions/{j['session_id']}/choose",
                    json={"mapping_id": m["id"], "new_element_id": pick["new_element_id"]})
    assert "Share file" in r.json()["revised_step"]["proposed_text"]
    r = client.post(f"/api/sessions/{j['session_id']}/choose",
                    json={"mapping_id": m["id"], "new_element_id": "n999"})
    assert r.status_code == 400


def test_bad_inputs_get_plain_errors(client):
    old, _, _ = load_case("moved_control")
    r = client.post("/api/compare",
                    files={"old_image": ("a.png", old, "image/png"),
                           "new_image": ("b.png", b"<script>alert(1)</script>", "image/png")},
                    data={"instruction": "Click Export."})
    assert r.status_code == 400
    assert "script" not in r.text
    r = client.post("/api/compare",
                    files={"old_image": ("a.png", old, "image/png"),
                           "new_image": ("b.png", old, "image/png")},
                    data={"instruction": "   "})
    assert r.status_code == 400
    r = client.post("/api/sessions/nope/review", json={"action": "accept", "extra": 1})
    assert r.status_code in (404, 422)
    assert client.get("/api/examples/..%2F..%2Fetc/old.png").status_code == 404
