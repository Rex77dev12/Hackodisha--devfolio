/* ORYN frontend: screens, the server workflow and guides. Plain ES modules, no build step.
 *
 *   page.js     shared state, DOM helpers, server calls
 *   core.js     pure helpers (unit tested)
 *   results.js  draws one comparison
 *   stage/      the 3D view (optional, loads after the page is usable)
 *   cursor/     the cursor (optional, mouse and pen only)
 */

import { $, el, clear, cssId, api, postJson, ApiError, state } from "./page.js";
import {
  MAX_CHARS, decisionsPayload, guidePath, headline, safePath, sessionPath, splitTitle, validateFile,
} from "./core.js";
import {
  onRevisedInput, renderFinal, renderFindings, renderResults, setActions, setScrub, syncRevised, updateCounter,
} from "./results.js";

const root = document.documentElement;
let stage = null;
let cursor = null;

/* ---------- status, errors, busy ---------- */

function setStatus(msg) {
  $("status").textContent = msg || "";
}

function showError(msg, offerStartOver) {
  $("error-text").textContent = msg;
  $("error-start-over").hidden = !offerStartOver;
  $("error").hidden = false;
}

function clearError() {
  $("error").hidden = true;
  $("error-text").textContent = "";
}

function handleError(err) {
  setStatus("");
  const isSession = err && err.path && err.path.startsWith("/api/sessions/");
  if (err && err.status === 404 && isSession) {
    showError("This comparison has expired or was deleted. Please start over.", true);
  } else {
    showError((err && err.message) || "Something went wrong.", false);
  }
  $("error").scrollIntoView({ block: "nearest" });
}

function setBusy(on, msg) {
  state.busy = on;
  document.querySelectorAll("main button, main input, main textarea, .site-nav button, .brand").forEach((c) => {
    if (on) {
      if (!c.disabled) {
        c.disabled = true;
        c.dataset.busyDisabled = "1";
      }
    } else if (c.dataset.busyDisabled) {
      c.disabled = false;
      delete c.dataset.busyDisabled;
    }
  });
  document.body.classList.toggle("is-busy", on);
  $("main").setAttribute("aria-busy", on ? "true" : "false");
  setStatus(on ? msg : "");
}

/** Runs fn with controls disabled. fn may return a message to announce when it is done. */
async function withBusy(msg, fn) {
  if (state.busy) return;
  clearError();
  setBusy(true, msg);
  let done = "";
  try {
    done = await fn();
  } catch (err) {
    setBusy(false);
    syncControls();
    handleError(err);
    return;
  }
  setBusy(false);
  syncControls();
  if (done) setStatus(done);
}

/** Re-applies disabled states that depend on data, after a busy period re-enabled everything. */
function syncControls() {
  const rs = state.result && state.result.revised_step;
  $("review-accept").disabled = !(rs && rs.proposed_text);
  if (!state.health || !state.health.vision_available) $("use-vision").disabled = true;
}

/* ---------- screens ---------- */

const SCREENS = ["landing", "upload", "reading", "results", "guide", "steps"];
const STAGE_HOSTS = { landing: "stage-landing", reading: "stage-reading", results: "stage-results" };

function showScreen(name) {
  state.screen = name;
  SCREENS.forEach((s) => { $("screen-" + s).hidden = s !== name; });
  document.body.dataset.screen = name;
  window.scrollTo(0, 0);
  if (stage && STAGE_HOSTS[name]) stage.mount($(STAGE_HOSTS[name]));
  if (stage && name === "landing") showHero();
  if (name === "results") syncRevised();
  const heading = $("screen-" + name).querySelector("h1");
  if (heading) heading.focus({ preventScroll: true });
}

/* ---------- the 3D view ---------- */

function demoExample() {
  return state.examples.find((e) => e.is_demo) || state.examples[0] || null;
}

async function showHero() {
  const demo = demoExample();
  if (!stage || !demo) return;
  try {
    await stage.setPair(safePath(demo.old_url), safePath(demo.new_url));
    if (state.screen === "landing") {
      stage.hero();
      $("stage-landing").classList.add("has-stage");
    }
  } catch (_e) { /* the flat ink pair stays */ }
}

