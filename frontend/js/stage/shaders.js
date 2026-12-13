/* Materials for the stage.
 *
 * The screenshots are treated as ink printed on clear film. "Then" is red ink, "now" is blue ink.
 * Film is drawn with multiply blending, so where both screenshots have the same mark the two inks
 * overprint to near-black, and where they differ one ink is left on its own. That is a real
 * pixel comparison of the two images, not decoration.
 */

/* Turns a screenshot pixel into ink on clear film. neg = 1 prints a dark screenshot as a negative
 * so it does not become a solid slab of ink. */
const FILM = `
vec3 film(vec3 c, vec3 ink, float inkMix, float neg) {
  float l = dot(c, vec3(.299, .587, .114));
  float d = mix(1. - l, l, neg);
  d = pow(clamp((d - .02) * 1.1, 0., 1.), .7);
  return mix(c, mix(vec3(1.), ink, d), inkMix);
}
float boxSdf(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
}
`;

/* ---------- floor: paper, coloured light through the film, soft reflections ---------- */

export const FLOOR_VS = `
layout(location = 0) in vec2 aP;
uniform mat4 uVP;
uniform float uY;
out vec3 vW;
void main() {
  vW = vec3(aP.x * 16., uY, aP.y * 16.);
  gl_Position = uVP * vec4(vW, 1.);
}`;

export const FLOOR_FS = FILM + `
in vec3 vW;
out vec4 o;
uniform vec3 uEye, uPaper;
uniform vec2 uRes;
uniform sampler2D uTexO, uTexN;
uniform vec3 uPos[2], uInk[2];
uniform vec2 uHalf[2], uSize[2];
uniform float uInkMix, uNeg[2], uOp[2];

const vec3 L = vec3(.16, -.80, .60);

vec3 lod(int i, vec2 uv, float l) {
  return i == 0 ? textureLod(uTexO, uv, l).rgb : textureLod(uTexN, uv, l).rgb;
}

/* Light comes from behind and above. Follow it back from the floor to the film. */
vec3 shine(int i) {
  float s = (vW.z - uPos[i].z) / L.z;
  if (s <= 0.) return vec3(1.);
  vec2 q = vW.xy - L.xy * s - uPos[i].xy;
  float b = .02 + .13 * s;
  vec2 m = smoothstep(uHalf[i] + b, uHalf[i] - b, abs(q));
  vec2 uv = vec2(q.x, -q.y) / uSize[i] + .5;
  vec3 c = film(lod(i, clamp(uv, 0., 1.), 3. + s * 1.6), uInk[i], uInkMix, uNeg[i]);
  c = mix(c, c * mix(vec3(1.), uInk[i], .16), uInkMix) * .95;
  return mix(vec3(1.), c, m.x * m.y * .95 * exp(-s * .42) * uOp[i]);
}

vec4 mirror(int i, vec3 r) {
  float s = (uPos[i].z - vW.z) / r.z;
  if (s <= 0.) return vec4(0.);
  vec2 q = vW.xy + r.xy * s - uPos[i].xy;
  float b = .008 + .05 * s;
  vec2 m = smoothstep(uHalf[i] + b, uHalf[i] - b, abs(q));
  vec2 uv = vec2(q.x, -q.y) / uSize[i] + .5;
  vec3 c = film(lod(i, clamp(uv, 0., 1.), 1.5 + s * 1.8), uInk[i], uInkMix, uNeg[i]);
  return vec4(c * .99, m.x * m.y * exp(-s * .9) * uOp[i]);
}

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  float r2 = dot(vW.xz, vW.xz);
  vec3 c = uPaper + .045 * exp(-r2 * .22);
  c *= shine(0) * shine(1);

  vec3 v = normalize(vW - uEye);
  vec3 r = vec3(v.x, -v.y, v.z);
  float fres = .1 + .5 * pow(1. - abs(v.y), 4.);
  vec4 a = mirror(0, r), b = mirror(1, r);
  c = mix(c, c * a.rgb, a.a * fres);
  c = mix(c, mix(c, b.rgb, .75), b.a * fres);

  /* Melt into the page so the canvas has no visible edge. */
  vec2 e = gl_FragCoord.xy / uRes;
  float edge = smoothstep(0., .16, e.y) * smoothstep(0., .06, e.x) * smoothstep(0., .06, 1. - e.x);
  c = mix(uPaper, c, edge * smoothstep(9., 3., sqrt(r2)));
  c += (hash(gl_FragCoord.xy) - .5) / 255.;
  o = vec4(c, 1.);
}`;

