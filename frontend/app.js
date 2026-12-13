/* ORYN frontend. Plain JavaScript, no frameworks.
 * Security: never uses innerHTML with server or user data. All text goes through textContent.
 */
"use strict";

/* ---------- pure helpers (also exported for node tests) ---------- */

const MAPPING_TYPE_TEXT = {
  unchanged: "Unchanged",
  moved: "Moved",
  renamed: "Renamed",
  replaced: "Replaced",
  missing: "Missing",
  uncertain: "Uncertain",
};

const MAPPING_TYPE_HELP = {
  unchanged: "Same label in about the same place.",
  moved: "Same label, different place.",
  renamed: "Different label that seems to do the same job.",
  replaced: "A different control now leads to the same place.",
  missing: "Not found in the current screenshot.",
  uncertain: "More than one control could fit. You need to choose.",
};

const CONFIDENCE_CLASS = {
  High: "conf-high",
  Medium: "conf-medium",
  Low: "conf-low",
  "No match": "conf-none",
};

function mappingTypeText(t) {
  return MAPPING_TYPE_TEXT[t] || String(t || "Unknown");
}

function confidenceText(c) {
  return CONFIDENCE_CLASS[c] ? c : String(c || "Unknown");
}

function clampPct(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.min(100, Math.max(0, v));
}

/** Converts a pixel box to percentages of the image size, clamped to the image. */
function boxToPercent(box, img) {
  if (!box || !img || !(img.width > 0) || !(img.height > 0)) return null;
  const left = clampPct((box.x / img.width) * 100);
  const top = clampPct((box.y / img.height) * 100);
  const right = clampPct(((box.x + box.w) / img.width) * 100);
  const bottom = clampPct(((box.y + box.h) / img.height) * 100);
  const width = right - left;
  const height = bottom - top;
  if (!(width > 0) || !(height > 0)) return null;
  return { left, top, width, height };
}

function findElement(result, version, id) {
  if (!result || !result.elements || id == null) return null;
  const list = result.elements[version] || [];
  return list.find((e) => e.id === id) || null;
}

/** Text of the chosen current control: from candidates first, then from elements.new. */
function chosenText(mapping, result) {
  if (!mapping || mapping.chosen_new_element_id == null) return null;
  const id = mapping.chosen_new_element_id;
  const cand = (mapping.candidates || []).find((c) => c.new_element_id === id);
  if (cand) return cand.text;
  const el = findElement(result, "new", id);
  return el ? el.visible_text : null;
}

/** Only same-origin absolute paths are used as image sources. */
function safePath(url) {
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//") ? url : "";
}

function sessionPath(id, suffix) {
  return "/api/sessions/" + encodeURIComponent(id) + (suffix || "");
}

/** Mapping decisions to send with the review call (only ones the reviewer set here). */
function decisionsPayload(decisions, result) {
  const ids = new Set(((result && result.mappings) || []).map((m) => m.id));
  return Object.keys(decisions)
    .filter((id) => ids.has(id) && (decisions[id] === "accepted" || decisions[id] === "rejected"))
    .map((id) => ({ mapping_id: id, decision: decisions[id] }));
}

function validateFile(file, maxMb) {
  if (!file) return "Choose a screenshot.";
  const name = (file.name || "").toLowerCase();
  const typeOk = file.type === "image/png" || file.type === "image/jpeg";
  const extOk = /\.(png|jpe?g)$/.test(name);
  if (!(typeOk || (!file.type && extOk))) return "Use a PNG or JPEG image.";
  if (file.size > maxMb * 1024 * 1024) return "This file is larger than " + maxMb + " MB.";
  if (file.size === 0) return "This file is empty.";
  return "";
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    boxToPercent, findElement, chosenText, mappingTypeText, confidenceText,
    safePath, sessionPath, decisionsPayload, validateFile,
  };
}

/* ---------- browser app ---------- */

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", init);
}

const MAX_CHARS = 600;

const state = {
  health: null,
  examples: [],
  examplesLoaded: false,
  result: null,
  decisions: {},          // mapping_id -> "accepted" | "rejected"
  openCandidates: new Set(),
  previewUrls: { old: null, new: null },
  busy: false,
  guide: null,            // the multi-step guide being worked on, if any
};

function $(id) {
  return document.getElementById(id);
}