/** Loads the 3D view after the page is usable. Without WebGL2 the flat views do the same job. */
async function loadStage() {
  try {
    const mod = await import("./stage/stage.js");
    stage = mod.createStage({
      motion: state.motion,
      onSelect: (id) => selectFinding(id, { reveal: true }),
      onPhase,
      onTime: (v) => { $("time-range").value = String(v); },
      onLost: (why) => {
        root.classList.add("no-stage");
        if (state.screen === "results") setView("side");
        if (why === "slow" && cursor) cursor.stop();
      },
      onRestored: () => { root.classList.remove("no-stage"); },
    });
  } catch (err) {
    console.warn("ORYN: the 3D view could not start, using the flat views.", err);
    stage = null;
  }
  if (!stage) {
    root.classList.add("no-stage");
    state.view = "side";
    return;
  }
  ["stage-reading", "stage-results"].forEach((id) => $(id).classList.add("has-stage"));
  const host = STAGE_HOSTS[state.screen];
  if (host) stage.mount($(host));
  if (state.screen === "landing") await showHero();
}

const stageUsable = () => Boolean(stage && !stage.lost);

function onPhase(name) {
  const r = state.result;
  const n = (v) => ((r && r.elements && r.elements[v]) || []).length;
  const text = {
    read: "Read " + n("old") + " labels on the old screen and " + n("new") + " on the current one",
    register: "Printed on top of each other: black matches, red or blue has changed",
    travel: "Following each control the step names",
    done: "",
  }[name] || "";
  $("stage-caption").textContent = text;
  $("stage-caption").classList.toggle("is-on", Boolean(text));
  // "Skip" disappears when it is used: keep the keyboard focus next to it
  if (name === "done" && document.activeElement === $("skip-reveal")) $("stage-results").focus({ preventScroll: true });
  $("skip-reveal").hidden = name === "done";
  if (name === "done") { $("time-range").value = "100"; describeTime(); }
}

function setView(v) {
  if (v !== "side" && !stageUsable()) v = "side";
  const changed = v !== state.view;
  state.view = v;
  document.querySelectorAll(".view-btn").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === v)));
  const flat = v === "side";
  $("flat-view").hidden = !flat;
  $("stage-view").hidden = flat;
  $("time-row").hidden = flat;
  $("ink-opt").hidden = flat;
  $("reset-view").hidden = v !== "depth";
  if (flat) { if (stage) stage.finish(); return; }
  if (changed) stage.setView(v);
  const range = $("time-range");
  range.value = v === "overlay" ? "50" : "100";
  describeTime();
}

function describeTime() {
  const v = Number($("time-range").value);
  const both = state.view === "overlay" && v > 35 && v < 65;
  $("time-range").setAttribute("aria-valuetext", both ? "Both screens" : v < 35 ? "Then" : v > 65 ? "Now" : "Between then and now");
}

/** Opens a finding and points the 3D view at it. */
function selectFinding(id, how) {
  const toggle = how && how.toggle;
  const wasOpen = state.open.has(id);
  if (toggle && wasOpen) {
    state.open.delete(id);
    state.selected = null;
  } else {
    state.open.clear();
    state.open.add(id);
    state.selected = id;
  }
  renderFindings();
  if (stageUsable()) stage.select(state.selected);
  const card = $("card-" + cssId(id));
  if (!card) return;
  if (toggle) card.querySelector(".finding-head").focus({ preventScroll: true });
  if (how && how.reveal) card.scrollIntoView({ block: "nearest", behavior: state.motion ? "smooth" : "auto" });
}

/* ---------- motion ---------- */

const MOTION_KEY = "oryn-motion";

