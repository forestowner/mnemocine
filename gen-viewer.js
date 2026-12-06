/* Interactive viewer for generated shapes — the "3D" button's counterpart
   to the Sketchfab embed, in plain WebGL (no library).

   It opens on the still's own camera and colours (generators.js captures
   the geometry in that view), then: drag to orbit, scroll or pinch to zoom,
   double-click to return to the still's view. Four-dimensional polytopes
   keep turning slowly through the fourth dimension while you orbit them,
   which is the part a still can't show. */

"use strict";

const GV_MESH_VS = `
attribute vec3 aPos; attribute vec3 aNrm; attribute vec3 aCol;
uniform mat3 uRot; uniform mat4 uProj; uniform float uDist; uniform vec2 uOff;
varying vec3 vN; varying vec3 vC;
void main() {
  vN = uRot * aNrm;
  vC = aCol;
  gl_Position = uProj * vec4(uRot * aPos - vec3(0.0, 0.0, uDist), 1.0);
  gl_Position.xy += uOff * gl_Position.w;
}`;

/* same lamp as the canvas renderer: two-sided Lambert plus a highlight,
   fixed relative to the viewer, so orbiting turns the object under it */
const GV_MESH_FS = `
precision highp float;
varying vec3 vN; varying vec3 vC;
uniform vec3 uL; uniform vec3 uH; uniform float uGloss;
void main() {
  vec3 n = normalize(vN);
  float d = abs(dot(n, uL));
  float s = pow(abs(dot(n, uH)), 40.0) * uGloss;
  gl_FragColor = vec4(min(vC * (0.16 + 0.84 * pow(d, 0.85)) + s, 1.0), 1.0);
}`;

/* WebGL lines are one pixel wide everywhere, so each segment is a
   screen-facing quad, widened in the vertex shader */
const GV_LINE_VS = `
attribute vec3 aA; attribute vec3 aB; attribute vec2 aSide; attribute vec3 aCol; attribute float aW;
uniform mat3 uRot; uniform mat4 uProj; uniform float uDist; uniform vec2 uHalf; uniform float uPx;
uniform vec2 uOff;
varying vec3 vC; varying float vZ;
void main() {
  vec3 va = uRot * aA - vec3(0.0, 0.0, uDist);
  vec3 vb = uRot * aB - vec3(0.0, 0.0, uDist);
  vec4 ca = uProj * vec4(va, 1.0);
  vec4 cb = uProj * vec4(vb, 1.0);
  vec2 dir = cb.xy / cb.w * uHalf - ca.xy / ca.w * uHalf;
  float len = length(dir);
  dir = len > 1e-5 ? dir / len : vec2(1.0, 0.0);
  vec4 c = mix(ca, cb, aSide.y);
  c.xy += vec2(-dir.y, dir.x) * aSide.x * 0.5 * aW * uPx / uHalf * c.w;
  vC = aCol;
  vZ = mix(va.z, vb.z, aSide.y);
  c.xy += uOff * c.w;
  gl_Position = c;
}`;

/* depth cue: the far side of a wireframe fades towards the background,
   as it does in the stills */
const GV_LINE_FS = `
precision highp float;
varying vec3 vC; varying float vZ;
uniform vec3 uBg; uniform float uDist; uniform float uFog; uniform float uAlpha;
void main() {
  float far = clamp((-vZ - (uDist - 1.0)) / 2.0, 0.0, 1.0);
  gl_FragColor = vec4(mix(vC, uBg, far * uFog), uAlpha);
}`;

const GV_POINT_VS = `
attribute vec3 aPos; attribute vec3 aCol; attribute float aSize;
uniform mat3 uRot; uniform mat4 uProj; uniform float uDist; uniform float uPx; uniform vec2 uOff;
varying vec3 vC; varying float vZ;
void main() {
  vec3 v = uRot * aPos - vec3(0.0, 0.0, uDist);
  vC = aCol; vZ = v.z;
  gl_Position = uProj * vec4(v, 1.0);
  gl_Position.xy += uOff * gl_Position.w;
  gl_PointSize = aSize * uPx;
}`;