function el(tag, opts, children) {
  const node = document.createElement(tag);
  if (opts) {
    if (opts.className) node.className = opts.className;
    if (opts.text != null) node.textContent = String(opts.text);
    if (opts.attrs) {
      for (const [k, v] of Object.entries(opts.attrs)) node.setAttribute(k, String(v));
    }
  }
  (children || []).forEach((c) => c && node.appendChild(c));
  return node;
}

function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

/* ---------- API ---------- */

class ApiError extends Error {
  constructor(status, message, path) {
    super(message);
    this.status = status;
    this.path = path;
  }
}

async function api(path, options) {
  let res;
  try {
    res = await fetch(path, Object.assign({ credentials: "same-origin" }, options || {}));
  } catch (_e) {
    throw new ApiError(0, "Could not reach the ORYN server. Check that it is running and try again.", path);
  }
  let body = null;
  const type = res.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    try { body = await res.json(); } catch (_e) { body = null; }
  }
  if (!res.ok) {
    let msg = body && typeof body.error === "string" ? body.error
      : body && typeof body.detail === "string" ? body.detail : "";
    if (!msg) msg = "Something went wrong on the server (error " + res.status + ").";
    throw new ApiError(res.status, msg, path);
  }
  return body;
}

function postJson(path, data) {
  return api(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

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
  const controls = document.querySelectorAll("main button, main input, main textarea");
  controls.forEach((c) => {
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

const SCREENS = ["landing", "upload", "results", "guide", "steps"];

function showScreen(name) {
  SCREENS.forEach((s) => { $("screen-" + s).hidden = s !== name; });
  const heading = $("screen-" + name).querySelector("h1");
  window.scrollTo(0, 0);
  if (heading) heading.focus();
}

/* ---------- init ---------- */

function init() {
  $("brand-home").addEventListener("click", () => { clearError(); showScreen("landing"); });
  $("go-upload").addEventListener("click", () => { clearError(); showScreen("upload"); });
  $("go-demo").addEventListener("click", runDemo);
  $("go-demo-guide").addEventListener("click", runDemoGuide);
  $("start-guide").addEventListener("click", startGuide);
  $("add-step").addEventListener("click", () => { clearError(); resetUploadForm(); updateUploadForGuide(); showScreen("upload"); });
  $("delete-guide").addEventListener("click", deleteGuide);
  $("reuse-shots").addEventListener("change", () => {
    setFieldError("old-image", "");
    setFieldError("new-image", "");
  });
  document.querySelectorAll(".back-steps").forEach((b) => b.addEventListener("click", backToSteps));
  document.querySelectorAll(".print-page").forEach((b) => b.addEventListener("click", () => window.print()));
  $("error-start-over").addEventListener("click", startOver);
  document.querySelectorAll(".start-over").forEach((b) => b.addEventListener("click", startOver));

  $("old-image").addEventListener("change", () => onFileChange("old"));
  $("new-image").addEventListener("change", () => onFileChange("new"));
  $("instruction").addEventListener("input", () => {
    updateCounter("instruction", "instruction-count");
    setFieldError("instruction", "");
  });
  $("upload-form").addEventListener("submit", onCompare);

  $("scrub-range").addEventListener("input", () => setScrub($("scrub-range").value));

  $("show-changed").addEventListener("change", () => {
    document.body.classList.toggle("hide-changed", !$("show-changed").checked);
  });

  $("revised-text").addEventListener("input", onRevisedInput);
  $("review-accept").addEventListener("click", () => submitReview("accept"));
  $("review-edit").addEventListener("click", () => submitReview("edit"));
  $("review-reject").addEventListener("click", () => submitReview("reject"));
  $("review-again").addEventListener("click", () => {
    if (state.result) { renderResults(); showScreen("results"); }
  });

  loadHealth();
  loadExamples();
}

async function loadHealth() {
  try {
    state.health = await api("/api/health");
  } catch (err) {
    state.health = null;
    $("vision-help").textContent = "Could not check the server settings.";
    $("use-vision").disabled = true;
    return;
  }
  const h = state.health;
  const mb = Number(h.max_upload_mb) > 0 ? Number(h.max_upload_mb) : 8;
  document.querySelectorAll(".max-mb").forEach((n) => { n.textContent = String(mb); });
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
  const list = $("examples-list");
  clear(list);
  const items = state.examples.slice().sort((a, b) => (b.is_demo ? 1 : 0) - (a.is_demo ? 1 : 0));
  items.forEach((ex) => {
    const btn = el("button", { className: "example-btn", attrs: { type: "button" } }, [
      el("span", { className: "example-title", text: ex.title || ex.id }),
      el("span", { className: "example-step", text: "Step: " + (ex.instruction || "") }),
    ]);
    btn.addEventListener("click", () => runExample(ex.id));
    list.appendChild(el("li", null, [btn]));
  });
  $("examples-empty").hidden = items.length > 0;
}

async function runDemo() {
  clearError();
  if (!state.examplesLoaded) await loadExamples();
  const demo = state.examples.find((e) => e.is_demo) || state.examples[0];
  if (!demo) {
    showError("The demo example is not available on this server.", false);
    return;
  }
  runExample(demo.id);
}

function runExample(id) {
  withBusy("Reading both screenshots…", async () => {
    const params = [];
    if (useVision()) params.push("use_vision=true");
    if (state.guide) params.push("guide_id=" + encodeURIComponent(state.guide.guide_id));
    const q = params.length ? "?" + params.join("&") : "";
    const result = await api("/api/examples/" + encodeURIComponent(id) + "/compare" + q, { method: "POST" });
    if (state.guide) await refreshGuide();
    loadResult(result);
  });
}

/* ---------- upload form ---------- */

function setFieldError(field, msg) {
  const input = $(field);
  $(field + "-error").textContent = msg;
  if (msg) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

function updateCounter(inputId, counterId) {
  const n = $(inputId).value.length;
  $(counterId).textContent = n + " / " + MAX_CHARS + " characters";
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
  setFieldError(which + "-image", err);
  if (file && !err) {
    const url = URL.createObjectURL(file);
    state.previewUrls[which] = url;
    img.src = url;
    preview.hidden = false;
  } else {
    img.removeAttribute("src");
    preview.hidden = true;
  }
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
  withBusy("Reading both screenshots…", async () => {
    const result = await api("/api/compare", { method: "POST", body: form });
    if (state.guide) await refreshGuide();
    loadResult(result);
  });
}

function resetUploadForm() {
  $("upload-form").reset();
  ["old", "new"].forEach((w) => {
    if (state.previewUrls[w]) URL.revokeObjectURL(state.previewUrls[w]);
    state.previewUrls[w] = null;
    $(w + "-preview-img").removeAttribute("src");
    $(w + "-preview").hidden = true;
    setFieldError(w + "-image", "");
  });
  setFieldError("instruction", "");
  updateCounter("instruction", "instruction-count");
}

/* ---------- results ---------- */

function loadResult(result, forceReview) {
  if (!result || !result.session_id) throw new ApiError(500, "The server sent an unexpected answer.", "");
  state.result = result;
  state.decisions = {};
  state.openCandidates = new Set();
  renderResults();
  const rs = result.revised_step || {};
  if (!forceReview && (rs.review_status === "accepted" || rs.review_status === "edited")) {
    renderGuide();
    showScreen("guide");
  } else {
    showScreen("results");
  }
}

function renderResults() {
  const r = state.result;
  if (!r) return;

  const banner = $("prepared-banner");
  if (r.prepared_example) {
    const t = String(r.prepared_example);
    banner.textContent = t.startsWith("Prepared example") ? t : "Prepared example: " + t;
    banner.hidden = false;
  } else {
    banner.hidden = true;
  }
  $("redesign-notice").hidden = !r.redesign_detected;

  const notices = $("notices");
  clear(notices);
  (r.notices || []).forEach((n) => notices.appendChild(el("li", { text: n })));
  notices.hidden = !(r.notices && r.notices.length);

  renderShots();

  const cr = r.changed_regions || {};
  $("regions-note").textContent = cr.note ? cr.note : "";
  $("regions-note").hidden = !cr.note;

  const eng = r.engine || {};
  const parts = [];
  if (eng.ocr) parts.push("Text reading: " + eng.ocr + ".");
  if (eng.reasoning) parts.push("Matching: " + (eng.reasoning === "deterministic" ? "fixed rules" : eng.reasoning) + ".");
  if (eng.vision_note) parts.push(eng.vision_note);
  $("engine-info").textContent = parts.join(" ");

  renderClauses();
  renderMappings();
  renderRevised();
  renderHistory();
  syncGuideButtons();
}

const HISTORY_WORDS = {
  compared: "Compared the screenshots",
  chose: "Picked a match by hand",
  accepted: "Accepted ORYN's wording",
  edited: "Saved an edited step",
  rejected: "Rejected the suggested step",
};

function renderHistory() {
  const list = $("history-list");
  clear(list);
  const items = (state.result && state.result.history) || [];
  items.forEach((h) => {
    const when = new Date(h.at);
    const time = isNaN(when.getTime()) ? "" : when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + ": ";
    const detail = String(h.detail || "").replace(/^m\d+:\s*/, "");
    const words = HISTORY_WORDS[h.event] || h.event;
    list.appendChild(el("li", { text: time + words + (detail ? " (" + detail + ")" : "") }));
  });
  $("history-box").hidden = items.length === 0;
}

function addBox(overlay, box, img, className, label, title) {
  const p = boxToPercent(box, img);
  if (!p) return;
  const b = el("div", { className: "box " + className });
  b.style.left = p.left + "%";
  b.style.top = p.top + "%";
  b.style.width = p.width + "%";
  b.style.height = p.height + "%";
  if (p.top < 5) b.classList.add("label-below");
  if (title) b.title = title;
  if (label) b.appendChild(el("span", { className: "box-label", text: label }));
  overlay.appendChild(b);
}

// Time scrub: wipes between the two real screenshots the server returned.
function setScrub(value) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  $("scrub-old").style.clipPath = "inset(0 " + (100 - v) + "% 0 0)";
  $("scrub-line").style.left = v + "%";
}

function setupScrub(oldInfo, newInfo) {
  const oldUrl = safePath(oldInfo.url);
  const newUrl = safePath(newInfo.url);
  if (!oldUrl || !newUrl) { $("scrub-wrap").hidden = true; return; }
  $("scrub-old").src = oldUrl;
  $("scrub-new").src = newUrl;
  if (newInfo.width) { $("scrub-new").width = newInfo.width; $("scrub-new").height = newInfo.height; }
  $("scrub-range").value = "50";
  setScrub(50);
  $("scrub-wrap").hidden = false;
}

function renderShots() {
  const r = state.result;
  const imgs = r.images || {};
  const oldInfo = imgs.old || {};
  const newInfo = imgs.new || {};
  $("old-img").src = safePath(oldInfo.url);
  $("new-img").src = safePath(newInfo.url);
  if (oldInfo.width) { $("old-img").width = oldInfo.width; $("old-img").height = oldInfo.height; }
  if (newInfo.width) { $("new-img").width = newInfo.width; $("new-img").height = newInfo.height; }
  setupScrub(oldInfo, newInfo);

  const oldOv = $("old-overlay");
  const newOv = $("new-overlay");
  clear(oldOv);
  clear(newOv);
  const oldLegend = $("old-legend");
  const newLegend = $("new-legend");
  clear(oldLegend);
  clear(newLegend);

  const cr = r.changed_regions || {};
  (cr.old || []).forEach((b) => addBox(oldOv, b, oldInfo, "box-changed", "", "Changed area"));
  (cr.new || []).forEach((b) => addBox(newOv, b, newInfo, "box-changed", "", "Changed area"));

  (r.mappings || []).forEach((m, i) => {
    const n = String(i + 1);
    const oldEl = findElement(r, "old", m.old_element_id);
    if (oldEl) {
      addBox(oldOv, oldEl.bounding_box, oldInfo, "box-old", n, oldEl.visible_text);
      oldLegend.appendChild(el("li", { text: n + ". “" + oldEl.visible_text + "” (named in the step)" }));
    } else {
      oldLegend.appendChild(el("li", { text: n + ". “" + (m.old_text || "") + "” (not located in the old screenshot)" }));
    }
    const newEl = findElement(r, "new", m.chosen_new_element_id);
    if (newEl) {
      addBox(newOv, newEl.bounding_box, newInfo, "box-new type-" + m.mapping_type, n, newEl.visible_text);
      newLegend.appendChild(el("li", {
        text: n + ". “" + newEl.visible_text + "” (" + mappingTypeText(m.mapping_type).toLowerCase() + ")",
      }));
    } else {
      const cands = (m.candidates || []).map((c) => findElement(r, "new", c.new_element_id)).filter(Boolean);
      if (m.mapping_type !== "missing") {
        cands.forEach((c) => addBox(newOv, c.bounding_box, newInfo, "box-candidate", n + "?", c.visible_text));
      }
      newLegend.appendChild(el("li", {
        text: n + ". " + (m.mapping_type === "missing"
          ? "No match found for “" + (m.old_text || "") + "”"
          : "Not chosen yet" + (cands.length ? " (possible matches marked " + n + "?)" : "")),
      }));
    }
  });
  oldLegend.hidden = !oldLegend.children.length;
  newLegend.hidden = !newLegend.children.length;
}

function renderClauses() {
  const r = state.result;
  const list = $("clauses");
  clear(list);
  const clauses = r.clauses || [];
  const idx = {};
  (r.mappings || []).forEach((m, i) => { idx[m.id] = i + 1; });
  clauses.forEach((c) => {
    const note = c.mapping_id && idx[c.mapping_id]
      ? " — see card " + idx[c.mapping_id]
      : " — no control from the old screenshot was linked to this part";
    list.appendChild(el("li", { text: "“" + c.text + "”" + note }));
  });
  $("clauses-wrap").hidden = clauses.length < 2 && clauses.every((c) => c.mapping_id);
}

function badge(text, className) {
  return el("span", { className: "badge " + className, text });
}

function textList(title, items, className) {
  if (!items || !items.length) return null;
  const wrap = el("div", { className: "evidence " + (className || "") });
  wrap.appendChild(el("h4", { text: title }));
  const ul = el("ul");
  items.forEach((t) => ul.appendChild(el("li", { text: t })));
  wrap.appendChild(ul);
  return wrap;
}

function renderMappings() {
  const r = state.result;
  const box = $("mapping-cards");
  clear(box);
  const mappings = r.mappings || [];
  $("mappings-empty").hidden = mappings.length > 0;
  mappings.forEach((m, i) => box.appendChild(mappingCard(m, i + 1)));
}

function mappingCard(m, num) {
  const r = state.result;
  const card = el("article", { className: "card", attrs: { "aria-labelledby": "card-title-" + m.id } });
  const head = el("h3", { attrs: { id: "card-title-" + m.id } });
  head.appendChild(el("span", { className: "num", text: String(num) }));
  head.appendChild(document.createTextNode(" " + (m.instruction_fragment || m.old_text || "")));
  card.appendChild(head);

  const badges = el("p", { className: "badges" }, [
    badge("Change: " + mappingTypeText(m.mapping_type), "type-" + m.mapping_type),
    badge("Confidence: " + confidenceText(m.confidence_label), CONFIDENCE_CLASS[m.confidence_label] || ""),
  ]);
  if (m.source === "claude-vision") badges.appendChild(badge("From Claude vision", "badge-plain"));
  card.appendChild(badges);
  if (MAPPING_TYPE_HELP[m.mapping_type]) {
    card.appendChild(el("p", { className: "help", text: MAPPING_TYPE_HELP[m.mapping_type] }));
  }

  const chosen = chosenText(m, r);
  const dl = el("dl", { className: "pair" });
  dl.appendChild(el("dt", { text: "Old control" }));
  dl.appendChild(el("dd", { text: m.old_text || "(none)" }));
  dl.appendChild(el("dt", { text: "Current match" }));
  dl.appendChild(el("dd", { text: chosen != null ? chosen : "None chosen" }));
  card.appendChild(dl);

  const obs = textList("Observed (read from the screenshots)", m.observed, "observed");
  const inf = textList("Inferred (ORYN's reading of that evidence)", m.inferred, "inferred");
  if (obs || inf) {
    const ev = el("div", { className: "evidence-grid" }, [obs, inf]);
    card.appendChild(ev);
  }

  if (m.unresolved_questions && m.unresolved_questions.length) {
    const q = el("div", { className: "questions", attrs: { role: "note" } });
    q.appendChild(el("h4", { text: m.mapping_type === "missing" ? "Not found" : "Open question" }));
    m.unresolved_questions.forEach((t) => q.appendChild(el("p", { text: t })));
    card.appendChild(q);
  }

  // Candidate chooser
  const cands = m.candidates || [];
  const open = m.mapping_type === "uncertain" || state.openCandidates.has(m.id);
  if (cands.length) {
    if (!open) {
      const t = el("button", { className: "btn btn-link", text: "Choose a different match", attrs: { type: "button", "aria-expanded": "false" } });
      t.addEventListener("click", () => {
        state.openCandidates.add(m.id);
        renderMappings();
        const again = document.querySelector("#card-" + cssId(m.id) + " .candidates");
        if (again) again.focus();
      });
      card.appendChild(t);
    } else {
      card.appendChild(candidateList(m));
    }
  }

  // Local decision
  const decision = state.decisions[m.id] || (m.human_decision !== "pending" ? m.human_decision : "");
  const dec = el("div", { className: "decision" });
  const acc = el("button", { className: "btn btn-small", text: "Accept this match", attrs: { type: "button", "aria-pressed": decision === "accepted" ? "true" : "false" } });
  const rej = el("button", { className: "btn btn-small", text: "Reject this match", attrs: { type: "button", "aria-pressed": decision === "rejected" ? "true" : "false" } });
  acc.addEventListener("click", () => { state.decisions[m.id] = "accepted"; renderMappings(); focusDecision(m.id, 0); });
  rej.addEventListener("click", () => { state.decisions[m.id] = "rejected"; renderMappings(); focusDecision(m.id, 1); });
  dec.appendChild(acc);
  dec.appendChild(rej);
  dec.appendChild(el("span", {
    className: "decision-text",
    text: decision === "accepted" ? "You accepted this match." : decision === "rejected" ? "You rejected this match." : "No decision yet.",
  }));
  card.appendChild(dec);

  card.id = "card-" + cssId(m.id);
  return card;
}

function cssId(id) {
  return String(id).replace(/[^A-Za-z0-9_-]/g, "_");
}

function focusDecision(mid, which) {
  const btns = document.querySelectorAll("#card-" + cssId(mid) + " .decision button");
  if (btns[which]) btns[which].focus();
}

function candidateList(m) {
  const wrap = el("div", { className: "candidates", attrs: { tabindex: "-1" } });
  wrap.appendChild(el("h4", { text: "Possible matches in the current screenshot" }));
  const ul = el("ul");
  (m.candidates || []).forEach((c) => {
    const li = el("li", { className: "candidate" });
    li.appendChild(el("p", { className: "cand-text", text: "“" + c.text + "”" }));
    if (c.reasons && c.reasons.length) {
      const rl = el("ul", { className: "reasons" });
      c.reasons.forEach((t) => rl.appendChild(el("li", { text: t })));
      li.appendChild(rl);
    }
    const isChosen = c.new_element_id === m.chosen_new_element_id;
    const b = el("button", {
      className: "btn btn-small",
      text: isChosen ? "Current choice" : "Use this one",
      attrs: { type: "button", "aria-label": isChosen ? "“" + c.text + "” is the current choice" : "Use “" + c.text + "”" },
    });
    if (isChosen) b.disabled = true;
    else b.addEventListener("click", () => chooseCandidate(m.id, c.new_element_id));
    li.appendChild(b);
    ul.appendChild(li);
  });
  wrap.appendChild(ul);
  const none = el("button", { className: "btn btn-small btn-secondary", text: "None of these match", attrs: { type: "button" } });
  none.addEventListener("click", () => chooseCandidate(m.id, null));
  wrap.appendChild(none);
  if (m.mapping_type !== "uncertain") {
    const close = el("button", { className: "btn btn-link", text: "Keep ORYN's choice", attrs: { type: "button" } });
    close.addEventListener("click", () => { state.openCandidates.delete(m.id); renderMappings(); });
    wrap.appendChild(close);
  }
  return wrap;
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
    renderResults();
    const card = document.getElementById("card-" + cssId(mappingId));
    if (card) {
      const h = card.querySelector("h3");
      if (h) { h.setAttribute("tabindex", "-1"); h.focus(); }
    }
    return "Choice saved. The revised step was updated.";
  });
}

/* ---------- revised step ---------- */

function renderRevised() {
  const rs = state.result.revised_step || {};
  $("revised-original").textContent = rs.original_text || "";
  const msg = $("revised-message");
  msg.textContent = rs.message || "";
  msg.hidden = !rs.message;
  const ta = $("revised-text");
  ta.value = rs.proposed_text || "";
  ta.placeholder = rs.proposed_text ? "" : "Type the step as it should read now.";
  updateCounter("revised-text", "revised-count");
  $("revised-hint").hidden = true;
  $("revised-error").textContent = "";
  ta.removeAttribute("aria-invalid");
  const accept = $("review-accept");
  accept.disabled = !rs.proposed_text;
  if (!rs.proposed_text) {
    accept.title = "There is no proposed step yet. Choose a match above or write the step yourself.";
  } else {
    accept.removeAttribute("title");
  }
  $("wording-source").textContent = rs.proposed_text
    ? "Wording by " + (rs.wording_source === "claude-vision" ? "Claude vision" : "ORYN's fixed rules") + "."
    : "";
}

function onRevisedInput() {
  updateCounter("revised-text", "revised-count");
  const rs = (state.result && state.result.revised_step) || {};
  const changed = Boolean(rs.proposed_text) && $("revised-text").value !== rs.proposed_text;
  $("revised-hint").hidden = !changed;
  $("revised-error").textContent = "";
  $("revised-text").removeAttribute("aria-invalid");
}

function submitReview(action) {
  const r = state.result;
  if (!r) return;
  const payload = { action, mapping_decisions: decisionsPayload(state.decisions, r) };
  if (action === "edit") {
    const text = $("revised-text").value.trim();
    if (!text) {
      $("revised-error").textContent = "Type the step as it should read before saving.";
      $("revised-text").setAttribute("aria-invalid", "true");
      $("revised-text").focus();
      return;
    }
    if (text.length > MAX_CHARS) {
      $("revised-error").textContent = "Keep the step under " + MAX_CHARS + " characters.";
      $("revised-text").focus();
      return;
    }
    payload.text = text;
  }
  withBusy("Saving your review…", async () => {
    const result = await postJson(sessionPath(r.session_id, "/review"), payload);
    state.result = result;
    renderGuide();
    showScreen("guide");
  });
}

/* ---------- guide ---------- */

function renderGuide() {
  const r = state.result;
  const rs = r.revised_step || {};
  const approved = rs.review_status === "accepted" || rs.review_status === "edited";
  $("guide-accepted").hidden = !approved;
  $("guide-rejected").hidden = approved;
  if (approved) {
    $("guide-text").textContent = rs.accepted_text || "";
    $("guide-original").textContent = rs.original_text || "";
    $("download-html").href = sessionPath(r.session_id, "/export.html");
    $("download-json").href = sessionPath(r.session_id, "/export.json");
  } else {
    $("download-html").href = "#";
    $("download-json").href = "#";
  }
  syncGuideButtons();
}

/* ---------- multi-step guides ---------- */

const STEP_STATUS_WORDS = {
  accepted: "Accepted",
  edited: "Edited by you",
  rejected: "Rejected, the original step is kept",
  pending: "Not reviewed yet",
};

function guidePath(id, suffix) {
  return "/api/guides/" + encodeURIComponent(id) + (suffix || "");
}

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
}

function updateUploadForGuide() {
  const g = state.guide;
  const steps = guideSteps();
  $("guide-bar").hidden = !g;
  $("start-guide-box").hidden = Boolean(g);
  if (g) $("guide-bar").textContent = "Adding step " + (steps.length + 1) + " to the guide \u201c" + g.title + "\u201d.";
  $("reuse-wrap").hidden = !(g && steps.length);
  if (!(g && steps.length)) $("reuse-shots").checked = false;
}

function setGuide(g) {
  state.guide = g;
  syncGuideButtons();
  updateUploadForGuide();
}

function renderSteps() {
  const g = state.guide;
  if (!g) return;
  $("steps-title").textContent = "Guide: " + g.title;
  const banner = $("steps-banner");
  banner.hidden = !g.prepared_example;
  banner.textContent = g.prepared_example ? String(g.prepared_example) : "";
  const steps = guideSteps();
  $("steps-summary").textContent = steps.length
    ? g.approved_count + " of " + steps.length + " steps reviewed and approved. Steps you have not approved keep their original wording in the download."
    : "";
  const list = $("steps-list");
  clear(list);
  steps.forEach((st, i) => {
    const shown = st.accepted_text || st.proposed_text || st.original_text;
    const review = el("button", { className: "btn btn-small btn-primary", text: "Review", attrs: { type: "button", "aria-label": "Review step " + st.number } });
    review.addEventListener("click", () => openStep(st.session_id));
    const up = el("button", { className: "btn btn-small btn-secondary", text: "Move up", attrs: { type: "button", "aria-label": "Move step " + st.number + " up" } });
    up.disabled = i === 0;
    up.addEventListener("click", () => moveStep(st.session_id, "up"));
    const down = el("button", { className: "btn btn-small btn-secondary", text: "Move down", attrs: { type: "button", "aria-label": "Move step " + st.number + " down" } });
    down.disabled = i === steps.length - 1;
    down.addEventListener("click", () => moveStep(st.session_id, "down"));
    const remove = el("button", { className: "btn btn-small btn-danger", text: "Remove", attrs: { type: "button", "aria-label": "Remove step " + st.number } });
    remove.addEventListener("click", () => removeStep(st.session_id, st.number));
    const status = STEP_STATUS_WORDS[st.review_status] || st.review_status;
    list.appendChild(el("li", { className: "card step-card" }, [
      el("p", { className: "step-head" }, [
        el("span", { className: "num", text: String(st.number) }),
        el("strong", { text: " " + status }),
      ]),
      el("p", { className: "step-text", text: shown }),
      st.original_text !== shown ? el("p", { className: "help", text: "Original: " + st.original_text }) : null,
      st.needs_input ? el("p", { className: "notice notice-warn", text: "ORYN could not find a control from this step. Review it and write the step yourself." }) : null,
      st.reuses_previous_screenshots ? el("p", { className: "help", text: "Uses the same screenshots as the step before it." }) : null,
      el("div", { className: "actions" }, [review, up, down, remove]),
    ]));
  });
  $("steps-empty").hidden = steps.length > 0;
  $("add-step").disabled = steps.length >= g.max_steps;
  const canExport = g.approved_count > 0;
  ["guide-html", "guide-json"].forEach((id) => {
    const a = $(id);
    a.href = canExport ? guidePath(g.guide_id, id === "guide-html" ? "/export.html" : "/export.json") : "#";
    if (canExport) a.removeAttribute("aria-disabled"); else a.setAttribute("aria-disabled", "true");
  });
  $("guide-export-note").textContent = canExport ? ""
    : "Approve at least one step (Accept or Save my edit) before you download the guide.";
  if (steps.length >= g.max_steps) {
    $("guide-export-note").textContent += " This guide has the most steps allowed (" + g.max_steps + ").";
  }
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
  let id = "demo_guide";
  try {
    const data = await api("/api/examples");
    const gs = Array.isArray(data && data.guides) ? data.guides : [];
    if (gs.length) id = gs[0].id;
  } catch (_err) { /* fall back to the default id */ }
  withBusy("Reading the screenshots for each step…", async () => {
    const g = await api("/api/examples/guides/" + encodeURIComponent(id), { method: "POST" });
    setGuide(g);
    showSteps();
  });
}

function openStep(sid) {
  withBusy("Opening the step…", async () => {
    const result = await api(sessionPath(sid));
    loadResult(result, true);
  });
}

function moveStep(sid, direction) {
  withBusy("Moving the step…", async () => {
    const g = await postJson(guidePath(state.guide.guide_id, "/move"), { session_id: sid, direction });
    setGuide(g);
    renderSteps();
    return "Step moved.";
  });
}

function removeStep(sid, number) {
  if (!window.confirm("Remove step " + number + " from the guide? This cannot be undone.")) return;
  withBusy("Removing the step…", async () => {
    const g = await api(guidePath(state.guide.guide_id, "/steps/" + encodeURIComponent(sid)), { method: "DELETE" });
    setGuide(g);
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
  resetUploadForm();
  setGuide(null);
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
  state.openCandidates = new Set();
  $("old-img").removeAttribute("src");
  $("new-img").removeAttribute("src");
  $("scrub-old").removeAttribute("src");
  $("scrub-new").removeAttribute("src");
  $("scrub-wrap").hidden = true;
  clear($("old-overlay"));
  clear($("new-overlay"));
  resetUploadForm();
  syncControls();
  showScreen("upload");
  setStatus("Ready for a new comparison.");
}