function readMotion() {
  let saved = null;
  try { saved = localStorage.getItem(MOTION_KEY); } catch (_e) { /* private mode */ }
  if (saved === "on" || saved === "off") return saved === "on";
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function applyMotion(on, save) {
  state.motion = on;
  root.classList.toggle("motion", on);
  $("motion-toggle").setAttribute("aria-pressed", String(on));
  $("motion-state").textContent = on ? "on" : "off";
  if (save) {
    try { localStorage.setItem(MOTION_KEY, on ? "on" : "off"); } catch (_e) { /* private mode */ }
  }
  if (stage) stage.setMotion(on);
  if (on) startCursor();
  else if (cursor) cursor.stop();
}

async function startCursor() {
  if (cursor) { cursor.start(); return; }
  if (!window.matchMedia("(any-hover: hover) and (any-pointer: fine)").matches) return;
  try {
    const mod = await import("./cursor/cursor.js");
    cursor = cursor || mod.createCursor();
    if (cursor && state.motion) cursor.start();
  } catch (_e) {
    cursor = null;          // the normal cursor stays
  }
}

/* ---------- init ---------- */

function init() {
  setActions({ choose: chooseCandidate, select: selectFinding });
  applyMotionEarly();

  $("brand-home").addEventListener("click", () => { clearError(); showScreen("landing"); });
  $("nav-upload").addEventListener("click", openUpload);
  $("nav-guide").addEventListener("click", backToSteps);
  $("motion-toggle").addEventListener("click", () => applyMotion(!state.motion, true));
  $("go-upload").addEventListener("click", openUpload);
  $("go-demo").addEventListener("click", runDemo);
  $("go-demo-guide").addEventListener("click", runDemoGuide);
  $("start-guide").addEventListener("click", startGuide);
  $("add-step").addEventListener("click", () => { resetUploadForm(); updateUploadForGuide(); openUpload(); });
  $("delete-guide").addEventListener("click", deleteGuide);
  $("reuse-shots").addEventListener("change", () => {
    setFieldError("old-image", "");
    setFieldError("new-image", "");
  });
  document.querySelectorAll(".back-steps").forEach((b) => b.addEventListener("click", backToSteps));
  document.querySelectorAll(".print-page").forEach((b) => b.addEventListener("click", () => window.print()));
  $("error-start-over").addEventListener("click", startOver);
  document.querySelectorAll(".start-over").forEach((b) => b.addEventListener("click", startOver));

  ["old", "new"].forEach((w) => {
    $(w + "-image").addEventListener("change", () => onFileChange(w));
    setUpDrop(w);
  });
  document.addEventListener("paste", onPaste);
  $("instruction").addEventListener("input", () => {
    updateCounter("instruction", "instruction-count");
    setFieldError("instruction", "");
  });
  $("upload-form").addEventListener("submit", onCompare);

  // the comparison
  document.querySelectorAll(".view-btn").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
  $("skip-reveal").addEventListener("click", () => { if (stage) stage.finish(); });
  $("time-range").addEventListener("input", () => {
    if (stage) stage.setTime(Number($("time-range").value));
    describeTime();
  });
  $("scrub-range").addEventListener("input", () => setScrub($("scrub-range").value));
  $("show-changed").addEventListener("change", () => {
    const on = $("show-changed").checked;
    document.body.classList.toggle("hide-changed", !on);
    if (stage) stage.setChanged(on);
  });
  $("true-colour").addEventListener("change", () => { if (stage) stage.setInk(!$("true-colour").checked); });
  $("reset-view").addEventListener("click", () => {
    state.selected = null;
    renderFindings();
    if (stage) stage.resetView();
  });
  $("stage-results").addEventListener("keydown", (e) => {
    const step = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key];
    if (!step || !stage || e.target !== $("stage-results") || state.view !== "depth") return;
    e.preventDefault();
    stage.finish();
    stage.turn(step[0], step[1]);
  });

  $("revised-text").addEventListener("input", onRevisedInput);
  window.addEventListener("resize", () => { if (state.screen === "results") syncRevised(); });
  $("review-accept").addEventListener("click", () => submitReview("accept"));
  $("review-edit").addEventListener("click", () => submitReview("edit"));
  $("review-reject").addEventListener("click", () => submitReview("reject"));
  $("review-again").addEventListener("click", () => {
    if (!state.result) return;
    renderResults();
    showScreen("results");
  });

  document.body.dataset.screen = "landing";
  loadHealth();
  const examples = loadExamples();
  // Extras load only after the page has been painted, so they never delay it.
  const painted = new Promise((resolve) => {
    try {
      new PerformanceObserver(resolve).observe({ type: "paint", buffered: true });
    } catch (_e) { /* not supported: the timer below is enough */ }
    setTimeout(resolve, 700);
  });
  Promise.all([painted, examples]).then(loadStage).then(() => { if (state.motion) startCursor(); });
}

function applyMotionEarly() {
  state.motion = readMotion();
  root.classList.toggle("motion", state.motion);
  $("motion-toggle").setAttribute("aria-pressed", String(state.motion));
  $("motion-state").textContent = state.motion ? "on" : "off";
}

function openUpload() {
  clearError();
  showScreen("upload");
}