/* ---------- film: one screenshot as a sheet with printer's marks in the margin ---------- */

export const FILM_VS = `
layout(location = 0) in vec2 aP;
uniform mat4 uVP;
uniform vec3 uPos;
uniform vec2 uHalf;
out vec2 vL;
out vec3 vW;
void main() {
  vL = aP * uHalf;
  vW = uPos + vec3(vL, 0.);
  gl_Position = uVP * vec4(vW, 1.);
}`;

export const FILM_FS = FILM + `
in vec2 vL;
in vec3 vW;
out vec4 o;
uniform int uPass;              /* 0 frosted backing, 1 ink, 2 gloss */
uniform sampler2D uTex;
uniform vec3 uInkC, uEye;
uniform vec2 uHalf, uSize;
uniform float uInkMix, uNeg, uOp, uFrost, uScan, uMarks;
uniform vec4 uLens;             /* xy centre, z radius, w role: 1 shows true colour, -1 hides */
uniform vec4 uShadow[8];        /* chip centre xy, half size */
uniform float uShadowLift[8];

float markSdf(vec2 p) {         /* registration mark: a ring and a cross */
  p = abs(p);
  float ring = abs(length(p) - .018);
  float cr = min(max(p.x, p.y - .034), max(p.y, p.x - .034));
  return min(ring, cr) - .0016;
}

void main() {
  float aa = fwidth(vL.x) + fwidth(vL.y);
  vec2 hs = uSize * .5;
  float inside = smoothstep(aa, -aa, boxSdf(vL, hs, .004));

  if (uPass == 0) {
    float corner = smoothstep(aa, -aa, boxSdf(vL, uHalf, .012));
    o = vec4(vec3(.985, .99, .995), uFrost * corner * uOp);
    return;
  }

  if (uPass == 2) {
    vec3 v = normalize(vW - uEye);
    float f = pow(1. - abs(v.z), 3.);
    float band = smoothstep(.0, .5, sin((vL.x * 1.15 + vL.y * .75) * 1.7 + v.x * 5. + .6) - .35);
    o = vec4(1., 1., 1., (band * .10 + f * .35) * uOp * (1. - uFrost * .4));
    return;
  }

  vec2 uv = vec2(vL.x, -vL.y) / uSize + .5;
  vec3 c = film(texture(uTex, uv).rgb, uInkC, uInkMix, uNeg);
  c = mix(vec3(1.), c, inside);

  /* chips lifted off this sheet leave a soft shadow on it */
  for (int i = 0; i < 8; i++) {
    float lift = uShadowLift[i];
    if (lift <= .001) continue;
    float b = .012 + lift * .42;
    float d = boxSdf(vL - uShadow[i].xy - vec2(lift * .12, -lift * .5), uShadow[i].zw, .01);
    c *= 1. - .34 * smoothstep(b, -b, d) * inside * exp(-lift * 1.6);
  }

  if (uLens.w > .5) {
    float d = length(vL - uLens.xy) - uLens.z;
    vec3 t = mix(vec3(1.), texture(uTex, uv).rgb, inside);
    c = mix(c, t, smoothstep(aa, -aa, d));
  } else if (uLens.w < -.5) {
    float d = length(vL - uLens.xy) - uLens.z;
    c = mix(c, vec3(1.), smoothstep(aa, -aa, d));
  }

  /* printer's marks in the clear margin */
  vec2 m = (uHalf + hs) * .5;
  float d = min(min(markSdf(vL - vec2(m.x, 0.)), markSdf(vL + vec2(m.x, 0.))),
                min(markSdf(vL - vec2(0., m.y)), markSdf(vL + vec2(0., m.y))));
  vec2 q = abs(vL) - hs;        /* corner crop marks */
  d = min(d, max(abs(q.x) - .0016, abs(q.y - .046) - .022));
  d = min(d, max(abs(q.y) - .0016, abs(q.x - .046) - .022));
  c = mix(c, uInkC, smoothstep(aa * .6, -aa * .6, d) * uMarks);

  /* reading light: a bar that crosses the sheet while the server reads it */
  if (uScan > -1.) {
    float x = vL.x / uHalf.x - uScan;
    float tail = smoothstep(-.55, 0., x) * step(x, 0.);
    c = mix(c, c * mix(vec3(1.), uInkC, .24), tail);
    c = mix(c, uInkC, smoothstep(.006 + aa, .0, abs(x)) * .9);
  }
  o = vec4(mix(vec3(1.), c, uOp), 1.);
}`;

