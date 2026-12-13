/* Draws one comparison: the step, the findings with their evidence, and the side-by-side view.
 * Actions (choose a match, select a finding) are passed in by app.js. */

import { $, el, clear, cssId, state } from "./page.js";
import {
  MAX_CHARS, MAPPING_TYPE_HELP, CONFIDENCE_CLASS, boxToPercent, chosenText, confidenceText, contenders,
  findElement, headline, mappingTypeText, markNames, safePath, signalRows,
} from "./core.js";

let actions = { choose() {}, select() {} };

export function setActions(a) {
  actions = a;
}

export function renderResults() {
  const r = state.result;
  if (!r) return;

  $("results-title").textContent = headline(r);
  const banner = $("prepared-banner");
  banner.textContent = r.prepared_example ? String(r.prepared_example) : "";
  banner.hidden = !r.prepared_example;
  // the server usually explains a redesign itself, with numbers; do not say it twice
  const said = (r.notices || []).some((n) => /layout changed/i.test(n));
  $("redesign-notice").hidden = !r.redesign_detected || said;

  const notices = $("notices");
  clear(notices);
  (r.notices || []).forEach((n) => notices.append(el("li", { text: n })));
  notices.hidden = !(r.notices && r.notices.length);

  renderShots();
  renderWork();
  renderFindings();
  renderRevised();
  renderHistory();
}

/* ---------- how the comparison was made ---------- */

function renderWork() {
  const r = state.result;
  const list = $("clauses");
  clear(list);
  const clauses = r.clauses || [];
  const idx = {};
  (r.mappings || []).forEach((m, i) => { idx[m.id] = i + 1; });
  clauses.forEach((c) => {
    const note = c.mapping_id && idx[c.mapping_id]
      ? "Finding " + idx[c.mapping_id]
      : "No control from the old screenshot was linked to this part";
    list.append(el("li", null, [el("span", { text: "“" + c.text + "”" }), el("span", { className: "help", text: note })]));
  });
  $("clauses-wrap").hidden = !clauses.length;

  const facts = $("facts");
  clear(facts);
  const fact = (k, v) => facts.append(el("div", null, [el("dt", { text: k }), el("dd", { text: v })]));
  const n = (v) => ((r.elements && r.elements[v]) || []).length;
  fact("Labels read, old screen", n("old"));
  fact("Labels read, current screen", n("new"));
  if (state.seconds) fact("Time for this comparison", state.seconds.toFixed(1) + " s");

  const cr = r.changed_regions || {};
  $("regions-note").textContent = cr.note || "";
  $("regions-note").hidden = !cr.note;
  const eng = r.engine || {};
  const parts = [];
  if (eng.ocr) parts.push("Text reading: " + eng.ocr + ".");
  if (eng.reasoning) parts.push("Matching: " + (eng.reasoning === "deterministic" ? "fixed rules" : eng.reasoning) + ".");
  if (eng.vision_note) parts.push(eng.vision_note);
  $("engine-info").textContent = parts.join(" ");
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
    const time = isNaN(when.getTime()) ? "" : when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const detail = String(h.detail || "").replace(/^m\d+:\s*/, "");
    const words = HISTORY_WORDS[h.event] || h.event;
    list.append(el("li", null, [
      el("time", { text: time }), el("span", { text: words + (detail ? " (" + detail + ")" : "") }),
    ]));
  });
  $("history-box").hidden = items.length === 0;
}

/* ---------- side by side ---------- */

function addBox(overlay, box, img, className, label, title) {
  const p = boxToPercent(box, img);
  if (!p) return;
  const b = el("div", { className: "box " + className });
  b.style.left = p.left + "%";
  b.style.top = p.top + "%";
  b.style.width = p.width + "%";
  b.style.height = p.height + "%";
  if (p.left < 4) b.classList.add("label-inside");
  if (title) b.title = title;
  if (label) b.append(el("span", { className: "box-label", text: label }));
  overlay.append(b);
}

export function setScrub(value) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  // left end is "then", right end is "now"
  $("scrub-old").style.clipPath = "inset(0 0 0 " + v + "%)";
  $("scrub-line").style.left = v + "%";
}

function setImage(img, info) {
  img.src = safePath(info.url);
  if (info.width) { img.width = info.width; img.height = info.height; }
}