async function loadHealth() {
  try {
    state.health = await api("/api/health");
  } catch (_err) {
    state.health = null;
    $("vision-help").textContent = "Could not check the server settings.";
    $("use-vision").disabled = true;
    return;
  }
  const h = state.health;
  document.querySelectorAll(".max-mb").forEach((n) => { n.textContent = String(maxMb()); });
  const minutes = Number(h.session_minutes) > 0 ? Number(h.session_minutes) : 30;
  $("privacy-note").textContent = "Screenshots stay in this server's memory for about " + minutes +
    " minutes and are never saved to disk. Do not upload screenshots with passwords or personal data.";
  const vision = $("use-vision");
  if (h.vision_available) {
    vision.disabled = false;
    $("vision-help").textContent = h.vision_note || "Optional. ORYN's own rules still decide the confidence labels.";
  } else {
    vision.checked = false;
    vision.disabled = true;
    $("vision-help").textContent = h.vision_note || "Claude vision is not set up on this server.";
  }
  vision.setAttribute("aria-describedby", "vision-help");
  if (!h.ocr_ready) {
    const w = $("ocr-warning");
    w.textContent = "Text recognition is not ready on this server, so comparisons will fail. Details: " + String(h.ocr || "unknown");
    w.hidden = false;
  }
}

function maxMb() {
  const h = state.health;
  return h && Number(h.max_upload_mb) > 0 ? Number(h.max_upload_mb) : 8;
}

function useVision() {
  const v = $("use-vision");
  return !v.disabled && v.checked;
}

/* ---------- examples ---------- */

async function loadExamples() {
  try {
    const data = await api("/api/examples");
    state.examples = Array.isArray(data && data.examples) ? data.examples : [];
    $("examples-note").textContent = (data && data.note) || "";
  } catch (_err) {
    state.examples = [];
    $("examples-note").textContent = "Could not load the examples.";
  }
  state.examplesLoaded = true;
  renderExamples();
}

function renderExamples() {
  const items = state.examples.slice().sort((a, b) => (b.is_demo ? 1 : 0) - (a.is_demo ? 1 : 0));
  const demo = demoExample();
  if (demo) {
    $("hero-step").textContent = demo.instruction || "";
    $("hero-old").src = safePath(demo.old_url);
    $("hero-new").src = safePath(demo.new_url);
  }

  const plain = $("examples-list");
  clear(plain);
  items.forEach((ex) => {
    plain.append(el("li", null, [el("button", {
      className: "example-btn", attrs: { type: "button" }, on: { click: () => runExample(ex.id) },
    }, [el("span", { className: "example-title", text: ex.title || ex.id }), el("span", { className: "help", text: ex.instruction || "" })])]));
  });
  $("examples-empty").hidden = items.length > 0;

  // the landing page list, with a preview of both screens printed on top of each other
  const list = $("cases-list");
  clear(list);
  const show = (ex, li) => {
    list.querySelectorAll("li").forEach((n) => n.classList.toggle("is-on", n === li));
    const pair = $("cases-pair");
    if (pair.dataset.id === ex.id) return;
    pair.dataset.id = ex.id;
    $("case-old").src = safePath(ex.old_url);
    $("case-new").src = safePath(ex.new_url);
    pair.classList.remove("is-settling");
    void pair.offsetWidth;                 // restart the "come into register" movement
    pair.classList.add("is-settling");
  };
  items.forEach((ex, i) => {
    const t = splitTitle(ex.title || ex.id);
    const li = el("li");
    const btn = el("button", { className: "case-btn", attrs: { type: "button" }, on: { click: () => runExample(ex.id) } }, [
      el("span", { className: "case-kind", text: t.kind === "Demo" ? "Replaced" : t.kind }),
      el("span", { className: "case-what", text: t.what.charAt(0).toUpperCase() + t.what.slice(1) }),
      el("span", { className: "case-step", text: ex.instruction || "" }),
    ]);
    li.append(btn);
    btn.addEventListener("pointerenter", () => show(ex, li));
    btn.addEventListener("focus", () => show(ex, li));
    list.append(li);
    if (i === 0) show(ex, li);
    // start with a pair that looks clearly different from the one in the hero
    if (/redesign/i.test(t.kind)) show(ex, li);
  });
  $("screen-landing").querySelector(".cases").hidden = items.length === 0;
}

async function runDemo() {
  clearError();
  if (!state.examplesLoaded || !state.examples.length) await loadExamples();
  const demo = demoExample();
  if (!demo) {
    showError("The demo example is not available on this server.", false);
    return;
  }
  runExample(demo.id);
}