const GV_POINT_FS = `
precision highp float;
varying vec3 vC; varying float vZ;
uniform vec3 uBg; uniform float uDist; uniform float uFog;
void main() {
  if (length(gl_PointCoord - 0.5) > 0.5) discard;
  float far = clamp((-vZ - (uDist - 1.0)) / 2.0, 0.0, 1.0);
  gl_FragColor = vec4(mix(vC, uBg, far * uFog), 1.0);
}`;

/* ---- implicit surfaces: raymarched per pixel, no mesh ----
   The field F is not a true distance (a gyroid's value isn't the distance
   to the gyroid), so each step is F/|grad F| — a distance estimate —
   clamped, and the crossing is pinned by bisection once F changes sign. */
const GV_SDF_VS = `attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const gvSdfFS = (field) => `
precision highp float;
uniform vec2 uRes; uniform float uF; uniform float uAspect; uniform vec2 uOff;
uniform mat3 uM; uniform vec3 uO;
uniform vec3 uS0; uniform vec3 uS1; uniform vec3 uS2;
uniform vec3 uL; uniform vec3 uH; uniform vec3 uAxis;
uniform float uGloss; uniform float uRadial; uniform float uBound; uniform float uBall;
uniform vec2 uTone;
const float PHI = 1.6180339887;
float smax(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return max(a, b) + h * h * k * 0.25;
}
${field}
vec3 ramp(float t) {
  t = clamp(t, 0.0, 1.0);
  return t < 0.5 ? mix(uS0, uS1, t * 2.0) : mix(uS1, uS2, t * 2.0 - 1.0);
}
/* value and gradient from four samples on a tetrahedron */
vec4 FG(vec3 p, float h) {
  vec2 k = vec2(1.0, -1.0);
  float a = F(p + k.xyy * h), b = F(p + k.yyx * h), c = F(p + k.yxy * h), d = F(p + k.xxx * h);
  return vec4((k.xyy * a + k.yyx * b + k.yxy * c + k.xxx * d) / (4.0 * h), (a + b + c + d) * 0.25);
}
bool domain(vec3 o, vec3 d, out float t0, out float t1) {
  if (uBall > 0.5) {
    float b = dot(o, d), c = dot(o, o) - uBound * uBound, h = b * b - c;
    if (h < 0.0) return false;
    h = sqrt(h); t0 = -b - h; t1 = -b + h;
    return t1 > 0.0;
  }
  vec3 inv = 1.0 / d, a = (-uBound - o) * inv, b = (uBound - o) * inv;
  vec3 lo = min(a, b), hi = max(a, b);
  t0 = max(max(lo.x, lo.y), lo.z); t1 = min(min(hi.x, hi.y), hi.z);
  return t1 > max(t0, 0.0);
}
void main() {
  vec2 ndc = gl_FragCoord.xy / uRes * 2.0 - 1.0 - uOff;
  vec3 d = normalize(uM * vec3(ndc.x * uAspect / uF, ndc.y / uF, -1.0));
  vec3 o = uO;
  float t0, t1;
  if (!domain(o, d, t0, t1)) discard;
  float h = uBound * 0.0015;
  float t = max(t0, 0.0);
  vec4 fg = FG(o + d * t, h);
  float pf = fg.w, pt = t;
  bool hit = false;
  for (int i = 0; i < 600; i++) {
    t += clamp(abs(fg.w) / max(length(fg.xyz), 1e-4) * 0.5, uBound * 0.0015, uBound * 0.04);
    if (t > t1) break;
    fg = FG(o + d * t, h);
    if (fg.w * pf < 0.0) { hit = true; break; }
    pf = fg.w; pt = t;
  }
  if (!hit) discard;
  float a = pt, b = t, fa = pf;
  for (int i = 0; i < 16; i++) {
    float m = 0.5 * (a + b), fm = F(o + d * m);
    if (fm * fa > 0.0) { a = m; fa = fm; } else { b = m; }
  }
  vec3 p = o + d * (0.5 * (a + b));
  // normal into view space (M is a scaled rotation: its transpose inverts it)
  vec3 n = normalize(normalize(FG(p, h * 0.5).xyz) * uM);
  float v = uRadial > 0.5 ? length(p) : dot(p, uAxis);
  vec3 base = ramp(0.1 + 0.85 * (v - uTone.x) / max(uTone.y - uTone.x, 1e-6));
  float diff = abs(dot(n, uL));
  float spec = pow(abs(dot(n, uH)), 40.0) * uGloss;
  gl_FragColor = vec4(min(base * (0.16 + 0.84 * pow(diff, 0.85)) + spec, 1.0), 1.0);
}`;

/* the gvRenderer API, for a raymarched field */
function gvSdfRenderer(gl, scene, light) {
  const sd = scene.sdf;
  let prog;
  try {
    prog = gvProgram(gl, GV_SDF_VS, gvSdfFS(sd.glsl));
  } catch (err) {
    console.warn("3D renderer (field):", err);
    return null;
  }
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const bg = gvRgb(scene.pal.bgRgb);
  const stops = scene.pal.rgb.map(gvRgb);
  const C = sd.columns;
  // A = Rcam^T · flip-z: from the still's (z-flipped) camera space to model space
  const A = (i, j) => C[i][j] * (j === 2 ? -1 : 1);
  const R0 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);

  const draw = (w, h, R, zoom = 1, fit = null) => {
    gl.viewport(0, 0, w, h);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    const aspect = w / h;
    const sphere = 0.82 * Math.sqrt(GV_DIST * GV_DIST - 1) * zoom;
    const f = fit ? fit.f : aspect >= 1 ? sphere : sphere * aspect;
    const off = fit ? fit.off : [0, 0];
    // view -> model: p = c + M (q + D z), M = maxR · A · R^T
    const M = new Float32Array(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      let v = 0;
      for (let k = 0; k < 3; k++) v += A(i, k) * R[k * 3 + j];
      M[j * 3 + i] = sd.maxR * v;
    }
    const O = [0, 1, 2].map((i) => sd.center[i] + GV_DIST * M[6 + i]);
    const { p, loc } = prog;
    gl.useProgram(p);
    gl.uniform2f(loc.uRes, w, h);
    gl.uniform1f(loc.uF, f);
    gl.uniform1f(loc.uAspect, aspect);
    gl.uniform2f(loc.uOff, off[0], off[1]);
    gl.uniformMatrix3fv(loc.uM, false, M);
    gl.uniform3fv(loc.uO, O);
    gl.uniform3fv(loc.uS0, stops[0]);
    gl.uniform3fv(loc.uS1, stops[1]);
    gl.uniform3fv(loc.uS2, stops[2]);
    gl.uniform3fv(loc.uL, light.L);
    gl.uniform3fv(loc.uH, light.H);
    gl.uniform3fv(loc.uAxis, sd.axis);
    gl.uniform1f(loc.uGloss, sd.gloss);
    gl.uniform1f(loc.uRadial, sd.radial ? 1 : 0);
    gl.uniform1f(loc.uBound, sd.bound);
    gl.uniform1f(loc.uBall, sd.ball ? 1 : 0);
    gl.uniform2f(loc.uTone, sd.tone[0], sd.tone[1]);
    const offB = gvBind(gl, prog, quad, [["aPos", 2]]);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    offB();
  };

  const fitStill = (w, h, frame) => {
    const aspect = w / h;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const q of scene.points) {
      const k = 1 / (GV_DIST - q[2]);
      x0 = Math.min(x0, q[0] * k); x1 = Math.max(x1, q[0] * k);
      y0 = Math.min(y0, q[1] * k); y1 = Math.max(y1, q[1] * k);
    }
    const f = Math.min((2 * frame * aspect) / (x1 - x0 || 1), (2 * frame) / (y1 - y0 || 1));
    return { f, off: [-((x0 + x1) / 2) * (f / aspect), -((y0 + y1) / 2) * f] };
  };

  return {
    draw, fitStill, R0, fourD: null, update4D() {}, mode: "3d", advance4D() {},
    destroy() { gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}

const GV_DIST = 3.4;            // eye distance, in shape radii — as the stills
const GV_LIGHT = [-0.45, 0.6, 0.65];

function gvProgram(gl, vs, fs) {
  const make = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  };
  const p = gl.createProgram();
  gl.attachShader(p, make(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const loc = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
  for (let i = 0; i < n; i++) {
    const a = gl.getActiveAttrib(p, i);
    loc[a.name] = gl.getAttribLocation(p, a.name);
  }
  const u = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < u; i++) {
    const a = gl.getActiveUniform(p, i);
    loc[a.name] = gl.getUniformLocation(p, a.name);
  }
  return { p, loc };
}

/* bind interleaved float attributes: layout = [[name, size], ...] */
function gvBind(gl, prog, buf, layout) {
  const stride = layout.reduce((s, [, n]) => s + n, 0) * 4;
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  let off = 0;
  for (const [name, size] of layout) {
    const l = prog.loc[name];
    if (l !== undefined && l >= 0) {
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride, off);
    }
    off += size * 4;
  }
  return () => {
    for (const [name] of layout) {
      const l = prog.loc[name];
      if (l !== undefined && l >= 0) gl.disableVertexAttribArray(l);
    }
  };
}

/* 3x3 matrices, column-major (GLSL order) */
const m3mul = (a, b) => {
  const o = new Float32Array(9);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) {
    o[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2];
  }
  return o;
};
const m3axis = (x, y, z, ang) => {
  const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
  return new Float32Array([
    t * x * x + c, t * x * y + s * z, t * x * z - s * y,
    t * x * y - s * z, t * y * y + c, t * y * z + s * x,
    t * x * z + s * y, t * y * z - s * x, t * z * z + c,
  ]);
};

/* flat or smooth normals for a triangle soup. Marching-tetrahedra output
   has no consistent winding, so a vertex's neighbours are flipped to
   agree with it before averaging (the shading is two-sided anyway). */
function gvNormals(pos, smooth) {
  const nT = pos.length / 9;
  const face = new Float32Array(nT * 3);
  for (let t = 0; t < nT; t++) {
    const o = t * 9;
    const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
    const vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    face[t * 3] = nx / l; face[t * 3 + 1] = ny / l; face[t * 3 + 2] = nz / l;
  }
  const out = new Float32Array(nT * 9);
  if (!smooth) {
    for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) {
      out.set(face.subarray(t * 3, t * 3 + 3), t * 9 + k * 3);
    }
    return out;
  }
  const key = (i) => `${Math.round(pos[i] * 2e4)},${Math.round(pos[i + 1] * 2e4)},${Math.round(pos[i + 2] * 2e4)}`;
  const acc = new Map();
  for (let t = 0; t < nT; t++) {
    for (let k = 0; k < 3; k++) {
      const kk = key(t * 9 + k * 3);
      let a = acc.get(kk);
      if (!a) { a = [0, 0, 0]; acc.set(kk, a); }
      const sgn = a[0] * face[t * 3] + a[1] * face[t * 3 + 1] + a[2] * face[t * 3 + 2] < 0 ? -1 : 1;
      a[0] += sgn * face[t * 3]; a[1] += sgn * face[t * 3 + 1]; a[2] += sgn * face[t * 3 + 2];
    }
  }
  for (let t = 0; t < nT; t++) {
    for (let k = 0; k < 3; k++) {
      const a = acc.get(key(t * 9 + k * 3));
      // keep the facet's own normal across creases sharper than ~70°
      const f = face.subarray(t * 3, t * 3 + 3);
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      const d = (a[0] * f[0] + a[1] * f[1] + a[2] * f[2]) / l;
      // turn the shared normal to this facet's side: with mixed signs at
      // its corners, the interpolated normal passes through zero mid-face
      // and paints false creases and highlights
      const sg = d < 0 ? -1 : 1;
      const n = Math.abs(d) > 0.35 ? [sg * a[0] / l, sg * a[1] / l, sg * a[2] / l] : f;
      out.set(n, t * 9 + k * 3);
    }
  }
  return out;
}

const gvRgb = (c) => [c[0] / 255, c[1] / 255, c[2] / 255];

/* The WebGL side, shared by the interactive viewer and by the stills:
   uploads a captured scene and draws it from any rotation R (column-major
   3x3) and zoom. `fit` overrides the default framing with an explicit
   focal length and screen offset. Returns null without WebGL. */
function gvRenderer(canvas, scene) {
  const gl = canvas.getContext("webgl", { antialias: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  if (scene.sdf) {
    const l = Math.hypot(...GV_LIGHT);
    const L = GV_LIGHT.map((x) => x / l);
    const hv = [L[0], L[1], L[2] + 1], hl = Math.hypot(...hv);
    return gvSdfRenderer(gl, scene, { L, H: hv.map((x) => x / hl) });
  }

  let progs;
  try {
    progs = {
      mesh: gvProgram(gl, GV_MESH_VS, GV_MESH_FS),
      line: gvProgram(gl, GV_LINE_VS, GV_LINE_FS),
      point: gvProgram(gl, GV_POINT_VS, GV_POINT_FS),
    };
  } catch (err) {
    console.warn("3D renderer:", err);
    return null;
  }

  const pal = scene.pal;
  const bg = gvRgb(pal.bgRgb);

  /* ---- geometry ---- */
  let meshBuf = null, meshCount = 0;
  let lineBuf = gl.createBuffer(), lineCount = 0;
  let pointBuf = null, pointCount = 0;
  let radius = 1;

  const lineVerts = (segs) => {
    // per segment two triangles: (side, t) corners
    const C = [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]];
    const out = new Float32Array(segs.length * 6 * 12);
    let o = 0;
    for (const s of segs) {
      for (const [side, t] of C) {
        out[o++] = s.a[0]; out[o++] = s.a[1]; out[o++] = s.a[2];
        out[o++] = s.b[0]; out[o++] = s.b[1]; out[o++] = s.b[2];
        out[o++] = side; out[o++] = t;
        out[o++] = s.col[0]; out[o++] = s.col[1]; out[o++] = s.col[2];
        out[o++] = s.width;
      }
    }
    return out;
  };

  let R0;
  let fog = 0.45;
  let fourD = null;
  const points = []; // normalised vertices, for framing stills

  if (scene.mode === "4d") {
    // the viewer re-projects V4 -> 3D every frame; start on the still's view
    const cols = scene.columns;
    R0 = new Float32Array([cols[0][0], cols[0][1], -cols[0][2],
                           cols[1][0], cols[1][1], -cols[1][2],
                           cols[2][0], cols[2][1], -cols[2][2]]);
    radius = 0.5; // max of |xyz| / (2.3 - w) on the unit 3-sphere is 0.48
    fourD = { V: scene.V4, edges: scene.edges, thin: scene.thin, a: 0, b: 0, center: scene.center };
    pointBuf = gl.createBuffer();
    fog = 0.6;
  } else {
    R0 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    let maxR = 1e-9;
    for (let i = 0; i < scene.tris.length; i += 4) {
      for (let k = 0; k < 3; k++) maxR = Math.max(maxR, Math.hypot(...scene.tris[i + k]));
    }
    for (const l of scene.lines) maxR = Math.max(maxR, Math.hypot(...l.a), Math.hypot(...l.b));
    radius = maxR;
    const nT = scene.tris.length / 4;
    if (nT) {
      const pos = new Float32Array(nT * 9);
      const col = new Float32Array(nT * 9);
      for (let t = 0; t < nT; t++) {
        const c = gvRgb(scene.tris[t * 4 + 3]);
        for (let k = 0; k < 3; k++) {
          const v = scene.tris[t * 4 + k].map((x) => x / maxR);
          pos.set(v, t * 9 + k * 3);
          if (k === 0) points.push(v);
          col.set(c, t * 9 + k * 3);
        }
      }
      // exact normals when the generator supplied them (implicit surfaces)
      let nrm;
      if (scene.nrm && scene.nrm.length === nT * 3) {
        nrm = new Float32Array(nT * 9);
        scene.nrm.forEach((n, i) => nrm.set(n, i * 3));
      } else {
        nrm = gvNormals(pos, scene.smooth);
      }
      const inter = new Float32Array(nT * 3 * 9);
      for (let v = 0; v < nT * 3; v++) {
        inter.set(pos.subarray(v * 3, v * 3 + 3), v * 9);
        inter.set(nrm.subarray(v * 3, v * 3 + 3), v * 9 + 3);
        inter.set(col.subarray(v * 3, v * 3 + 3), v * 9 + 6);
      }
      meshBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, meshBuf);
      gl.bufferData(gl.ARRAY_BUFFER, inter, gl.STATIC_DRAW);
      meshCount = nT * 3;
    }
    if (scene.lines.length) {
      const segs = scene.lines.map((l) => ({
        a: l.a.map((x) => x / maxR), b: l.b.map((x) => x / maxR), col: gvRgb(l.col), width: l.width,
      }));
      for (const sg of segs) points.push(sg.a, sg.b);
      gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf);
      gl.bufferData(gl.ARRAY_BUFFER, lineVerts(segs), gl.STATIC_DRAW);
      lineCount = segs.length * 6;
      // a pure wireframe or fibration reads by depth; outlines on solids don't
      fog = meshCount ? 0 : 0.5;
    }
  }

  /* one frame of the 4D turn: rotate in the xw and yw planes, project
     stereographically like the still, recolour by w */
  const update4D = () => {
    const { V, edges, thin, a, b, center } = fourD;
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    const P = [], W = [];
    for (const v of V) {
      let x = v[0] * ca - v[3] * sa, w = v[0] * sa + v[3] * ca;
      const y = v[1] * cb - w * sb; w = v[1] * sb + w * cb;
      const k = 1 / (2.3 - w);
      P.push([(x * k - center[0]) / radius, (y * k - center[1]) / radius,
              (v[2] * k - center[2]) / radius]);
      W.push(w);
    }
    const colW = (w) => gvRgb(ramp(pal, 0.15 + 0.8 * ((w + 1) / 2)));
    const segs = edges.map(([i, j]) => ({
      a: P[i], b: P[j], col: colW((W[i] + W[j]) / 2), width: 5 * thin,
    }));
    gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf);
    gl.bufferData(gl.ARRAY_BUFFER, lineVerts(segs), gl.DYNAMIC_DRAW);
    lineCount = segs.length * 6;
    const pts = new Float32Array(V.length * 7);
    V.forEach((_, k) => {
      pts.set(P[k], k * 7);
      pts.set(colW(W[k]), k * 7 + 3);
      pts[k * 7 + 6] = 13 * thin;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, pointBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pts, gl.DYNAMIC_DRAW);
    pointCount = V.length;
  };

  const Hl = (() => {
    const l = Math.hypot(...GV_LIGHT);
    const L = GV_LIGHT.map((x) => x / l);
    const h = [L[0], L[1], L[2] + 1];
    const hl = Math.hypot(...h);
    return { L, H: h.map((x) => x / hl) };
  })();

  const draw = (w, h, R, zoom = 1, fit = null) => {
    gl.viewport(0, 0, w, h);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    const aspect = w / h;
    // fit a unit sphere at the eye distance to ~82% of the shorter side
    const sphere = 0.82 * Math.sqrt(GV_DIST * GV_DIST - 1) * zoom;
    const f = fit ? fit.f : aspect >= 1 ? sphere : sphere * aspect;
    const offX = fit ? fit.off[0] : 0, offY = fit ? fit.off[1] : 0;
    const near = 0.1, far = 20;
    const proj = new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) / (near - far), -1,
      0, 0, (2 * far * near) / (near - far), 0,
    ]);
    const px = h / GEN_H; // still pixels -> canvas pixels
    if (meshCount) {
      const { p, loc } = progs.mesh;
      gl.useProgram(p);
      gl.uniformMatrix3fv(loc.uRot, false, R);
      gl.uniformMatrix4fv(loc.uProj, false, proj);
      gl.uniform1f(loc.uDist, GV_DIST);
      gl.uniform3fv(loc.uL, Hl.L);
      gl.uniform3fv(loc.uH, Hl.H);
      gl.uniform1f(loc.uGloss, scene.gloss ?? 0.45);
      gl.uniform2f(loc.uOff, offX, offY);
      // push faces back a touch so their outlines win the depth test
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 1);
      const off = gvBind(gl, progs.mesh, meshBuf, [["aPos", 3], ["aNrm", 3], ["aCol", 3]]);
      gl.drawArrays(gl.TRIANGLES, 0, meshCount);
      off();
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    if (lineCount) {
      const { p, loc } = progs.line;
      gl.useProgram(p);
      gl.uniformMatrix3fv(loc.uRot, false, R);
      gl.uniformMatrix4fv(loc.uProj, false, proj);
      gl.uniform1f(loc.uDist, GV_DIST);
      gl.uniform2f(loc.uHalf, w / 2, h / 2);
      gl.uniform1f(loc.uPx, px);
      gl.uniform3fv(loc.uBg, bg);
      gl.uniform1f(loc.uFog, fog);
      gl.uniform2f(loc.uOff, offX, offY);
      gl.uniform1f(loc.uAlpha, scene.alpha || 1);
      /* translucent trajectories (attractors) glow where they're dense:
         blended, so no depth test — the strands are meant to show through */
      if (scene.alpha) {
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
      const off = gvBind(gl, progs.line, lineBuf,
        [["aA", 3], ["aB", 3], ["aSide", 2], ["aCol", 3], ["aW", 1]]);
      gl.drawArrays(gl.TRIANGLES, 0, lineCount);
      off();
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
    }
    if (pointCount) {
      const { p, loc } = progs.point;
      gl.useProgram(p);
      gl.uniformMatrix3fv(loc.uRot, false, R);
      gl.uniformMatrix4fv(loc.uProj, false, proj);
      gl.uniform1f(loc.uDist, GV_DIST);
      gl.uniform1f(loc.uPx, px);
      gl.uniform3fv(loc.uBg, bg);
      gl.uniform1f(loc.uFog, fog);
      gl.uniform2f(loc.uOff, offX, offY);
      const off = gvBind(gl, progs.point, pointBuf, [["aPos", 3], ["aCol", 3], ["aSize", 1]]);
      gl.drawArrays(gl.POINTS, 0, pointCount);
      off();
    }
  };

  if (fourD) update4D();

  /* framing that matches the canvas stills: fit the projected silhouette
     at the opening rotation to `frame` of the canvas, centred */
  const fitStill = (w, h, frame) => {
    const aspect = w / h;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const visit = (px, py, pz) => {
      const x = R0[0] * px + R0[3] * py + R0[6] * pz;
      const y = R0[1] * px + R0[4] * py + R0[7] * pz;
      const z = R0[2] * px + R0[5] * py + R0[8] * pz;
      const k = 1 / (GV_DIST - z);
      x0 = Math.min(x0, x * k); x1 = Math.max(x1, x * k);
      y0 = Math.min(y0, y * k); y1 = Math.max(y1, y * k);
    };
    for (const p of points) visit(p[0], p[1], p[2]);
    const f = Math.min((2 * frame * aspect) / (x1 - x0 || 1), (2 * frame) / (y1 - y0 || 1));
    return { f, off: [-((x0 + x1) / 2) * (f / aspect), -((y0 + y1) / 2) * f] };
  };

  return {
    draw, fitStill, R0, fourD, update4D, mode: scene.mode,
    advance4D(dt) { fourD.a += dt * 0.35; fourD.b += dt * 0.21; update4D(); },
    destroy() { gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}

/* Interactive viewer for a "gen:" src. Returns
   { el, snapshot(w, h) → Promise<Image>, destroy() }, or null when the
   shape is flat or the browser has no WebGL. */
function openGeneratedViewer(src) {
  const scene = captureGenerated(src);
  if (!scene) return null;

  /* layout essentials are inline, not only in style.css: if a cached
     stylesheet lacks them, the canvas's pixel size becomes the box's size
     and every resize doubles it */
  const el = document.createElement("div");
  el.className = "viewer gen-viewer";
  el.style.cssText = "position:absolute;inset:0;overflow:hidden";
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
  el.append(canvas);
  const hint = document.createElement("p");
  hint.className = "viewer-hint";
  hint.textContent = scene.mode === "4d"
    ? "drag to orbit · scroll to zoom · it turns through the 4th dimension on its own"
    : "drag to orbit · scroll to zoom · double-click to reset";
  el.append(hint);

  const rd = gvRenderer(canvas, scene);
  if (!rd) return null;
  const { R0, fourD } = rd;
  let R = R0.slice();
  let zoom = 1;
  const draw = (w = canvas.width, h = canvas.height) => rd.draw(w, h, R, zoom);

  /* ---- loop: redraw on demand, continuously only for the 4D turn ---- */
  let dirty = true, raf = 0, alive = true, last = performance.now();
  const frame = (now) => {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (fourD) {
      rd.advance4D(dt);
      dirty = true;
    }
    if (dirty) { draw(); dirty = false; }
    raf = requestAnimationFrame(frame);
  };

  const resize = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.min(4096, Math.max(1, Math.round(el.clientWidth * dpr)));
    const h = Math.min(4096, Math.max(1, Math.round(el.clientHeight * dpr)));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      // draw now rather than on the next animation frame, which a hidden
      // tab may never deliver
      draw();
      dirty = false;
    }
  };
  const ro = new ResizeObserver(resize);
  ro.observe(el);

  /* ---- input ---- */
  const pointers = new Map();
  let pinch = 0;
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    hint.classList.add("gone");
    e.preventDefault();
  });
  canvas.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const cur = [e.clientX, e.clientY];
    pointers.set(e.pointerId, cur);
    if (pointers.size === 2) {
      const [p, q] = [...pointers.values()];
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (pinch) zoom = Math.min(5, Math.max(0.4, zoom * (d / pinch)));
      pinch = d;
      dirty = true;
      return;
    }
    const dx = cur[0] - prev[0], dy = cur[1] - prev[1];
    if (!dx && !dy) return;
    // trackball: turn about the screen axis perpendicular to the drag
    const ang = (Math.hypot(dx, dy) / Math.max(200, el.clientHeight)) * Math.PI;
    const l = Math.hypot(dx, dy);
    R = m3mul(m3axis(dy / l, dx / l, 0, ang), R);
    dirty = true;
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    hint.classList.add("gone");
    zoom = Math.min(5, Math.max(0.4, zoom * Math.exp(-e.deltaY * 0.0015)));
    dirty = true;
  }, { passive: false });
  canvas.addEventListener("dblclick", (e) => {
    e.preventDefault();
    R = R0.slice();
    zoom = 1;
    dirty = true;
  });
  setTimeout(() => hint.classList.add("gone"), 3500);

  raf = requestAnimationFrame(frame);

  return {
    el,
    /* the current view at export size, as an Image */
    snapshot(w, h) {
      const keep = [canvas.width, canvas.height];
      canvas.width = w;
      canvas.height = h;
      draw(w, h);
      const url = canvas.toDataURL("image/jpeg", 0.92);
      canvas.width = keep[0];
      canvas.height = keep[1];
      draw();
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });
    },
    destroy() {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      rd.destroy();
    },
  };
}

/* A still of a generated 3D shape through WebGL, framed like the canvas
   renderer. The canvas painter's algorithm sorts whole triangles, which
   cannot resolve faces that pass through each other (compounds,
   self-intersecting surfaces) — it staircases the overlaps. A depth buffer
   resolves them per pixel. Returns a data URL, or null to fall back. */
function renderGeneratedGL(src, W, H) {
  const scene = captureGenerated(src);
  if (!scene || (!scene.tris.length && !scene.sdf)) return null; // lines-only stills stay on canvas
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const rd = gvRenderer(canvas, scene);
  if (!rd) return null;
  try {
    rd.draw(W, H, rd.R0, 1, rd.fitStill(W, H, scene.frame || 0.78));
    return canvas.toDataURL("image/jpeg", 0.9);
  } finally {
    rd.destroy();
  }
}