function renderShots() {
  const r = state.result;
  const imgs = r.images || {};
  const oldInfo = imgs.old || {}, newInfo = imgs.new || {};
  const oldUrl = safePath(oldInfo.url), newUrl = safePath(newInfo.url);
  setImage($("old-img"), oldInfo);
  setImage($("new-img"), newInfo);
  $("old-shot").dataset.lensSrc = newUrl;
  $("new-shot").dataset.lensSrc = oldUrl;
  $("scrub-wrap").hidden = !(oldUrl && newUrl);
  if (oldUrl && newUrl && $("scrub-old").getAttribute("src") !== oldUrl) {
    setImage($("scrub-new"), newInfo);
    $("scrub-old").src = oldUrl;
    $("scrub-range").value = "50";
    setScrub(50);
  }

  const oldOv = $("old-overlay"), newOv = $("new-overlay");
  const oldLegend = $("old-legend"), newLegend = $("new-legend");
  [oldOv, newOv, oldLegend, newLegend].forEach(clear);

  const cr = r.changed_regions || {};
  (cr.old || []).forEach((b) => addBox(oldOv, b, oldInfo, "box-changed", "", "Changed area"));
  (cr.new || []).forEach((b) => addBox(newOv, b, newInfo, "box-changed", "", "Changed area"));

  const line = (legend, n, text) => legend.append(el("li", null, [el("b", { text: n }), el("span", { text })]));
  (r.mappings || []).forEach((m, i) => {
    const n = String(i + 1);
    const oldEl = findElement(r, "old", m.old_element_id);
    if (oldEl) {
      addBox(oldOv, oldEl.bounding_box, oldInfo, "box-old", n, oldEl.visible_text);
      line(oldLegend, n, "“" + oldEl.visible_text + "”, named in the step");
    } else {
      line(oldLegend, n, "“" + (m.old_text || "") + "”, not located in the old screenshot");
    }
    const newEl = findElement(r, "new", m.chosen_new_element_id);
    if (newEl) {
      addBox(newOv, newEl.bounding_box, newInfo, "box-new", n, newEl.visible_text);
      line(newLegend, n, "“" + newEl.visible_text + "”, " + mappingTypeText(m.mapping_type).toLowerCase());
      return;
    }
    const cands = contenders(m).map((c) => findElement(r, "new", c.new_element_id)).filter(Boolean);
    if (m.mapping_type === "missing") {
      line(newLegend, n, "No match found for “" + (m.old_text || "") + "”");
    } else {
      cands.forEach((c) => addBox(newOv, c.bounding_box, newInfo, "box-candidate", n + "?", c.visible_text));
      line(newLegend, n, "Not chosen yet" + (cands.length ? ", possible matches marked " + n + "?" : ""));
    }
  });
}

/* ---------- findings ---------- */

function confidenceMark(label) {
  return el("span", { className: "conf " + (CONFIDENCE_CLASS[label] || "conf-none") }, [
    el("span", { className: "conf-rings", attrs: { "aria-hidden": "true" } }),
    el("span", { text: confidenceText(label) }),
  ]);
}

function evidence(title, items, className) {
  if (!items || !items.length) return null;
  return el("div", { className: "evidence " + className }, [
    el("h4", { text: title }),
    el("ul", null, items.map((t) => el("li", { text: t }))),
  ]);
}

export function renderFindings() {
  const r = state.result;
  const box = $("mapping-cards");
  clear(box);
  const mappings = r.mappings || [];
  $("mappings-empty").hidden = mappings.length > 0;
  mappings.forEach((m, i) => box.append(finding(m, i + 1)));
}