function runExample(id) {
  const ex = state.examples.find((e) => e.id === id);
  const params = [];
  if (useVision()) params.push("use_vision=true");
  if (state.guide) params.push("guide_id=" + encodeURIComponent(state.guide.guide_id));
  const q = params.length ? "?" + params.join("&") : "";
  compareWith({ old: ex && ex.old_url, new: ex && ex.new_url, step: ex && ex.instruction },
    () => api("/api/examples/" + encodeURIComponent(id) + "/compare" + q, { method: "POST" }));
}

/* ---------- comparing ---------- */

/** Shows both screens being read while the server works, then the result. */
function showReading(shots) {
  $("reading-step").textContent = shots.step || "";
  const a = shots.old || "", b = shots.new || "";
  if (a) $("reading-old").src = a;
  if (b) $("reading-new").src = b;
  showScreen("reading");
  if (stageUsable() && a && b) {
    stage.reading();
    stage.setPair(a, b).catch(() => {});
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function compareWith(shots, call) {
  withBusy("Reading both screenshots…", async () => {
    const from = state.screen;
    showReading(shots);
    const t0 = performance.now();
    let result;
    try {
      const pending = call();
      // let the two sheets finish moving into place even when the answer is instant
      const settle = stageUsable() && state.motion ? wait(850) : null;
      result = await pending;
      state.seconds = (performance.now() - t0) / 1000;
      if (state.guide) await refreshGuide();
      await settle;
    } catch (err) {
      showScreen(from);
      throw err;
    }
    await loadResult(result);
    return "Comparison ready. " + headline(result);
  });
}

/* ---------- upload form ---------- */

function setFieldError(field, msg) {
  const input = $(field);
  $(field + "-error").textContent = msg;
  if (msg) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

function onFileChange(which) {
  const input = $(which + "-image");
  const file = input.files && input.files[0];
  const preview = $(which + "-preview");
  const img = $(which + "-preview-img");
  if (state.previewUrls[which]) {
    URL.revokeObjectURL(state.previewUrls[which]);
    state.previewUrls[which] = null;
  }
  const err = file ? validateFile(file, maxMb()) : "";
  if (file) clearError();
  setFieldError(which + "-image", err);
  const show = (ok) => {
    preview.hidden = !ok;
    $(which + "-empty").hidden = ok;
    $(which + "-drop").classList.toggle("has-file", ok);
  };
  const ok = Boolean(file && !err);
  show(ok);
  img.onerror = null;
  if (!ok) { img.removeAttribute("src"); return; }
  const url = URL.createObjectURL(file);
  state.previewUrls[which] = url;
  img.onerror = () => {
    show(false);
    setFieldError(which + "-image", "This file could not be opened as an image.");
  };
  img.src = url;
}

function giveFile(which, file) {
  const dt = new DataTransfer();
  dt.items.add(file);
  $(which + "-image").files = dt.files;
  onFileChange(which);
}

function setUpDrop(which) {
  const zone = $(which + "-drop");
  const over = (on) => zone.classList.toggle("is-over", on);
  zone.addEventListener("dragover", (e) => {
    if (![...e.dataTransfer.types].includes("Files")) return;
    e.preventDefault();
    over(true);
  });
  zone.addEventListener("dragleave", (e) => { if (!zone.contains(e.relatedTarget)) over(false); });
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    over(false);
    const f = e.dataTransfer.files[0];
    if (f && !state.busy) giveFile(which, f);
  });
  zone.querySelector(".sheet-face").addEventListener("click", () => { if (!state.busy) $(which + "-image").click(); });
}

/** A pasted screenshot goes to the first empty side: then, and after that now. */
function onPaste(e) {
  if (state.screen !== "upload" || state.busy || !e.clipboardData) return;
  const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/"));
  if (!f) return;
  e.preventDefault();
  const which = $("old-image").files.length ? "new" : "old";
  giveFile(which, f);
  setStatus("Pasted as the " + (which === "old" ? "old" : "current") + " screenshot.");
}

function onCompare(event) {
  event.preventDefault();
  clearError();
  const oldFile = $("old-image").files[0];
  const newFile = $("new-image").files[0];
  const text = $("instruction").value.trim();
  const reuseFrom = reuseSessionId();
  const check = (f) => (reuseFrom && !f ? "" : validateFile(f, maxMb()));
  const errs = {
    "old-image": check(oldFile),
    "new-image": check(newFile),
    instruction: !text ? "Type the old instruction from the tutorial."
      : text.length > MAX_CHARS ? "Keep the instruction under " + MAX_CHARS + " characters." : "",
  };
  let first = null;
  Object.entries(errs).forEach(([field, msg]) => {
    setFieldError(field, msg);
    if (msg && !first) first = field;
  });
  if (first) {
    $(first).focus();
    return;
  }
  const form = new FormData();
  if (oldFile) form.append("old_image", oldFile);
  if (newFile) form.append("new_image", newFile);
  form.append("instruction", text);
  if (state.guide) form.append("guide_id", state.guide.guide_id);
  if (reuseFrom) form.append("reuse_images_from", reuseFrom);
  form.append("use_vision", useVision() ? "true" : "false");
  compareWith({
    old: state.previewUrls.old || (reuseFrom ? sessionPath(reuseFrom, "/image/old") : ""),
    new: state.previewUrls.new || (reuseFrom ? sessionPath(reuseFrom, "/image/new") : ""),
    step: text,
  }, () => api("/api/compare", { method: "POST", body: form }));
}

function resetUploadForm() {
  $("upload-form").reset();
  ["old", "new"].forEach((w) => onFileChange(w));
  setFieldError("instruction", "");
  updateCounter("instruction", "instruction-count");
}

/* ---------- results ---------- */

async function loadResult(result, how) {
  if (!result || !result.session_id) throw new ApiError(500, "The server sent an unexpected answer.", "");
  state.result = result;
  state.decisions = {};
  state.open = new Set();
  state.openCandidates = new Set();
  state.selected = null;
  renderResults();
  syncGuideButtons();
  const rs = result.revised_step || {};
  if (!(how && how.review) && (rs.review_status === "accepted" || rs.review_status === "edited")) {
    showFinal();
    return;
  }
  showScreen("results");
  $("true-colour").checked = false;
  if (!stageUsable()) { setView("side"); return; }
  const side = state.view === "side";
  try {
    await stage.setPair(safePath(result.images.old.url), safePath(result.images.new.url));
    stage.reveal(result, { instant: side || Boolean(how && how.instant) });
    if (!side) { state.view = "depth"; setView("depth"); }
  } catch (_e) {
    setView("side");
  }
}

function chooseCandidate(mappingId, newElementId) {
  const r = state.result;
  withBusy("Saving your choice…", async () => {
    const result = await postJson(sessionPath(r.session_id, "/choose"), {
      mapping_id: mappingId,
      new_element_id: newElementId,
    });
    state.result = result;
    delete state.decisions[mappingId];
    state.openCandidates.delete(mappingId);
    state.open = new Set([mappingId]);
    state.selected = mappingId;
    renderResults();
    syncRevised();
    if (stageUsable()) {
      stage.update(result);
      if (state.view !== "side") stage.select(mappingId);
    }
    const card = $("card-" + cssId(mappingId));
    if (card) setTimeout(() => card.querySelector(".finding-head").focus({ preventScroll: true }), 0);
    return "Choice saved. The revised step was updated.";
  });
}

function submitReview(action) {
  const r = state.result;
  if (!r) return;
  const payload = { action, mapping_decisions: decisionsPayload(state.decisions, r) };
  if (action === "edit") {
    const text = $("revised-text").value.trim();
    const bad = !text ? "Type the step as it should read before saving."
      : text.length > MAX_CHARS ? "Keep the step under " + MAX_CHARS + " characters." : "";
    if (bad) {
      $("revised-error").textContent = bad;
      $("revised-text").setAttribute("aria-invalid", "true");
      $("revised-text").focus();
      return;
    }
    payload.text = text;
  }
  withBusy("Saving your review…", async () => {
    state.result = await postJson(sessionPath(r.session_id, "/review"), payload);
    showFinal();
  });
}

function showFinal() {
  renderFinal((suffix) => sessionPath(state.result.session_id, suffix));
  syncGuideButtons();
  showScreen("guide");
}

/* ---------- multi-step guides ---------- */

const STEP_STATUS_WORDS = {
  accepted: "Accepted",
  edited: "Edited by you",
  rejected: "Rejected, the original step is kept",
  pending: "Not reviewed yet",
};

function guideSteps() {
  return (state.guide && state.guide.steps) || [];
}

function reuseSessionId() {
  const steps = guideSteps();
  if (!state.guide || !$("reuse-shots").checked || !steps.length) return "";
  return steps[steps.length - 1].session_id;
}

/** Shows or hides the guide-only parts of the screens. */
function syncGuideButtons() {
  const inGuide = Boolean(state.guide);
  document.querySelectorAll(".back-steps").forEach((b) => { b.hidden = !inGuide; });
  document.querySelectorAll(".start-over").forEach((b) => { b.hidden = inGuide; });
  $("nav-guide").hidden = !inGuide;
}

function updateUploadForGuide() {
  const g = state.guide;
  const steps = guideSteps();
  $("guide-bar").hidden = !g;
  $("start-guide-box").hidden = Boolean(g);
  if (g) $("guide-bar").textContent = "Adding step " + (steps.length + 1) + " to the guide “" + g.title + "”.";
  $("reuse-wrap").hidden = !(g && steps.length);
  if (!(g && steps.length)) $("reuse-shots").checked = false;
}

function setGuide(g) {
  state.guide = g;
  syncGuideButtons();
  updateUploadForGuide();
}

function stepRow(st, i, count) {
  const button = (text, label, on, cls, off) => {
    const b = el("button", { className: "btn btn-small" + (cls || ""), text, attrs: { type: "button", "aria-label": label }, on: { click: on } });
    b.disabled = Boolean(off);
    return b;
  };
  const shown = st.accepted_text || st.proposed_text || st.original_text;
  return el("li", { className: "guide-step is-" + st.review_status }, [
    el("div", { className: "guide-step-text" }, [
      el("p", { className: "guide-step-status", text: STEP_STATUS_WORDS[st.review_status] || st.review_status }),
      el("p", { className: "guide-step-new", text: shown }),
      st.original_text !== shown ? el("p", { className: "guide-step-old", text: st.original_text }) : null,
      st.needs_input ? el("p", { className: "notice", text: "ORYN could not find a control from this step. Review it and write the step yourself." }) : null,
      st.reuses_previous_screenshots ? el("p", { className: "help", text: "Uses the same screenshots as the step before it." }) : null,
    ]),
    el("div", { className: "guide-step-actions" }, [
      button("Review", "Review step " + st.number, () => openStep(st.session_id), st.review_status === "pending" ? " btn-primary" : ""),
      button("Move up", "Move step " + st.number + " up", () => moveStep(st.session_id, "up"), "", i === 0),
      button("Move down", "Move step " + st.number + " down", () => moveStep(st.session_id, "down"), "", i === count - 1),
      button("Remove", "Remove step " + st.number, () => removeStep(st.session_id, st.number), " btn-danger"),
    ]),
  ]);
}

function renderSteps() {
  const g = state.guide;
  if (!g) return;
  $("steps-title").textContent = g.title;
  const banner = $("steps-banner");
  banner.hidden = !g.prepared_example;
  banner.textContent = g.prepared_example ? String(g.prepared_example) : "";
  const steps = guideSteps();
  $("steps-summary").textContent = steps.length
    ? g.approved_count + " of " + steps.length + " steps reviewed and approved. Steps you have not approved keep their original wording in the download."
    : "";
  const bar = $("steps-progress");
  clear(bar);
  steps.forEach((st) => bar.append(el("span", { className: "is-" + st.review_status })));
  const list = $("steps-list");
  clear(list);
  steps.forEach((st, i) => list.append(stepRow(st, i, steps.length)));
  $("steps-empty").hidden = steps.length > 0;
  $("add-step").disabled = steps.length >= g.max_steps;
  const canExport = g.approved_count > 0;
  ["guide-html", "guide-json"].forEach((id) => {
    const a = $(id);
    if (canExport) {
      a.href = guidePath(g.guide_id, id === "guide-html" ? "/export.html" : "/export.json");
      a.removeAttribute("aria-disabled");
    } else {
      a.removeAttribute("href");
      a.setAttribute("aria-disabled", "true");
    }
  });
  const notes = [];
  if (!canExport) notes.push("Approve at least one step (Accept or Save my edit) before you download the guide.");
  if (steps.length >= g.max_steps) notes.push("This guide has the most steps allowed (" + g.max_steps + ").");
  $("guide-export-note").textContent = notes.join(" ");
}

async function refreshGuide() {
  const g = await api(guidePath(state.guide.guide_id));
  setGuide(g);
  return g;
}

function showSteps() {
  renderSteps();
  showScreen("steps");
}

function startGuide() {
  const title = $("guide-title-input").value.trim();
  withBusy("Starting the guide…", async () => {
    const g = await postJson("/api/guides", { title });
    setGuide(g);
    $("guide-title-input").value = "";
    showSteps();
    return "Guide started. Add the first step.";
  });
}

async function runDemoGuide() {
  clearError();
  let guide = { id: "demo_guide", pair: "" };
  try {
    const data = await api("/api/examples");
    const gs = Array.isArray(data && data.guides) ? data.guides : [];
    if (gs.length) guide = gs[0];
  } catch (_err) { /* fall back to the default id */ }
  withBusy("Reading the screenshots for each step…", async () => {
    const from = state.screen;
    const ex = state.examples.find((e) => e.id === guide.pair);
    showReading({ old: ex && ex.old_url, new: ex && ex.new_url, step: (guide.steps || []).join("  ") });
    let g;
    try {
      g = await api("/api/examples/guides/" + encodeURIComponent(guide.id), { method: "POST" });
    } catch (err) {
      showScreen(from);
      throw err;
    }
    setGuide(g);
    showSteps();
  });
}

function openStep(sid) {
  withBusy("Opening the step…", async () => {
    const result = await api(sessionPath(sid));
    state.seconds = 0;
    await loadResult(result, { review: true, instant: true });
  });
}

function moveStep(sid, direction) {
  withBusy("Moving the step…", async () => {
    setGuide(await postJson(guidePath(state.guide.guide_id, "/move"), { session_id: sid, direction }));
    renderSteps();
    return "Step moved.";
  });
}

function removeStep(sid, number) {
  if (!window.confirm("Remove step " + number + " from the guide? This cannot be undone.")) return;
  withBusy("Removing the step…", async () => {
    setGuide(await api(guidePath(state.guide.guide_id, "/steps/" + encodeURIComponent(sid)), { method: "DELETE" }));
    renderSteps();
    return "Step removed.";
  });
}

function deleteGuide() {
  if (!state.guide) return;
  if (!window.confirm("Delete this whole guide and all its steps? This cannot be undone.")) return;
  withBusy("Deleting the guide…", async () => {
    try {
      await api(guidePath(state.guide.guide_id), { method: "DELETE" });
    } catch (_err) {
      // Already expired: nothing left to delete.
    }
    leaveGuide();
    return "Guide deleted.";
  });
}

/** Forgets the guide in this page and returns to a fresh upload screen. */
function leaveGuide() {
  state.guide = null;
  state.result = null;
  setGuide(null);
  resetUploadForm();
  showScreen("upload");
}

function backToSteps() {
  if (!state.guide) return;
  withBusy("Loading the guide…", async () => {
    try {
      await refreshGuide();
    } catch (err) {
      if (err && err.status === 404) {
        leaveGuide();
        throw new ApiError(404, "This guide has expired or was deleted. You can start a new one.", "");
      }
      throw err;
    }
    showSteps();
  });
}

/* ---------- start over ---------- */

async function startOver() {
  if (state.busy) return;
  if (state.guide) {
    // Inside a guide, starting over would delete a step; go back to the guide instead.
    backToSteps();
    return;
  }
  const r = state.result;
  clearError();
  if (r && r.session_id) {
    setBusy(true, "Clearing this comparison…");
    try {
      await api(sessionPath(r.session_id), { method: "DELETE" });
    } catch (_err) {
      // Already expired or unreachable: nothing to clean up on our side.
    }
    setBusy(false);
  }
  state.result = null;
  state.decisions = {};
  state.open = new Set();
  state.openCandidates = new Set();
  state.selected = null;
  ["old-img", "new-img", "scrub-old", "scrub-new"].forEach((id) => $(id).removeAttribute("src"));
  ["old-shot", "new-shot"].forEach((id) => $(id).removeAttribute("data-lens-src"));
  clear($("old-overlay"));
  clear($("new-overlay"));
  if (stageUsable()) stage.clear();
  resetUploadForm();
  syncControls();
  showScreen("upload");
  setStatus("Ready for a new comparison.");
}

init();

// For checks from the browser console or a test: no data, only counters.
window.oryn = { get stage() { return stage && stage.stats; }, get cursor() { return cursor && { mode: cursor.mode, running: cursor.running }; } };