/* ---------- edges of the sheets: bright, like the cut edge of coloured acrylic ---------- */

export const EDGE_VS = `
layout(location = 0) in vec3 aP;
layout(location = 1) in vec3 aN;
uniform mat4 uVP;
uniform vec3 uPos;
uniform vec2 uHalf;
uniform float uThick;
out vec3 vN;
void main() {
  vN = aN;
  gl_Position = uVP * vec4(uPos + vec3(aP.xy * uHalf, (aP.z - 1.) * uThick), 1.);
}`;

export const EDGE_FS = `
in vec3 vN;
out vec4 o;
uniform vec3 uInkC;
uniform float uOp;
void main() {
  float l = .80 + .26 * vN.y + .10 * vN.x;
  o = vec4(mix(uInkC, vec3(1.), .12) * l, uOp);
}`;

/* ---------- rectangles printed on a sheet: text found, changed areas, targets ---------- */

export const RECT_VS = `
layout(location = 0) in vec2 aP;
layout(location = 1) in vec4 aRect;   /* centre, half size */
layout(location = 2) in vec4 aStyle;  /* kind, delay, colour (0 sheet ink, 1 ink black, 2 missing), alpha */
uniform mat4 uVP;
uniform vec3 uPos;
uniform float uReveal;
out vec2 vP;
flat out vec2 vH;
flat out vec4 vS;
out float vR;
void main() {
  vR = clamp((uReveal - aStyle.y) * 5., 0., 1.);
  float pad = .03 + .05 * (1. - vR);
  vH = aRect.zw;
  vS = aStyle;
  vP = aP * (aRect.zw + pad);
  gl_Position = uVP * vec4(uPos + vec3(aRect.xy + vP, .0015), 1.);
}`;

export const RECT_FS = `
in vec2 vP;
flat in vec2 vH;
flat in vec4 vS;
in float vR;
out vec4 o;
uniform vec3 uInkC, uDark;
uniform float uFound, uChanged, uTargets, uNowBox, uMenu;
void main() {
  float aa = (fwidth(vP.x) + fwidth(vP.y)) * .7;
  vec2 h = vH + .03 * (1. - vR);
  vec2 q = abs(vP) - h;
  float d = max(q.x, q.y);
  int kind = int(vS.x + .5);
  float a = 0.;
  if (kind == 0) {               /* text the reader found */
    a = smoothstep(aa, 0., abs(d) - .0012) * uFound;
  } else if (kind == 1) {        /* area that changed, hatched */
    float s = abs(fract((vP.x + vP.y) * 26.) - .5) / 26.;
    a = (smoothstep(aa, 0., s - .0009) * .34 + .06) * step(d, 0.) * uChanged;
  } else if (kind == 2) {        /* the gap a control left behind */
    float s = abs(fract((vP.x + vP.y) * 60.) - .5) / 60.;
    a = max(smoothstep(aa, 0., abs(d) - .0035), smoothstep(aa, 0., s - .0016) * step(d, 0.) * .55) * uTargets;
  } else if (kind == 3) {        /* where it is now */
    a = smoothstep(aa, 0., abs(d) - .0035) * uTargets * uNowBox;
  } else {                       /* 4: looked here, found nothing. 5: possible match. 6: menu */
    float run = abs(q.x) < abs(q.y) ? vP.y : vP.x;
    float dash = step(.5, fract((vP.x + vP.y) * (kind == 6 ? 34. : 24.)));
    a = smoothstep(aa, 0., abs(d) - .003) * dash * (kind == 6 ? uMenu : uTargets);
  }
  a *= vS.w * vR;
  vec3 c = vS.z > .5 ? uDark : uInkC;
  o = vec4(c, a);
}`;

