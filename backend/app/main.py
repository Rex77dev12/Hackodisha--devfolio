"""ORYN HTTP API and static frontend."""

from __future__ import annotations

import json
import logging
import time
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from . import ocr
from .config import get_settings
from .export import NotApproved, guide_html, guide_json, to_html, to_json
from .imaging import ImageValidationError
from .mapping import MISSING_MESSAGE
from .pipeline import InputError, analyze
from .schemas import (
    AnalysisResult,
    ChooseRequest,
    CreateGuideRequest,
    EngineInfo,
    GuideResult,
    GuideStepSummary,
    HistoryEvent,
    ImageInfo,
    MoveStepRequest,
    ReviewRequest,
)
from .sessions import MAX_GUIDE_STEPS, Guide, GuideSession, SessionStore, iso
from .text import text_similarity
from .vision import available as vision_available

log = logging.getLogger("oryn")
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
FRONTEND = ROOT / "frontend"
FIXTURES = ROOT / "fixtures" / "pairs"
GUIDE_FIXTURES = ROOT / "fixtures" / "guides"
DEMO_CASE = "demo_settings_billing"
PREPARED_TITLE_MARK = "Example: "
PREPARED_NOTE = ("Prepared example: these screenshots show a fictional app drawn for this demo. "
                 "The analysis itself runs live on them.")

settings = get_settings()
store = SessionStore(settings.session_ttl_seconds, settings.max_sessions)
app = FastAPI(title="ORYN", version="0.1.0", docs_url="/api/docs", redoc_url=None)

CSP = ("default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; "
       "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("Content-Security-Policy", CSP)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Frame-Options"] = "DENY"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


