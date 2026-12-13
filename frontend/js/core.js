/* Pure helpers: no page, no network. Tested with `make test-ui` (node --test). */

export const MAX_CHARS = 600;

export const MAPPING_TYPE_TEXT = {
  unchanged: "Unchanged",
  moved: "Moved",
  renamed: "Renamed",
  replaced: "Replaced",
  missing: "Missing",
  uncertain: "Uncertain",
};

export const MAPPING_TYPE_HELP = {
  unchanged: "Same label in about the same place.",
  moved: "Same label, different place.",
  renamed: "Different label that seems to do the same job.",
  replaced: "A different control now leads to the same place.",
  missing: "Not found in the current screenshot.",
  uncertain: "More than one control could fit. You need to choose.",
};

/** How far apart the two rings of the confidence mark sit. A label, never a number on screen. */
export const CONFIDENCE_CLASS = {
  High: "conf-high",
  Medium: "conf-medium",
  Low: "conf-low",
  "No match": "conf-none",
};

/** The rule scores the server returns for each possible match, in plain words. */
export const SIGNALS = [
  ["structural", "Opens the same menu"],
  ["text", "Same wording"],
  ["synonym", "Similar meaning"],
  ["position", "Same place"],
  ["context", "Same neighbours"],
  ["element_type", "Same kind of control"],
];

export function mappingTypeText(t) {
  return MAPPING_TYPE_TEXT[t] || String(t || "Unknown");
}

export function confidenceText(c) {
  return CONFIDENCE_CLASS[c] ? c : String(c || "Unknown");
}

function clampPct(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.min(100, Math.max(0, v));
}

/** Converts a pixel box to percentages of the image size, clamped to the image. */
export function boxToPercent(box, img) {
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

export function findElement(result, version, id) {
  if (!result || !result.elements || id == null) return null;
  return (result.elements[version] || []).find((e) => e.id === id) || null;
}

/** Text of the chosen current control: from candidates first, then from elements.new. */
export function chosenText(mapping, result) {
  if (!mapping || mapping.chosen_new_element_id == null) return null;
  const id = mapping.chosen_new_element_id;
  const cand = (mapping.candidates || []).find((c) => c.new_element_id === id);
  if (cand) return cand.text;
  const el = findElement(result, "new", id);
  return el ? el.visible_text : null;
}

/** Only same-origin absolute paths are used as image sources. */
export function safePath(url) {
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//") ? url : "";
}

export function sessionPath(id, suffix) {
  return "/api/sessions/" + encodeURIComponent(id) + (suffix || "");
}

export function guidePath(id, suffix) {
  return "/api/guides/" + encodeURIComponent(id) + (suffix || "");
}

/** Mapping decisions to send with the review call (only ones the reviewer set here). */
export function decisionsPayload(decisions, result) {
  const ids = new Set(((result && result.mappings) || []).map((m) => m.id));
  return Object.keys(decisions)
    .filter((id) => ids.has(id) && (decisions[id] === "accepted" || decisions[id] === "rejected"))
    .map((id) => ({ mapping_id: id, decision: decisions[id] }));
}

export function validateFile(file, maxMb) {
  if (!file) return "Choose a screenshot.";
  const name = (file.name || "").toLowerCase();
  const typeOk = file.type === "image/png" || file.type === "image/jpeg";
  const extOk = /\.(png|jpe?g)$/.test(name);
  if (!(typeOk || (!file.type && extOk))) return "Use a PNG or JPEG image.";
  if (file.size > maxMb * 1024 * 1024) return "This file is larger than " + maxMb + " MB.";
  if (file.size === 0) return "This file is empty.";
  return "";
}

/** The controls ORYN is really asking about. The server may also list weaker candidates, but its
 * question names the ones that fit equally well. */
export function contenders(mapping) {
  const all = (mapping && mapping.candidates) || [];
  const asked = ((mapping && mapping.unresolved_questions) || []).join(" ");
  const named = all.filter((c) => asked.includes('"' + c.text + '"'));
  return named.length > 1 ? named : all;
}

/** Which rule scores to show: the menu score only where it applies, the rest unless all are empty. */
export function signalRows(signals) {
  const s = signals || {};
  const rest = SIGNALS.filter(([k]) => k !== "structural");
  const menu = s.structural > 0 ? [SIGNALS[0]] : [];
  return menu.length && rest.every(([k]) => !(s[k] > 0)) ? menu : menu.concat(rest);
}

const q = (t) => "“" + t + "”";

/** One sentence per control, built only from the server's answer. Used as the result heading.
 * Anything below High that no person has confirmed is worded as "probably". */
export function headline(result) {
  const ms = (result && result.mappings) || [];
  if (!ms.length) return "No part of this step could be matched";
  if (ms.length > 3) return ms.length + " controls checked";
  return ms.map((m) => {
    const old = q(m.old_text || "This control");
    const now = chosenText(m, result);
    if (m.mapping_type === "missing") return old + " was not found.";
    if (now == null) {
      const n = contenders(m).length;
      return old + (n > 1 ? " could be " + (n === 2 ? "either of two" : "one of " + n) + " controls." : " needs your choice.");
    }
    const sure = m.confidence_label === "High" || m.human_decision === "accepted";
    const maybe = sure ? "" : "probably ";
    if (m.mapping_type === "unchanged") return old + " has " + maybe + "not changed.";
    if (m.mapping_type === "moved") return old + (sure ? " moved." : " probably moved.");
    if (m.mapping_type === "replaced") return old + " was " + maybe + "replaced by " + q(now) + ".";
    return old + " is " + maybe + "now " + q(now) + ".";
  }).join(" ");
}

/** Splits a sentence around the names it contains, longest first, so they can be marked. */
export function markNames(sentence, names) {
  const text = String(sentence || "");
  const list = [...new Set((names || []).filter((n) => n && n.trim()))].sort((a, b) => b.length - a.length);
  if (!text || !list.length) return text ? [{ text, name: null }] : [];
  const esc = list.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp("(^|[^\\p{L}\\p{N}])(" + esc.join("|") + ")(?![\\p{L}\\p{N}])", "giu");
  const out = [];
  let from = 0, m;
  while ((m = re.exec(text))) {
    const at = m.index + m[1].length;
    if (at > from) out.push({ text: text.slice(from, at), name: null });
    const name = list.find((n) => n.toLowerCase() === m[2].toLowerCase()) || m[2];
    out.push({ text: text.slice(at, at + m[2].length), name });
    from = at + m[2].length;
    re.lastIndex = from;
  }
  if (from < text.length) out.push({ text: text.slice(from), name: null });
  return out;
}

/** "Moved: Export left the toolbar" becomes { kind: "Moved", what: "Export left the toolbar" }. */
export function splitTitle(title) {
  const t = String(title || "");
  const i = t.indexOf(": ");
  return i > 0 && i < 24 ? { kind: t.slice(0, i), what: t.slice(i + 2) } : { kind: "", what: t };
}
