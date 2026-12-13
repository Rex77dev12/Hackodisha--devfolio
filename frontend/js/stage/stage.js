/* The stage: both screenshots as ink on film in a small 3D studio.
 *
 * Everything drawn here comes from the analysis result: the sheets are the two screenshots, the
 * thin boxes are the text the server read, the hatched areas are its pixel comparison, the chips
 * are the real pixels of each control and the threads are its mappings. If there is no result
 * there are no chips and no threads.
 *
 * The scene renders only when something moves. It can be turned off: every fact shown here is
 * also in the page as text, and the side-by-side view needs no WebGL.
 */

import {
  getGL, program, mesh, sharpTextures, texture, orbitCamera, project, ray, Spring, lerp, lerp3, clamp, smooth,
} from "./gl.js";
import * as SH from "./shaders.js";
import { contenders } from "../core.js";

const DEG = Math.PI / 180;
const FOV = 24 * DEG;
const MARGIN = 0.085;         // clear border of each sheet, for the printer's marks
const THICK = 0.028;
const CHIP_DEPTH = 0.028;
const CHIP_PAD = 0.016;
const MAX_CHIPS = 8;
const GROW = 1.4;             // lifted chips are drawn a little larger than life
const LEAN = 0.14;            // how far the view leans towards a selected control
const DOCK = 0.05;            // how far a chip floats in front of the current screen

function cssColor(name, fallback) {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  const m = /^#([0-9a-f]{6})$/i.exec(raw) || /^#([0-9a-f]{6})$/i.exec(fallback);
  const n = parseInt(m[1], 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const bezier = (p, t) => {
  const k = 1 - t;
  return [0, 1, 2].map((i) => k * k * k * p[0][i] + 3 * k * k * t * p[1][i]
    + 3 * k * t * t * p[2][i] + t * t * t * p[3][i]);
};

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image"));
    img.src = url;
  });
}

/** Mostly dark screenshots are printed as a negative. */
function isDark(img) {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 20;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(img, 0, 0, 32, 20);
  const d = x.getImageData(0, 0, 32, 20).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
  return sum / (d.length / 4) < 105;
}

function sheetSize(w, h) {
  const a = w / h;
  let sw = 2 * Math.sqrt(a / 1.6);
  let sh = sw / a;
  const k = Math.min(1, 1.75 / sh, 2.5 / sw);
  sw *= k;
  sh *= k;
  return [sw, sh];
}

/**
 * @param {{onSelect?:Function, onPhase?:Function, onLost?:Function, motion?:boolean}} opts
 * @returns the stage, or null when WebGL2 is not available
 */
