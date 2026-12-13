/* Shared page state, DOM helpers and the server calls.
 * Security: never uses innerHTML. All text goes through textContent. */

export const state = {
  health: null,
  examples: [],
  examplesLoaded: false,
  result: null,
  seconds: 0,             // how long the last comparison took, measured here
  decisions: {},          // mapping_id -> "accepted" | "rejected"
  open: new Set(),        // findings whose evidence is open
  openCandidates: new Set(),
  selected: null,         // mapping_id shown on the stage
  previewUrls: { old: null, new: null },
  busy: false,
  guide: null,            // the multi-step guide being worked on, if any
  screen: "landing",
  view: "depth",          // depth | overlay | side
  motion: true,
};

export function $(id) {
  return document.getElementById(id);
}

export function el(tag, opts, children) {
  const node = document.createElement(tag);
  if (opts) {
    if (opts.className) node.className = opts.className;
    if (opts.text != null) node.textContent = String(opts.text);
    if (opts.attrs) {
      for (const [k, v] of Object.entries(opts.attrs)) node.setAttribute(k, String(v));
    }
    if (opts.on) {
      for (const [k, f] of Object.entries(opts.on)) node.addEventListener(k, f);
    }
  }
  (children || []).forEach((c) => c && node.append(c));
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

/** A value that is safe to use inside an element id. */
export function cssId(id) {
  return String(id).replace(/[^A-Za-z0-9_-]/g, "_");
}

export class ApiError extends Error {
  constructor(status, message, path) {
    super(message);
    this.status = status;
    this.path = path;
  }
}

export async function api(path, options) {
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

export function postJson(path, data) {
  return api(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}
