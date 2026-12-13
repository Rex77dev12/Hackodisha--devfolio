/* The ORYN cursor: a small glass bead holding the two inks.
 *
 * It is ray-marched in a canvas of its own that never takes clicks. A separate dot marks the exact
 * hot spot with no delay, so pointing stays precise while the glass follows behind it.
 *
 * It only starts for a mouse or pen, when motion is allowed and WebGL2 works. In every other case
 * the normal cursor stays. Text fields always keep the normal text cursor.
 *
 * Optional hooks in the markup: data-cursor="link|button|orbit|lens|slide|native",
 * data-cursor-label="...", data-magnetic, data-lens-src="/path/to/other.png".
 */

import { getGL, program, mesh, Spring, clamp } from "../stage/gl.js";
import { CURSOR as C } from "./config.js";

const SIZE = 176;   // CSS pixels, big enough for the lens ring

const VS = `
layout(location = 0) in vec2 aP;
void main() { gl_Position = vec4(aP, 0., 1.); }`;

const FS = `
out vec4 o;
uniform vec2 uRes;
uniform float uPx, uOpen, uBead, uRing, uTube, uAlpha, uRipple, uReach, uSplit;
uniform vec2 uTilt, uA, uB;
uniform vec3 uThen, uNow, uInk;

float map(vec3 p) {
  float bead = length(p) - uBead;
  float ring = length(vec2(length(p.xy) - uRing, p.z)) - uTube;
  return mix(bead, ring, uOpen);
}
vec3 turn(vec3 p) {
  float c = cos(uTilt.x), s = sin(uTilt.x);
  p.xz = mat2(c, -s, s, c) * p.xz;
  c = cos(uTilt.y); s = sin(uTilt.y);
  p.yz = mat2(c, -s, s, c) * p.yz;
  return p;
}
/* two overlapping discs of ink; where they overlap they print black */
vec3 inks(vec2 q, float w) {
  float r = smoothstep(w, -w, length(q + vec2(.30, 0.)) - .62);
  float b = smoothstep(w, -w, length(q - vec2(.30, 0.)) - .62);
  return mix(vec3(1.), uThen, r) * mix(vec3(1.), uNow, b);
}
float outline(vec2 p) {
  return mix(length(p) - uBead * .8, abs(length(p) - uRing) - uTube * .75, uOpen);
}
void over(inout vec4 d, vec3 c, float a) { d = vec4(c * a, a) + d * (1. - a); }

void main() {
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uPx;
  vec4 c = vec4(0.);
  float aa = .75 / uPx + .25;

  /* a pale edge keeps it visible on dark screenshots */
  float e = outline(p);
  over(c, vec3(1.), .5 * smoothstep(2.6, .4, e - 1.2) * step(.0, 3. - e));

  /* the two inks lag behind at different speeds */
  if (uSplit > .02) {
    float a = smoothstep(aa, -aa, outline(p - uA)), b = smoothstep(aa, -aa, outline(p - uB));
    vec3 k = mix(vec3(1.), uThen, a) * mix(vec3(1.), uNow, b);
    over(c, k, max(a, b) * uSplit * .85);
  }

  if (uRipple >= 0.) {
    float t = 1. - pow(1. - uRipple, 3.);
    float R = mix(uBead, uRing, uOpen) + uReach * t, off = 6. * (1. - t);
    float a = smoothstep(aa, -aa, abs(length(p + vec2(off, 0.)) - R) - .8);
    float b = smoothstep(aa, -aa, abs(length(p - vec2(off, 0.)) - R) - .8);
    over(c, mix(vec3(1.), uThen, a) * mix(vec3(1.), uNow, b), max(a, b) * (1. - uRipple));
  }

  /* glass */
  vec3 ro = turn(vec3(p, 80.)), rd = turn(vec3(0., 0., -1.));
  float t = 80. - uRing - 12., near = 1e3;
  t = max(t, 0.);
  bool hit = false;
  for (int i = 0; i < 44; i++) {
    float d = map(ro + rd * t);
    near = min(near, d);
    if (d < .02) { hit = true; break; }
    t += d * .82;
    if (t > 170.) break;
  }
  if (hit) {
    vec3 q = ro + rd * t;
    vec2 h = vec2(.05, 0.);
    vec3 n = normalize(vec3(map(q + h.xyy) - map(q - h.xyy), map(q + h.yxy) - map(q - h.yxy), map(q + h.yyx) - map(q - h.yyx)));
    float facing = clamp(-dot(n, rd), 0., 1.);
    float soft = smoothstep(0., mix(.22, .5, uOpen), facing + .06);
    float rim = pow(1. - facing, 2.2);
    vec3 r = reflect(rd, n);
    /* look through the glass: the inks inside are bent towards the edge */
    float R = mix(uBead, uRing + uTube, uOpen);
    vec2 s = (p - n.xy * uBead * .28 * (1. - uOpen)) / R;
    vec3 ink = mix(inks(s * 1.02, .05), mix(uThen, uNow, smoothstep(-.35, .35, s.x)), uOpen);
    float cover = mix(.35 + .6 * step(.02, 1. - min(min(ink.r, ink.g), ink.b)), .95, uOpen);
    vec3 col = mix(ink, uInk, rim * .55);
    float key = smoothstep(.80, .93, dot(r, normalize(vec3(-.45, .62, .64))));
    float strip = smoothstep(.86, .97, dot(r, normalize(vec3(.62, -.50, .60))));
    col = col * (.82 + .3 * n.y) + key * .92 + strip * .38 + rim * vec3(.10, .12, .18);
    float a = clamp(max(cover, rim + .3) + key, 0., 1.);
    over(c, min(col, 1.), a * soft);
  } else if (near < .8) {
    /* rays that just miss still count a little: this is the edge smoothing */
    over(c, mix(mix(uThen, uNow, smoothstep(-.35, .35, p.x / uRing)), uInk, .3), (1. - near / .8) * .45);
  }
  o = c * uAlpha;
}`;