export function createStage(opts) {
  const canvas = document.createElement("canvas");
  canvas.className = "stage-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const gl = getGL(canvas);
  if (!gl) return null;

  const labels = document.createElement("div");
  labels.className = "stage-labels";
  labels.setAttribute("aria-hidden", "true");

  let motion = opts.motion !== false;
  let host = null;
  let insets = [0.06, 0.06, 0.06, 0.06];   // left, right, top, bottom, as a share of the host
  let width = 1, height = 1, dprCap = 2;
  let visible = true, lost = false, disposed = false;
  let raf = 0, last = 0;
  let cam = null;
  let pose = "hero";
  let view = "depth";
  let pair = null;
  let pairKey = "";
  let sources = null;
  let items = [];                          // one per mapping
  const rects = { old: 0, new: 0 };
  let selected = null, hover = null;
  let timeline = [];
  let clock = 0;
  let scanning = false, scanT = 0;
  let pulse = 0;
  let drift = 0, driftUntil = 0;
  let pointer = { x: 0, y: 0, down: false, moved: false, px: 0, py: 0 };
  let lens = null;
  let slow = 0;
  const stats = { frames: 0, ms: 0 };
  let floorY = -0.9;
  let changedOn = 1;                       // the reviewer's "Changed areas" choice
  let following = false;                   // the time slider follows the reveal

  /* ---------- springs ---------- */

  const S = {};
  const start = {
    ox: 0, oy: 0, oz: -0.8, nx: 0, ny: 0, nz: 0.4,
    frostO: 0.5, frostN: 0.15, ink: 1, opO: 1, opN: 1,
    yaw: -30 * DEG, pitch: 9 * DEG, dist: 9, sx: 0, sy: 0,
    uYaw: 0, uPitch: 0, reveal: 0, found: 1, changed: 1, targets: 0, marks: 1,
    lift: 0, draw: 0, travel: 0, menu: 0,
  };
  Object.keys(start).forEach((k) => { S[k] = new Spring(start[k], 0.5); });

  function go(values, time) {
    Object.keys(values).forEach((k) => {
      S[k].set(values[k], time);
      if (!motion) S[k].snap();
    });
    wake();
  }

  /* ---------- GPU resources ---------- */

  let G = null;
  let inks = null;

  function rectBuffer(quad) {
    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad.buf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    [1, 2].forEach((loc, i) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, i * 16);
      gl.vertexAttribDivisor(loc, 1);
    });
    gl.bindVertexArray(null);
    return { vao, buf };
  }

  function build() {
    sharpTextures(gl);
    const quad = mesh(gl, [-1, -1, 1, -1, -1, 1, 1, 1], [[0, 2]]);
    const box = [];
    const face = (n, a, b, c, d) => [a, b, c, a, c, d].forEach((p) => box.push(...p, ...n));
    face([0, 0, 1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]);
    face([0, 1, 0], [-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]);
    face([0, -1, 0], [-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]);
    face([1, 0, 0], [1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]);
    face([-1, 0, 0], [-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]);
    const tube = [];
    const N = 72, M = 7;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < M; j++) {
        const a = i / N, b = (i + 1) / N, c = j / M, d = (j + 1) / M;
        tube.push(a, c, b, c, b, d, a, c, b, d, a, d);
      }
    }
    G = {
      quad,
      box: mesh(gl, box, [[0, 3], [1, 3]]),
      tube: mesh(gl, tube, [[0, 2]]),
      rOld: rectBuffer(quad),
      rNew: rectBuffer(quad),
      floor: program(gl, SH.FLOOR_VS, SH.FLOOR_FS),
      film: program(gl, SH.FILM_VS, SH.FILM_FS),
      edge: program(gl, SH.EDGE_VS, SH.EDGE_FS),
      rect: program(gl, SH.RECT_VS, SH.RECT_FS),
      thread: program(gl, SH.THREAD_VS, SH.THREAD_FS),
      chip: program(gl, SH.CHIP_VS, SH.CHIP_FS),
      texO: null,
      texN: null,
    };
    inks = {
      old: cssColor("--then", "#E8432C"),
      new: cssColor("--now", "#2447F0"),
      dark: cssColor("--ink", "#211329"),
      paper: cssColor("--paper", "#E9ECEF"),
    };
    warm();
  }

  /** The driver finishes a shader the first time it draws. Do that now, in one corner pixel, so the
   *  comparison does not stutter when the threads and chips first appear. */
  function warm() {
    gl.bindBuffer(gl.ARRAY_BUFFER, G.rOld.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(8), gl.DYNAMIC_DRAW);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, 1, 1);
    gl.enable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    const once = (prog, vao, fn) => {
      gl.useProgram(prog.p);
      gl.bindVertexArray(vao);
      fn();
    };
    const strip = () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    once(G.floor, G.quad.vao, strip);
    once(G.film, G.quad.vao, strip);
    once(G.edge, G.box.vao, () => gl.drawArrays(gl.TRIANGLES, 0, 3));
    once(G.rect, G.rOld.vao, () => gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1));
    once(G.thread, G.tube.vao, () => gl.drawArrays(gl.TRIANGLES, 0, 3));
    once(G.chip, G.box.vao, () => gl.drawArrays(gl.TRIANGLES, 0, 3));
    gl.bindVertexArray(null);
    gl.disable(gl.SCISSOR_TEST);
  }

  function uploadPair() {
    if (!sources || !G) return;
    if (G.texO) gl.deleteTexture(G.texO);
    if (G.texN) gl.deleteTexture(G.texN);
    G.texO = texture(gl, sources.old);
    G.texN = texture(gl, sources.new);
  }

  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    lost = true;
    cancelAnimationFrame(raf);
    raf = 0;
    if (!disposed && opts.onLost) opts.onLost();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    lost = false;
    build();
    uploadPair();
    uploadRects();
    if (opts.onRestored) opts.onRestored();
    wake();
  });

  build();

  /* ---------- geometry from data ---------- */

  function toLocal(box, info, pad) {
    const [sw, sh] = info.size;
    return {
      x: ((box.x + box.w / 2) / info.w) * sw - sw / 2,
      y: sh / 2 - ((box.y + box.h / 2) / info.h) * sh,
      hw: (box.w / 2 / info.w) * sw + (pad || 0),
      hh: (box.h / 2 / info.h) * sh + (pad || 0),
    };
  }

  function uvRect(r, info) {
    const [sw, sh] = info.size;
    return [(r.x - r.hw) / sw + 0.5, 0.5 - (r.y + r.hh) / sh, (2 * r.hw) / sw, (2 * r.hh) / sh];
  }

  let rectData = { old: new Float32Array(0), new: new Float32Array(0) };

  function uploadRects() {
    [["old", G.rOld], ["new", G.rNew]].forEach(([k, g]) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
      gl.bufferData(gl.ARRAY_BUFFER, rectData[k], gl.DYNAMIC_DRAW);
      rects[k] = rectData[k].length / 8;
    });
  }

  function readResult(r) {
    const prev = new Map(items.map((i) => [i.id, i]));
    const byId = { old: new Map(), new: new Map() };
    const out = { old: [], new: [] };
    const push = (v, q, kind, delay, color, alpha) => {
      out[v].push(q.x, q.y, q.hw, q.hh, kind, delay, color, alpha);
    };
    ["old", "new"].forEach((v) => {
      const list = (r.elements && r.elements[v]) || [];
      list.forEach((e, i) => {
        byId[v].set(e.id, e);
        push(v, toLocal(e.bounding_box, pair[v], 0.004), 0, (i / Math.max(1, list.length)) * 0.75, 0, 0.8);
      });
      const cr = (r.changed_regions && r.changed_regions[v]) || [];
      cr.forEach((b) => push(v, toLocal(b, pair[v], 0), 1, 0.78, 0, 1));
    });

    items = (r.mappings || []).slice(0, MAX_CHIPS).map((m, i) => {
      const oe = byId.old.get(m.old_element_id);
      const ne = byId.new.get(m.chosen_new_element_id);
      const before = prev.get(m.id);
      const it = {
        id: m.id,
        n: i + 1,
        type: m.mapping_type,
        oldText: m.old_text || "",
        newText: ne ? ne.visible_text : "",
        old: oe ? toLocal(oe.bounding_box, pair.old, CHIP_PAD) : null,
        now: ne ? toLocal(ne.bounding_box, pair.new, CHIP_PAD) : null,
        cands: [],
        fade: before ? before.fade : new Spring(0, 0.25),
        hot: before ? before.hot : new Spring(0, 0.15),
        // when the reviewer picks another match the chip flies on from where it is
        from: before && before.at ? before.at.slice() : null,
        blend: new Spring(before ? 0 : 1, 0.55),
        at: null,
        tags: [],
      };
      it.blend.set(1);
      if (!motion) it.blend.snap();
      if (it.old) push("old", it.old, 2, 0.7, 0, 1);
      if (it.now) {
        push("new", it.now, 3, 0.7, 0, 1);
        const groups = (r.groups && r.groups.new) || [];
        const menu = groups.find((g) => g.trigger_element_id === m.chosen_new_element_id);
        if (menu && m.mapping_type === "replaced") {
          push("new", toLocal(menu.bounding_box, pair.new, 0.03), 6, 0.9, 0, 1);
        }
      } else if (m.mapping_type === "missing") {
        if (it.old) {
          it.ghost = {
            x: (it.old.x / pair.old.size[0]) * pair.new.size[0],
            y: (it.old.y / pair.old.size[1]) * pair.new.size[1],
            hw: it.old.hw,
            hh: it.old.hh,
          };
          push("new", it.ghost, 4, 0.9, 1, 0.8);
        }
      } else {
        it.cands = contenders(m)
          .map((c) => byId.new.get(c.new_element_id)).filter(Boolean).slice(0, 4)
          .map((e) => Object.assign(toLocal(e.bounding_box, pair.new, CHIP_PAD), { text: e.visible_text }));
        it.cands.forEach((q) => push("new", q, 5, 0.9, 0, 1));
      }
      return it;
    });
    rectData = { old: new Float32Array(out.old), new: new Float32Array(out.new) };
    uploadRects();
    buildLabels();
  }

  /* ---------- labels (HTML, so the text stays sharp) ---------- */

  let sheetTags = [];

  let tagWidth = new WeakMap();            // reading a width forces a layout, so each is read once
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { tagWidth = new WeakMap(); });

  function tag(cls, num, text, id) {
    const t = document.createElement("button");
    t.type = "button";
    t.tabIndex = -1;
    t.className = "tag " + cls;
    if (num) {
      const b = document.createElement("b");
      b.textContent = num;
      t.appendChild(b);
    }
    t.appendChild(document.createTextNode(text));
    if (id) t.addEventListener("click", () => opts.onSelect && opts.onSelect(id));
    labels.appendChild(t);
    return t;
  }

  function buildLabels() {
    while (labels.firstChild) labels.removeChild(labels.firstChild);
    sheetTags = [
      tag("tag-sheet tag-sheet-then", "", "Then: the tutorial's screen"),
      tag("tag-sheet tag-sheet-now", "", "Now: the current screen"),
    ];
    items.forEach((it) => {
      it.tags = [];
      if (it.old) it.tags.push({ at: "old", el: tag("tag-then", String(it.n), it.oldText, it.id) });
      if (it.now) {
        it.tags.push({ at: "chip", el: tag("tag-now", String(it.n), it.newText, it.id) });
      } else if (it.type === "missing") {
        if (it.ghost) it.tags.push({ at: "ghost", el: tag("tag-miss", String(it.n), "Not on this screen", it.id) });
      } else {
        it.cands.forEach((c, i) => {
          it.tags.push({ at: "cand", i, el: tag("tag-ask", it.n + "?", c.text, it.id) });
        });
      }
    });
  }

  function placeTag(el, p, on, dy, below) {
    const q = project(cam.vp, p);
    const x = (q[0] * 0.5 + 0.5) * width;
    const y = (0.5 - q[1] * 0.5) * height + dy;
    el.classList.toggle("is-on", on && q[2] > 0 && x > -20 && x < width + 20 && y > -20 && y < height + 20);
    let w = tagWidth.get(el);
    if (!w) {
      w = el.offsetWidth;
      if (w) tagWidth.set(el, w);
    }
    const cx = clamp(x, w / 2 + 4, Math.max(w / 2 + 4, width - w / 2 - 4));
    el.style.transform = "translate(" + cx.toFixed(1) + "px," + Math.max(24, y).toFixed(1) + "px) translate(-50%," + (below ? "0" : "-100%") + ")";
  }

  function placeLabels() {
    const show = (pose === "depth" || pose === "overlay") && S.targets.v > 0.5;
    const O = [S.ox.v, S.oy.v, S.oz.v], N = [S.nx.v, S.ny.v, S.nz.v];
    if (sheetTags.length) {
      const apart = Math.hypot(O[0] - N[0], O[1] - N[1]) > 0.35;
      const on = (pose === "depth" || pose === "reading") && apart;
      // the old sheet stands behind, so its caption goes above it where the front sheet cannot reach
      const yo = pair.old.size[1] / 2 + MARGIN, yn = -pair.new.size[1] / 2 - MARGIN;
      placeTag(sheetTags[0], [O[0] - pair.old.size[0] / 2 + 0.34, O[1] + yo, O[2]], on, -7);
      placeTag(sheetTags[1], [N[0] + pair.new.size[0] / 2 - 0.34, N[1] + yn, N[2]], on, 27);
    }
    const T = S.travel.v;
    const flat = pose === "overlay";
    labels.classList.toggle("is-faint", flat && Boolean(lens));
    items.forEach((it) => {
      it.tags.forEach((t) => {
        t.el.classList.toggle("is-dim", Boolean(selected && selected !== it.id));
        t.el.classList.toggle("is-hot", selected === it.id);
        if (t.at === "old") {
          const on = show && (pose === "depth" ? S.lift.v > 0.5 : S.opO.v > 0.5);
          placeTag(t.el, [O[0] + it.old.x, O[1] + it.old.y + it.old.hh, O[2]], on, -4);
        } else if (t.at === "chip" && flat) {
          // printed on top of each other, the old name goes above its box and the new one below
          placeTag(t.el, [N[0] + it.now.x, N[1] + it.now.y - it.now.hh, N[2]], show && S.opN.v > 0.5, 4, true);
        } else if (t.at === "chip" && it.at) {
          placeTag(t.el, [it.at[0], it.at[1] + it.halfY, it.at[2]], show && T > 0.72, -4);
        } else if (t.at === "ghost") {
          placeTag(t.el, [N[0] + it.ghost.x, N[1] + it.ghost.y + it.ghost.hh, N[2]], show && T > 0.5, -4);
        } else if (t.at === "cand") {
          const c = it.cands[t.i];
          // below the box: the undecided chip hangs above it
          placeTag(t.el, [N[0] + c.x, N[1] + c.y - c.hh, N[2]], show && T > 0.8, 4, true);
        }
      });
    });
  }

  /* ---------- camera ---------- */

  /** Finds the distance and lens shift that frame the points inside the free part of the host. */
  function frame(points, yaw, pitch) {
    const aspect = width / height;
    const L = insets[0] * 2 - 1, R = 1 - insets[1] * 2, T = 1 - insets[2] * 2, B = insets[3] * 2 - 1;
    let dist = 9, box = null;
    for (let i = 0; i < 12; i++) {
      const c = orbitCamera({ yaw, pitch, dist, target: [0, 0, 0], fov: FOV, aspect, shift: [0, 0] });
      box = [Infinity, -Infinity, Infinity, -Infinity];
      points.forEach((p) => {
        const q = project(c.vp, p);
        box[0] = Math.min(box[0], q[0]);
        box[1] = Math.max(box[1], q[0]);
        box[2] = Math.min(box[2], q[1]);
        box[3] = Math.max(box[3], q[1]);
      });
      const k = Math.max((box[1] - box[0]) / (R - L), (box[3] - box[2]) / (T - B));
      dist = clamp(dist * k, 2.2, 40);
      if (Math.abs(k - 1) < 0.004) break;
    }
    return { dist, sx: (L + R) / 2 - (box[0] + box[1]) / 2, sy: (T + B) / 2 - (box[2] + box[3]) / 2 };
  }

  function corners(info, p) {
    const hw = info.size[0] / 2 + MARGIN, hh = info.size[1] / 2 + MARGIN;
    return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => [p[0] + x, p[1] + y, p[2]]);
  }

  /* ---------- poses ---------- */

  function layoutFor(name) {
    const narrow = width / height < 0.95;
    const ho = pair.old.size[1], hn = pair.new.size[1];
    if (name === "hero") {
      return {
        o: [-0.20, 0.10, -0.95], n: [0.22, -0.02, 0.35], yaw: (narrow ? -24 : -31) * DEG, pitch: 10 * DEG,
        v: { frostO: 0.62, frostN: 0.10, ink: 1, opO: 1, opN: 1 },
      };
    }
    if (name === "reading") {
      const v = { frostO: 0.9, frostN: 0.9, opO: 1, opN: 1 };
      return narrow
        ? { o: [-0.2, ho / 2 + 0.18, -0.2], n: [0.2, -hn / 2 - 0.18, 0.2], yaw: -8 * DEG, pitch: 5 * DEG, v }
        : {
          o: [-pair.old.size[0] / 2 - 0.2, 0, 0], n: [pair.new.size[0] / 2 + 0.2, 0, 0],
          yaw: -10 * DEG, pitch: 7 * DEG, v,
        };
    }
    if (name === "overlay") {
      return { o: [0, 0, -0.006], n: [0, 0, 0.006], yaw: 0, pitch: 1.5 * DEG, v: { frostO: 1, frostN: 0 } };
    }
    // depth: "then" stands behind on the left, "now" in front on the right. Step the front sheet
    // down or up so it does not cover the controls the step names.
    const ys = items.filter((i) => i.old).map((i) => i.old.y / pair.old.size[1]);
    const low = ys.length > 0 && ys.reduce((a, b) => a + b, 0) / ys.length < -0.08;
    const dy = (narrow ? 0.62 : 0.42) * (low ? -1 : 1);
    const dx = narrow ? 0.12 : 0.34;
    return {
      o: [-dx, dy, -0.85], n: [dx, -dy, 0.65], yaw: (narrow ? -24 : -30) * DEG, pitch: (low ? 14 : 11) * DEG,
      v: { frostO: 0.94, frostN: 0.94, opO: 1, opN: 1 },
    };
  }

  /** Leans the framing towards the selected control without losing sight of the whole. */
  function leanTowards(full, l) {
    const s = items.find((i) => i.id === selected);
    if (!s || !s.old || s.type === "missing") return full;
    const near = [];
    const around = (c, q) => near.push(
      [c[0] + q.x - 0.3, c[1] + q.y - 0.25, c[2]], [c[0] + q.x + 0.3, c[1] + q.y + 0.25, c[2]]);
    around(l.o, s.old);
    if (s.now) around(l.n, s.now);
    s.cands.forEach((c) => around(l.n, c));
    const tight = frame(near, l.yaw, l.pitch);
    return {
      dist: lerp(full.dist, Math.max(tight.dist, full.dist * 0.6), LEAN),
      sx: lerp(full.sx, tight.sx, LEAN),
      sy: lerp(full.sy, tight.sy, LEAN),
    };
  }

  function applyPose(name, time, snap) {
    pose = name;
    if (!pair) return;
    const l = layoutFor(name);
    const low = Math.min(l.o[1] - pair.old.size[1] / 2, l.n[1] - pair.new.size[1] / 2) - MARGIN;
    floorY = low - 0.10;
    const pts = corners(pair.old, l.o).concat(corners(pair.new, l.n));
    let f;
    if (name === "depth") {
      const gone = items.find((i) => i.type === "missing" && i.old);
      if (gone) pts.push([l.n[0] + gone.old.x, floorY, l.n[2] + 0.95]);
      f = leanTowards(frame(pts, l.yaw, l.pitch), l);
    } else {
      f = frame(pts, l.yaw, l.pitch);
    }
    const vals = Object.assign({
      ox: l.o[0], oy: l.o[1], oz: l.o[2], nx: l.n[0], ny: l.n[1], nz: l.n[2],
      yaw: l.yaw, pitch: l.pitch, dist: f.dist, sx: f.sx, sy: f.sy,
    }, l.v);
    if (name !== "depth") { vals.uYaw = 0; vals.uPitch = 0; }
    go(vals, time || 0.6);
    if (snap) Object.keys(vals).forEach((k) => S[k].snap());
  }

  /* ---------- what one mapping looks like at travel time t ---------- */

  function pathFor(it, O, N) {
    // threads start and end at the top edge of a control, so its chip hangs below and stays readable
    const a = [O[0] + it.old.x, O[1] + it.old.y + it.old.hh, O[2] + 0.004];
    const apart = clamp(Math.abs(N[2] - O[2]) / 1.5, 0.12, 1);
    if (it.type === "missing") {
      const end = [N[0] + it.old.x, floorY + CHIP_DEPTH / 2 + 0.002, N[2] + 0.30 + 0.35 * apart];
      return [a, [a[0], a[1] + 0.2 * apart, a[2] + 0.9 * apart],
        [end[0] - 0.05, N[1] + it.old.y + 0.35 * apart, end[2] + 0.05], end];
    }
    let e;
    if (it.now) {
      e = [N[0] + it.now.x, N[1] + it.now.y + it.now.hh * GROW, N[2] + DOCK];
    } else if (it.cands.length) {
      const n = it.cands.length;
      const mx = it.cands.reduce((s, q) => s + q.x, 0) / n, my = it.cands.reduce((s, q) => s + q.y, 0) / n;
      e = [N[0] + mx, N[1] + my + 0.42, N[2] + 0.62 * apart];
    } else {
      return null;
    }
    const rise = 0.34 * apart + 0.05 * it.n;
    return [a, [a[0] + 0.02, a[1] + rise * 0.6, a[2] + 0.95 * apart], [e[0], e[1] + rise, e[2] + 0.45 * apart], e];
  }

  function solveItems(O, N) {
    const step = items.length > 1 ? 0.3 / (items.length - 1) : 0;
    items.forEach((it, i) => {
      it.path = it.old ? pathFor(it, O, N) : null;
      if (!it.path) { it.at = null; return; }
      const t = clamp(S.travel.v * 1.3 - step * i, 0, 1);
      it.t = t;
      const s = lerp(0.05 * S.lift.v, 1, smooth(0, 1, t));
      let p = bezier(it.path, s);
      const grow = 1 + (GROW - 1) * S.lift.v;
      const A = it.old, B = it.now || it.old;
      const m = smooth(0.35, 0.65, t);
      it.half = [lerp(A.hw, B.hw, m) * grow, lerp(A.hh, B.hh, m) * grow, CHIP_DEPTH / 2];
      it.mix = it.now ? t : 0;
      it.rx = 0;
      it.ry = Math.sin(t * Math.PI) * -0.35;
      it.halfY = it.half[1];
      if (it.type === "missing") {
        const fall = smooth(0.5, 1, s);
        it.rx = (-Math.PI / 2) * fall;
        it.ry = -0.25 * fall;
        it.halfY = lerp(it.half[1], 0.02, fall);
      }
      // the chip hangs under its thread; a fallen one lies flat where the thread ends
      const hang = it.type === "missing" ? it.halfY - 0.02 * smooth(0.5, 1, s) : it.half[1];
      p = [p[0], p[1] - hang, p[2]];
      if (it.blend.v < 1 && it.from) p = lerp3(it.from, p, it.blend.v);
      it.at = p;
    });
  }

  function chipMatrix(it) {
    const cx = Math.cos(it.rx), sx = Math.sin(it.rx), cy = Math.cos(it.ry), sy = Math.sin(it.ry);
    return new Float32Array([        // turn about X, then about Y
      cy, 0, -sy, 0,
      sy * sx, cx, cy * sx, 0,
      sy * cx, -sx, cy * cx, 0,
      it.at[0], it.at[1], it.at[2], 1,
    ]);
  }

  /* ---------- drawing ---------- */

  function drawFloor(O, N, ho, hn) {
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    const q = G.floor;
    gl.useProgram(q.p);
    gl.uniformMatrix4fv(q.u.uVP, false, cam.vp);
    gl.uniform1f(q.u.uY, floorY);
    gl.uniform3fv(q.u.uEye, cam.eye);
    gl.uniform3fv(q.u.uPaper, inks.paper);
    gl.uniform2f(q.u.uRes, canvas.width, canvas.height);
    gl.uniform1i(q.u.uTexO, 0);
    gl.uniform1i(q.u.uTexN, 1);
    gl.uniform3fv(q.u.uPos, [...O, ...N]);
    gl.uniform3fv(q.u.uInk, [...inks.old, ...inks.new]);
    gl.uniform2fv(q.u.uHalf, [...ho, ...hn]);
    gl.uniform2fv(q.u.uSize, [...pair.old.size, ...pair.new.size]);
    gl.uniform1f(q.u.uInkMix, S.ink.v);
    gl.uniform1fv(q.u.uNeg, [pair.old.neg, pair.new.neg]);
    gl.uniform1fv(q.u.uOp, [S.opO.v, S.opN.v]);
    gl.bindVertexArray(G.quad.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  function drawEdges(sheets) {
    const q = G.edge;
    gl.useProgram(q.p);
    gl.uniformMatrix4fv(q.u.uVP, false, cam.vp);
    gl.uniform1f(q.u.uThick, THICK);
    gl.bindVertexArray(G.box.vao);
    sheets.forEach((s) => {
      if (s.op < 0.02) return;
      gl.uniform3fv(q.u.uPos, s.p);
      gl.uniform2fv(q.u.uHalf, s.h);
      gl.uniform3fv(q.u.uInkC, s.ink);
      gl.uniform1f(q.u.uOp, s.op);
      gl.drawArrays(gl.TRIANGLES, 6, 24);
    });
  }

  function drawThreads(N) {
    if (S.draw.v < 0.002) return;
    const q = G.thread;
    gl.useProgram(q.p);
    gl.uniformMatrix4fv(q.u.uVP, false, cam.vp);
    gl.uniform3fv(q.u.uEye, cam.eye);
    gl.bindVertexArray(G.tube.vao);
    const one = (pts, a, b, rad, upto, dash, fade, glow) => {
      pts.forEach((p, i) => gl.uniform3fv(q.u["uP" + i], p));
      gl.uniform3fv(q.u.uA, a);
      gl.uniform3fv(q.u.uB, b);
      gl.uniform1f(q.u.uRad, rad);
      gl.uniform1f(q.u.uDraw, upto);
      gl.uniform1f(q.u.uDash, dash);
      gl.uniform1f(q.u.uFade, fade);
      gl.uniform1f(q.u.uPulse, glow);
      gl.drawArrays(gl.TRIANGLES, 0, G.tube.count);
    };
    items.forEach((it) => {
      if (!it.path) return;
      const rad = 0.0062 + 0.003 * it.hot.v;
      const glow = selected === it.id && motion && pulse < 1.2 ? pulse : -1;
      const end = it.now ? inks.new : it.type === "missing" ? inks.old : inks.dark;
      one(it.path, inks.old, end, rad, S.draw.v * 1.001, it.type === "missing" ? 26 : 0, it.fade.v, glow);
      if (!it.now && it.cands.length && it.t > 0.7) {
        const M = it.path[3];
        it.cands.forEach((c) => {
          const e = [N[0] + c.x, N[1] + c.y, N[2] + 0.004];
          one([M, [M[0], M[1], M[2] + 0.05], [e[0], e[1] + 0.02, e[2] + 0.3], e], inks.dark, inks.new,
            rad * 0.85, smooth(0.7, 1, it.t), 15, it.fade.v, -1);
        });
      }
    });
  }

  function drawChips(chips) {
    if (!chips.length) return;
    const q = G.chip;
    gl.useProgram(q.p);
    gl.uniformMatrix4fv(q.u.uVP, false, cam.vp);
    gl.uniform3fv(q.u.uEye, cam.eye);
    gl.uniform1i(q.u.uTexO, 0);
    gl.uniform1i(q.u.uTexN, 1);
    gl.uniform3fv(q.u.uA, inks.old);
    gl.uniform3fv(q.u.uB, inks.new);
    gl.bindVertexArray(G.box.vao);
    chips.forEach((it) => {
      gl.uniformMatrix4fv(q.u.uM, false, chipMatrix(it));
      gl.uniform3fv(q.u.uH, it.half);
      gl.uniform4fv(q.u.uRectO, uvRect(it.old, pair.old));
      gl.uniform4fv(q.u.uRectN, uvRect(it.now || it.old, pair.new));
      gl.uniform1f(q.u.uMix, it.mix);
      gl.uniform1f(q.u.uFade, it.fade.v * 0.75);
      gl.uniform1f(q.u.uHot, it.hot.v);
      gl.drawArrays(gl.TRIANGLES, 0, 30);
    });
  }

  const shadowAt = new Float32Array(MAX_CHIPS * 4);
  const shadowLift = new Float32Array(MAX_CHIPS);

  function drawSheet(s, chips) {
    if (s.op < 0.01 && s.frost < 0.01) return;
    const f = G.film;
    gl.useProgram(f.p);
    gl.uniformMatrix4fv(f.u.uVP, false, cam.vp);
    gl.uniform3fv(f.u.uPos, s.p);
    gl.uniform2fv(f.u.uHalf, s.h);
    gl.uniform2fv(f.u.uSize, s.info.size);
    gl.uniform3fv(f.u.uEye, cam.eye);
    gl.uniform3fv(f.u.uInkC, s.ink);
    gl.uniform1i(f.u.uTex, s.tex);
    gl.uniform1f(f.u.uInkMix, S.ink.v);
    gl.uniform1f(f.u.uNeg, s.info.neg);
    gl.uniform1f(f.u.uFrost, s.frost);
    gl.uniform1f(f.u.uMarks, S.marks.v);
    const bar = scanning ? scanT * 2.5 - 1.15 : -9;
    gl.uniform1f(f.u.uScan, bar);
    if (lens && pose === "overlay") gl.uniform4f(f.u.uLens, lens.x, lens.y, lens.r, s.lens);
    else gl.uniform4f(f.u.uLens, 0, 0, 0, 0);
    shadowAt.fill(0);
    shadowLift.fill(0);
    chips.forEach((it, i) => {
      const lift = it.at[2] - s.p[2];
      if (lift > 0 && lift < 1.1 && it.rx > -0.4) {
        shadowAt.set([it.at[0] - s.p[0], it.at[1] - s.p[1], it.half[0], it.half[1]], i * 4);
        shadowLift[i] = Math.max(0.012, lift);
      }
    });
    gl.uniform4fv(f.u.uShadow, shadowAt);
    gl.uniform1fv(f.u.uShadowLift, shadowLift);
    gl.bindVertexArray(G.quad.vao);
    // the backing stays opaque in the overlay even while its ink fades out
    gl.uniform1i(f.u.uPass, 0);
    gl.uniform1f(f.u.uOp, 1);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.uniform1i(f.u.uPass, 1);
    gl.uniform1f(f.u.uOp, s.op);
    gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (s.count && S.reveal.v > 0.001 && s.op > 0.05) {
      const r = G.rect;
      gl.useProgram(r.p);
      gl.uniformMatrix4fv(r.u.uVP, false, cam.vp);
      gl.uniform3fv(r.u.uPos, s.p);
      gl.uniform1f(r.u.uReveal, S.reveal.v);
      gl.uniform3fv(r.u.uInkC, s.ink);
      gl.uniform3fv(r.u.uDark, inks.dark);
      gl.uniform1f(r.u.uFound, S.found.v * s.op);
      gl.uniform1f(r.u.uChanged, S.changed.v * s.op * (pose === "overlay" ? 0.5 : 1));
      gl.uniform1f(r.u.uTargets, S.targets.v * s.op);
      gl.uniform1f(r.u.uNowBox, 1 - S.lift.v * smooth(0.6, 1, S.travel.v));
      gl.uniform1f(r.u.uMenu, S.menu.v * s.op);
      gl.bindVertexArray(s.rects.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, s.count);
      gl.useProgram(f.p);
      gl.bindVertexArray(G.quad.vao);
    }
    gl.uniform1i(f.u.uPass, 2);
    gl.uniform1f(f.u.uOp, pose === "overlay" ? 0.15 : 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function draw() {
    cam = orbitCamera({
      yaw: S.yaw.v + S.uYaw.v + (pose === "hero" ? drift : 0),
      pitch: clamp(S.pitch.v + S.uPitch.v, -2 * DEG, 62 * DEG),
      dist: S.dist.v, target: [0, 0, 0], fov: FOV, aspect: width / height, shift: [S.sx.v, S.sy.v],
    });
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(inks.paper[0], inks.paper[1], inks.paper[2], 1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!pair || !G.texO) return;

    const O = [S.ox.v, S.oy.v, S.oz.v], N = [S.nx.v, S.ny.v, S.nz.v];
    const ho = [pair.old.size[0] / 2 + MARGIN, pair.old.size[1] / 2 + MARGIN];
    const hn = [pair.new.size[0] / 2 + MARGIN, pair.new.size[1] / 2 + MARGIN];
    solveItems(O, N);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, G.texO);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, G.texN);

    const sheets = [
      { p: O, h: ho, info: pair.old, tex: 0, ink: inks.old, op: S.opO.v, frost: S.frostO.v, rects: G.rOld, count: rects.old, lens: -1 },
      { p: N, h: hn, info: pair.new, tex: 1, ink: inks.new, op: S.opN.v, frost: S.frostN.v, rects: G.rNew, count: rects.new, lens: 1 },
    ];
    const chips = items.filter((it) => it.at && S.lift.v > 0.02);
    drawFloor(O, N, ho, hn);
    drawEdges(sheets);
    drawThreads(N);
    drawChips(chips);
    gl.depthMask(false);
    sheets.forEach((s) => drawSheet(s, chips));
    gl.depthMask(true);
    gl.bindVertexArray(null);
    placeLabels();
  }

  /* ---------- loop ---------- */

  function tick(now) {
    raf = 0;
    if (lost || disposed) return;
    const real = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    const dt = Math.min(real, 1 / 20);
    let busy = false;
    Object.values(S).forEach((s) => { busy = s.step(dt) || busy; });
    items.forEach((it) => {
      [it.fade, it.hot, it.blend].forEach((s) => { busy = s.step(dt) || busy; });
    });
    clock += dt;
    while (timeline.length && timeline[0].at <= clock) { timeline.shift().fn(); busy = true; }
    if (timeline.length) busy = true;
    if (scanning) {
      scanT = motion ? (scanT + dt / 1.5) % 1.15 : 0.5;
      busy = busy || motion;
    }
    if (selected && motion && pulse < 1.3) { pulse += dt * 0.9; busy = true; }
    if (pose === "hero" && motion && now < driftUntil) {
      drift = Math.sin(clock * 0.35) * 2.4 * DEG;
      busy = true;
    }
    if (following && opts.onTime) opts.onTime(S.travel.v * 100);
    const t0 = performance.now();
    draw();
    stats.frames++;
    stats.ms += performance.now() - t0;
    // Lower the resolution when the machine cannot keep up. The limit sits above 33 ms because
    // battery savers cap pages at 30 frames a second, which is not a slow machine.
    if (busy && real > 0.037 && real < 0.25) slow++;
    else if (slow > 0) slow -= 0.5;
    if (slow > 24 && dprCap <= 0.75) {      // already at the lowest: hand over to the flat views
      lost = true;
      if (opts.onLost) opts.onLost("slow");
      return;
    }
    if (slow > 14 && dprCap > 0.75) {
      dprCap = dprCap > 1.5 ? 1.5 : dprCap > 1 ? 1 : 0.75;
      slow = 0;
      resize();
    }
    if (busy && visible && !document.hidden) raf = requestAnimationFrame(tick);
    else last = 0;
  }

  function wake() {
    if (!raf && visible && !lost && !disposed && host) raf = requestAnimationFrame(tick);
  }

  function resize() {
    if (!host) return;
    const r = host.getBoundingClientRect();
    width = Math.max(1, r.width);
    height = Math.max(1, r.height);
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    const w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  function readInsets() {
    const cs = getComputedStyle(host);
    insets = ["left", "right", "top", "bottom"].map((k) => {
      const v = parseFloat(cs.getPropertyValue("--inset-" + k));
      return Number.isFinite(v) ? v / 100 : 0.05;
    });
  }

  const ro = new ResizeObserver(() => {
    if (!host || !host.clientWidth) return;
    const before = [width, height];
    resize();
    if (Math.abs(before[0] - width) > 1 || Math.abs(before[1] - height) > 1) {
      readInsets();
      applyPose(pose, 0.3, true);
      if (!lost) draw();
    }
    wake();
  });
  const io = new IntersectionObserver((es) => {
    visible = es[es.length - 1].isIntersecting;
    if (visible) wake();
  });
  const onVis = () => { if (!document.hidden) { last = 0; wake(); } };
  document.addEventListener("visibilitychange", onVis);

  /* ---------- pointer ---------- */

  function at(e) {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  const rayAt = (x, y) => ray(cam, (x / width) * 2 - 1, 1 - (y / height) * 2);

  function pick(x, y) {
    if (!cam || pose === "hero" || pose === "reading") return null;
    const d = rayAt(x, y);
    let best = null, bz = Infinity;
    items.forEach((it) => {
      const test = (p, hw, hh) => {
        const k = (p[2] - cam.eye[2]) / d[2];
        if (k <= 0 || k >= bz) return;
        const hx = cam.eye[0] + d[0] * k - p[0], hy = cam.eye[1] + d[1] * k - p[1];
        if (Math.abs(hx) <= hw + 0.02 && Math.abs(hy) <= hh + 0.02) { best = it.id; bz = k; }
      };
      if (it.at && it.half) test(it.at, it.half[0], Math.max(it.half[1], 0.04));
      if (it.old) test([S.ox.v + it.old.x, S.oy.v + it.old.y, S.oz.v], it.old.hw, it.old.hh);
      it.cands.forEach((c) => test([S.nx.v + c.x, S.ny.v + c.y, S.nz.v], c.hw, c.hh));
    });
    return best;
  }

  /** Tells the cursor what the canvas does under the pointer. */
  function hint() {
    const c = hover ? "button" : pose === "overlay" ? "lens" : pose === "depth" ? "orbit" : "";
    if (c) canvas.dataset.cursor = c;
    else delete canvas.dataset.cursor;
  }

  function setHover(id) {
    if (hover === id) return;
    hover = id;
    items.forEach((it) => it.hot.set(it.id === id || it.id === selected ? 1 : 0));
    hint();
    wake();
  }

  canvas.addEventListener("pointermove", (e) => {
    const [x, y] = at(e);
    if (pointer.down) {
      const dx = x - pointer.x, dy = y - pointer.y;
      if (Math.hypot(x - pointer.px, y - pointer.py) > 5) pointer.moved = true;
      if (pose === "depth" && pointer.moved) {
        go({
          uYaw: clamp(S.uYaw.to + dx * 0.0055, -55 * DEG, 85 * DEG),
          uPitch: clamp(S.uPitch.to + dy * 0.004, -12 * DEG, 44 * DEG),
        }, 0.16);
      }
    } else if (e.pointerType !== "touch") {
      setHover(pick(x, y));
      if (pose === "hero" && motion) {
        driftUntil = performance.now() + 15000;
        go({ uYaw: (x / width - 0.5) * 15 * DEG, uPitch: (y / height - 0.5) * 5 * DEG }, 0.7);
      }
    }
    pointer.x = x;
    pointer.y = y;
    if (pose === "overlay" && pair && cam) {
      const d = rayAt(x, y);
      const k = (S.nz.v - cam.eye[2]) / d[2];
      lens = {
        x: cam.eye[0] + d[0] * k - S.nx.v,
        y: cam.eye[1] + d[1] * k - S.ny.v,
        r: (62 * 2 * S.dist.v * Math.tan(FOV / 2)) / height,
      };
      wake();
    }
  });
  canvas.addEventListener("pointerleave", () => { setHover(null); lens = null; wake(); });
  canvas.addEventListener("pointerdown", (e) => {
    const [x, y] = at(e);
    pointer = { x, y, px: x, py: y, down: true, moved: false };
    if (e.button === 0 && pose === "depth") canvas.setPointerCapture(e.pointerId);
    if (timeline.length) finish();
  });
  canvas.addEventListener("pointerup", (e) => {
    const [x, y] = at(e);
    if (pointer.down && !pointer.moved) {
      const id = pick(x, y);
      if (id && opts.onSelect) opts.onSelect(id);
    }
    pointer.down = false;
  });
  canvas.addEventListener("pointercancel", () => { pointer.down = false; });

  /* ---------- the comparison, played once ---------- */

  function phase(name) {
    if (opts.onPhase) opts.onPhase(name);
  }

  /** Runs whatever is left of the reveal at once. Any real interaction calls this. */
  function finish() {
    const rest = timeline;
    timeline = [];
    rest.forEach((s) => s.fn());
    if (rest.length) Object.values(S).forEach((s) => { s.time = Math.min(s.time, 0.28); });
    following = false;
  }

  function showDepth(time) {
    view = "depth";
    applyPose("depth", time);
    go({ lift: 1, targets: 1, found: 0.16, changed: changedOn }, 0.5);
    hint();
  }

  const api = {
    canvas,

    /** Moves the canvas into a host element and keeps the picture where it was on screen. */
    mount(el) {
      if (host === el) return;
      const a = host && canvas.isConnected ? canvas.getBoundingClientRect() : null;
      if (host) ro.unobserve(host);
      io.disconnect();
      host = el;
      host.prepend(canvas, labels);
      readInsets();
      resize();
      const keep = Boolean(a && a.width && motion);
      if (keep) {
        const b = canvas.getBoundingClientRect();
        S.dist.v *= b.height / a.height;
        S.sx.v = ((a.left + ((S.sx.v + 1) / 2) * a.width - b.left) / b.width) * 2 - 1;
        S.sy.v = 1 - ((a.top + ((1 - S.sy.v) / 2) * a.height - b.top) / b.height) * 2;
      }
      visible = true;
      ro.observe(host);
      io.observe(canvas);
      if (pair) applyPose(pose, 0.7, !keep);
      wake();
    },

    /** Loads the two screenshots. Resolves when they can be drawn. */
    async setPair(oldUrl, newUrl) {
      const key = oldUrl + "|" + newUrl;
      if (key === pairKey && pair) return;
      const [a, b] = await Promise.all([loadImage(oldUrl), loadImage(newUrl)]);
      const info = (img) => ({
        w: img.naturalWidth, h: img.naturalHeight,
        size: sheetSize(img.naturalWidth, img.naturalHeight), neg: isDark(img) ? 1 : 0,
      });
      const first = !pair;
      pairKey = key;
      sources = { old: a, new: b };
      pair = { old: info(a), new: info(b) };
      if (!lost) uploadPair();
      if (host) applyPose(pose, 0.6, first);
      wake();
    },

    clear() {
      items = [];
      selected = null;
      hover = null;
      timeline = [];
      scanning = false;
      rectData = { old: new Float32Array(0), new: new Float32Array(0) };
      if (!lost) uploadRects();
      buildLabels();
      following = false;
      ["reveal", "targets", "lift", "draw", "travel", "menu"].forEach((k) => S[k].snap(0));
      S.ink.set(1);
      wake();
    },

    hero() {
      api.clear();
      driftUntil = performance.now() + 15000;
      applyPose("hero", 0.9);
      hint();
    },

    reading() {
      api.clear();
      scanning = true;
      scanT = 0;
      applyPose("reading", 0.75);
      hint();
    },

    /** Plays the comparison: what was read, where the screens agree, then where each control went. */
    reveal(result, how) {
      scanning = false;
      selected = null;
      items = [];
      readResult(result);
      ["travel", "draw", "lift", "targets", "menu"].forEach((k) => S[k].snap(0));
      S.found.snap(1);
      if (!motion || (how && how.instant)) {
        timeline = [];
        showDepth(0.5);
        go({ reveal: 1.3, draw: 1, travel: 1 }, 0.6);
        phase("done");
        return;
      }
      S.reveal.snap(0);
      following = true;
      phase("read");
      applyPose("reading", 0.6);
      go({ reveal: 1.3 }, 0.95);
      clock = 0;
      timeline = [
        { at: 1.1, fn: () => { phase("register"); applyPose("overlay", 0.4); go({ found: 0, changed: 0 }, 0.25); } },
        { at: 3.1, fn: () => showDepth(0.6) },
        { at: 3.65, fn: () => { phase("travel"); go({ draw: 1 }, 0.6); go({ travel: 1 }, 0.95); } },
        { at: 5.1, fn: () => { phase("done"); following = false; } },
      ];
      wake();
    },

    finish() {
      if (timeline.length) { finish(); wake(); }
    },
    get playing() { return timeline.length > 0; },

    /** After the reviewer picks another match: only that chip moves. */
    update(result) {
      finish();
      readResult(result);
      applyPose(pose, 0.6);
      pulse = 0;
      wake();
    },

    setView(v) {
      finish();
      view = v;
      lens = null;
      if (v === "overlay") {
        applyPose("overlay", 0.38);
        go({ lift: 0, draw: 0, targets: 1, found: 0, menu: 0 }, 0.35);
        api.setTime(50);
      } else {
        applyPose("depth", 0.5);
        go({ lift: 1, draw: 1, targets: 1, found: 0.16, opO: 1, opN: 1 }, 0.5);
        api.setTime(100);
      }
      hint();
    },

    /** 0 is then, 100 is now. */
    setTime(v) {
      if (timeline.length) finish();
      const t = clamp(v / 100, 0, 1);
      if (view === "overlay") go({ opO: clamp(2 - 2 * t, 0, 1), opN: clamp(2 * t, 0, 1), travel: 1 }, 0.14);
      else go({ travel: t }, 0.2);
    },

    select(id) {
      if (timeline.length) finish();
      selected = id;
      pulse = 0;
      items.forEach((it) => {
        it.fade.set(id && it.id !== id ? 0.8 : 0);
        it.hot.set(it.id === id ? 1 : 0);
        if (!motion) { it.fade.snap(); it.hot.snap(); }
      });
      // a replaced control opens a menu: outline that menu while its finding is selected
      const s = items.find((it) => it.id === id);
      go({ menu: s && s.type === "replaced" && pose === "depth" ? 1 : 0 }, 0.25);
      if (pose === "depth") applyPose("depth", 0.6);
      wake();
    },

    turn(dx, dy) {
      if (pose !== "depth") return;
      go({
        uYaw: clamp(S.uYaw.to + dx * DEG, -55 * DEG, 85 * DEG),
        uPitch: clamp(S.uPitch.to + dy * DEG, -12 * DEG, 44 * DEG),
      }, 0.25);
    },

    resetView() {
      go({ uYaw: 0, uPitch: 0 }, 0.5);
      api.select(null);
    },

    setChanged(on) { changedOn = on ? 1 : 0; go({ changed: changedOn }, 0.2); },
    setInk(on) { go({ ink: on ? 1 : 0 }, 0.35); },

    setMotion(on) {
      motion = on;
      if (on) {
        driftUntil = performance.now() + 15000;
      } else {
        finish();
        Object.values(S).forEach((s) => s.snap());
        drift = 0;
      }
      wake();
    },

    get pose() { return pose; },
    get lost() { return lost; },
    get stats() {
      return { frames: stats.frames, avgMs: stats.frames ? stats.ms / stats.frames : 0, dprCap, running: raf !== 0 };
    },
  };
  return api;
}