def _error(status: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": message})


def _session(sid: str) -> GuideSession:
    s = store.get(sid)
    if s is None:
        raise HTTPException(404, "This comparison has expired or was deleted. Start a new one.")
    return s


@app.exception_handler(HTTPException)
async def http_error(_req: Request, exc: HTTPException):
    return _error(exc.status_code, str(exc.detail))


def result_for(s: GuideSession) -> AnalysisResult:
    a = s.analysis
    return AnalysisResult(
        session_id=s.id, created_at=s.iso(s.created), expires_at=s.iso(s.expires),
        engine=EngineInfo(ocr=a.ocr_engine,
                          reasoning="deterministic + claude-vision" if a.vision_used
                          else "deterministic",
                          vision_note=a.vision_note),
        images={
            "old": ImageInfo(width=a.old.width, height=a.old.height,
                             url=f"/api/sessions/{s.id}/image/old"),
            "new": ImageInfo(width=a.new.width, height=a.new.height,
                             url=f"/api/sessions/{s.id}/image/new"),
        },
        elements={"old": a.old_elements, "new": a.new_elements},
        groups={"old": a.old_groups, "new": a.new_groups},
        changed_regions=a.regions, layout_similarity=a.layout_similarity,
        redesign_detected=a.redesign, clauses=a.step_clauses(), mappings=a.mappings,
        revised_step=a.revised, notices=a.notices,
        prepared_example=PREPARED_NOTE if s.history and s.history[0].get("example") else None,
        guide_id=s.guide_id,
        history=[HistoryEvent(at=h["at"], event=h["event"], detail=h.get("detail", ""))
                 for h in s.history],
    )


def guide_result(g: Guide) -> GuideResult:
    steps = store.guide_steps(g)
    out, prev = [], None
    for i, s in enumerate(steps, start=1):
        r = s.analysis.revised
        pair = (s.analysis.old.png_bytes, s.analysis.new.png_bytes)
        out.append(GuideStepSummary(
            number=i, session_id=s.id, original_text=r.original_text,
            proposed_text=r.proposed_text, accepted_text=r.accepted_text,
            review_status=r.review_status, needs_input=r.needs_input,
            reuses_previous_screenshots=pair == prev))
        prev = pair
    return GuideResult(
        guide_id=g.id, title=g.title, created_at=iso(g.created), expires_at=iso(g.expires),
        steps=out, approved_count=sum(x.review_status in ("accepted", "edited") for x in out),
        max_steps=MAX_GUIDE_STEPS,
        prepared_example=PREPARED_NOTE if g.title.startswith(PREPARED_TITLE_MARK) else None)


def _guide(gid: str) -> Guide:
    g = store.get_guide(gid)
    if g is None:
        raise HTTPException(404, "This guide has expired or was deleted. Start a new one.")
    return g


# ---- API ---------------------------------------------------------------------------------------

@app.get("/api/health")
def health():
    ok, note = vision_available(settings)
    try:
        engine = ocr.engine_name(settings.ocr_engine)
        ocr_ok = True
    except ocr.OcrUnavailable as exc:
        engine, ocr_ok = str(exc), False
    return {"status": "ok" if ocr_ok else "degraded", "ocr": engine, "ocr_ready": ocr_ok,
            "vision_available": ok, "vision_note": note,
            "max_upload_mb": settings.max_upload_bytes // (1024 * 1024),
            "session_minutes": settings.session_ttl_seconds // 60}


async def _read_limited(f: UploadFile) -> bytes:
    data = await f.read(settings.max_upload_bytes + 1)
    await f.close()
    return data


def _run(old: bytes, new: bytes, instruction: str, use_vision: bool, example: bool = False,
         guide_id: str | None = None):
    if guide_id:
        g = _guide(guide_id)
        if len(g.step_ids) >= MAX_GUIDE_STEPS:
            return _error(400, f"A guide can hold up to {MAX_GUIDE_STEPS} steps.")
    t0 = time.perf_counter()
    try:
        analysis = analyze(old, new, instruction, settings, use_vision=use_vision)
    except (InputError, ImageValidationError) as exc:
        return _error(400, str(exc))
    except ocr.OcrUnavailable:
        return _error(503, "Text recognition is not installed on this server.")
    s = store.create(analysis, guide_id=guide_id)
    if example:
        s.history[0]["example"] = True
    log.info("compare done in %.2fs, %d mappings", time.perf_counter() - t0, len(analysis.mappings))
    return result_for(s)


@app.post("/api/compare", response_model=AnalysisResult)
async def compare(
    instruction: str = Form(..., max_length=2000),
    old_image: UploadFile | None = File(None),
    new_image: UploadFile | None = File(None),
    use_vision: bool = Form(False),
    guide_id: str | None = Form(None, max_length=40),
    reuse_images_from: str | None = Form(None, max_length=40),
):
    """Compare one step. With reuse_images_from, a missing screenshot is taken from that
    earlier step, so a guide's next step can use the same screens."""
    prev = _session(reuse_images_from) if reuse_images_from else None
    old = await _read_limited(old_image) if old_image else None
    new = await _read_limited(new_image) if new_image else None
    if old is None and prev:
        old = prev.analysis.old.png_bytes
    if new is None and prev:
        new = prev.analysis.new.png_bytes
    if old is None or new is None:
        return _error(400, "Add both screenshots: the old one and the current one.")
    return _run(old, new, instruction, use_vision, guide_id=guide_id or None)


def _examples() -> list[dict]:
    out = []
    if not FIXTURES.is_dir():
        return out
    for d in sorted(FIXTURES.iterdir()):
        case = d / "case.json"
        if case.is_file():
            c = json.loads(case.read_text(encoding="utf-8"))
            out.append({"id": d.name, "title": c.get("title", d.name),
                        "instruction": c["instruction"], "kind": c.get("kind", ""),
                        "old_url": f"/api/examples/{d.name}/old.png",
                        "new_url": f"/api/examples/{d.name}/new.png",
                        "is_demo": d.name == DEMO_CASE})
    return out


@app.get("/api/examples")
def examples():
    return {"examples": _examples(), "guides": _guide_examples(), "note": PREPARED_NOTE}


def _example_dir(case_id: str) -> Path:
    ids = {e["id"] for e in _examples()}
    if case_id not in ids:
        raise HTTPException(404, "No such example.")
    return FIXTURES / case_id


@app.get("/api/examples/{case_id}/{which}.png")
def example_image(case_id: str, which: str):
    if which not in ("old", "new"):
        raise HTTPException(404, "No such image.")
    return FileResponse(_example_dir(case_id) / f"{which}.png", media_type="image/png")


@app.post("/api/examples/{case_id}/compare", response_model=AnalysisResult)
def compare_example(case_id: str, use_vision: bool = False, guide_id: str | None = None):
    d = _example_dir(case_id)
    c = json.loads((d / "case.json").read_text(encoding="utf-8"))
    return _run((d / "old.png").read_bytes(), (d / "new.png").read_bytes(), c["instruction"],
                use_vision, example=True, guide_id=guide_id)


def _guide_examples() -> list[dict]:
    out = []
    if GUIDE_FIXTURES.is_dir():
        for f in sorted(GUIDE_FIXTURES.glob("*.json")):
            c = json.loads(f.read_text(encoding="utf-8"))
            out.append({"id": f.stem, "title": c["title"], "steps": c["steps"],
                        "pair": c["pair"]})
    return out


@app.post("/api/examples/guides/{guide_example}", response_model=GuideResult)
def run_guide_example(guide_example: str):
    ex = next((e for e in _guide_examples() if e["id"] == guide_example), None)
    if ex is None:
        raise HTTPException(404, "No such example.")
    d = _example_dir(ex["pair"])
    old, new = (d / "old.png").read_bytes(), (d / "new.png").read_bytes()
    g = store.create_guide(PREPARED_TITLE_MARK + ex["title"])
    for step in ex["steps"]:
        r = _run(old, new, step, False, example=True, guide_id=g.id)
        if isinstance(r, JSONResponse):
            return r
    return guide_result(g)


@app.get("/api/sessions/{sid}", response_model=AnalysisResult)
def get_session(sid: str):
    return result_for(_session(sid))


@app.get("/api/sessions/{sid}/image/{which}")
def session_image(sid: str, which: str):
    s = _session(sid)
    if which not in ("old", "new"):
        raise HTTPException(404, "No such image.")
    img = s.analysis.old if which == "old" else s.analysis.new
    return Response(img.png_bytes, media_type="image/png")


@app.post("/api/sessions/{sid}/choose", response_model=AnalysisResult)
def choose(sid: str, body: ChooseRequest):
    """The reviewer picks which current control matches (or says none does)."""
    s = _session(sid)
    a = s.analysis
    m = next((x for x in a.mappings if x.id == body.mapping_id), None)
    if m is None:
        raise HTTPException(404, "No such mapping.")
    if body.new_element_id is None:
        m.chosen_new_element_id = None
        m.mapping_type = "missing"
        m.confidence_label = "No match"
        m.unresolved_questions = [MISSING_MESSAGE]
        m.inferred = ["The reviewer said no current control matches."]
        s.log("chose", f"{m.id}: none")
    else:
        new = a.new_by_id.get(body.new_element_id)
        if new is None:
            raise HTTPException(400, "That control is not in the current screenshot.")
        m.chosen_new_element_id = new.id
        exact = text_similarity(m.old_text, new.visible_text) >= 0.9
        m.mapping_type = "moved" if exact else "renamed"
        m.unresolved_questions = []
        m.inferred = [(f'The reviewer chose "{new.visible_text}" as the match. ORYN\'s own '
                      f"confidence for it was {m.confidence_label}.")]
        s.log("chose", f"{m.id}: {new.visible_text}")
    m.human_decision = "accepted"
    a.rewrite()
    return result_for(s)


@app.post("/api/sessions/{sid}/review", response_model=AnalysisResult)
def review(sid: str, body: ReviewRequest):
    s = _session(sid)
    a = s.analysis
    ids = {m.id: m for m in a.mappings}
    for d in body.mapping_decisions:
        if d.mapping_id in ids:
            ids[d.mapping_id].human_decision = d.decision
    r = a.revised
    if body.action == "reject":
        r.review_status, r.accepted_text = "rejected", None
        s.log("rejected")
    elif body.action == "accept":
        if not r.proposed_text:
            raise HTTPException(409, "There is no proposed step to accept yet. Edit it instead, "
                                     "or choose the matching control first.")
        r.review_status, r.accepted_text = "accepted", r.proposed_text
        s.log("accepted")
    else:
        text = " ".join((body.text or "").split())
        if not text:
            raise HTTPException(400, "Type the step as it should read.")
        r.review_status, r.accepted_text = "edited", text
        s.log("edited")
    return result_for(s)


@app.get("/api/sessions/{sid}/export.html")
def export_html(sid: str):
    s = _session(sid)
    try:
        body = to_html(s)
    except NotApproved as exc:
        raise HTTPException(409, str(exc)) from exc
    # The export embeds its own inline style, so it gets its own policy.
    return HTMLResponse(body, headers={
        "Content-Disposition": 'attachment; filename="oryn-updated-step.html"',
        "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
    })


@app.get("/api/sessions/{sid}/export.json")
def export_json(sid: str):
    s = _session(sid)
    try:
        body = to_json(s)
    except NotApproved as exc:
        raise HTTPException(409, str(exc)) from exc
    return Response(body, media_type="application/json", headers={
        "Content-Disposition": 'attachment; filename="oryn-updated-step.json"'})


# ---- guides (several steps) ------------------------------------------------------------------

@app.post("/api/guides", response_model=GuideResult)
def create_guide(body: CreateGuideRequest):
    title = " ".join(body.title.split())
    title = title.removeprefix(PREPARED_TITLE_MARK)
    return guide_result(store.create_guide(title or "Updated guide"))


@app.get("/api/guides/{gid}", response_model=GuideResult)
def get_guide(gid: str):
    return guide_result(_guide(gid))


@app.post("/api/guides/{gid}/move", response_model=GuideResult)
def move_step(gid: str, body: MoveStepRequest):
    g = _guide(gid)
    if not store.move_step(gid, body.session_id, -1 if body.direction == "up" else 1):
        raise HTTPException(404, "That step is not in this guide.")
    return guide_result(g)


@app.delete("/api/guides/{gid}/steps/{sid}", response_model=GuideResult)
def remove_step(gid: str, sid: str):
    g = _guide(gid)
    if sid not in g.step_ids:
        raise HTTPException(404, "That step is not in this guide.")
    store.delete(sid)
    return guide_result(g)


@app.get("/api/guides/{gid}/export.html")
def export_guide_html(gid: str):
    g = _guide(gid)
    try:
        body = guide_html(g, store.guide_steps(g))
    except NotApproved as exc:
        raise HTTPException(409, str(exc)) from exc
    return HTMLResponse(body, headers={
        "Content-Disposition": 'attachment; filename="oryn-updated-guide.html"',
        "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
    })


@app.get("/api/guides/{gid}/export.json")
def export_guide_json(gid: str):
    g = _guide(gid)
    try:
        body = guide_json(g, store.guide_steps(g))
    except NotApproved as exc:
        raise HTTPException(409, str(exc)) from exc
    return Response(body, media_type="application/json", headers={
        "Content-Disposition": 'attachment; filename="oryn-updated-guide.json"'})


@app.delete("/api/guides/{gid}")
def delete_guide(gid: str):
    return {"deleted": store.delete_guide(gid)}


@app.delete("/api/sessions/{sid}")
def delete_session(sid: str):
    return {"deleted": store.delete(sid)}


# ---- frontend ----------------------------------------------------------------------------------

if FRONTEND.is_dir():
    app.mount("/static", StaticFiles(directory=FRONTEND), name="static")

    @app.get("/", include_in_schema=False)
    def index():
        return FileResponse(FRONTEND / "index.html")