/* ---------- threads from where a control was to where it is ---------- */

export const THREAD_VS = `
layout(location = 0) in vec2 aT;      /* along, around */
uniform mat4 uVP;
uniform vec3 uP0, uP1, uP2, uP3;
uniform float uRad;
out float vS;
out vec3 vN;
out vec3 vW;
void main() {
  float t = aT.x, k = 1. - t;
  vec3 p = k*k*k*uP0 + 3.*k*k*t*uP1 + 3.*k*t*t*uP2 + t*t*t*uP3;
  vec3 d = 3.*k*k*(uP1-uP0) + 6.*k*t*(uP2-uP1) + 3.*t*t*(uP3-uP2);
  vec3 T = normalize(d + vec3(1e-5));
  vec3 N = normalize(cross(T, vec3(.17, 1., .11)));
  vec3 B = cross(T, N);
  float a = aT.y * 6.2831853;
  vN = N * cos(a) + B * sin(a);
  vS = t;
  vW = p + vN * uRad;
  gl_Position = uVP * vec4(vW, 1.);
}`;

export const THREAD_FS = `
in float vS;
in vec3 vN;
in vec3 vW;
out vec4 o;
uniform vec3 uA, uB, uEye;
uniform float uDraw, uDash, uPulse, uFade;
void main() {
  if (vS > uDraw) discard;
  if (uDash > .5 && fract(vS * uDash) > .55) discard;
  vec3 c = mix(uA, uB, smoothstep(.25, .75, vS));
  vec3 n = normalize(vN), v = normalize(uEye - vW);
  float l = .74 + .3 * n.y;
  float spec = pow(max(dot(reflect(-v, n), normalize(vec3(-.3, .9, .4))), 0.), 24.);
  c = c * l + spec * .35;
  c = mix(c, vec3(1.), .55 * smoothstep(.07, 0., abs(vS - uPulse)));
  o = vec4(mix(c, vec3(.80, .82, .85), uFade), 1.);
}`;

/* ---------- chips: the actual pixels of a control, cut out of the screenshot ---------- */

export const CHIP_VS = `
layout(location = 0) in vec3 aP;
layout(location = 1) in vec3 aN;
uniform mat4 uVP, uM;
uniform vec3 uH;
out vec2 vP;
out vec3 vN;
out vec3 vW;
flat out float vFront;
void main() {
  vec4 w = uM * vec4(aP * uH, 1.);
  vW = w.xyz;
  vN = mat3(uM) * aN;
  vP = aP.xy;
  vFront = aN.z;
  gl_Position = uVP * w;
}`;

export const CHIP_FS = `
in vec2 vP;
in vec3 vN;
in vec3 vW;
flat in float vFront;
out vec4 o;
uniform sampler2D uTexO, uTexN;
uniform vec4 uRectO, uRectN;         /* uv origin, uv size */
uniform vec3 uH, uA, uB, uEye;
uniform float uMix, uFade, uHot;
void main() {
  vec3 ink = mix(uA, uB, smoothstep(.3, .7, uMix));
  vec3 n = normalize(vN), v = normalize(uEye - vW);
  vec3 c;
  if (vFront > .5) {
    vec2 uv = vec2(vP.x, -vP.y) * .5 + .5;
    vec3 a = texture(uTexO, uRectO.xy + uv * uRectO.zw).rgb;
    vec3 b = texture(uTexN, uRectN.xy + uv * uRectN.zw).rgb;
    c = mix(a, b, smoothstep(.42, .58, uMix));
    vec2 q = (1. - abs(vP)) * uH.xy;
    float e = min(q.x, q.y), aa = fwidth(e);
    c = mix(ink, c, smoothstep(.0055 - aa, .0055 + aa, e));
    float spec = pow(max(dot(reflect(-v, n), normalize(vec3(-.35, .55, .75))), 0.), 18.);
    c = mix(c, vec3(1.), spec * .22);
  } else {
    c = mix(ink, vec3(1.), .10 + .12 * uHot) * (.78 + .3 * n.y + .08 * n.x);
  }
  o = vec4(mix(c, vec3(.88, .895, .91), uFade), 1.);
}`;