const NATIVE = "input:not([type=range]):not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable=true], iframe, video[controls], audio[controls]";
const CLICKY = "a[href], button, summary, label, input[type=checkbox], input[type=radio], [role=button]";

export function createCursor() {
  if (!C.enabled) return null;
  const canvas = document.createElement("canvas");
  canvas.className = "cursor-glass";
  const gl = getGL(canvas, { alpha: true, premultipliedAlpha: true, depth: false, antialias: false });
  if (!gl) return null;

  const dot = document.createElement("div");
  dot.className = "cursor-dot";
  const lens = document.createElement("div");
  lens.className = "cursor-lens";
  const label = document.createElement("div");
  label.className = "cursor-label";
  const layer = document.createElement("div");
  layer.className = "cursor-layer";
  layer.setAttribute("aria-hidden", "true");
  layer.append(lens, canvas, dot, label);

  const root = document.documentElement;
  let G = null, on = false, live = false, raf = 0, last = 0;
  let x = -100, y = -100, movedAt = 0, readAt = 0, seen = false, held = false;
  let mode = "default", magnet = null, lensEl = null, ripple = -1;
  const used = new Set();          // labels are shown until the gesture has been used once

  const f = C.follow;
  const s = {
    x: new Spring(0, f.body), y: new Spring(0, f.body),
    ax: new Spring(0, f.then), ay: new Spring(0, f.then),
    bx: new Spring(0, f.now), by: new Spring(0, f.now),
    open: new Spring(0, f.shape), bead: new Spring(8, f.shape), ring: new Spring(13, f.shape),
    tube: new Spring(2, f.shape), alpha: new Spring(0, 0.12), press: new Spring(1, 0.09),
    tx: new Spring(0, 0.2), ty: new Spring(0, 0.2),
  };

  function token(name, fallback) {
    const raw = getComputedStyle(root).getPropertyValue(name).trim();
    const hex = /^#[0-9a-f]{6}$/i.test(raw) ? raw : fallback;
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function build() {
    const p = program(gl, VS, FS);
    G = { p, quad: mesh(gl, [-1, -1, 1, -1, -1, 1, 1, 1], [[0, 2]]) };
    gl.useProgram(p.p);
    gl.uniform3fv(p.u.uThen, token("--then", "#E8432C"));
    gl.uniform3fv(p.u.uNow, token("--now", "#2447F0"));
    gl.uniform3fv(p.u.uInk, token("--ink", "#211329"));
  }

  function size() {
    // always drawn at two pixels per CSS pixel: it is small, and thin glass needs the detail
    canvas.width = canvas.height = SIZE * 2;
  }

  function draw(now) {
    const u = G.p.u;
    const dpr = canvas.width / SIZE;
    const cx = s.x.v, cy = s.y.v;
    const cap = (dx, dy) => {
      const l = Math.hypot(dx, dy), k = l ? Math.min(l * C.trail.gain, C.trail.max) / l : 0;
      return [dx * k, -dy * k];
    };
    const a = cap(s.ax.v - cx, s.ay.v - cy), b = cap(s.bx.v - cx, s.by.v - cy);
    const split = C.effects.trail ? clamp((Math.hypot(a[0] - b[0], a[1] - b[1]) - 1.2) / 5, 0, 1) : 0;
    const still = now - movedAt;
    const fade = clamp(1 - (still - C.restAfter + 700) / 700, 0, 1);
    const breath = C.effects.breathing && still > 250 ? Math.sin((still - 250) / 420) * 0.05 * fade : 0;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // only shade the part of the canvas the shape can reach
    const reach = Math.max(s.bead.v, s.ring.v * s.open.v + s.tube.v) + 8
      + (split > 0 ? C.trail.max : 0) + (ripple >= 0 ? C.ripple.reach + 4 : 0);
    const half = Math.min(SIZE / 2, reach) * dpr, mid = canvas.width / 2;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(Math.floor(mid - half), Math.floor(mid - half), Math.ceil(half * 2), Math.ceil(half * 2));
    gl.useProgram(G.p.p);
    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform1f(u.uPx, dpr);
    gl.uniform1f(u.uOpen, clamp(s.open.v, 0, 1));
    gl.uniform1f(u.uBead, s.bead.v * s.press.v * (1 + breath));
    gl.uniform1f(u.uRing, s.ring.v * s.press.v * (1 + breath * 0.4));
    gl.uniform1f(u.uTube, s.tube.v);
    gl.uniform1f(u.uAlpha, s.alpha.v);
    gl.uniform1f(u.uRipple, ripple);
    gl.uniform1f(u.uReach, C.ripple.reach);
    gl.uniform1f(u.uSplit, split * (1 - 0.6 * clamp(s.ring.v / 40 - 0.6, 0, 1)));
    gl.uniform2f(u.uTilt, s.tx.v, s.ty.v);
    gl.uniform2f(u.uA, a[0], a[1]);
    gl.uniform2f(u.uB, b[0], b[1]);
    gl.bindVertexArray(G.quad.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.SCISSOR_TEST);
    canvas.style.transform = "translate3d(" + (cx - SIZE / 2).toFixed(2) + "px," + (cy - SIZE / 2).toFixed(2) + "px,0)";
  }

  function tick(now) {
    raf = 0;
    if (!on || !live) return;
    const dt = Math.min(last ? (now - last) / 1000 : 1 / 60, 1 / 20);
    last = now;
    let busy = now - movedAt < C.restAfter;
    Object.values(s).forEach((k) => { busy = k.step(dt) || busy; });
    const vx = (s.x.v - s.bx.v) / 60, vy = (s.y.v - s.by.v) / 60;
    s.tx.set(clamp(-vx, -0.7, 0.7));
    s.ty.set(clamp(-vy, -0.7, 0.7));
    // the page can change under a resting pointer: a new screen, a scroll, a button that turns off
    if (seen && !held && now - readAt > 120) look(document.elementFromPoint(x, y), now);
    if (ripple >= 0) {
      ripple += dt / C.ripple.seconds;
      busy = true;
      if (ripple >= 1) ripple = -1;
    }
    draw(now);
    placeLens();
    if (busy && !document.hidden) raf = requestAnimationFrame(tick);
    else last = 0;
  }

  function wake() {
    if (!raf && on && live) raf = requestAnimationFrame(tick);
  }

  /* ---------- what is under the pointer ---------- */

  function read(target) {
    if (!(target instanceof Element)) return "default";
    const marked = target.closest("[data-cursor]");
    const own = marked ? marked.getAttribute("data-cursor") : "";
    const click = target.closest(CLICKY);
    if (click && (!marked || marked.contains(click))) {
      if (click.matches(":disabled, [aria-disabled=true]") || click.querySelector(":scope > input:disabled")) return "native";
      if (click.getAttribute("data-cursor")) return click.getAttribute("data-cursor");
      return click.classList.contains("btn") ? "button" : "link";
    }
    if (target.matches(NATIVE)) return "native";
    if (target.matches("input[type=range]")) return "slide";
    return own && (C.shapes[own] || own === "native") ? own : "default";
  }

  function setMode(next, target) {
    const busy = document.body.classList.contains("is-busy");
    if (busy) next = "native";
    const native = next === "native";
    root.classList.toggle("cursor-native", native);
    const shape = C.shapes[next] || C.shapes.default;
    s.alpha.set(native || !seen ? 0 : 1);
    dot.classList.toggle("is-on", !native && seen);
    if (!native) {
      s.open.set(shape.open);
      s.bead.set(shape.bead);
      s.ring.set(shape.ring);
      s.tube.set(shape.tube);
    }
    const hook = target instanceof Element ? target.closest("[data-cursor-label]") : null;
    const text = native ? "" : hook ? hook.getAttribute("data-cursor-label") : used.has(next) ? "" : shape.label || "";
    if (text) label.textContent = text;
    label.classList.toggle("is-on", Boolean(text));
    mode = next;
  }

  /* ---------- looking through to the other screenshot ---------- */

  function placeLens() {
    if (!lensEl) return;
    const r = lensEl.getBoundingClientRect();
    const z = C.lensZoom, R = C.shapes.lens.ring;
    const px = s.x.v, py = s.y.v;
    lens.style.transform = "translate3d(" + (px - R).toFixed(2) + "px," + (py - R).toFixed(2) + "px,0)";
    lens.style.backgroundSize = (r.width * z).toFixed(1) + "px " + (r.height * z).toFixed(1) + "px";
    lens.style.backgroundPosition = (R - (px - r.left) * z).toFixed(1) + "px " + (R - (py - r.top) * z).toFixed(1) + "px";
  }

  function setLens(target) {
    const next = C.effects.lens && target instanceof Element ? target.closest("[data-lens-src]") : null;
    if (next === lensEl) return;
    lensEl = next;
    const src = next ? next.getAttribute("data-lens-src") : "";
    const ok = src.startsWith("/") && !src.startsWith("//") && !/["()\\]/.test(src);
    if (ok) lens.style.backgroundImage = 'url("' + src + '")';
    else lensEl = null;
    lens.classList.toggle("is-on", Boolean(lensEl));
  }

  function look(target, now) {
    readAt = now;
    setMode(read(target), target);
    setLens(target);
  }

  function setMagnet(target, e) {
    const next = C.effects.magnetic && target instanceof Element ? target.closest("[data-magnetic]:not(:disabled)") : null;
    if (magnet && magnet !== next) magnet.style.translate = "";
    magnet = next;
    if (!magnet) return;
    const r = magnet.getBoundingClientRect();
    const m = C.magnet;
    const dx = clamp((e.clientX - r.left - r.width / 2) * m.pull, -m.max, m.max);
    const dy = clamp((e.clientY - r.top - r.height / 2) * m.pull, -m.max, m.max);
    magnet.style.translate = dx.toFixed(1) + "px " + dy.toFixed(1) + "px";
  }

  /* ---------- events ---------- */

  function hide() {
    seen = false;
    s.alpha.set(0);
    dot.classList.remove("is-on");
    label.classList.remove("is-on");
    lens.classList.remove("is-on");
    lensEl = null;
    if (magnet) { magnet.style.translate = ""; magnet = null; }
    wake();
  }

  function onMove(e) {
    if (e.pointerType === "touch") { root.classList.remove("cursor-on"); hide(); return; }
    x = e.clientX;
    y = e.clientY;
    movedAt = performance.now();
    if (!seen) {
      seen = true;
      [s.x, s.ax, s.bx].forEach((k) => k.snap(x));
      [s.y, s.ay, s.by].forEach((k) => k.snap(y));
      root.classList.add("cursor-on");
    }
    [s.x, s.ax, s.bx].forEach((k) => k.set(x));
    [s.y, s.ay, s.by].forEach((k) => k.set(y));
    const at = "translate3d(" + x + "px," + y + "px,0)";
    dot.style.transform = at;
    label.style.transform = at;
    // a captured drag keeps the shape it started with
    held = e.buttons > 0;
    if (!held) {
      look(e.target, movedAt);
      setMagnet(e.target, e);
    }
    wake();
  }

  function onDown(e) {
    if (e.pointerType === "touch" || mode === "native") return;
    held = true;
    s.press.set(0.82);
    if (C.effects.ripple && e.button === 0) ripple = 0;
    if (C.shapes[mode] && C.shapes[mode].label) used.add(mode);
    label.classList.remove("is-on");
    movedAt = performance.now();
    wake();
  }

  /** Scrolling moves the page, not the pointer. */
  function onScroll() {
    if (!seen) return;
    movedAt = performance.now();
    wake();
  }

  function onUp() {
    held = false;
    s.press.set(1);
    movedAt = performance.now();
    wake();
  }

  const onOut = (e) => { if (!e.relatedTarget) hide(); };
  const onVisible = () => { if (document.hidden) hide(); };
  const listen = { passive: true };

  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    live = false;
    root.classList.remove("cursor-on");
    layer.hidden = true;
  });
  canvas.addEventListener("webglcontextrestored", () => {
    build();
    live = true;
    layer.hidden = false;
  });

  try {
    build();
    size();
  } catch (_e) {
    return null;
  }
  live = true;

  return {
    start() {
      if (on) return;
      on = true;
      document.body.appendChild(layer);
      window.addEventListener("pointermove", onMove, listen);
      window.addEventListener("pointerdown", onDown, listen);
      window.addEventListener("pointerup", onUp, listen);
      window.addEventListener("pointercancel", onUp, listen);
      window.addEventListener("scroll", onScroll, listen);
      document.addEventListener("pointerout", onOut, listen);
      document.addEventListener("visibilitychange", onVisible);
    },
    stop() {
      if (!on) return;
      hide();
      on = false;
      cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
      root.classList.remove("cursor-on", "cursor-native");
      window.removeEventListener("pointermove", onMove, listen);
      window.removeEventListener("pointerdown", onDown, listen);
      window.removeEventListener("pointerup", onUp, listen);
      window.removeEventListener("pointercancel", onUp, listen);
      window.removeEventListener("scroll", onScroll, listen);
      document.removeEventListener("pointerout", onOut, listen);
      document.removeEventListener("visibilitychange", onVisible);
      layer.remove();
    },
    get running() { return raf !== 0; },
    get mode() { return mode; },
  };
}