function finding(m, num) {
  const r = state.result;
  const key = cssId(m.id);
  const chosen = chosenText(m, r);
  const open = state.open.has(m.id);
  const on = state.selected === m.id;
  const item = el("article", {
    className: "finding type-" + m.mapping_type + (on ? " is-selected" : "") + (open ? " is-open" : ""),
    attrs: { id: "card-" + key, "aria-labelledby": "card-title-" + key },
  });

  const route = el("span", { className: "route" }, [el("span", { className: "route-then", text: m.old_text || "(none)" })]);
  if (chosen != null) {
    route.append(el("span", { className: "route-arrow", attrs: { "aria-hidden": "true" } }),
      el("span", { className: "visually-hidden", text: " to " }), el("span", { className: "route-now", text: chosen }));
  }
  const toggle = el("button", {
    className: "finding-head",
    attrs: { type: "button", "aria-expanded": open ? "true" : "false", "aria-controls": "card-body-" + key },
    on: { click: () => actions.select(m.id, { toggle: true }) },
  }, [
    el("span", { className: "num", text: String(num) }), route,
    el("span", { className: "finding-tags" }, [
      el("span", { className: "kind", text: mappingTypeText(m.mapping_type) }), confidenceMark(m.confidence_label),
    ]),
  ]);
  item.append(el("h3", { attrs: { id: "card-title-" + key } }, [toggle]));

  // always visible: the one-line reason, and any question the reviewer has to answer
  // (the "not found" message is already shown with the step, so it is not repeated here)
  const told = (r.revised_step && r.revised_step.message) || "";
  const questions = (m.unresolved_questions || []).filter((t) => t !== told);
  if (questions.length) {
    item.append(el("div", { className: "question", attrs: { role: "note" } }, questions.map((t) => el("p", { text: t }))));
  } else {
    item.append(el("p", { className: "reason", text: (m.inferred && m.inferred[0]) || MAPPING_TYPE_HELP[m.mapping_type] || "" }));
  }

  const body = el("div", { className: "finding-body", attrs: { id: "card-body-" + key } });
  body.hidden = !open;
  const obs = evidence("Observed on the screenshots", m.observed, "observed");
  const inf = evidence("Inferred from that", m.inferred, "inferred");
  if (obs) body.append(obs);
  if (inf) body.append(inf);
  if (m.source === "claude-vision") body.append(el("p", { className: "help", text: "This match comes from Claude vision." }));

  const cands = m.candidates || [];
  const choosing = m.mapping_type === "uncertain" || state.openCandidates.has(m.id);
  if (cands.length) {
    if (choosing) {
      (m.mapping_type === "uncertain" ? item : body).append(candidateList(m));
    } else {
      body.append(el("button", {
        className: "text-link", text: "See the scores or choose a different match", attrs: { type: "button", "aria-expanded": "false" },
        on: {
          click: () => {
            state.openCandidates.add(m.id);
            renderFindings();
            const again = document.querySelector("#card-" + key + " .candidates");
            if (again) again.focus();
          },
        },
      }));
    }
  }

  const decision = state.decisions[m.id] || (m.human_decision !== "pending" ? m.human_decision : "");
  const decide = (value, which) => () => {
    state.decisions[m.id] = value;
    renderFindings();
    const btns = document.querySelectorAll("#card-" + key + " .decision button");
    if (btns[which]) btns[which].focus();
  };
  const what = m.chosen_new_element_id == null ? "finding" : "match";   // nothing was matched yet
  body.append(el("div", { className: "decision" }, [
    el("button", { className: "btn btn-small", text: "Accept this " + what, attrs: { type: "button", "aria-pressed": String(decision === "accepted") }, on: { click: decide("accepted", 0) } }),
    el("button", { className: "btn btn-small", text: "Reject this " + what, attrs: { type: "button", "aria-pressed": String(decision === "rejected") }, on: { click: decide("rejected", 1) } }),
    el("span", { className: "help", text: decision === "accepted" ? "You accepted this " + what + "." : decision === "rejected" ? "You rejected this " + what + "." : "No decision yet." }),
  ]));
  item.append(body);
  return item;
}

/** A rule score as a bar and a word. Never a number: these are not probabilities. */
function signalRow(value, name) {
  const v = Math.max(0, Math.min(1, Number(value) || 0));
  const word = v < 0.05 ? "none" : v < 0.5 ? "weak" : v < 0.85 ? "partly" : "strong";
  const fill = el("span", { className: "signal-fill" });
  fill.style.width = (v * 100).toFixed(0) + "%";
  return el("li", null, [
    el("span", { className: "signal-name", text: name }),
    el("span", { className: "signal-track", attrs: { "aria-hidden": "true" } }, [fill]),
    el("span", { className: "signal-word", text: word }),
  ]);
}

