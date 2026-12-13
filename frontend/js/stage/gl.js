/* Small WebGL2 helpers shared by the stage and the cursor. No libraries. */

/** Returns null where WebGL2 is missing or only emulated on the CPU: there the flat views are better. */
export function getGL(canvas, opts) {
  try {
    return canvas.getContext("webgl2", Object.assign({
      antialias: true, alpha: false, depth: true, stencil: false,
      powerPreference: "default", failIfMajorPerformanceCaveat: true,
    }, opts || {}));
  } catch (_e) {
    return null;
  }
}

export function program(gl, vsSource, fsSource) {
  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, "#version 300 es\nprecision highp float;\n" + src);
    gl.compileShader(s);
    return s;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSource);
  const fs = compile(gl.FRAGMENT_SHADER, fsSource);
  const p = gl.createProgram();
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error("Shader failed: " + (gl.getShaderInfoLog(vs) || "") +
      (gl.getShaderInfoLog(fs) || "") + (gl.getProgramInfoLog(p) || ""));
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, "");
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

/** One vertex array from interleaved float data. attrs: [[location, size], ...] */
export function mesh(gl, data, attrs) {
  const vao = gl.createVertexArray();
  const buf = gl.createBuffer();
  const stride = attrs.reduce((n, a) => n + a[1], 0);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  let off = 0;
  attrs.forEach(([loc, size]) => {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, off * 4);
    off += size;
  });
  gl.bindVertexArray(null);
  return { vao, buf, count: data.length / stride };
}

/* Asking the GPU for a limit makes the page wait for everything queued before it, so ask once. */
const anisotropy = new WeakMap();

export function sharpTextures(gl) {
  const ext = gl.getExtension("EXT_texture_filter_anisotropic");
  if (ext) anisotropy.set(gl, [ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1)]);
}

export function texture(gl, source) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const aniso = anisotropy.get(gl);
  if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso[0], aniso[1]);
  return t;
}

/* ---------- vectors and matrices (column-major) ---------- */

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** View-projection for an orbit camera. shift moves the picture inside the frame (lens shift). */
export function orbitCamera({ yaw, pitch, dist, target, fov, aspect, shift }) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const back = [Math.sin(yaw) * cp, sp, Math.cos(yaw) * cp];
  const eye = add(target, [back[0] * dist, back[1] * dist, back[2] * dist]);
  const right = norm(cross([0, 1, 0], back));
  const up = cross(back, right);
  const f = 1 / Math.tan(fov / 2);
  const near = Math.max(0.05, dist - 8), far = dist + 24;
  const P0 = f / aspect, P5 = f, P10 = (far + near) / (near - far), P14 = (2 * far * near) / (near - far);
  const ex = -dot(right, eye), ey = -dot(up, eye), ez = -dot(back, eye);
  const sx = -shift[0], sy = -shift[1];
  // projection * view, written out
  const m = new Float32Array(16);
  for (let c = 0; c < 3; c++) {
    m[c * 4] = P0 * right[c] + sx * back[c];
    m[c * 4 + 1] = P5 * up[c] + sy * back[c];
    m[c * 4 + 2] = P10 * back[c];
    m[c * 4 + 3] = -back[c];
  }
  m[12] = P0 * ex + sx * ez;
  m[13] = P5 * ey + sy * ez;
  m[14] = P10 * ez + P14;
  m[15] = -ez;
  return { vp: m, eye, right, up, back, f, aspect, shift };
}

export function project(vp, p) {
  const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
  return [
    (vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12]) / w,
    (vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13]) / w,
    w,
  ];
}

/** World-space ray direction through a point in normalised device coordinates. */
export function ray(cam, nx, ny) {
  const x = ((nx - cam.shift[0]) * cam.aspect) / cam.f;
  const y = (ny - cam.shift[1]) / cam.f;
  return norm([
    cam.right[0] * x + cam.up[0] * y - cam.back[0],
    cam.right[1] * x + cam.up[1] * y - cam.back[1],
    cam.right[2] * x + cam.up[2] * y - cam.back[2],
  ]);
}

/* ---------- motion ---------- */

/** A value that moves to its target as a critically damped spring. Can be interrupted any time. */
export class Spring {
  constructor(value, time) {
    this.v = value;
    this.to = value;
    this.vel = 0;
    this.time = time || 0.35;
  }

  set(to, time) {
    this.to = to;
    if (time) this.time = time;
  }

  snap(v) {
    if (v !== undefined) this.to = v;
    this.v = this.to;
    this.vel = 0;
  }

  /** Advances by dt seconds. Returns true while still moving. */
  step(dt) {
    const d = this.v - this.to;
    if (Math.abs(d) < 0.0002 && Math.abs(this.vel) < 0.001) {
      this.v = this.to;
      this.vel = 0;
      return false;
    }
    const w = 2 / this.time;
    const x = w * dt;
    const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const tmp = (this.vel + w * d) * dt;
    this.vel = (this.vel - w * tmp) * e;
    this.v = this.to + (d + tmp) * e;
    return true;
  }
}