function candidateList(m) {
  const wrap = el("div", { className: "candidates", attrs: { tabindex: "-1" } });
  wrap.append(el("h4", { text: "Possible matches on the current screen" }));
  (m.candidates || []).forEach((c) => {
    const isChosen = c.new_element_id === m.chosen_new_element_id;
    const use = el("button", {
      className: "btn btn-small" + (isChosen ? "" : " btn-primary"),
      text: isChosen ? "Current choice" : "Use this one",
      attrs: { type: "button", "aria-label": isChosen ? "“" + c.text + "” is the current choice" : "Use “" + c.text + "”" },
    });
    if (isChosen) use.disabled = true;
    else use.addEventListener("click", () => actions.choose(m.id, c.new_element_id));
    const box = el("div", { className: "candidate" }, [
      el("div", { className: "candidate-head" }, [el("p", { className: "candidate-name", text: c.text }), use]),
    ]);
    if (c.signals) {
      box.append(el("ul", { className: "signals", attrs: { "aria-label": "How “" + c.text + "” compares with “" + (m.old_text || "") + "”" } },
        signalRows(c.signals).map(([k, name]) => signalRow(c.signals[k], name))));
    }
    if (c.reasons && c.reasons.length) {
      box.append(el("ul", { className: "reasons" }, c.reasons.map((t) => el("li", { text: t }))));
    }
    wrap.append(box);
  });
  const end = el("div", { className: "candidates-end" }, [
    el("button", { className: "btn btn-small", text: "None of these match", attrs: { type: "button" }, on: { click: () => actions.choose(m.id, null) } }),
  ]);
  if (m.mapping_type !== "uncertain") {
    end.append(el("button", {
      className: "text-link", text: "Keep the current choice", attrs: { type: "button" },
      on: { click: () => { state.openCandidates.delete(m.id); renderFindings(); } },
    }));
  }
  wrap.append(end);
  return wrap;
}

/* ---------- the step ---------- */

function marked(target, sentence, names, className) {
  clear(target);
  markNames(sentence, names).forEach((p) => {
    target.append(p.name ? el("mark", { className, text: p.text }) : document.createTextNode(p.text));
  });
}

const namesNow = () => ((state.result && state.result.mappings) || []).map((m) => chosenText(m, state.result)).filter(Boolean);

/** Underlines the control names behind the text box and lets the box grow with its text. */
export function syncRevised() {
  const ta = $("revised-text");
  marked($("revised-marks"), ta.value, namesNow(), "mark-now");
  ta.style.height = "auto";
  ta.style.height = Math.max(ta.scrollHeight, 64) + "px";
}

export function updateCounter(inputId, counterId) {
  $(counterId).textContent = $(inputId).value.length + " / " + MAX_CHARS + " characters";
}

function renderRevised() {
  const r = state.result;
  const rs = r.revised_step || {};
  marked($("revised-original"), rs.original_text || "", (r.mappings || []).map((m) => m.old_text), "mark-then");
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
  if (rs.proposed_text) accept.removeAttribute("title");
  else accept.title = "There is no proposed step yet. Choose a match below or write the step yourself.";
  $("wording-source").textContent = rs.proposed_text
    ? "Wording by " + (rs.wording_source === "claude-vision" ? "Claude vision" : "ORYN's fixed rules") + "."
    : "";
}

export function onRevisedInput() {
  updateCounter("revised-text", "revised-count");
  const rs = (state.result && state.result.revised_step) || {};
  $("revised-hint").hidden = !(rs.proposed_text && $("revised-text").value !== rs.proposed_text);
  $("revised-error").textContent = "";
  $("revised-text").removeAttribute("aria-invalid");
  syncRevised();
}

/* ---------- the approved step ---------- */

export function renderFinal(exportPath) {
  const rs = (state.result && state.result.revised_step) || {};
  const approved = rs.review_status === "accepted" || rs.review_status === "edited";
  $("guide-accepted").hidden = !approved;
  $("guide-rejected").hidden = approved;
  $("guide-title").textContent = approved ? "Updated step" : "Step rejected";
  const text = $("guide-text");
  if (approved) {
    text.textContent = rs.accepted_text || "";
    text.dataset.text = rs.accepted_text || "";
    $("guide-original").textContent = rs.original_text || "";
  }
  $("download-html").href = approved ? exportPath("/export.html") : "#";
  $("download-json").href = approved ? exportPath("/export.json") : "#";
}
