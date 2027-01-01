/* Procedural mathematics — the "Generated" source.

   Much of the Geometry group barely exists in the archives: Commons holds
   21 Riemann-surface images, 15 parametric surfaces, 12 Peano curves. These
   objects are formulas, so they are rendered here instead — parametric
   surfaces with lighting, 4D polytopes in projection, escape-time fractals,
   L-system curves, strange attractors, hyperbolic tilings.

   An item's image is the string "gen:<kind>:<seed>". Every random choice
   (palette, parameters, camera) comes from a generator seeded with that
   number, so the same string always renders the same picture — which is
   what lets history and downloads recall a generated image exactly without
   storing its pixels. Nothing in here may call Math.random. */

"use strict";

const GEN_W = 1200;
const GEN_H = 900;

function seededRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const genPick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);

/* ---------- palettes ---------- */

const GEN_PALETTES = [
  { bg: "#0e1014", stops: ["#1b3a6b", "#3fa7c9", "#f2e8cf"] },
  { bg: "#f1ede4", stops: ["#2b2d42", "#8d99ae", "#d63c3c"] },
  { bg: "#111010", stops: ["#5f0f40", "#e36414", "#fbbf5a"] },
  { bg: "#e9eef1", stops: ["#1d3557", "#457b9d", "#a8dadc"] },
  { bg: "#15120f", stops: ["#3a342d", "#8c8a84", "#e3d2bd"] },
  { bg: "#0b132b", stops: ["#1c2541", "#5bc0be", "#e0fbfc"] },
  { bg: "#f4f1ea", stops: ["#264653", "#2a9d8f", "#e9c46a"] },
  { bg: "#120d17", stops: ["#3c1a5b", "#c2549b", "#ffd6a5"] },
].map((p) => ({
  ...p,
  rgb: p.stops.map((h) => {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }),
  bgRgb: (() => {
    const n = parseInt(p.bg.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  })(),
}));

function ramp(pal, t) {
  t = clamp01(t);
  const s = pal.rgb;
  const x = t * (s.length - 1);
  const i = Math.min(s.length - 2, Math.floor(x));
  const f = x - i;
  return [lerp(s[i][0], s[i + 1][0], f), lerp(s[i][1], s[i + 1][1], f),
          lerp(s[i][2], s[i + 1][2], f)];
}

/* 256-entry lookup that runs up the ramp and back down, so a cycling
   index (fractal bands) never jumps from the last colour to the first */
function cycleLut(pal) {
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    const c = ramp(pal, 1 - Math.abs(2 * t - 1));
    lut[i * 3] = c[0]; lut[i * 3 + 1] = c[1]; lut[i * 3 + 2] = c[2];
  }
  return lut;
}

const rgbStr = (c, a = 1) =>
  `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;

/* ---------- vector helpers ---------- */

const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vcross = (a, b) =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vnorm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/* Centre a point cloud, give it a random orientation and a perspective
   camera that fits it to the canvas. Returns project(p) -> [sx, sy, depth]. */
/* pref (optional): { axis, lo, hi } keeps |cos| between the view direction
   and axis within [lo, hi] — e.g. a three-quarter view of a stepped pyramid,
   where the broadest silhouette would be straight down at a plain square */
function makeCamera(points, rng, W, H, fill = 0.36, pref = null) {
  let cx = 0, cy = 0, cz = 0, n = 0;
  for (const p of points) {
    if (!p) continue;
    cx += p[0]; cy += p[1]; cz += p[2]; n++;
  }
  cx /= n || 1; cy /= n || 1; cz /= n || 1;
  const rotation = () => {
    const ax = rng() * Math.PI * 2, ay = rng() * Math.PI * 2, az = rng() * Math.PI * 2;
    const [sx, cxr] = [Math.sin(ax), Math.cos(ax)];
    const [sy, cyr] = [Math.sin(ay), Math.cos(ay)];
    const [sz, czr] = [Math.sin(az), Math.cos(az)];
    return (p) => {
      let x = p[0] - cx, y = p[1] - cy, z = p[2] - cz;
      let t = y * cxr - z * sx; z = y * sx + z * cxr; y = t;
      t = x * cyr + z * sy; z = -x * sy + z * cyr; x = t;
      t = x * czr - y * sz; y = x * sz + y * czr; x = t;
      return [x, y, z];
    };
  };
  /* a random orientation often catches a torus or a band edge-on, which
     reads as a lozenge; of a few candidates keep the broadest silhouette */
  const step = Math.max(1, Math.floor(points.length / 3000));
  let rotate = null, bestArea = -1;
  for (let k = 0; k < (pref ? 14 : 4); k++) {
    const rot = rotation();
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let i = 0; i < points.length; i += step) {
      if (!points[i]) continue;
      const r = rot(points[i]);
      a0 = Math.min(a0, r[0]); a1 = Math.max(a1, r[0]);
      b0 = Math.min(b0, r[1]); b1 = Math.max(b1, r[1]);
    }
    const w = a1 - a0, h = b1 - b0;
    let area = (w * h * Math.min(w, h)) / (Math.max(w, h) || 1); // slender scores low
    if (pref) {
      const a = rot([cx + pref.axis[0], cy + pref.axis[1], cz + pref.axis[2]]);
      const c = Math.abs(a[2]) / (Math.hypot(a[0], a[1], a[2]) || 1);
      if (c < pref.lo || c > pref.hi) area *= 0.02;
      // camera depth grows away from the eye: an axis pointing at the eye
      // (a.z < 0) means the form is seen from the top end of that axis
      if (pref.side === "above" && a[2] > 0) area *= 0.02;
      if (pref.side === "below" && a[2] < 0) area *= 0.02;
    }
    if (area > bestArea) { bestArea = area; rotate = rot; }
  }
  if (pref?.upright) {
    // roll about the view direction so the axis points up the screen
    const a = rotate([cx + pref.axis[0], cy + pref.axis[1], cz + pref.axis[2]]);
    const ps = Math.atan2(a[0], a[1]), cp = Math.cos(ps), sp = Math.sin(ps);
    const base = rotate;
    rotate = (q) => {
      const r = base(q);
      return [r[0] * cp - r[1] * sp, r[0] * sp + r[1] * cp, r[2]];
    };
  }
  let maxR = 1e-9;
  for (const p of points) {
    if (!p) continue;
    const r = rotate(p);
    maxR = Math.max(maxR, Math.hypot(r[0], r[1], r[2]));
  }
  const cam = maxR * 3.4;
  /* fit the projected silhouette, not the bounding sphere — a helicoid or
     a Möbius band seen along its length would otherwise sit tiny in the
     middle of the frame */
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of points) {
    if (!p) continue;
    const r = rotate(p);
    const s = cam / (cam + r[2]);
    x0 = Math.min(x0, r[0] * s); x1 = Math.max(x1, r[0] * s);
    y0 = Math.min(y0, r[1] * s); y1 = Math.max(y1, r[1] * s);
  }
  const frame = Math.min(0.84, Math.max(0.6, fill * 2.15));
  const scale = Math.min((W * frame) / (x1 - x0 || 1), (H * frame) / (y1 - y0 || 1));
  const ox = W / 2 - ((x0 + x1) / 2) * scale, oy = H / 2 + ((y0 + y1) / 2) * scale;
  return {
    rotate,
    project(p) {
      const r = rotate(p);
      const s = cam / (cam + r[2]);
      return [ox + r[0] * scale * s, oy - r[1] * scale * s, r[2], r];
    },
    maxR,
    frame,
    center: [cx, cy, cz],
    // columns of the rotation, so the 3D viewer can open on this view
    columns: [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e) => rotate([cx + e[0], cy + e[1], cz + e[2]])),
  };
}

/* ---------- capture (for the interactive 3D viewer) ----------

   While genCapture is set, the 3D renderers record their geometry in the
   still's camera space instead of drawing it, after consuming exactly the
   same random draws — so the viewer opens on the picture's own view, with
   its colours, and can be rotated from there. z is flipped on the way out
   (canvas depth grows away from the eye; WebGL's grows towards it). */

let genCapture = null;

const capPos = (r) => [r[0], r[1], -r[2]];

function captureTri(a, b, c, col) {
  genCapture.tris.push(capPos(a), capPos(b), capPos(c), col);
}

function captureLine(a, b, col, width) {
  genCapture.lines.push({ a: capPos(a), b: capPos(b), col, width });
}

/* ---------- surfaces ---------- */

function renderSurface(ctx, rng, pal, spec, W, H) {
  // a surface is one parametric patch f, or several (patches) sharing u, v
  const fs = spec.patches || [spec.f];
  const [u0, u1] = spec.u, [v0, v1] = spec.v;
  const nu = spec.nu || 120, nv = spec.nv || 70;
  const grids = [];
  const flat = [];
  for (const f of fs) {
    const grid = [];
    for (let i = 0; i <= nu; i++) {
      const row = [];
      for (let j = 0; j <= nv; j++) {
        let p = f(u0 + ((u1 - u0) * i) / nu, v0 + ((v1 - v0) * j) / nv);
        if (!p || !p.every(Number.isFinite) ||
            Math.abs(p[0]) + Math.abs(p[1]) + Math.abs(p[2]) > 1e4) {
          p = null;
        }
        row.push(p);
        flat.push(p);
      }
      grid.push(row);
    }
    grids.push(grid);
  }
  const camera = makeCamera(flat, rng, W, H, spec.fill || 0.36, spec.view || null);

  const drawn = rng() < 0.15 ? "wire" : rng() < 0.55 ? "bands" : "smooth";
  const style = spec.style || drawn;
  const bandsU = 8 + Math.floor(rng() * 20), bandsV = 4 + Math.floor(rng() * 12);
  const L = vnorm([-0.45, 0.6, -0.65]);
  const Hh = vnorm([L[0], L[1], L[2] - 1]);

  const quads = [];
  let dmin = Infinity, dmax = -Infinity;
  grids.forEach((grid, pi) => {
    const proj = grid.map((row) => row.map((p) => (p ? camera.project(p) : null)));
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const a = proj[i][j], b = proj[i + 1][j], c = proj[i + 1][j + 1], d = proj[i][j + 1];
        if (!a || !b || !c || !d) continue;
        // skip quads torn across a parametric seam or a singularity
        const span = Math.max(Math.abs(a[0] - c[0]) + Math.abs(a[1] - c[1]),
                              Math.abs(b[0] - d[0]) + Math.abs(b[1] - d[1]));
        if (span > Math.min(W, H) * 0.25) continue;
        const n = vnorm(vcross(vsub(c[3], a[3]), vsub(d[3], b[3])));
        const depth = (a[2] + b[2] + c[2] + d[2]) / 4;
        dmin = Math.min(dmin, depth); dmax = Math.max(dmax, depth);
        quads.push({ a, b, c, d, n, depth, i, j, pi });
      }
    }
  });
  const baseOf = (q) => {
    let t;
    if (fs.length > 1) t = 0.1 + 0.8 * ((q.pi + 0.5) / fs.length);
    else if (style === "smooth") t = 0.12 + 0.78 * (q.j / nv);
    else t = 0.1 + 0.8 * (q.i / nu);
    let base = ramp(pal, t);
    if (style === "bands") {
      const k = (Math.floor((q.i / nu) * bandsU) + Math.floor((q.j / nv) * bandsV)) & 1;
      if (k) base = base.map((x) => x * 0.84);
    }
    return base;
  };

  if (genCapture) {
    genCapture.smooth = !spec.flat;
    genCapture.frame = camera.frame;
    for (const q of quads) {
      const base = baseOf(q);
      if (style === "wire") {
        captureLine(q.a[3], q.b[3], base, 1.2);
        captureLine(q.a[3], q.d[3], base, 1.2);
      } else {
        captureTri(q.a[3], q.b[3], q.c[3], base);
        captureTri(q.a[3], q.c[3], q.d[3], base);
      }
    }
    return;
  }

  quads.sort((p, q) => q.depth - p.depth);

  ctx.lineJoin = "round";
  for (const q of quads) {
    const diff = Math.abs(vdot(q.n, L));
    const spec = Math.pow(Math.abs(vdot(q.n, Hh)), 40) * 0.45;
    const shade = 0.16 + 0.84 * Math.pow(diff, 0.85);
    const base = baseOf(q);
    ctx.beginPath();
    ctx.moveTo(q.a[0], q.a[1]);
    ctx.lineTo(q.b[0], q.b[1]);
    ctx.lineTo(q.c[0], q.c[1]);
    ctx.lineTo(q.d[0], q.d[1]);
    ctx.closePath();
    if (style === "wire") {
      const near = 1 - (q.depth - dmin) / (dmax - dmin || 1);
      ctx.strokeStyle = rgbStr(base, 0.2 + 0.7 * near);
      ctx.lineWidth = 0.6 + 1.2 * near;
      ctx.stroke();
    } else {
      const col = base.map((x) => Math.min(255, x * shade + spec * 255));
      ctx.fillStyle = rgbStr(col);
      ctx.fill();
      ctx.strokeStyle = rgbStr(col);   // same colour hides seams between quads
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }
}

/* ---------- triangle meshes (polyhedra, sponges, implicit surfaces) ---------- */

function smoothItemNormals(items) {
  let maxR = 1e-9;
  for (const it of items) maxR = Math.max(maxR, vlen(it.a[3]), vlen(it.b[3]), vlen(it.c[3]));
  const q = 2e4 / maxR;
  const key = (r) => `${Math.round(r[0] * q)},${Math.round(r[1] * q)},${Math.round(r[2] * q)}`;
  const acc = new Map();
  for (const it of items) {
    for (const v of [it.a, it.b, it.c]) {
      const k = key(v[3]);
      let s = acc.get(k);
      if (!s) { s = [0, 0, 0]; acc.set(k, s); }
      // winding is inconsistent, so agree with what is already there
      const sg = vdot(s, it.n) < 0 ? -1 : 1;
      s[0] += sg * it.n[0]; s[1] += sg * it.n[1]; s[2] += sg * it.n[2];
    }
  }
  for (const it of items) {
    let m = [0, 0, 0];
    for (const v of [it.a, it.b, it.c]) {
      const s = acc.get(key(v[3]));
      const sg = vdot(s, it.n) < 0 ? -1 : 1;
      m = vadd(m, vscale(vnorm(s), sg));
    }
    if (vlen(m) > 1e-6) it.n = vnorm(m);
  }
}

/* tris: [{ a, b, c, tone, e }] — e is a bitmask of the triangle's edges
   that are real polygon edges (1 = ab, 2 = bc, 4 = ca) and get outlined */
function renderTris(ctx, rng, pal, tris, W, H, opts = {}) {
  const pts = [];
  for (const t of tris) pts.push(t.a, t.b, t.c);
  const camera = makeCamera(pts, rng, W, H, opts.fill || 0.38, opts.view || null);
  const L = vnorm([-0.45, 0.6, -0.65]);
  const Hh = vnorm([L[0], L[1], L[2] - 1]);
  const items = tris.map((t) => {
    const a = camera.project(t.a), b = camera.project(t.b), c = camera.project(t.c);
    const n = vnorm(vcross(vsub(b[3], a[3]), vsub(c[3], a[3])));
    return { a, b, c, n, depth: (a[2] + b[2] + c[2]) / 3, t };
  });
  const edgeW = opts.edgeWidth ?? 1.6;
  if (genCapture) {
    genCapture.frame = camera.frame;
    // implicit surfaces (no outlines) are curved, so smooth-shade them;
    // polyhedra and sponges keep their flat faces
    genCapture.smooth = edgeW === 0;
    genCapture.gloss = opts.gloss ?? 0.35;
    if (items[0]?.nr) genCapture.nrm = [];
    for (const it of items) {
      const base = ramp(pal, it.t.tone);
      captureTri(it.a[3], it.b[3], it.c[3], base);
      if (it.nr) genCapture.nrm.push(...it.nr.map(capPos));
      const e = it.t.e;
      if (e && edgeW > 0) {
        const dark = base.map((x) => x * 0.42);
        if (e & 1) captureLine(it.a[3], it.b[3], dark, edgeW);
        if (e & 2) captureLine(it.b[3], it.c[3], dark, edgeW);
        if (e & 4) captureLine(it.c[3], it.a[3], dark, edgeW);
      }
    }
    return;
  }
  // curved (implicit) surfaces: light each facet with the average of its
  // corners' shared normals, not its own — marching tetrahedra leaves many
  // thin slivers whose individual normals read as crumpled foil
  if (tris[0]?.na) {
    // exact (gradient) normals from the implicit function, rotated with
    // the camera; the camera's rotate() also re-centres, so undo that
    const rot = (n) => vsub(camera.rotate(vadd(n, camera.center)), camera.rotate(camera.center));
    for (const it of items) {
      it.nr = [rot(it.t.na), rot(it.t.nb), rot(it.t.nc)];
      it.n = vnorm(vadd(vadd(it.nr[0], it.nr[1]), it.nr[2]));
    }
  } else if (edgeW === 0) smoothItemNormals(items);
  items.sort((p, q) => q.depth - p.depth);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const it of items) {
    const diff = Math.abs(vdot(it.n, L));
    const sp = Math.pow(Math.abs(vdot(it.n, Hh)), 30) * (opts.gloss ?? 0.35);
    const shade = 0.18 + 0.82 * diff;
    const col = ramp(pal, it.t.tone).map((x) => Math.min(255, x * shade + sp * 255));
    ctx.beginPath();
    ctx.moveTo(it.a[0], it.a[1]);
    ctx.lineTo(it.b[0], it.b[1]);
    ctx.lineTo(it.c[0], it.c[1]);
    ctx.closePath();
    ctx.fillStyle = rgbStr(col);
    ctx.fill();
    ctx.strokeStyle = rgbStr(col);
    ctx.lineWidth = 0.7;
    ctx.stroke();
    const e = it.t.e;
    if (e && edgeW > 0) {
      ctx.strokeStyle = rgbStr(col.map((x) => x * 0.42));
      ctx.lineWidth = edgeW;
      ctx.beginPath();
      if (e & 1) { ctx.moveTo(it.a[0], it.a[1]); ctx.lineTo(it.b[0], it.b[1]); }
      if (e & 2) { ctx.moveTo(it.b[0], it.b[1]); ctx.lineTo(it.c[0], it.c[1]); }
      if (e & 4) { ctx.moveTo(it.c[0], it.c[1]); ctx.lineTo(it.a[0], it.a[1]); }
      ctx.stroke();
    }
  }
}

const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vscale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const vlen = (a) => Math.hypot(a[0], a[1], a[2]);

/* split triangle abc into n² smaller ones, keeping the edge flags on the
   pieces that lie along flagged edges. Interpenetrating solids (compounds)
   need the finer pieces, or painter's ordering shows the wrong face. */
function subdivideTri(a, b, c, flags, n, tone, out) {
  if (n <= 1) { out.push({ a, b, c, tone, e: flags }); return; }
  const ab = vsub(b, a), ac = vsub(c, a);
  const P = (i, j) => vadd(a, vadd(vscale(ab, i / n), vscale(ac, j / n)));
  for (let i = 0; i < n; i++) {
    for (let j = 0; i + j < n; j++) {
      let e = 0;
      if (j === 0 && flags & 1) e |= 1;
      if (i + j === n - 1 && flags & 2) e |= 2;
      if (i === 0 && flags & 4) e |= 4;
      out.push({ a: P(i, j), b: P(i + 1, j), c: P(i, j + 1), tone, e });
      if (i + j < n - 1) out.push({ a: P(i + 1, j), b: P(i + 1, j + 1), c: P(i, j + 1), tone, e: 0 });
    }
  }
}

/* fan a convex polygon from its centroid; outer edges are outlined */
function polyTris(poly, tone, sub, out) {
  const c = poly.reduce((s, p) => vadd(s, p), [0, 0, 0]).map((x) => x / poly.length);
  for (let k = 0; k < poly.length; k++) {
    subdivideTri(c, poly[k], poly[(k + 1) % poly.length], 2, sub, tone, out);
  }
}

/* convex hull of a small, symmetric point set: every plane through three
   points with all others on one side is a face. Fine for <= 60 points. */
function hullFaces(V) {
  const faces = [];
  const scale = Math.max(...V.map(vlen));
  const eps = 1e-6 * scale;
  for (let i = 0; i < V.length; i++) {
    for (let j = i + 1; j < V.length; j++) {
      for (let k = j + 1; k < V.length; k++) {
        let n = vcross(vsub(V[j], V[i]), vsub(V[k], V[i]));
        if (vlen(n) < 1e-9 * scale * scale) continue;
        n = vnorm(n);
        let d = vdot(n, V[i]);
        let pos = 0, neg = 0;
        for (const p of V) {
          const s = vdot(n, p) - d;
          if (s > eps) pos++; else if (s < -eps) neg++;
          if (pos && neg) break;
        }
        if (pos && neg) continue;
        if (pos) { n = vscale(n, -1); d = -d; }
        if (faces.some((f) => vdot(f.n, n) > 1 - 1e-7)) continue;
        const pts = V.filter((p) => Math.abs(vdot(n, p) - d) < eps * 10);
        const c = pts.reduce((s, p) => vadd(s, p), [0, 0, 0]).map((x) => x / pts.length);
        const u = vnorm(vsub(pts[0], c)), w = vcross(n, u);
        pts.sort((p, q) => Math.atan2(vdot(w, vsub(p, c)), vdot(u, vsub(p, c))) -
                           Math.atan2(vdot(w, vsub(q, c)), vdot(u, vsub(q, c))));
        faces.push({ n, d, pts });
      }
    }
  }
  return faces;
}

function dedupePoints(P) {
  const out = [];
  for (const p of P) if (!out.some((q) => vlen(vsub(p, q)) < 1e-6)) out.push(p);
  return out;
}

function edgePairs(V) {
  let min = Infinity;
  for (let i = 0; i < V.length; i++) {
    for (let j = i + 1; j < V.length; j++) min = Math.min(min, vlen(vsub(V[i], V[j])));
  }
  const E = [];
  for (let i = 0; i < V.length; i++) {
    for (let j = i + 1; j < V.length; j++) {
      if (vlen(vsub(V[i], V[j])) < min * 1.001) E.push([V[i], V[j]]);
    }
  }
  return { E, len: min };
}

const PHI = (1 + Math.sqrt(5)) / 2;
const cyclic = (p) => [p, [p[1], p[2], p[0]], [p[2], p[0], p[1]]];
const signs = (p) => {
  let out = [p];
  for (let k = 0; k < 3; k++) {
    if (p[k] !== 0) out = out.flatMap((q) => [q, q.map((x, m) => (m === k ? -x : x))]);
  }
  return out;
};
const PLATONIC = {
  tetra: { name: "Tetrahedron", p: 3,
    v: () => [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]] },
  cube: { name: "Cube", p: 4, v: () => signs([1, 1, 1]) },
  octa: { name: "Octahedron", p: 3,
    v: () => [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] },
  dodeca: { name: "Dodecahedron", p: 5,
    v: () => [...signs([1, 1, 1]), ...cyclic([0, 1 / PHI, PHI]).flatMap(signs)] },
  icosa: { name: "Icosahedron", p: 3, v: () => cyclic([0, 1, PHI]).flatMap(signs) },
};

/* uniform truncation cuts each edge at t = 1 / (2 + 2cos(pi/p)), so the
   cut p-gons become regular 2p-gons; t = 1/2 is rectification */
function truncatePoints(V, t) {
  const { E } = edgePairs(V);
  return dedupePoints(E.flatMap(([a, b]) => [vadd(a, vscale(vsub(b, a), t)),
                                             vadd(a, vscale(vsub(b, a), 1 - t))]));
}

/* cantellation: push every face outward along its normal by the distance
   that turns each edge into a square */
function expandPoints(V) {
  const faces = hullFaces(V);
  const { len } = edgePairs(V);
  let best = -2;
  for (let i = 1; i < faces.length; i++) best = Math.max(best, vdot(faces[0].n, faces[i].n));
  const k = len / Math.sqrt(2 - 2 * best);
  return dedupePoints(faces.flatMap((f) => f.pts.map((p) => vadd(p, vscale(f.n, k)))));
}

const SOLIDS = [
  ["Tetrahedron", "tetra", ""], ["Cube", "cube", ""], ["Octahedron", "octa", ""],
  ["Dodecahedron", "dodeca", ""], ["Icosahedron", "icosa", ""],
  ["Truncated tetrahedron", "tetra", "t"], ["Truncated cube", "cube", "t"],
  ["Truncated octahedron", "octa", "t"], ["Truncated dodecahedron", "dodeca", "t"],
  ["Truncated icosahedron", "icosa", "t"], ["Cuboctahedron", "cube", "r"],
  ["Icosidodecahedron", "dodeca", "r"], ["Rhombicuboctahedron", "cube", "e"],
  ["Rhombicosidodecahedron", "dodeca", "e"],
];

const SIDE_TONE = { 3: 0.28, 4: 0.52, 5: 0.7, 6: 0.84, 8: 0.92, 10: 0.95 };

function solidPoints(base, op) {
  const B = PLATONIC[base];
  const V = B.v();
  if (op === "t") return truncatePoints(V, 1 / (2 + 2 * Math.cos(Math.PI / B.p)));
  if (op === "r") return truncatePoints(V, 0.5);
  if (op === "e") return expandPoints(V);
  return V;
}

function rotateAbout(p, axis, ang) {
  const k = vnorm(axis), c = Math.cos(ang), s = Math.sin(ang);
  return vadd(vadd(vscale(p, c), vscale(vcross(k, p), s)), vscale(k, vdot(k, p) * (1 - c)));
}

/* first stellation: each face grows a pyramid whose sides lie in the
   planes of its neighbours — the dodecahedron becomes the small stellated
   dodecahedron, the octahedron the stella octangula */
function stellateTris(V, tone, out) {
  const faces = hullFaces(V);
  let best = -2;
  for (let i = 1; i < faces.length; i++) best = Math.max(best, vdot(faces[0].n, faces[i].n));
  const h = faces[0].d / best;
  faces.forEach((f, fi) => {
    const apex = vscale(f.n, h);
    for (let k = 0; k < f.pts.length; k++) {
      subdivideTri(apex, f.pts[k], f.pts[(k + 1) % f.pts.length], 7, 2,
                   tone ?? 0.15 + 0.75 * ((fi * 7) % faces.length) / faces.length, out);
    }
  });
}

function solidTris(V, tone, sub, out) {
  for (const f of hullFaces(V)) polyTris(f.pts, tone ?? SIDE_TONE[f.pts.length] ?? 0.6, sub, out);
}

function midradius(V) {
  const { E } = edgePairs(V);
  return vlen(vscale(vadd(E[0][0], E[0][1]), 0.5));
}

const fitMid = (V, r) => { const s = r / midradius(V); return V.map((p) => vscale(p, s)); };

/* ---------- implicit surfaces: marching tetrahedra ---------- */

const CUBE_CORNERS = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
                      [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
const CUBE_TETS = [[0, 5, 1, 6], [0, 1, 2, 6], [0, 2, 3, 6],
                   [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6]];

function implicitTris(F, bound, N, opts = {}) {
  const n1 = N + 1;
  const step = (2 * bound) / N;
  const coord = (i) => -bound + step * i;
  const vals = new Float32Array(n1 * n1 * n1);
  for (let i = 0; i < n1; i++) for (let j = 0; j < n1; j++) for (let k = 0; k < n1; k++) {
    vals[(i * n1 + j) * n1 + k] = F(coord(i), coord(j), coord(k));
  }

  /* The exact normal of F = 0 is F's gradient — far better than anything
     estimated from the mesh, whose thin sliver facets point every which
     way and showed up as specks, cracks and dimpled caps. */
  const h = step * 0.25;
  const normalAt = (p) => {
    const [x, y, z] = p;
    return vnorm([F(x + h, y, z) - F(x - h, y, z),
                  F(x, y + h, z) - F(x, y - h, z),
                  F(x, y, z + h) - F(x, y, z - h)]);
  };

  /* Vertices are shared through a cache keyed by grid edge, so
     neighbouring tetrahedra use the identical point and normal. (Snapping
     near-corner crossings onto the corner, to kill slivers, was tried:
     it folds tiny triangles over and pits the surface. With gradient
     normals the slivers shade correctly anyway.) */
  const cache = new Map();
  const cornerIdx = (ii, jj, kk) => (ii * n1 + jj) * n1 + kk;
  const vertex = (ga, gb, pa, pb, va, vb) => {
    const t = va / (va - vb);
    const key = Math.min(ga, gb) * n1 * n1 * n1 + Math.max(ga, gb);
    let v = cache.get(key);
    if (!v) {
      const p = [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t,
                 pa[2] + (pb[2] - pa[2]) * t];
      v = { p, n: normalAt(p) };
      cache.set(key, v);
    }
    return v;
  };

  const tris = [];
  const clip = opts.clipR ? opts.clipR * opts.clipR : 0;
  /* cut triangles exactly along the clipping sphere instead of dropping
     whole ones, which left a saw-toothed rim */
  const g = (v) => vdot(v.p, v.p) - clip;
  const cut = (u, w) => {
    const gu = g(u), gw = g(w), t = gu / (gu - gw);
    return { p: vadd(u.p, vscale(vsub(w.p, u.p), t)),
             n: vnorm(vadd(vscale(u.n, 1 - t), vscale(w.n, t))) };
  };
  const emit = (a, b, c) => {
    if (a === b || b === c || a === c) return; // degenerate (vertex on a corner)
    tris.push({ a: a.p, b: b.p, c: c.p, na: a.n, nb: b.n, nc: c.n, tone: 0, e: 0 });
  };
  const push = (a, b, c) => {
    if (clip) {
      const V = [a, b, c];
      const ins = V.filter((v) => g(v) <= 0);
      if (ins.length === 0) return;
      if (ins.length === 1) {
        const i = V.findIndex((v) => g(v) <= 0);
        const p = V[i], q = V[(i + 1) % 3], r = V[(i + 2) % 3];
        emit(p, cut(p, q), cut(p, r));
        return;
      }
      if (ins.length === 2) {
        const o = V.findIndex((v) => g(v) > 0);
        const q = V[(o + 1) % 3], r = V[(o + 2) % 3], out = V[o];
        const qo = cut(q, out), ro = cut(r, out);
        emit(q, r, ro);
        emit(q, ro, qo);
        return;
      }
    }
    emit(a, b, c);
  };

  const P = new Array(4), Vv = new Array(4), G = new Array(4);
  const ev = (a, b) => vertex(G[a], G[b], P[a], P[b], Vv[a], Vv[b]);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
    for (const tet of CUBE_TETS) {
      let inside = 0;
      for (let m = 0; m < 4; m++) {
        const o = CUBE_CORNERS[tet[m]];
        const ii = i + o[0], jj = j + o[1], kk = k + o[2];
        P[m] = [coord(ii), coord(jj), coord(kk)];
        G[m] = cornerIdx(ii, jj, kk);
        Vv[m] = vals[G[m]];
        if (Vv[m] < 0) inside |= 1 << m;
      }
      if (inside === 0 || inside === 15) continue;
      const ins = [0, 1, 2, 3].filter((m) => inside & (1 << m));
      const out = [0, 1, 2, 3].filter((m) => !(inside & (1 << m)));
      if (ins.length === 1 || out.length === 1) {
        const [lone, others] = ins.length === 1 ? [ins[0], out] : [out[0], ins];
        push(ev(lone, others[0]), ev(lone, others[1]), ev(lone, others[2]));
      } else {
        const [a, b] = ins, [c, d] = out;
        const p1 = ev(a, c), p2 = ev(a, d), p3 = ev(b, d), p4 = ev(b, c);
        push(p1, p2, p3);
        push(p1, p3, p4);
      }
    }
  }
  return tris;
}

/* Capture for implicit surfaces: rather than a mesh, hand the viewer the
   field itself (as GLSL) to raymarch per pixel — exact surface, normals and
   colour, nothing to facet. Consumes the same random draws in the same
   order as the canvas path (tone axis, radial flag, camera); the camera is
   fitted to a coarse mesh that exists only for framing. */
const glf = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

function captureImplicit(F, glsl, dom, rng, pal, W, H, fill, gloss, framePts = null) {
  const axis = vnorm([rng() - 0.5, rng() - 0.5, rng() - 0.5]);
  const radial = rng() < 0.4;
  const pts = framePts ||
    implicitTris(F, dom.box, 24, dom.clipR ? { clipR: dom.clipR } : {}).map((t) => t.a);
  const camera = makeCamera(pts, rng, W, H, fill);
  let lo = Infinity, hi = -Infinity;
  for (const q of pts) {
    const v = radial ? vlen(q) : vdot(q, axis);
    lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  genCapture.sdf = {
    glsl, axis, radial, tone: [lo, hi], gloss,
    ball: dom.ball || 0, bound: dom.ball || dom.box,
    columns: camera.columns, center: camera.center, maxR: camera.maxR,
  };
  genCapture.frame = camera.frame;
  genCapture.points = pts.map((q) => capPos(camera.rotate(q)).map((x) => x / camera.maxR));
}

/* polynomial smooth maximum, blending over width k */
function smoothMax(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * k) / 4;
}

/* the triangle count grows with the square of the grid size. WebGL draws
   100k easily (stills and viewer both use it); the canvas fallback is
   slower but still finishes. Past the budget, re-mesh coarser. */
function implicitMesh(F, bound, N, opts) {
  let tris = implicitTris(F, bound, N, opts);
  const MAX = 100000;
  if (tris.length > MAX) {
    tris = implicitTris(F, bound, Math.max(18, Math.floor(N * Math.sqrt(MAX / tris.length))), opts);
  }
  return tris;
}

/* tone each triangle by height along a random axis, or by distance from
   the centre, so the form reads in depth */
function toneTris(tris, rng) {
  const axis = vnorm([rng() - 0.5, rng() - 0.5, rng() - 0.5]);
  const radial = rng() < 0.4;
  let lo = Infinity, hi = -Infinity;
  const val = tris.map((t) => {
    const m = vscale(vadd(vadd(t.a, t.b), t.c), 1 / 3);
    const v = radial ? vlen(m) : vdot(m, axis);
    lo = Math.min(lo, v); hi = Math.max(hi, v);
    return v;
  });
  tris.forEach((t, k) => { t.tone = 0.1 + 0.85 * (val[k] - lo) / (hi - lo || 1); });
  return tris;
}

/* sweep a circle along a space curve */
function tube(curve, radius) {
  return (u, v) => {
    const c = curve(u);
    const T = vnorm(vsub(curve(u + 1e-3), c));
    const up = Math.abs(T[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const N = vnorm(vcross(T, up));
    const B = vcross(T, N);
    const cv = Math.cos(v) * radius, sv = Math.sin(v) * radius;
    return [c[0] + cv * N[0] + sv * B[0], c[1] + cv * N[1] + sv * B[1],
            c[2] + cv * N[2] + sv * B[2]];
  };
}

const TAU = Math.PI * 2;
const { sin, cos, sqrt, log, tan, cosh, sinh, tanh, abs, pow, exp } = Math;

function surfaceKind(name, wiki, build) {
  return {
    name,
    wiki,
    params: build.params || (() => ({})),
    title: build.title || (() => name),
    wikiFor: build.wikiFor,
    view: "3d",
    render(ctx, p, rng, pal, W, H) {
      renderSurface(ctx, rng, pal, build.spec(p), W, H);
    },
  };
}

/* ---------- 4D ---------- */

function render4D(ctx, rng, pal, verts, edges, W, H) {
  let V = verts.map((v) => v.slice());
  for (const [a, b] of [[0, 3], [1, 3], [2, 3], [0, 1], [1, 2], [0, 2]]) {
    const t = rng() * TAU, c = cos(t), s = sin(t);
    V = V.map((v) => {
      const w = v.slice();
      w[a] = v[a] * c - v[b] * s;
      w[b] = v[a] * s + v[b] * c;
      return w;
    });
  }
  const R4 = Math.max(...V.map((v) => Math.hypot(...v)));
  V = V.map((v) => v.map((x) => x / R4));
  const P3 = V.map((v) => {
    const k = 1 / (2.3 - v[3]);
    return [v[0] * k, v[1] * k, v[2] * k];
  });
  const camera = makeCamera(P3, rng, W, H, 0.4);
  if (genCapture) {
    // the viewer re-projects from 4D every frame, so it can keep turning
    // the polytope through the fourth dimension
    Object.assign(genCapture, {
      mode: "4d", V4: V, edges, columns: camera.columns, center: camera.center,
      thin: edges.length > 200 ? 0.4 : edges.length > 60 ? 0.7 : 1,
    });
    return;
  }
  const P = P3.map((p) => camera.project(p));
  const depths = P.map((p) => p[2]);
  const dmin = Math.min(...depths), dmax = Math.max(...depths);
  const near = (d) => 1 - (d - dmin) / (dmax - dmin || 1);

  const E = edges
    .map(([i, j]) => ({ i, j, d: (P[i][2] + P[j][2]) / 2, w: (V[i][3] + V[j][3]) / 2 }))
    .sort((a, b) => b.d - a.d);
  ctx.lineCap = "round";
  const thin = edges.length > 200 ? 0.4 : edges.length > 60 ? 0.7 : 1;
  for (const e of E) {
    const n = near(e.d);
    ctx.strokeStyle = rgbStr(ramp(pal, 0.15 + 0.8 * ((e.w + 1) / 2)), 0.35 + 0.65 * n);
    ctx.lineWidth = (2 + 5.5 * n) * thin;
    ctx.beginPath();
    ctx.moveTo(P[e.i][0], P[e.i][1]);
    ctx.lineTo(P[e.j][0], P[e.j][1]);
    ctx.stroke();
  }
  P.forEach((p, k) => {
    const n = near(p[2]);
    ctx.fillStyle = rgbStr(ramp(pal, 0.15 + 0.8 * ((V[k][3] + 1) / 2)), 0.5 + 0.5 * n);
    ctx.beginPath();
    ctx.arc(p[0], p[1], (3.5 + 6 * n) * thin, 0, TAU);
    ctx.fill();
  });
}

function polytope(name, wiki, vertsFn, isEdge) {
  return {
    name, wiki,
    params: () => ({}),
    title: () => `${name}, rotated in four dimensions`,
    view: "4d",
    render(ctx, p, rng, pal, W, H) {
      const verts = vertsFn();
      const edges = [];
      for (let i = 0; i < verts.length; i++) {
        for (let j = i + 1; j < verts.length; j++) {
          if (isEdge(verts[i], verts[j], i, j)) edges.push([i, j]);
        }
      }
      render4D(ctx, rng, pal, verts, edges, W, H);
    },
  };
}

const d2 = (a, b) => a.reduce((s, x, k) => s + (x - b[k]) ** 2, 0);

/* ---------- escape-time fractals ---------- */

function escapeTime(ctx, pal, W, H, maxIt, coord, step) {
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const lut = cycleLut(pal);
  const [br, bgc, bb] = pal.bgRgb;
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const [mu, inside] = step(...coord(px, py), maxIt);
      const o = (py * W + px) * 4;
      if (inside) {
        d[o] = br; d[o + 1] = bgc; d[o + 2] = bb;
      } else {
        const k = Math.floor((sqrt(mu) * 0.09 * 255) % 256) * 3;
        d[o] = lut[k]; d[o + 1] = lut[k + 1]; d[o + 2] = lut[k + 2];
      }
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function quadraticOrbit(zr, zi, cr, ci, maxIt) {
  let zr2 = zr * zr, zi2 = zi * zi, it = 0;
  while (zr2 + zi2 < 256 && it < maxIt) {
    zi = 2 * zr * zi + ci;
    zr = zr2 - zi2 + cr;
    zr2 = zr * zr; zi2 = zi * zi;
    it++;
  }
  if (it >= maxIt) return [0, true];
  return [it + 1 - log(0.5 * log(zr2 + zi2)) / Math.LN2, false];
}

const MANDEL_SPOTS = [
  ["Seahorse Valley", -0.7436447860, 0.1318252536],
  ["Seahorse Valley", -0.74529, 0.11307],
  ["Elephant Valley", 0.2757, 0.0067],
  ["the western antenna", -1.25066, 0.02012],
  ["a northern bulb", -0.1011, 0.9563],
  ["a mini-brot", -1.7686, 0.0017],
  ["the spiral arms", -0.0452, 0.9868],
];

/* ---------- curves & point processes ---------- */

function lsystem(axiom, rules, iterations, maxLen = 400000) {
  let s = axiom;
  for (let i = 0; i < iterations; i++) {
    let next = "";
    for (const ch of s) {
      next += rules[ch] ?? ch;
      if (next.length > maxLen) return s;
    }
    s = next;
  }
  return s;
}

function drawPath(ctx, pts, pal, W, H, width) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const s = Math.min((W * 0.84) / (maxX - minX || 1), (H * 0.84) / (maxY - minY || 1));
  const ox = W / 2 - ((minX + maxX) / 2) * s, oy = H / 2 - ((minY + maxY) / 2) * s;
  const chunk = Math.max(1, Math.floor(pts.length / 220));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // a negative width is a fraction of one turtle step, so the stroke
  // keeps its proportion to the curve's grid at every order
  ctx.lineWidth = width < 0 ? Math.min(16, Math.max(1.2, -width * s)) : width;
  for (let k = 0; k < pts.length - 1; k += chunk) {
    ctx.strokeStyle = rgbStr(ramp(pal, 0.3 + 0.7 * (k / pts.length)));
    ctx.beginPath();
    ctx.moveTo(pts[k][0] * s + ox, pts[k][1] * s + oy);
    for (let m = k + 1; m <= Math.min(pts.length - 1, k + chunk); m++) {
      ctx.lineTo(pts[m][0] * s + ox, pts[m][1] * s + oy);
    }
    ctx.stroke();
  }
}

function turtle(str, angleDeg, drawChars) {
  const pts = [[0, 0]];
  let x = 0, y = 0, a = 0;
  const da = (angleDeg * Math.PI) / 180;
  for (const ch of str) {
    if (drawChars.includes(ch)) {
      x += cos(a); y += sin(a);
      pts.push([x, y]);
    } else if (ch === "+") a += da;
    else if (ch === "-") a -= da;
  }
  return pts;
}

const CURVES = {
  hilbert: { name: "Hilbert curve", wiki: "Hilbert_curve", axiom: "A",
    rules: { A: "+BF-AFA-FB+", B: "-AF+BFB+FA-" }, angle: 90, draw: "F", iters: [5, 6, 7] },
  peano: { name: "Peano curve", wiki: "Peano_curve", axiom: "X",
    rules: { X: "XFYFX+F+YFXFY-F-XFYFX", Y: "YFXFY-F-XFYFX+F+YFXFY" }, angle: 90,
    draw: "F", iters: [3, 4] },
  dragon: { name: "Dragon curve", wiki: "Dragon_curve", axiom: "FX",
    rules: { X: "X+YF+", Y: "-FX-Y" }, angle: 90, draw: "F", iters: [12, 13, 14] },
  gosper: { name: "Gosper curve", wiki: "Gosper_curve", axiom: "A",
    rules: { A: "A-B--B+A++AA+B-", B: "+A-BB--B-A++A+B" }, angle: 60, draw: "AB",
    iters: [4, 5] },
};

function curveKind(key) {
  const c = CURVES[key];
  return {
    name: c.name, wiki: c.wiki,
    params: (rng) => ({ order: genPick(rng, c.iters) }),
    title: (p) => `${c.name}, order ${p.order}`,
    render(ctx, p, rng, pal, W, H) {
      const pts = turtle(lsystem(c.axiom, c.rules, p.order), c.angle, c.draw);
      drawPath(ctx, pts, pal, W, H, -0.42);
    },
  };
}

/* density image from a point stream, log tone-mapped over the background */
function densityPlot(ctx, pal, W, H, points, bbox, colorOf) {
  const [x0, y0, x1, y1] = bbox;
  const sx = (W * 0.86) / (x1 - x0 || 1), sy = (H * 0.86) / (y1 - y0 || 1);
  const s = Math.min(sx, sy);
  const ox = W / 2 - ((x0 + x1) / 2) * s, oy = H / 2 - ((y0 + y1) / 2) * s;
  const hist = new Float32Array(W * H);
  const tint = new Float32Array(W * H);
  let max = 0;
  points((x, y, t) => {
    const px = Math.floor(x * s + ox), py = Math.floor(y * s + oy);
    if (px < 0 || py < 0 || px >= W || py >= H) return;
    const k = py * W + px;
    hist[k] += 1;
    tint[k] += t;
    if (hist[k] > max) max = hist[k];
  });
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const lmax = log(1 + max);
  const bg = pal.bgRgb;
  for (let k = 0; k < W * H; k++) {
    const v = hist[k] ? pow(log(1 + hist[k]) / lmax, 0.55) : 0;
    const c = colorOf(v, hist[k] ? tint[k] / hist[k] : 0);
    d[k * 4] = lerp(bg[0], c[0], v);
    d[k * 4 + 1] = lerp(bg[1], c[1], v);
    d[k * 4 + 2] = lerp(bg[2], c[2], v);
    d[k * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/* ---------- hyperbolic tiling ---------- */

function hyperbolicTiling(ctx, rng, pal, W, H, p, q) {
  const A = Math.PI / p, B = Math.PI / q;
  // the fundamental triangle has angles pi/p at the origin, pi/2 on the
  // x-axis and pi/q where its third side — a circle orthogonal to the unit
  // circle, centred at (D, 0) with radius R — meets the ray at angle A
  const den = sqrt(cos(B) ** 2 - sin(A) ** 2);
  const R = sin(A) / den, D = cos(B) / den;
  const shiftR = rng() * 0.55, shiftT = rng() * TAU;
  const ar = shiftR * cos(shiftT), ai = shiftR * sin(shiftT);
  const rot = rng() * TAU;
  const rad = Math.min(W, H) * 0.47;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const c0 = ramp(pal, 0.22), c1 = ramp(pal, 0.78), edge = pal.rgb[0], bg = pal.bgRgb;
  const px1 = 1 / rad;
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const o = (py * W + px) * 4;
      let zr = (px - W / 2) / rad, zi = (py - H / 2) / rad;
      const r2 = zr * zr + zi * zi;
      d[o + 3] = 255;
      if (r2 >= 1) {
        const rim = clamp01(1 - (sqrt(r2) - 1) / (2.5 * px1));
        d[o] = lerp(bg[0], edge[0], rim); d[o + 1] = lerp(bg[1], edge[1], rim);
        d[o + 2] = lerp(bg[2], edge[2], rim);
        continue;
      }
      // Möbius translation (z - a) / (1 - conj(a) z) moves the view off-centre
      const nr = zr - ar, ni = zi - ai;
      const dr = 1 - (ar * zr + ai * zi), di = -(ar * zi - ai * zr);
      const dd = dr * dr + di * di;
      zr = (nr * dr + ni * di) / dd;
      zi = (ni * dr - nr * di) / dd;
      let parity = 0;
      for (let it = 0; it < 80; it++) {
        let ang = Math.atan2(zi, zr) + rot;
        ang = ((ang % TAU) + TAU) % TAU;
        const k = Math.floor(ang / A);
        let a2 = ang - k * A;
        if (k & 1) a2 = A - a2;
        parity += k;
        const rr = Math.hypot(zr, zi);
        zr = rr * cos(a2 - rot); zi = rr * sin(a2 - rot);
        // back into the un-rotated frame for the circle test
        const ur = rr * cos(a2), ui = rr * sin(a2);
        const ex = ur - D, ey = ui;
        const e2 = ex * ex + ey * ey;
        if (e2 < R * R) {
          const s = (R * R) / e2;
          const vr = D + ex * s, vi = ey * s;
          zr = vr * cos(-rot) - vi * sin(-rot);
          zi = vr * sin(-rot) + vi * cos(-rot);
          parity++;
        } else {
          zr = ur; zi = ui;
          break;
        }
      }
      // zr, zi now sit in the fundamental triangle (un-rotated frame)
      const distEdge = abs(Math.hypot(zr - D, zi) - R);
      const distSpoke = Math.min(abs(zi), abs(zr * sin(A) - zi * cos(A)));
      const base = parity & 1 ? c1 : c0;
      const wEdge = clamp01(1 - distEdge / 0.012);
      const wSpoke = clamp01(1 - distSpoke / 0.006) * 0.35;
      const w = Math.max(wEdge, wSpoke);
      d[o] = lerp(base[0], edge[0], w);
      d[o + 1] = lerp(base[1], edge[1], w);
      d[o + 2] = lerp(base[2], edge[2], w);
    }
  }
  ctx.putImageData(img, 0, 0);
}

/* ---------- the catalogue ---------- */

const GENERATORS = {
  /* topology */
  torus: surfaceKind("Torus", "Torus", {
    params: (rng) => ({ R: 1.3 + rng() * 1.4, r: 0.5 + rng() * 0.7 }),
    title: (p) => (p.R > p.r ? "Ring torus" : "Spindle torus"),
    spec: (p) => ({ f: (u, v) => [(p.R + p.r * cos(v)) * cos(u), (p.R + p.r * cos(v)) * sin(u),
                                  p.r * sin(v)], u: [0, TAU], v: [0, TAU], nu: 110, nv: 60 }),
  }),
  mobius: surfaceKind("Möbius strip", "Möbius_strip", {
    params: (rng) => ({ twists: genPick(rng, [1, 1, 1, 3]), w: 0.5 + rng() * 0.6 }),
    title: (p) => (p.twists === 1 ? "Möbius strip" : `Möbius strip, ${p.twists} half-twists`),
    spec: (p) => ({
      f: (u, v) => {
        const k = (p.twists * u) / 2;
        const r = 1 + v * p.w * cos(k);
        return [r * cos(u), r * sin(u), v * p.w * sin(k)];
      }, u: [0, TAU], v: [-1, 1], nu: 160, nv: 18 }),
  }),
  klein8: surfaceKind("Klein bottle", "Klein_bottle", {
    params: (rng) => ({ r: 2 + rng() * 1.5 }),
    title: () => "Klein bottle, figure-8 immersion",
    spec: (p) => ({
      f: (u, v) => {
        const a = p.r + cos(u / 2) * sin(v) - sin(u / 2) * sin(2 * v);
        return [a * cos(u), a * sin(u), sin(u / 2) * sin(v) + cos(u / 2) * sin(2 * v)];
      }, u: [0, TAU], v: [0, TAU], nu: 120, nv: 70 }),
  }),
  kleinbottle: surfaceKind("Klein bottle", "Klein_bottle", {
    title: () => "Klein bottle, bottle immersion",
    spec: () => ({
      f: (u, v) => {
        const cu = cos(u), su = sin(u), cv = cos(v), sv = sin(v);
        const x = (-2 / 15) * cu * (3 * cv - 30 * su + 90 * cu ** 4 * su - 60 * cu ** 6 * su
          + 5 * cu * cv * su);
        const y = (-1 / 15) * su * (3 * cv - 3 * cu ** 2 * cv - 48 * cu ** 4 * cv
          + 48 * cu ** 6 * cv - 60 * su + 5 * cu * cv * su - 5 * cu ** 3 * cv * su
          - 80 * cu ** 5 * cv * su + 80 * cu ** 7 * cv * su);
        const z = (2 / 15) * (3 + 5 * cu * su) * sv;
        return [x, y, z];
      }, u: [0, Math.PI], v: [0, TAU], nu: 130, nv: 60 }),
  }),
  torusknot: surfaceKind("Torus knot", "Torus_knot", {
    params: (rng) => {
      const [p, q] = genPick(rng, [[2, 3], [3, 2], [2, 5], [3, 4], [3, 5], [2, 7], [3, 7], [5, 3]]);
      return { p, q, r: 0.28 + rng() * 0.15 };
    },
    title: (p) => `Torus knot (${p.p}, ${p.q})`,
    spec: (p) => ({
      f: tube((t) => {
        const r = cos(p.q * t) + 2;
        return [r * cos(p.p * t), r * sin(p.p * t), -sin(p.q * t)];
      }, p.r), u: [0, TAU], v: [0, TAU], nu: 420, nv: 14 }),
  }),

  /* surfaces & manifolds */
  enneper: surfaceKind("Enneper surface", "Enneper_surface", {
    params: (rng) => ({ k: genPick(rng, [1, 1, 2, 3]), R: 1.1 + rng() * 0.6 }),
    title: (p) => (p.k === 1 ? "Enneper minimal surface" : `Enneper surface of order ${p.k + 1}`),
    spec: (p) => ({
      f: (r, t) => {
        const n = p.k;
        // Weierstrass form of the higher Enneper surfaces
        return [r * cos(t) - (r ** (2 * n + 1) * cos((2 * n + 1) * t)) / (2 * n + 1),
                -r * sin(t) - (r ** (2 * n + 1) * sin((2 * n + 1) * t)) / (2 * n + 1),
                (2 * r ** (n + 1) * cos((n + 1) * t)) / (n + 1)];
      }, u: [0, p.R], v: [0, TAU], nu: 50, nv: 140 }),
  }),
  dini: surfaceKind("Dini's surface", "Dini's_surface", {
    params: (rng) => ({ b: 0.12 + rng() * 0.25, turns: 2 + Math.floor(rng() * 3) }),
    spec: (p) => ({
      f: (u, v) => [cos(u) * sin(v), sin(u) * sin(v), cos(v) + log(tan(v / 2)) + p.b * u],
      u: [0, p.turns * TAU], v: [0.06, 2.2], nu: 60 * p.turns, nv: 40 }),
  }),
  boy: surfaceKind("Boy's surface", "Boy's_surface", {
    title: () => "Boy's surface, Apéry parametrisation",
    spec: () => ({
      f: (u, v) => {
        const d = 2 - sqrt(2) * sin(3 * u) * sin(2 * v);
        return [(sqrt(2) * cos(v) ** 2 * cos(2 * u) + cos(u) * sin(2 * v)) / d,
                (sqrt(2) * cos(v) ** 2 * sin(2 * u) - sin(u) * sin(2 * v)) / d,
                (3 * cos(v) ** 2) / d];
      }, u: [0, Math.PI], v: [0, Math.PI], nu: 140, nv: 90 }),
  }),
  kuen: surfaceKind("Kuen surface", "Kuen_surface", {
    spec: () => ({
      f: (u, v) => {
        const dd = 1 + u * u * sin(v) ** 2;
        return [(2 * (cos(u) + u * sin(u)) * sin(v)) / dd,
                (2 * (sin(u) - u * cos(u)) * sin(v)) / dd,
                log(tan(v / 2)) + (2 * cos(v)) / dd];
      }, u: [-4.4, 4.4], v: [0.06, Math.PI - 0.06], nu: 140, nv: 70 }),
  }),
  catenoid: surfaceKind("Catenoid", "Catenoid", {
    params: (rng) => ({ t: rng() }),
    title: (p) => (p.t < 0.5 ? "Catenoid" : "Catenoid–helicoid deformation"),
    spec: (p) => {
      // associate family: theta = 0 is the catenoid, pi/2 the helicoid
      const th = p.t < 0.5 ? 0 : (p.t - 0.5) * Math.PI;
      return {
        f: (u, v) => [cos(th) * cosh(v) * cos(u) + sin(th) * sinh(v) * sin(u),
                      cos(th) * cosh(v) * sin(u) - sin(th) * sinh(v) * cos(u),
                      cos(th) * v + sin(th) * u],
        u: [-Math.PI, Math.PI], v: [-1.3, 1.3], nu: 120, nv: 50 };
    },
  }),
  helicoid: surfaceKind("Helicoid", "Helicoid", {
    params: (rng) => ({ turns: 1.5 + rng() * 2, pitch: 0.35 + rng() * 0.4 }),
    spec: (p) => ({ f: (u, v) => [v * cos(u), v * sin(u), p.pitch * u],
      u: [0, p.turns * TAU], v: [-1.6, 1.6], nu: Math.round(70 * p.turns), nv: 24 }),
  }),
  seashell: surfaceKind("Seashell surface", "Parametric_surface", {
    params: (rng) => ({ turns: 2.5 + rng() * 1.5 }),
    title: () => "Seashell, parametric surface",
    spec: (p) => ({
      f: (u, v) => {
        const e = exp(u / (6 * Math.PI));
        return [2 * (1 - e) * cos(u) * cos(v / 2) ** 2, 2 * (-1 + e) * sin(u) * cos(v / 2) ** 2,
                1 - exp(u / (3 * Math.PI)) - sin(v) + e * sin(v)];
      }, u: [0, p.turns * TAU], v: [0, TAU], nu: 180, nv: 50 }),
  }),
  supershape: surfaceKind("Supershape", "Superformula", {
    params: (rng) => ({
      m1: genPick(rng, [3, 4, 5, 6, 7, 8, 10]), m2: genPick(rng, [2, 3, 4, 5, 6]),
      n: [0.3 + rng() * 4, 0.4 + rng() * 6, 0.4 + rng() * 6],
      k: [0.4 + rng() * 4, 0.4 + rng() * 6, 0.4 + rng() * 6],
    }),
    title: (p) => `Supershape, m = ${p.m1}/${p.m2}`,
    spec: (p) => {
      const sf = (a, m, n) => pow(abs(cos((m * a) / 4)) ** n[1] + abs(sin((m * a) / 4)) ** n[2],
                                  -1 / n[0]);
      return {
        f: (th, ph) => {
          const r1 = sf(th, p.m1, p.n), r2 = sf(ph, p.m2, p.k);
          return [r1 * cos(th) * r2 * cos(ph), r1 * sin(th) * r2 * cos(ph), r2 * sin(ph)];
        }, u: [-Math.PI, Math.PI], v: [-Math.PI / 2, Math.PI / 2], nu: 140, nv: 80 };
    },
  }),
  harmonics: surfaceKind("Spherical harmonic surface", "Spherical_harmonics", {
    params: (rng) => ({ terms: Array.from({ length: 2 + Math.floor(rng() * 3) }, () => ({
      m: 1 + Math.floor(rng() * 6), n: 1 + Math.floor(rng() * 6),
      a: (rng() - 0.5) * 0.9, ph: rng() * TAU })) }),
    title: () => "Spherical harmonic deformation",
    spec: (p) => ({
      f: (th, ph) => {
        let r = 1;
        for (const t of p.terms) r += t.a * sin(t.m * th + t.ph) * cos(t.n * ph);
        r = Math.max(0.15, r);
        return [r * sin(ph) * cos(th), r * sin(ph) * sin(th), r * cos(ph)];
      }, u: [0, TAU], v: [0.001, Math.PI - 0.001], nu: 140, nv: 80 }),
  }),

  /* non-Euclidean */
  pseudosphere: surfaceKind("Pseudosphere", "Pseudosphere", {
    title: () => "Pseudosphere, constant negative curvature",
    spec: () => ({
      f: (u, v) => {
        const s = abs(u);
        return [cos(v) / cosh(s), sin(v) / cosh(s), Math.sign(u) * (s - tanh(s))];
      }, u: [-3.6, 3.6], v: [0, TAU], nu: 120, nv: 60 }),
  }),
  saddle: surfaceKind("Saddle surface", "Hyperbolic_paraboloid", {
    params: (rng) => ({ monkey: rng() < 0.4 }),
    title: (p) => (p.monkey ? "Monkey saddle" : "Hyperbolic paraboloid"),
    spec: (p) => ({
      f: (r, t) => {
        const x = r * cos(t), y = r * sin(t);
        return [x, y, p.monkey ? x ** 3 - 3 * x * y * y : x * x - y * y];
      }, u: [0, 1.2], v: [0, TAU], nu: 40, nv: 140 }),
  }),
  hypertiling: {
    name: "Hyperbolic tiling", wiki: "Uniform_tilings_in_hyperbolic_plane",
    params: (rng) => {
      const [p, q] = genPick(rng, [[7, 3], [5, 4], [4, 5], [3, 7], [6, 4], [8, 3], [4, 6],
                                   [5, 5], [3, 8], [6, 5]]);
      return { p, q };
    },
    title: (p) => `{${p.p},${p.q}} tiling of the Poincaré disk`,
    render(ctx, p, rng, pal, W, H) { hyperbolicTiling(ctx, rng, pal, W, H, p.p, p.q); },
  },

  /* higher dimensions */
  tesseract: polytope("Tesseract", "Tesseract",
    () => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].map((b) => (i >> b) & 1 ? 1 : -1)),
    (a, b) => d2(a, b) === 4),
  cell16: polytope("16-cell", "16-cell",
    () => [0, 1, 2, 3].flatMap((k) => [1, -1].map((s) => [0, 1, 2, 3].map((j) => (j === k ? s : 0)))),
    (a, b) => d2(a, b) === 2),
  cell24: polytope("24-cell", "24-cell",
    () => {
      const v = [];
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
        for (const si of [1, -1]) for (const sj of [1, -1]) {
          const p = [0, 0, 0, 0]; p[i] = si; p[j] = sj; v.push(p);
        }
      }
      return v;
    },
    (a, b) => d2(a, b) === 2),
  clifford: surfaceKind("Clifford torus", "Clifford_torus", {
    // rotations in the (1,2) plane are free; tilting towards the 4th axis
    // is kept small so the torus never reaches the projection pole, where
    // it would tear open into an unbounded, ragged sheet
    params: (rng) => ({ a12: rng() * TAU, a03: (rng() - 0.5) * 0.5, a13: (rng() - 0.5) * 0.5 }),
    title: () => "Clifford torus, stereographic projection from S³",
    spec: (p) => ({
      f: (u, v) => {
        let q = [cos(u), sin(u), cos(v), sin(v)].map((x) => x / sqrt(2));
        [[1, 2, p.a12], [0, 3, p.a03], [1, 3, p.a13]].forEach(([a, b, t]) => {
          const c = cos(t), s = sin(t);
          const n = q.slice();
          n[a] = q[a] * c - q[b] * s; n[b] = q[a] * s + q[b] * c; q = n;
        });
        const w = 1 - q[3];
        return [q[0] / w, q[1] / w, q[2] / w];
      }, u: [0, TAU], v: [0, TAU], nu: 120, nv: 120 }),
  }),

  /* fractals */
  mandelbrot: {
    name: "Mandelbrot set", wiki: "Mandelbrot_set",
    params: (rng) => {
      if (rng() < 0.2) return { spot: "overview", cx: -0.6, cy: 0, span: 3.3 };
      const [spot, cx, cy] = genPick(rng, MANDEL_SPOTS);
      return { spot, cx, cy, span: pow(10, -(0.5 + rng() * 1.9)) };
    },
    title: (p) => (p.spot === "overview" ? "Mandelbrot set" : `Mandelbrot set, ${p.spot}`),
    render(ctx, p, rng, pal, W, H) {
      const s = p.span / W;
      const maxIt = p.span < 0.05 ? 420 : 260;
      escapeTime(ctx, pal, W, H, maxIt,
        (x, y) => [p.cx + (x - W / 2) * s, p.cy + (y - H / 2) * s],
        (cr, ci, m) => quadraticOrbit(0, 0, cr, ci, m));
    },
  },
  julia: {
    name: "Julia set", wiki: "Julia_set",
    params: (rng) => {
      const [cr, ci] = genPick(rng, [[-0.8, 0.156], [-0.7269, 0.1889], [0.285, 0.01],
        [-0.4, 0.6], [0.355, 0.355], [-0.70176, -0.3842], [-0.835, -0.2321], [-0.1, 0.651]]);
      return { cr, ci, span: 2.4 + rng() * 1.2 };
    },
    title: (p) => `Julia set, c = ${p.cr.toFixed(3)} ${p.ci < 0 ? "−" : "+"} ${abs(p.ci).toFixed(3)}i`,
    render(ctx, p, rng, pal, W, H) {
      const s = p.span / H;
      escapeTime(ctx, pal, W, H, 300,
        (x, y) => [(x - W / 2) * s, (y - H / 2) * s],
        (zr, zi, m) => quadraticOrbit(zr, zi, p.cr, p.ci, m));
    },
  },
  sierpinski: {
    name: "Sierpiński fractal", wiki: "Chaos_game",
    params: (rng) => ({ form: genPick(rng, ["triangle", "triangle", "carpet", "pentagon", "hexagon", "square"]) }),
    title: (p) => ({ triangle: "Sierpiński triangle", carpet: "Sierpiński carpet",
      pentagon: "Pentaflake, chaos game", hexagon: "Hexaflake, chaos game",
      square: "Restricted chaos game on a square" })[p.form],
    render(ctx, p, rng, pal, W, H) {
      if (p.form === "carpet") {
        const size = Math.min(W, H) * 0.86;
        const x0 = (W - size) / 2, y0 = (H - size) / 2;
        const depth = 5;
        const hole = (x, y, s, lv) => {
          if (lv === depth) return;
          const t = s / 3;
          ctx.fillStyle = pal.bg;
          ctx.fillRect(x + t, y + t, t, t);
          for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
            if (i !== 1 || j !== 1) hole(x + i * t, y + j * t, t, lv + 1);
          }
        };
        const g = ctx.createLinearGradient(x0, y0, x0 + size, y0 + size);
        g.addColorStop(0, rgbStr(ramp(pal, 0.15)));
        g.addColorStop(1, rgbStr(ramp(pal, 0.9)));
        ctx.fillStyle = g;
        ctx.fillRect(x0, y0, size, size);
        hole(x0, y0, size, 0);
        return;
      }
      const n = { triangle: 3, pentagon: 5, hexagon: 6, square: 4 }[p.form];
      const ratio = { triangle: 0.5, pentagon: 0.382, hexagon: 1 / 3, square: 0.5 }[p.form];
      const V = Array.from({ length: n }, (_, k) => {
        const a = -Math.PI / 2 + (k * TAU) / n;
        return [cos(a), sin(a)];
      });
      densityPlot(ctx, pal, W, H, (emit) => {
        let x = 0, y = 0, last = -1;
        for (let i = 0; i < 900000; i++) {
          let k = Math.floor(rng() * n);
          if (p.form === "square" && k === last) k = (k + 1 + Math.floor(rng() * (n - 1))) % n;
          last = k;
          x = V[k][0] + (x - V[k][0]) * ratio;
          y = V[k][1] + (y - V[k][1]) * ratio;
          if (i > 20) emit(x, y, k / (n - 1));
        }
      }, [-1, -1, 1, 1], (v, t) => ramp(pal, 0.15 + 0.8 * t));
    },
  },

  /* curves, tilings & fields */
  hilbert: curveKind("hilbert"),
  peano: curveKind("peano"),
  dragon: curveKind("dragon"),
  gosper: curveKind("gosper"),
  voronoi: {
    name: "Voronoi diagram", wiki: "Voronoi_diagram",
    params: (rng) => ({ n: 16 + Math.floor(rng() * 70) }),
    title: (p) => `Voronoi diagram, ${p.n} sites`,
    render(ctx, p, rng, pal, W, H) {
      const sites = Array.from({ length: p.n }, () => [rng() * W, rng() * H, rng()]);
      const img = ctx.createImageData(W, H);
      const d = img.data;
      const edge = pal.bgRgb;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          let b1 = Infinity, b2 = Infinity, idx = 0;
          for (let k = 0; k < sites.length; k++) {
            const dx = x - sites[k][0], dy = y - sites[k][1];
            const q = dx * dx + dy * dy;
            if (q < b1) { b2 = b1; b1 = q; idx = k; } else if (q < b2) b2 = q;
          }
          const c = ramp(pal, 0.1 + 0.85 * sites[idx][2]);
          const glow = 1 - Math.min(1, sqrt(b1) / 260) * 0.35;
          const w = clamp01(1 - (sqrt(b2) - sqrt(b1)) / 2.2);
          const o = (y * W + x) * 4;
          d[o] = lerp(c[0] * glow, edge[0], w);
          d[o + 1] = lerp(c[1] * glow, edge[1], w);
          d[o + 2] = lerp(c[2] * glow, edge[2], w);
          d[o + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      ctx.fillStyle = pal.bg;
      for (const [x, y] of sites) { ctx.beginPath(); ctx.arc(x, y, 3, 0, TAU); ctx.fill(); }
    },
  },
  harmonograph: {
    name: "Harmonograph", wiki: "Harmonograph",
    params: (rng) => ({
      damped: rng() < 0.75,
      osc: Array.from({ length: 4 }, () => ({
        f: genPick(rng, [1, 2, 3, 4, 5]) + (rng() - 0.5) * 0.04,
        ph: rng() * TAU, a: 0.5 + rng() * 0.5, dmp: 0.0006 + rng() * 0.003 })),
    }),
    title: (p) => (p.damped ? "Harmonograph" : "Lissajous figure"),
    render(ctx, p, rng, pal, W, H) {
      const o = p.osc;
      const pts = [];
      const T = p.damped ? 520 : 140;
      for (let t = 0; t < T; t += 0.02) {
        const e = (k) => (p.damped ? exp(-o[k].dmp * t) : 1) * o[k].a;
        pts.push([e(0) * sin(o[0].f * t + o[0].ph) + e(1) * sin(o[1].f * t + o[1].ph),
                  e(2) * sin(o[2].f * t + o[2].ph) + e(3) * sin(o[3].f * t + o[3].ph)]);
      }
      ctx.globalAlpha = 0.75;
      drawPath(ctx, pts, pal, W, H, 1.1);
      ctx.globalAlpha = 1;
    },
  },
  attractor: {
    name: "Strange attractor", wiki: "Attractor",
    params: (rng) => {
      const kind = rng() < 0.5 ? "Clifford" : "de Jong";
      // search for parameters whose orbit actually spreads out, rather
      // than collapsing to a point or a cycle
      for (let tries = 0; tries < 60; tries++) {
        const c = Array.from({ length: 4 }, () => (rng() - 0.5) * 5);
        const step = kind === "Clifford"
          ? (x, y) => [sin(c[0] * y) + c[2] * cos(c[0] * x), sin(c[1] * x) + c[3] * cos(c[1] * y)]
          : (x, y) => [sin(c[0] * y) - cos(c[1] * x), sin(c[2] * x) - cos(c[3] * y)];
        let x = 0.1, y = 0.1;
        const cells = new Set();
        // judge only the late orbit: some settle into a short cycle after
        // thousands of chaotic-looking steps
        for (let i = 0; i < 16000; i++) {
          [x, y] = step(x, y);
          if (i > 10000) cells.add(Math.floor((x + 3) * 8) * 100 + Math.floor((y + 3) * 8));
        }
        if (cells.size > 700) return { kind, c };
      }
      return { kind: "Clifford", c: [-1.4, 1.6, 1.0, 0.7] };
    },
    title: (p) => `${p.kind} attractor (${p.c.map((x) => x.toFixed(2)).join(", ")})`,
    render(ctx, p, rng, pal, W, H) {
      const c = p.c;
      const step = p.kind === "Clifford"
        ? (x, y) => [sin(c[0] * y) + c[2] * cos(c[0] * x), sin(c[1] * x) + c[3] * cos(c[1] * y)]
        : (x, y) => [sin(c[0] * y) - cos(c[1] * x), sin(c[2] * x) - cos(c[3] * y)];
      let x = 0.1, y = 0.1, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < 20000; i++) {
        [x, y] = step(x, y);
        if (i > 100) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      }
      densityPlot(ctx, pal, W, H, (emit) => {
        let px = x, py = y;
        for (let i = 0; i < 1600000; i++) {
          const [nx, ny] = step(px, py);
          emit(nx, ny, clamp01(Math.hypot(nx - px, ny - py) / 2));
          px = nx; py = ny;
        }
      }, [x0, y0, x1, y1], (v, t) => ramp(pal, 0.2 + 0.75 * (0.5 * v + 0.5 * t)));
    },
  },
  elliptic: {
    name: "Elliptic curve", wiki: "Elliptic_curve",
    params: (rng) => {
      if (rng() < 0.35) {
        const pr = genPick(rng, [53, 61, 67, 71, 79, 83, 89, 97, 101]);
        return { finite: true, pr, a: Math.floor(rng() * pr), b: 1 + Math.floor(rng() * (pr - 1)) };
      }
      return { finite: false, a: -3 + rng() * 4, b: -1 + rng() * 2.5, db: 0.25 + rng() * 0.4 };
    },
    title: (p) => (p.finite
      ? `y² = x³ + ${p.a}x + ${p.b} over 𝔽${p.pr}`
      : `Pencil of elliptic curves y² = x³ ${p.a < 0 ? "−" : "+"} ${abs(p.a).toFixed(2)}x + b`),
    render(ctx, p, rng, pal, W, H) {
      if (p.finite) {
        const cell = Math.min(W, H) * 0.86 / p.pr;
        const ox = (W - cell * p.pr) / 2, oy = (H - cell * p.pr) / 2;
        const sq = new Map();
        for (let y = 0; y < p.pr; y++) {
          const k = (y * y) % p.pr;
          if (!sq.has(k)) sq.set(k, []);
          sq.get(k).push(y);
        }
        for (let x = 0; x < p.pr; x++) {
          const rhs = (((x * x % p.pr) * x + p.a * x + p.b) % p.pr + p.pr) % p.pr;
          for (const y of sq.get(rhs) || []) {
            ctx.fillStyle = rgbStr(ramp(pal, 0.2 + 0.75 * (x / p.pr)));
            ctx.beginPath();
            ctx.arc(ox + (x + 0.5) * cell, oy + (p.pr - y - 0.5) * cell, Math.max(2, cell * 0.62), 0, TAU);
            ctx.fill();
          }
        }
        return;
      }
      const img = ctx.createImageData(W, H);
      const d = img.data;
      const sx = 7 / W;
      const curves = 7;
      const bg = pal.bgRgb;
      for (let py = 0; py < H; py++) {
        for (let px = 0; px < W; px++) {
          const x = (px - W / 2) * sx, y = -(py - H / 2) * sx;
          let col = bg, best = 0;
          // faint axes
          const ax = clamp01(1 - Math.min(abs(x), abs(y)) / (1.2 * sx)) * 0.18;
          if (ax > best) { best = ax; col = pal.rgb[1]; }
          for (let k = 0; k < curves; k++) {
            const b = p.b + (k - (curves - 1) / 2) * p.db;
            const F = y * y - x * x * x - p.a * x - b;
            const g = Math.hypot(3 * x * x + p.a, 2 * y) || 1e-9;
            const w = clamp01(1 - abs(F) / g / (2.6 * sx));
            if (w > best) { best = w; col = ramp(pal, 0.15 + 0.8 * (k / (curves - 1))); }
          }
          const o = (py * W + px) * 4;
          d[o] = lerp(bg[0], col[0], best);
          d[o + 1] = lerp(bg[1], col[1], best);
          d[o + 2] = lerp(bg[2], col[2], best);
          d[o + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
  },
};

/* ---------- polyhedra, stellations, compounds ---------- */

const rotCopies = (V, axis, n) =>
  Array.from({ length: n }, (_, k) => V.map((p) => rotateAbout(p, axis, (k * TAU) / n)));

const STELLATIONS = [
  ["Small stellated dodecahedron", "Small_stellated_dodecahedron",
    (out) => stellateTris(PLATONIC.dodeca.v(), null, out)],
  ["Small triambic icosahedron", "Small_triambic_icosahedron",
    (out) => stellateTris(PLATONIC.icosa.v(), null, out)],
  ["Stella octangula", "Stellated_octahedron",
    () => [PLATONIC.tetra.v(), PLATONIC.tetra.v().map((p) => vscale(p, -1))]],
  ["Compound of cube and octahedron", "Compound_of_cube_and_octahedron",
    () => [PLATONIC.cube.v(), fitMid(PLATONIC.octa.v(), midradius(PLATONIC.cube.v()))]],
  ["Compound of dodecahedron and icosahedron", "Compound_of_dodecahedron_and_icosahedron",
    () => [fitMid(PLATONIC.dodeca.v(), 1), fitMid(PLATONIC.icosa.v(), 1)]],
  ["Compound of three cubes", "Compound_of_three_cubes",
    () => [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((ax) =>
      PLATONIC.cube.v().map((p) => rotateAbout(p, ax, Math.PI / 4)))],
  ["Compound of five cubes", "Compound_of_five_cubes",
    () => rotCopies(PLATONIC.cube.v(), hullFaces(PLATONIC.dodeca.v())[0].n, 5)],
  ["Compound of five tetrahedra", "Compound_of_five_tetrahedra",
    () => rotCopies(PLATONIC.tetra.v(), hullFaces(PLATONIC.dodeca.v())[0].n, 5)],
];

/* ---------- 3D fractals ---------- */

function mengerTris(level) {
  const N = 3 ** level;
  const filled = (x, y, z) => {
    if (x < 0 || y < 0 || z < 0 || x >= N || y >= N || z >= N) return false;
    for (let s = 1; s < N; s *= 3) {
      const ones = (Math.floor(x / s) % 3 === 1) + (Math.floor(y / s) % 3 === 1) +
                   (Math.floor(z / s) % 3 === 1);
      if (ones >= 2) return false;
    }
    return true;
  };
  const tris = [];
  const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) for (let z = 0; z < N; z++) {
    if (!filled(x, y, z)) continue;
    for (const d of DIRS) {
      if (filled(x + d[0], y + d[1], z + d[2])) continue;
      const ax = d[0] ? 0 : d[1] ? 1 : 2;
      const u = ax === 0 ? 1 : 0, w = ax === 2 ? 1 : 2;
      const base = [x, y, z];
      if (d[ax] > 0) base[ax] += 1;
      const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => {
        const p = base.slice(); p[u] += a; p[w] += b; return p;
      });
      const tone = [0.25, 0.55, 0.85][ax];
      tris.push({ a: q[0], b: q[1], c: q[2], tone, e: 3 });
      tris.push({ a: q[0], b: q[2], c: q[3], tone, e: 6 });
    }
  }
  return tris;
}

function tetrixTris(level) {
  const tris = [];
  const rec = (V, lv) => {
    if (lv === 0) {
      [[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]].forEach(([i, j, k], f) =>
        tris.push({ a: V[i], b: V[j], c: V[k], tone: 0.2 + 0.22 * f, e: 7 }));
      return;
    }
    for (let i = 0; i < 4; i++) {
      rec(V.map((p) => vscale(vadd(p, V[i]), 0.5)), lv - 1);
    }
  };
  rec(PLATONIC.tetra.v(), level);
  return tris;
}

/* ---------- implicit & algebraic surfaces ---------- */

const TPMS = {
  gyroid: ["Gyroid", "Gyroid",
    (x, y, z) => sin(x) * cos(y) + sin(y) * cos(z) + sin(z) * cos(x),
    "sin(p.x)*cos(p.y)+sin(p.y)*cos(p.z)+sin(p.z)*cos(p.x)"],
  schwarzP: ["Schwarz P surface", "Schwarz_minimal_surface",
    (x, y, z) => cos(x) + cos(y) + cos(z),
    "cos(p.x)+cos(p.y)+cos(p.z)"],
  schwarzD: ["Schwarz D surface", "Schwarz_minimal_surface",
    (x, y, z) => sin(x) * sin(y) * sin(z) + sin(x) * cos(y) * cos(z) +
                 cos(x) * sin(y) * cos(z) + cos(x) * cos(y) * sin(z),
    "sin(p.x)*sin(p.y)*sin(p.z)+sin(p.x)*cos(p.y)*cos(p.z)+cos(p.x)*sin(p.y)*cos(p.z)+cos(p.x)*cos(p.y)*sin(p.z)"],
  neovius: ["Neovius surface", "Neovius_surface",
    (x, y, z) => 3 * (cos(x) + cos(y) + cos(z)) + 4 * cos(x) * cos(y) * cos(z),
    "3.0*(cos(p.x)+cos(p.y)+cos(p.z))+4.0*cos(p.x)*cos(p.y)*cos(p.z)"],
  iwp: ["I-WP surface", "Triply_periodic_minimal_surface",
    (x, y, z) => 2 * (cos(x) * cos(y) + cos(y) * cos(z) + cos(z) * cos(x)) -
                 (cos(2 * x) + cos(2 * y) + cos(2 * z)),
    "2.0*(cos(p.x)*cos(p.y)+cos(p.y)*cos(p.z)+cos(p.z)*cos(p.x))-(cos(2.0*p.x)+cos(2.0*p.y)+cos(2.0*p.z))"],
};

const ALGEBRAIC = {
  barth: ["Barth sextic", "Barth_surface", 1.9, 1.75, (x, y, z) => {
    const p2 = PHI * PHI, r = x * x + y * y + z * z - 1;
    return 4 * (p2 * x * x - y * y) * (p2 * y * y - z * z) * (p2 * z * z - x * x) -
           (1 + 2 * PHI) * r * r;
  }, `float p2 = PHI*PHI, r = dot(p,p) - 1.0;
      return 4.0*(p2*x*x-y*y)*(p2*y*y-z*z)*(p2*z*z-x*x) - (1.0+2.0*PHI)*r*r;`],
  kummer: ["Kummer quartic surface", "Kummer_surface", 3.2, 3, (x, y, z) => {
    const mu2 = 1.3, lam = (3 * mu2 - 1) / (3 - mu2), s2 = Math.SQRT2;
    const r = x * x + y * y + z * z - mu2;
    return r * r - lam * (1 - z - s2 * x) * (1 - z + s2 * x) * (1 + z + s2 * y) * (1 + z - s2 * y);
  }, `float mu2 = 1.3, lam = (3.0*mu2-1.0)/(3.0-mu2), s2 = 1.41421356, r = dot(p,p) - mu2;
      return r*r - lam*(1.0-z-s2*x)*(1.0-z+s2*x)*(1.0+z+s2*y)*(1.0+z-s2*y);`],
  clebsch: ["Clebsch diagonal cubic surface", "Clebsch_surface", 2.6, 2.5, (x, y, z) => {
    const s = x + y + z + 1;
    return x * x * x + y * y * y + z * z * z + 1 - s * s * s;
  }, `float s = x+y+z+1.0; return x*x*x+y*y*y+z*z*z+1.0-s*s*s;`],
  cayley: ["Cayley nodal cubic surface", "Cayley's_nodal_cubic_surface", 2.6, 2.5,
    (x, y, z) => y * z + x * z + x * y + x * y * z,
    `return y*z+x*z+x*y+x*y*z;`],
  tangle: ["Tanglecube, a quartic surface", "Quartic_surface", 3, 0,
    (x, y, z) => x ** 4 - 5 * x * x + y ** 4 - 5 * y * y + z ** 4 - 5 * z * z + 11.8,
    `return x*x*x*x-5.0*x*x+y*y*y*y-5.0*y*y+z*z*z*z-5.0*z*z+11.8;`],
  roman: ["Steiner's Roman surface", "Roman_surface", 0.62, 0,
    (x, y, z) => x * x * y * y + y * y * z * z + z * z * x * x - x * y * z,
    `return x*x*y*y+y*y*z*z+z*z*x*x-x*y*z;`],
};

/* ---------- complex helpers (Calabi–Yau) ---------- */

const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cpow = (a, e) => {
  const r = Math.hypot(a[0], a[1]) ** e, t = Math.atan2(a[1], a[0]) * e;
  return [r * cos(t), r * sin(t)];
};

/* ---------- 600-cell ---------- */

function cell600Verts() {
  const V = [];
  for (let k = 0; k < 4; k++) for (const s of [1, -1]) {
    const p = [0, 0, 0, 0]; p[k] = s; V.push(p);
  }
  for (let m = 0; m < 16; m++) V.push([0, 1, 2, 3].map((b) => ((m >> b) & 1 ? 0.5 : -0.5)));
  const base = [PHI / 2, 0.5, 1 / (2 * PHI), 0];
  const perms = [];
  const permute = (arr, l) => {
    if (l === arr.length) { perms.push(arr.slice()); return; }
    for (let i = l; i < arr.length; i++) {
      [arr[l], arr[i]] = [arr[i], arr[l]];
      permute(arr, l + 1);
      [arr[l], arr[i]] = [arr[i], arr[l]];
    }
  };
  permute([0, 1, 2, 3], 0);
  for (const s of perms) {
    let inv = 0;
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) if (s[i] > s[j]) inv++;
    if (inv & 1) continue;
    for (let m = 0; m < 8; m++) {
      const p = [0, 0, 0, 0];
      for (let i = 0; i < 3; i++) p[s[i]] = base[i] * ((m >> i) & 1 ? -1 : 1);
      p[s[3]] = 0;
      V.push(p);
    }
  }
  return V;
}

/* ---------- Penrose tiling (Robinson triangles) ---------- */

function penroseTriangles(iters) {
  let tris = [];
  for (let i = 0; i < 10; i++) {
    let B = [cos(((2 * i - 1) * Math.PI) / 10), sin(((2 * i - 1) * Math.PI) / 10)];
    let C = [cos(((2 * i + 1) * Math.PI) / 10), sin(((2 * i + 1) * Math.PI) / 10)];
    if (i % 2 === 0) [B, C] = [C, B];
    tris.push([0, [0, 0], B, C]);
  }
  const mix = (P, Q, t) => [P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t];
  for (let n = 0; n < iters; n++) {
    const next = [];
    for (const [col, A, B, C] of tris) {
      if (col === 0) {
        const P = mix(A, B, 1 / PHI);
        next.push([0, C, P, B], [1, P, C, A]);
      } else {
        const Q = mix(B, A, 1 / PHI), R = mix(B, C, 1 / PHI);
        next.push([1, R, C, A], [1, Q, R, B], [0, R, Q, A]);
      }
    }
    tris = next;
  }
  return tris;
}

Object.assign(GENERATORS, {
  solid: {
    name: "Polyhedron", wiki: "Platonic_solid",
    view: "3d",
    params: (rng) => ({
      k: rng() < 0.45 ? Math.floor(rng() * 5) : 5 + Math.floor(rng() * (SOLIDS.length - 5)),
    }),
    title: (p) => SOLIDS[p.k][0],
    wikiFor: (p) => SOLIDS[p.k][0].replace(/ /g, "_"),
    render(ctx, p, rng, pal, W, H) {
      const [, base, op] = SOLIDS[p.k];
      const tris = [];
      solidTris(solidPoints(base, op), null, 1, tris);
      renderTris(ctx, rng, pal, tris, W, H, { fill: 0.4, edgeWidth: 2.4 });
    },
  },
  stellation: {
    name: "Stellation", wiki: "Stellation",
    view: "3d",
    params: (rng) => ({ k: Math.floor(rng() * STELLATIONS.length) }),
    title: (p) => STELLATIONS[p.k][0],
    wikiFor: (p) => STELLATIONS[p.k][1],
    render(ctx, p, rng, pal, W, H) {
      const tris = [];
      const comps = STELLATIONS[p.k][2](tris);
      if (comps) {
        comps.forEach((V, i) =>
          solidTris(V, 0.12 + (0.8 * i) / Math.max(1, comps.length - 1), 6, tris));
      }
      renderTris(ctx, rng, pal, tris, W, H, { fill: 0.42, edgeWidth: 2 });
    },
  },
  sponge: {
    name: "Menger sponge", wiki: "Menger_sponge",
    view: "3d",
    params: (rng) => (rng() < 0.6
      ? { form: "menger", level: rng() < 0.55 ? 2 : 3 }
      : { form: "tetrix", level: 3 + Math.floor(rng() * 3) }),
    title: (p) => (p.form === "menger" ? `Menger sponge, level ${p.level}`
                                       : `Sierpiński tetrahedron, level ${p.level}`),
    wikiFor: (p) => (p.form === "menger" ? "Menger_sponge" : "Sierpiński_triangle"),
    render(ctx, p, rng, pal, W, H) {
      const tris = p.form === "menger" ? mengerTris(p.level) : tetrixTris(p.level);
      const thin = p.form === "menger" ? (p.level === 3 ? 0.7 : 1.4) : (p.level > 4 ? 0.6 : 1.1);
      renderTris(ctx, rng, pal, tris, W, H, { fill: 0.4, edgeWidth: thin });
    },
  },
  tpms: {
    name: "Triply periodic minimal surface", wiki: "Triply_periodic_minimal_surface",
    view: "3d",
    params: (rng) => ({
      form: genPick(rng, ["gyroid", "gyroid", "schwarzP", "schwarzD", "neovius", "iwp"]),
      cells: genPick(rng, [1, 1.5, 2]),
      ball: rng() < 0.45,
      sheet: rng() < 0.5,
    }),
    title: (p) => `${TPMS[p.form][0]}${p.sheet ? ", thickened sheet" : ""}` +
                  `${p.ball ? ", cut by a sphere" : ", cubic cell"}`,
    wikiFor: (p) => TPMS[p.form][1],
    render(ctx, p, rng, pal, W, H) {
      const f = TPMS[p.form][2];
      // a thickened sheet needs a fine grid to stay smooth; more than one
      // cell of it forces the grid too coarse under the triangle budget
      const b = Math.PI * (p.sheet ? 1 : p.cells);
      const R2 = (b * 0.97) ** 2;
      const F = (x, y, z) => {
        let v = p.sheet ? Math.abs(f(x, y, z)) - 0.45 : f(x, y, z);
        // a hard max() leaves a sharp rim the grid renders as a saw blade;
        // the smooth maximum rounds it over a width the grid can resolve
        if (p.ball) v = smoothMax(v, (x * x + y * y + z * z - R2) / (2 * b), 0.7);
        return v;
      };
      if (genCapture) {
        const glsl = `float F(vec3 p) { float v = ${TPMS[p.form][3]};` +
          (p.sheet ? " v = abs(v) - 0.45;" : "") +
          (p.ball ? ` v = smax(v, (dot(p, p) - ${glf(R2)}) / ${glf(2 * b)}, 0.7);` : "") +
          " return v; }";
        captureImplicit(F, glsl, { box: b, ball: p.ball ? b : 0 }, rng, pal, W, H, 0.4, 0.4);
        return;
      }
      const tris = toneTris(implicitMesh(F, b, p.sheet ? 64 : p.cells > 1.5 ? 68 : 60), rng);
      renderTris(ctx, rng, pal, tris, W, H, { fill: 0.4, edgeWidth: 0, gloss: 0.4 });
    },
  },
  metaballs: {
    name: "Metaballs", wiki: "Metaballs",
    view: "3d",
    params: (rng) => ({
      balls: Array.from({ length: 4 + Math.floor(rng() * 6) }, () => ({
        c: [rng() * 2.2 - 1.1, rng() * 2.2 - 1.1, rng() * 2.2 - 1.1],
        r: 0.35 + rng() * 0.5 })),
    }),
    title: (p) => `Metaballs, an implicit surface of ${p.balls.length} fields`,
    render(ctx, p, rng, pal, W, H) {
      const F = (x, y, z) => {
        let s = 0;
        for (const b of p.balls) {
          const dx = x - b.c[0], dy = y - b.c[1], dz = z - b.c[2];
          s += (b.r * b.r) / (dx * dx + dy * dy + dz * dz + 1e-6);
        }
        return 1 - s;
      };
      if (genCapture) {
        const terms = p.balls.map((b) =>
          `d = p - vec3(${b.c.map(glf).join(", ")}); s += ${glf(b.r * b.r)} / (dot(d, d) + 1e-6);`);
        const glsl = `float F(vec3 p) { float s = 0.0; vec3 d; ${terms.join(" ")} return 1.0 - s; }`;
        captureImplicit(F, glsl, { box: 2.3 }, rng, pal, W, H, 0.38, 0.55);
        return;
      }
      const tris = toneTris(implicitMesh(F, 2.3, 56), rng);
      renderTris(ctx, rng, pal, tris, W, H, { fill: 0.38, edgeWidth: 0, gloss: 0.55 });
    },
  },
  algsurface: {
    name: "Algebraic surface", wiki: "Algebraic_surface",
    view: "3d",
    params: (rng) => ({ form: genPick(rng, Object.keys(ALGEBRAIC)) }),
    title: (p) => ALGEBRAIC[p.form][0],
    wikiFor: (p) => ALGEBRAIC[p.form][1],
    render(ctx, p, rng, pal, W, H) {
      const [, , bound, clipR, F, body] = ALGEBRAIC[p.form];
      if (genCapture) {
        const glsl = `float F(vec3 p) { float x = p.x, y = p.y, z = p.z; ${body} }`;
        captureImplicit(F, glsl, { box: bound, ball: clipR, clipR }, rng, pal, W, H, 0.4, 0.45);
        return;
      }
      const tris = toneTris(implicitMesh(F, bound, 72, { clipR }), rng);
      renderTris(ctx, rng, pal, tris, W, H, { fill: 0.4, edgeWidth: 0, gloss: 0.45 });
    },
  },
  riemann: surfaceKind("Riemann surface", "Riemann_surface", {
    params: (rng) => ({ form: rng() < 0.25 ? "log" : "root", n: genPick(rng, [2, 2, 3, 4]),
                        part: rng() < 0.5 ? "re" : "im" }),
    title: (p) => (p.form === "log" ? "Riemann surface of log z"
      : `Riemann surface of ${p.n === 2 ? "√z" : `z^(1/${p.n})`}, ` +
        `${p.part === "re" ? "real" : "imaginary"} part as height`),
    spec: (p) => (p.form === "log"
      ? { f: (r, t) => [r * cos(t), r * sin(t), 0.3 * t],
          u: [0.05, 1.4], v: [-1.25 * TAU, 1.25 * TAU], nu: 24, nv: 240 }
      : { f: (r, t) => {
            const R = r ** (1 / p.n), a = t / p.n;
            return [r * cos(t), r * sin(t), 0.9 * (p.part === "re" ? R * cos(a) : R * sin(a))];
          }, u: [0.02, 1.3], v: [0, TAU * p.n], nu: 28, nv: 110 * p.n }),
  }),
  calabiyau: surfaceKind("Calabi–Yau manifold", "Calabi–Yau_manifold", {
    params: (rng) => ({ n: genPick(rng, [3, 4, 5, 5, 5]), alpha: rng() * Math.PI }),
    title: (p) => (p.n === 5 ? "Calabi–Yau quintic, 2D cross-section"
                             : `Calabi–Yau cross-section of the Fermat surface, n = ${p.n}`),
    spec: (p) => {
      const n = p.n, ca = cos(p.alpha), sa = sin(p.alpha);
      const patches = [];
      for (let k1 = 0; k1 < n; k1++) for (let k2 = 0; k2 < n; k2++) {
        const ph1 = [cos((TAU * k1) / n), sin((TAU * k1) / n)];
        const ph2 = [cos((TAU * k2) / n), sin((TAU * k2) / n)];
        patches.push((x, y) => {
          const ch = [cosh(x) * cos(y), sinh(x) * sin(y)];
          const sh = [sinh(x) * cos(y), cosh(x) * sin(y)];
          const z1 = cmul(ph1, cpow(ch, 2 / n));
          const z2 = cmul(ph2, cpow([sh[1], -sh[0]], 2 / n));
          return [z1[0], z2[0], ca * z1[1] + sa * z2[1]];
        });
      }
      return { patches, u: [-1, 1], v: [0, Math.PI / 2], nu: 22, nv: 22, fill: 0.4 };
    },
  }),
  cell5: polytope("5-cell", "5-cell",
    () => [[1, 1, 1, -1 / sqrt(5)], [1, -1, -1, -1 / sqrt(5)], [-1, 1, -1, -1 / sqrt(5)],
           [-1, -1, 1, -1 / sqrt(5)], [0, 0, 0, 4 / sqrt(5)]],
    () => true),
  cell600: polytope("600-cell", "600-cell", cell600Verts,
    (a, b) => Math.abs(d2(a, b) - 1 / (PHI * PHI)) < 1e-6),
  hopf: {
    name: "Hopf fibration", wiki: "Hopf_fibration",
    view: "3d",
    params: (rng) => {
      const rings = 2 + Math.floor(rng() * 3);
      return {
        lats: Array.from({ length: rings }, (_, k) => -1.15 + (2 * (k + 0.5)) / rings + (rng() - 0.5) * 0.2),
        per: 12 + Math.floor(rng() * 16),
      };
    },
    title: (p) => `Hopf fibration, fibres over ${p.lats.length} circles on the 2-sphere`,
    render(ctx, p, rng, pal, W, H) {
      const fibres = [];
      p.lats.forEach((lat, ri) => {
        for (let k = 0; k < p.per; k++) {
          const ph = (TAU * k) / p.per + ri * 0.3;
          const a = cos(lat) * cos(ph), b = cos(lat) * sin(ph), c = sin(lat);
          const s = 1 / sqrt(2 * (1 + c));
          const pts = [];
          for (let i = 0; i <= 200; i++) {
            const t = (TAU * i) / 200;
            const x0 = s * (1 + c) * cos(t), x1 = s * (a * sin(t) - b * cos(t));
            const x2 = s * (a * cos(t) + b * sin(t)), x3 = s * (1 + c) * sin(t);
            const q = [x0 / (1 - x3), x1 / (1 - x3), x2 / (1 - x3)];
            pts.push(vlen(q) > 6 ? null : q);
          }
          fibres.push({ pts, tone: 0.12 + 0.8 * ((ri + k / p.per / 2) / p.lats.length) });
        }
      });
      const camera = makeCamera(fibres.flatMap((f) => f.pts), rng, W, H, 0.42);
      if (genCapture) {
        for (const f of fibres) {
          const col = ramp(pal, f.tone);
          for (let i = 0; i < f.pts.length - 1; i++) {
            if (f.pts[i] && f.pts[i + 1]) {
              captureLine(camera.rotate(f.pts[i]), camera.rotate(f.pts[i + 1]), col, 3.2);
            }
          }
        }
        return;
      }
      const segs = [];
      for (const f of fibres) {
        const P = f.pts.map((q) => (q ? camera.project(q) : null));
        for (let i = 0; i < P.length - 1; i++) {
          if (P[i] && P[i + 1]) segs.push({ a: P[i], b: P[i + 1], d: (P[i][2] + P[i + 1][2]) / 2, tone: f.tone });
        }
      }
      const dmin = Math.min(...segs.map((s) => s.d)), dmax = Math.max(...segs.map((s) => s.d));
      segs.sort((x, y) => y.d - x.d);
      ctx.lineCap = "round";
      for (const s of segs) {
        const n = 1 - (s.d - dmin) / (dmax - dmin || 1);
        ctx.strokeStyle = rgbStr(ramp(pal, s.tone).map((x) => x * (0.45 + 0.55 * n)));
        ctx.lineWidth = 1.6 + 4 * n;
        ctx.beginPath();
        ctx.moveTo(s.a[0], s.a[1]);
        ctx.lineTo(s.b[0], s.b[1]);
        ctx.stroke();
      }
    },
  },
  penrose: {
    name: "Penrose tiling", wiki: "Penrose_tiling",
    params: (rng) => ({ iters: 5 + Math.floor(rng() * 3), zoom: 1 + rng() * 1.6,
                        rot: rng() * TAU }),
    title: () => "Penrose tiling, rhombus form",
    render(ctx, p, rng, pal, W, H) {
      const tris = penroseTriangles(p.iters);
      const s = (Math.hypot(W, H) / 2) * p.zoom;
      const cr = cos(p.rot), sr = sin(p.rot);
      const X = (q) => [W / 2 + (q[0] * cr - q[1] * sr) * s, H / 2 + (q[0] * sr + q[1] * cr) * s];
      const tA = 0.2 + rng() * 0.15, tB = 0.65 + rng() * 0.25;
      for (const [col, A, B, C] of tris) {
        const [a, b, c] = [X(A), X(B), X(C)];
        ctx.fillStyle = rgbStr(ramp(pal, col ? tB : tA));
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
      ctx.strokeStyle = pal.bg;
      ctx.lineWidth = Math.max(1.2, 30 / 1.6 ** p.iters * p.zoom);
      ctx.lineJoin = "round";
      for (const [, A, B, C] of tris) {
        const [a, b, c] = [X(A), X(B), X(C)];
        ctx.beginPath();
        ctx.moveTo(c[0], c[1]); ctx.lineTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }
    },
  },
  wallpaper: {
    name: "Wallpaper group", wiki: "Wallpaper_group",
    params: (rng) => ({
      group: genPick(rng, ["p4m", "p6m", "p6m", "p4", "p3", "p6"]),
      terms: Array.from({ length: 2 + Math.floor(rng() * 3) }, () => ({
        m: 1 + Math.floor(rng() * 3), n: Math.floor(rng() * 3), a: 0.4 + rng(), ph: rng() * TAU })),
      cell: 140 + rng() * 200,
      bands: 4 + Math.floor(rng() * 6),
    }),
    title: (p) => `Periodic pattern, wallpaper group ${p.group}`,
    render(ctx, p, rng, pal, W, H) {
      const hex = p.group !== "p4m" && p.group !== "p4";
      const order = { p4m: 4, p4: 4, p3: 3, p6: 6, p6m: 6 }[p.group];
      const mirror = p.group.endsWith("m");
      const waves = [];
      for (const t of p.terms) {
        const k = hex ? [t.m + t.n / 2, (t.n * sqrt(3)) / 2] : [t.m, t.n];
        const imgs = [];
        for (let r = 0; r < order; r++) {
          const ang = (TAU * r) / order, c = cos(ang), s = sin(ang);
          const v = [k[0] * c - k[1] * s, k[0] * s + k[1] * c];
          imgs.push(v);
          if (mirror) imgs.push([v[0], -v[1]]);
        }
        for (const v of imgs) waves.push([(TAU * v[0]) / p.cell, (TAU * v[1]) / p.cell, t.a, t.ph]);
      }
      // half resolution, then scaled up: the field is smooth
      const w = W >> 1, h = H >> 1;
      const field = new Float32Array(w * h);
      let lo = Infinity, hi = -Infinity;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let f = 0;
        for (const [kx, ky, a, ph] of waves) f += a * cos(kx * x * 2 + ky * y * 2 + ph);
        field[y * w + x] = f;
        if (f < lo) lo = f; if (f > hi) hi = f;
      }
      const img = ctx.createImageData(w, h);
      const d = img.data;
      for (let k = 0; k < w * h; k++) {
        const v = (field[k] - lo) / (hi - lo || 1);
        const band = Math.floor(v * p.bands);
        const frac = v * p.bands - band;
        const c = ramp(pal, 0.05 + 0.9 * (band / (p.bands - 1 || 1)));
        const line = frac < 0.06 ? 0.55 : 1;
        d[k * 4] = c[0] * line; d[k * 4 + 1] = c[1] * line; d[k * 4 + 2] = c[2] * line;
        d[k * 4 + 3] = 255;
      }
      const tmp = document.createElement("canvas");
      tmp.width = w; tmp.height = h;
      tmp.getContext("2d").putImageData(img, 0, 0);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(tmp, 0, 0, W, H);
    },
  },
  truchet: {
    name: "Truchet tiles", wiki: "Truchet_tiles",
    params: (rng) => ({ size: 45 + Math.floor(rng() * 70), style: genPick(rng, ["arcs", "arcs", "triangles"]) }),
    title: (p) => (p.style === "arcs" ? "Truchet tiles, Smith's quarter-circle form"
                                      : "Truchet tiles, original half-square form"),
    render(ctx, p, rng, pal, W, H) {
      const s = p.size;
      const cols = Math.ceil(W / s), rows = Math.ceil(H / s);
      if (p.style === "triangles") {
        for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
          const o = Math.floor(rng() * 4);
          const x = i * s, y = j * s;
          const C = [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
          ctx.fillStyle = rgbStr(ramp(pal, 0.15 + 0.7 * ((i + j) / (cols + rows))));
          ctx.beginPath();
          ctx.moveTo(...C[o]); ctx.lineTo(...C[(o + 1) % 4]); ctx.lineTo(...C[(o + 2) % 4]);
          ctx.closePath();
          ctx.fill();
        }
        return;
      }
      ctx.lineCap = "butt";
      ctx.lineWidth = s * 0.28;
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        const x = i * s, y = j * s;
        ctx.strokeStyle = rgbStr(ramp(pal, 0.15 + 0.8 * ((i / cols + j / rows) / 2)));
        ctx.beginPath();
        if (rng() < 0.5) {
          ctx.arc(x, y, s / 2, 0, Math.PI / 2);
          ctx.moveTo(x + s / 2, y + s);
          ctx.arc(x + s, y + s, s / 2, Math.PI, 1.5 * Math.PI);
        } else {
          ctx.arc(x + s, y, s / 2, Math.PI / 2, Math.PI);
          ctx.moveTo(x, y + s / 2);
          ctx.arc(x, y + s, s / 2, -Math.PI / 2, 0, false);
        }
        ctx.stroke();
      }
    },
  },
});

/* ---------- strange attractors ---------- */

/* Continuous flows, integrated with classical Runge–Kutta. Each entry's
   params are its textbook values; `vary` names the ones a seed may move
   (and how far) while staying chaotic. */
const FLOWS = {
  lorenz: {
    name: "Lorenz attractor", wiki: "Lorenz_system",
    p: { s: 10, r: 28, b: 8 / 3 }, vary: { r: [24.5, 34] },
    x0: [0.1, 0, 0], dt: 0.005, steps: 34000,
    f: ({ s, r, b }, [x, y, z]) => [s * (y - x), x * (r - z) - y, x * y - b * z],
  },
  rossler: {
    name: "Rössler attractor", wiki: "Rössler_attractor",
    p: { a: 0.2, b: 0.2, c: 5.7 }, vary: { c: [5, 9] },
    x0: [1, 1, 1], dt: 0.02, steps: 32000,
    f: ({ a, b, c }, [x, y, z]) => [-y - z, x + a * y, b + z * (x - c)],
  },
  aizawa: {
    name: "Aizawa attractor", wiki: "Attractor",
    p: { a: 0.95, b: 0.7, c: 0.6, d: 3.5, e: 0.25, f: 0.1 }, vary: { a: [0.93, 0.96], c: [0.58, 0.62] },
    x0: [0.1, 0, 0], dt: 0.01, steps: 36000,
    f: ({ a, b, c, d, e, f }, [x, y, z]) => [
      (z - b) * x - d * y, d * x + (z - b) * y,
      c + a * z - (z * z * z) / 3 - (x * x + y * y) * (1 + e * z) + f * z * x * x * x],
  },
  thomas: {
    name: "Thomas' cyclically symmetric attractor", wiki: "Thomas'_cyclically_symmetric_attractor",
    p: { b: 0.208186 }, vary: { b: [0.17, 0.21] },
    x0: [0.1, 0, -0.1], dt: 0.05, steps: 40000,
    f: ({ b }, [x, y, z]) => [Math.sin(y) - b * x, Math.sin(z) - b * y, Math.sin(x) - b * z],
  },
  halvorsen: {
    name: "Halvorsen attractor", wiki: "Attractor",
    p: { a: 1.4 }, vary: { a: [1.27, 1.6] },
    x0: [-1.48, -1.51, 2.04], dt: 0.005, steps: 34000,
    f: ({ a }, [x, y, z]) => [-a * x - 4 * y - 4 * z - y * y,
                              -a * y - 4 * z - 4 * x - z * z,
                              -a * z - 4 * x - 4 * y - x * x],
  },
  chen: {
    name: "Chen attractor", wiki: "Multiscroll_attractor",
    p: { a: 35, b: 3, c: 28 }, vary: { c: [26, 28.5] },
    x0: [-0.1, 0.5, -0.6], dt: 0.002, steps: 40000,
    f: ({ a, b, c }, [x, y, z]) => [a * (y - x), (c - a) * x - x * z + c * y, x * y - b * z],
  },
  dadras: {
    name: "Dadras attractor", wiki: "Attractor",
    p: { a: 3, b: 2.7, c: 1.7, d: 2, e: 9 }, vary: { b: [2.5, 2.9] },
    x0: [1.1, 2.1, -2], dt: 0.005, steps: 36000,
    f: ({ a, b, c, d, e }, [x, y, z]) => [y - a * x + b * y * z, c * y - x * z + z, d * x * y - e * z],
  },
  rabinovich: {
    name: "Rabinovich–Fabrikant attractor", wiki: "Rabinovich–Fabrikant_equations",
    p: { al: 0.14, g: 0.1 }, vary: { al: [0.12, 0.16] },
    x0: [-1, 0, 0.5], dt: 0.005, steps: 40000,
    f: ({ al, g }, [x, y, z]) => [y * (z - 1 + x * x) + g * x,
                                  x * (3 * z + 1 - x * x) + g * y,
                                  -2 * z * (al + x * y)],
  },
  arneodo: {
    name: "Arneodo attractor", wiki: "Attractor",
    p: { a: -5.5, b: 3.5, c: -1 }, vary: { a: [-5.8, -5.2] },
    x0: [0.1, 0, 0], dt: 0.005, steps: 34000,
    f: ({ a, b, c }, [x, y, z]) => [y, z, -a * x - b * y - z + c * x * x * x],
  },
  lorenz84: {
    name: "Lorenz-84 attractor", wiki: "Attractor",
    p: { a: 0.95, b: 7.91, f: 4.83, g: 4.66 }, vary: { f: [4.6, 5.0] },
    x0: [-0.2, -2.8, 2.8], dt: 0.005, steps: 40000,
    f: ({ a, b, f, g }, [x, y, z]) => [-a * x - y * y - z * z + a * f,
                                       -y + x * y - b * x * z + g,
                                       -z + b * x * y + x * z],
  },
};

/* RK4 trajectory, transient dropped, thinned to at most ~24k points.
   Returns null if the orbit escapes or dies (a parameter pushed too far). */
function integrateFlow(F, p) {
  const f = (v) => F.f(p, v);
  let v = F.x0.slice();
  const h = F.dt;
  const pts = [], spd = [];
  const keep = Math.max(1, Math.ceil(F.steps / 24000));
  for (let i = 0; i < F.steps + 1500; i++) {
    const k1 = f(v);
    const k2 = f(v.map((x, j) => x + (h / 2) * k1[j]));
    const k3 = f(v.map((x, j) => x + (h / 2) * k2[j]));
    const k4 = f(v.map((x, j) => x + h * k3[j]));
    v = v.map((x, j) => x + (h / 6) * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]));
    if (!v.every(Number.isFinite) || Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2]) > 1e5) return null;
    if (i >= 1500 && i % keep === 0) {
      pts.push(v);
      spd.push(Math.hypot(...k1));
    }
  }
  // collapsed onto a fixed point or a small cycle? reject
  let x0 = Infinity, x1 = -Infinity;
  for (const q of pts.slice(-4000)) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); }
  return x1 - x0 > 1e-3 ? { pts, spd } : null;
}

/* how much of its bounding box an orbit fills (occupied cells of a 24³
   grid): a chaotic attractor fills a volume, a periodic window traces a
   few closed loops */
function flowOccupancy(pts) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const q of pts) for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], q[j]); hi[j] = Math.max(hi[j], q[j]); }
  const cells = new Set();
  for (const q of pts) {
    let k = 0;
    for (let j = 0; j < 3; j++) k = k * 24 + Math.floor(((q[j] - lo[j]) / (hi[j] - lo[j] || 1)) * 23.999);
    cells.add(k);
  }
  return cells.size;
}

/* Iterated maps of the plane, for density plots like the Clifford and
   de Jong attractors. `pick` draws parameters; forms with an open
   parameter space are screened for orbits that actually spread out. */
const MAPS = {
  henon: {
    name: "Hénon map", wiki: "Hénon_map", screen: false,
    pick: (rng) => ({ a: 1.38 + rng() * 0.04, b: 0.3 }),
    title: (P) => `Hénon map, a = ${P.a.toFixed(3)}`,
    step: (P, x, y) => [1 - P.a * x * x + y, P.b * x],
  },
  ikeda: {
    name: "Ikeda map", wiki: "Ikeda_map", screen: false,
    pick: (rng) => ({ u: 0.86 + rng() * 0.12 }),
    title: (P) => `Ikeda map, u = ${P.u.toFixed(3)}`,
    step: (P, x, y) => {
      const t = 0.4 - 6 / (1 + x * x + y * y);
      return [1 + P.u * (x * Math.cos(t) - y * Math.sin(t)), P.u * (x * Math.sin(t) + y * Math.cos(t))];
    },
  },
  gumowski: {
    name: "Gumowski–Mira attractor", wiki: "Attractor", screen: true,
    pick: (rng) => ({ mu: -0.95 + rng() * 1.3 }),
    title: (P) => `Gumowski–Mira attractor, μ = ${P.mu.toFixed(3)}`,
    step: (P, x, y) => {
      const g = (t) => P.mu * t + (2 * (1 - P.mu) * t * t) / (1 + t * t);
      const nx = y + 0.008 * (1 - 0.05 * y * y) * y + g(x);
      return [nx, -x + g(nx)];
    },
  },
  hopalong: {
    name: "Hopalong attractor", wiki: "Attractor", screen: true,
    pick: (rng) => ({ a: rng() * 10, b: rng() * 10, c: rng() * 10 }),
    title: (P) => `Hopalong attractor (${P.a.toFixed(2)}, ${P.b.toFixed(2)}, ${P.c.toFixed(2)})`,
    step: (P, x, y) => [y - Math.sign(x) * Math.sqrt(Math.abs(P.b * x - P.c)), P.a - x],
  },
  svensson: {
    name: "Svensson attractor", wiki: "Attractor", screen: true,
    pick: (rng) => ({ a: rng() * 6 - 3, b: rng() * 6 - 3, c: rng() * 6 - 3, d: rng() * 6 - 3 }),
    title: (P) => `Svensson attractor (${[P.a, P.b, P.c, P.d].map((v) => v.toFixed(2)).join(", ")})`,
    step: (P, x, y) => [P.d * Math.sin(P.a * x) - Math.sin(P.b * y), P.c * Math.cos(P.a * x) + Math.cos(P.b * y)],
  },
  bedhead: {
    name: "Bedhead attractor", wiki: "Attractor", screen: true,
    pick: (rng) => ({ a: rng() * 2 - 1, b: (rng() < 0.5 ? -1 : 1) * (0.25 + rng() * 0.75) }),
    title: (P) => `Bedhead attractor (${P.a.toFixed(2)}, ${P.b.toFixed(2)})`,
    step: (P, x, y) => [Math.sin((x * y) / P.b) * y + Math.cos(P.a * x - y), x + Math.sin(y) / P.b],
  },
};

/* late-orbit bounding box and spread (occupied cells of a 50x50 grid) */
function mapOrbitStats(M, P, n = 9000) {
  let x = 0.1, y = 0.1;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const late = [];
  for (let i = 0; i < n; i++) {
    [x, y] = M.step(P, x, y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) + Math.abs(y) > 1e6) return null;
    if (i > n / 3) {
      late.push(x, y);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  if (x1 - x0 < 1e-6 || y1 - y0 < 1e-6) return null;
  const cells = new Set();
  for (let i = 0; i < late.length; i += 2) {
    cells.add(Math.floor(((late[i] - x0) / (x1 - x0)) * 49.999) * 50 +
              Math.floor(((late[i + 1] - y0) / (y1 - y0)) * 49.999));
  }
  return { bbox: [x0, y0, x1, y1], spread: cells.size, end: [x, y] };
}

Object.assign(GENERATORS, {
  flow3d: {
    name: "Strange attractor", wiki: "Attractor", view: "3d",
    params: (rng) => {
      const key = genPick(rng, Object.keys(FLOWS));
      const F = FLOWS[key];
      const p = { ...F.p };
      for (const [k, [lo, hi]] of Object.entries(F.vary)) p[k] = lo + rng() * (hi - lo);
      return { key, p, color: rng() < 0.55 ? "speed" : "time" };
    },
    title: (P) => FLOWS[P.key].name,
    wikiFor: (P) => FLOWS[P.key].wiki,
    render(ctx, P, rng, pal, W, H) {
      const F = FLOWS[P.key];
      // a varied parameter can tip some flows out of chaos; fall back to
      // the textbook values, which are known to work
      const base = integrateFlow(F, F.p);
      let orbit = integrateFlow(F, P.p);
      // ...or into a periodic window, which fills far less of space
      if (!orbit || flowOccupancy(orbit.pts) < 0.6 * flowOccupancy(base.pts)) orbit = base;
      const { pts, spd } = orbit;
      const sorted = spd.slice().sort((a, b) => a - b);
      const lo = sorted[Math.floor(sorted.length * 0.02)], hi = sorted[Math.floor(sorted.length * 0.98)];
      const tone = (i) => (P.color === "speed"
        ? 0.15 + 0.8 * clamp01((spd[i] - lo) / (hi - lo || 1))
        : 0.15 + 0.8 * (i / pts.length));
      const camera = makeCamera(pts, rng, W, H, 0.42);
      if (genCapture) {
        genCapture.alpha = 0.7;
        for (let i = 0; i < pts.length - 1; i++) {
          captureLine(camera.rotate(pts[i]), camera.rotate(pts[i + 1]), ramp(pal, tone(i)), 1.6);
        }
        return;
      }
      const P2 = pts.map((q) => camera.project(q));
      const order = P2.slice(0, -1).map((_, i) => i)
        .sort((i, j) => (P2[j][2] + P2[j + 1][2]) - (P2[i][2] + P2[i + 1][2]));
      let dmin = Infinity, dmax = -Infinity;
      for (const q of P2) { dmin = Math.min(dmin, q[2]); dmax = Math.max(dmax, q[2]); }
      ctx.lineCap = "round";
      ctx.lineWidth = 1.5;
      for (const i of order) {
        const near = 1 - ((P2[i][2] - dmin) / (dmax - dmin || 1));
        ctx.strokeStyle = rgbStr(ramp(pal, tone(i)), 0.4 + 0.45 * near);
        ctx.beginPath();
        ctx.moveTo(P2[i][0], P2[i][1]);
        ctx.lineTo(P2[i + 1][0], P2[i + 1][1]);
        ctx.stroke();
      }
    },
  },
  chaosmap: {
    name: "Strange attractor", wiki: "Attractor",
    params: (rng) => {
      const key = genPick(rng, Object.keys(MAPS));
      const M = MAPS[key];
      for (let tries = 0; tries < 80; tries++) {
        const P = M.pick(rng);
        if (!M.screen) return { key, P };
        const st = mapOrbitStats(M, P);
        if (st && st.spread > 450) return { key, P };
      }
      return { key: "ikeda", P: { u: 0.918 } };
    },
    title: (p) => MAPS[p.key].title(p.P),
    wikiFor: (p) => MAPS[p.key].wiki,
    render(ctx, p, rng, pal, W, H) {
      const M = MAPS[p.key];
      const st = mapOrbitStats(M, p.P, 30000);
      const [x0, y0, x1, y1] = st.bbox;
      let [x, y] = st.end;
      const vx = (x1 - x0) * 0.03, vy = (y1 - y0) * 0.03;
      densityPlot(ctx, pal, W, H, (emit) => {
        for (let i = 0; i < 1500000; i++) {
          const [nx, ny] = M.step(p.P, x, y);
          emit(nx, -ny, clamp01(Math.hypot((nx - x) / (x1 - x0), (ny - y) / (y1 - y0)) * 2));
          x = nx; y = ny;
        }
      }, [x0 - vx, -y1 - vy, x1 + vx, -y0 + vy], (v, t) => ramp(pal, 0.2 + 0.75 * (0.5 * v + 0.5 * t)));
    },
  },
});

/* ---------- more surfaces: implicit fields written once ----------

   A field is written once, as a GLSL function body over x, y, z; the JS
   twin the canvas fallback and the framing mesh need is derived from it
   mechanically, so the two can't drift apart. Bodies use only float
   declarations, arithmetic and sqrt/sin/cos/exp/abs. */
function field(body) {
  const js = body
    .replace(/\bfloat\s+/g, "let ")
    .replace(/\b(sqrt|sin|cos|tan|exp|abs|log)\(/g, "Math.$1(");
  return {
    js: new Function("x", "y", "z", js),
    glsl: `float F(vec3 p) { float x = p.x, y = p.y, z = p.z; ${body} }`,
  };
}

/* a raymarched implicit kind; forms: { key: { name, wiki, body, box, ball } }.
   ball > 0 clips to a sphere of that radius (open surface), else to the cube. */
function implicitKind(name, wiki, forms, opts = {}) {
  const keys = Object.keys(forms);
  const built = {};
  const get = (k) => (built[k] ||= field(forms[k].body));
  return {
    name, wiki, view: "3d",
    params: (rng) => ({ form: genPick(rng, keys) }),
    title: (p) => forms[p.form].name,
    wikiFor: (p) => forms[p.form].wiki || wiki,
    render(ctx, p, rng, pal, W, H) {
      const f = forms[p.form], { js, glsl } = get(p.form);
      if (genCapture) {
        captureImplicit(js, glsl, { box: f.box, ball: f.ball || 0, clipR: f.ball || 0 },
                        rng, pal, W, H, 0.4, opts.gloss ?? 0.45);
        return;
      }
      const tris = toneTris(implicitMesh(js, f.box, 72, f.ball ? { clipR: f.ball } : {}), rng);
      renderTris(ctx, rng, pal, tris, W, H, { fill: 0.4, edgeWidth: 0, gloss: opts.gloss ?? 0.45 });
    },
  };
}

/* more triply periodic minimal surfaces (nodal approximations) */
const TPMS_X = {
  fischerKoch: ["Fischer–Koch S surface", "Triply_periodic_minimal_surface",
    "cos(2.0*x)*sin(y)*cos(z) + cos(x)*cos(2.0*y)*sin(z) + sin(x)*cos(y)*cos(2.0*z)"],
  lidinoid: ["Lidinoid", "Triply_periodic_minimal_surface",
    "0.5*(sin(2.0*x)*cos(y)*sin(z) + sin(2.0*y)*cos(z)*sin(x) + sin(2.0*z)*cos(x)*sin(y))" +
    " - 0.5*(cos(2.0*x)*cos(2.0*y) + cos(2.0*y)*cos(2.0*z) + cos(2.0*z)*cos(2.0*x)) + 0.15"],
  frd: ["Schoen F-RD surface", "Triply_periodic_minimal_surface",
    "4.0*cos(x)*cos(y)*cos(z) - (cos(2.0*x)*cos(2.0*y) + cos(2.0*y)*cos(2.0*z) + cos(2.0*z)*cos(2.0*x))"],
  splitP: ["Split P surface", "Triply_periodic_minimal_surface",
    "1.1*(sin(2.0*x)*sin(z)*cos(y) + sin(2.0*y)*sin(x)*cos(z) + sin(2.0*z)*sin(y)*cos(x))" +
    " - 0.2*(cos(2.0*x)*cos(2.0*y) + cos(2.0*y)*cos(2.0*z) + cos(2.0*z)*cos(2.0*x))" +
    " - 0.4*(cos(2.0*x) + cos(2.0*y) + cos(2.0*z))"],
};

/* Herwig Hauser's gallery of singular algebraic surfaces, as he published
   them (F = left − right), each shifted/clipped to frame its singularity */
const HAUSER = {
  zitrus: { name: "Zitrus, after Herwig Hauser", box: 0.62, ball: 0,
    body: "float v = y + 0.5; float w = 1.0 - v; return x*x + z*z - v*v*v*w*w*w;" },
  dingdong: { name: "Dingdong, after Herwig Hauser", box: 1.3, ball: 1.25,
    body: "return x*x + y*y + z*z*z - z*z;" },
  kolibri: { name: "Kolibri, after Herwig Hauser", box: 1.3, ball: 1.2,
    body: "return x*x*x + x*x*z*z - y*y;" },
  daisy: { name: "Daisy, after Herwig Hauser", box: 1.3, ball: 1.2,
    body: "float a = x*x - y*y*y; float b = z*z - y*y; return a*a - b*b*b;" },
  helix: { name: "Helix, after Herwig Hauser", box: 1.8, ball: 1.7,
    body: "return 6.0*x*x - 2.0*x*x*x*x - y*y*z*z;" },
  sofa: { name: "Sofa, after Herwig Hauser", box: 1.3, ball: 1.2,
    body: "return x*x + y*y*y + z*z*z*z*z;" },
  tuelle: { name: "Tülle, after Herwig Hauser", box: 1.1, ball: 1.0,
    body: "return y*z*(x*x + y - z);" },
  calypso: { name: "Calypso, after Herwig Hauser", box: 1.3, ball: 1.2,
    body: "return x*x + y*y*z - z*z;" },
  crixxi: { name: "Crixxi, after Herwig Hauser", box: 1.5, ball: 1.45,
    body: "float a = y*y + z*z - 1.0; float b = x*x + y*y - 1.0; return a*a + b*b*b;" },
  visavis: { name: "Vis-à-vis, after Herwig Hauser", box: 1.3, ball: 1.2,
    body: "return x*x - x*x*x + y*y + y*y*y*y + z*z*z - z*z*z*z;" },
};

/* surfaces with many nodes, and other classics */
const ALG_X = {
  togliatti: { name: "Togliatti quintic", wiki: "Togliatti_surface", box: 5.2, ball: 5,
    body: "float s = sqrt(5.0 - sqrt(5.0)); float q = 4.0*(x*x + y*y - z*z) + 1.0 + 3.0*sqrt(5.0);" +
          " return 64.0*(x - 1.0)*(x*x*x*x - 4.0*x*x*x - 10.0*x*x*y*y - 4.0*x*x + 16.0*x" +
          " - 20.0*x*y*y + 5.0*y*y*y*y + 16.0 - 20.0*y*y) - 5.0*s*(2.0*z - s)*q*q;" },
  chmutov6: { name: "Chmutov sextic", wiki: "Chebyshev_polynomials", box: 1.05, ball: 0,
    body: "float a = x*x, b = y*y, c = z*z;" +
          " return (32.0*a*a*a - 48.0*a*a + 18.0*a - 1.0) + (32.0*b*b*b - 48.0*b*b + 18.0*b - 1.0)" +
          " + (32.0*c*c*c - 48.0*c*c + 18.0*c - 1.0) + 1.0;" },
  chmutov8: { name: "Chmutov octic", wiki: "Chebyshev_polynomials", box: 1.03, ball: 0,
    body: "float a = x*x, b = y*y, c = z*z;" +
          " return (128.0*a*a*a*a - 256.0*a*a*a + 160.0*a*a - 32.0*a + 1.0)" +
          " + (128.0*b*b*b*b - 256.0*b*b*b + 160.0*b*b - 32.0*b + 1.0)" +
          " + (128.0*c*c*c*c - 256.0*c*c*c + 160.0*c*c - 32.0*c + 1.0) + 1.0;" },
  cassini4: { name: "Cassini surface, four foci", wiki: "Cassini_oval", box: 1.9, ball: 0,
    body: "float k = 0.577; float a = (x-k)*(x-k) + (y-k)*(y-k) + (z-k)*(z-k);" +
          " float b = (x-k)*(x-k) + (y+k)*(y+k) + (z+k)*(z+k);" +
          " float c = (x+k)*(x+k) + (y-k)*(y-k) + (z+k)*(z+k);" +
          " float d = (x+k)*(x+k) + (y+k)*(y+k) + (z-k)*(z-k); return a*b*c*d - 1.05;" },
  cassini6: { name: "Cassini surface, six foci", wiki: "Cassini_oval", box: 1.9, ball: 0,
    body: "float a = (x-1.0)*(x-1.0) + y*y + z*z, b = (x+1.0)*(x+1.0) + y*y + z*z;" +
          " float c = x*x + (y-1.0)*(y-1.0) + z*z, d = x*x + (y+1.0)*(y+1.0) + z*z;" +
          " float e = x*x + y*y + (z-1.0)*(z-1.0), f = x*x + y*y + (z+1.0)*(z+1.0);" +
          " return a*b*c*d*e*f - 1.8;" },
  heart: { name: "Taubin's heart surface", wiki: "Implicit_surface", box: 1.6, ball: 0,
    body: "float a = x*x + 2.25*y*y + z*z - 1.0; return a*a*a - x*x*z*z*z - 0.1125*y*y*z*z*z;" },
};

const SCHERK = {
  first: { name: "Scherk's first surface, doubly periodic", wiki: "Scherk_surface", box: 4.6, ball: 0,
    body: "return exp(z)*cos(y) - cos(x);" },
  second: { name: "Scherk's second surface, singly periodic", wiki: "Scherk_surface", box: 3.0, ball: 0,
    body: "return sin(z) - 0.25*(exp(x) - exp(-x))*(exp(y) - exp(-y));" },
};

const spow = (v, e) => Math.sign(v) * Math.abs(v) ** e;

Object.assign(GENERATORS, {
  tpmsx: (() => {
    const fields = {};
    const get = (k) => (fields[k] ||= field(`return ${TPMS_X[k][2]};`));
    return {
      name: "Triply periodic minimal surface", wiki: "Triply_periodic_minimal_surface", view: "3d",
      params: (rng) => ({
        form: genPick(rng, Object.keys(TPMS_X)),
        cells: genPick(rng, [1, 1.5]),
        ball: rng() < 0.5,
        sheet: rng() < 0.4,
      }),
      title: (p) => `${TPMS_X[p.form][0]}${p.sheet ? ", thickened sheet" : ""}` +
                    `${p.ball ? ", cut by a sphere" : ", cubic cell"}`,
      wikiFor: (p) => TPMS_X[p.form][1],
      render(ctx, p, rng, pal, W, H) {
        const f = get(p.form).js;
        const b = Math.PI * p.cells, R2 = (b * 0.97) ** 2;
        const F = (x, y, z) => {
          let v = f(x, y, z);
          if (p.sheet) v = Math.abs(v) - 0.3;
          if (p.ball) v = smoothMax(v, (x * x + y * y + z * z - R2) / (2 * b), 0.7);
          return v;
        };
        if (genCapture) {
          const glsl = `float F0(vec3 p) { float x = p.x, y = p.y, z = p.z; return ${TPMS_X[p.form][2]}; }\n` +
            `float F(vec3 p) { float v = F0(p);` + (p.sheet ? " v = abs(v) - 0.3;" : "") +
            (p.ball ? ` v = smax(v, (dot(p, p) - ${glf(R2)}) / ${glf(2 * b)}, 0.7);` : "") + " return v; }";
          captureImplicit(F, glsl, { box: b, ball: p.ball ? b : 0 }, rng, pal, W, H, 0.4, 0.4);
          return;
        }
        const tris = toneTris(implicitMesh(F, b, 60), rng);
        renderTris(ctx, rng, pal, tris, W, H, { fill: 0.4, edgeWidth: 0, gloss: 0.4 });
      },
    };
  })(),
  scherk: implicitKind("Scherk surface", "Scherk_surface", SCHERK, { gloss: 0.4 }),
  hauser: implicitKind("Singular surface", "Algebraic_surface", HAUSER, { gloss: 0.5 }),
  algx: implicitKind("Algebraic surface", "Algebraic_surface", ALG_X, { gloss: 0.45 }),

  minimalx: surfaceKind("Minimal surface", "Minimal_surface", {
    params: (rng) => ({ form: genPick(rng, ["henneberg", "bour", "richmond", "catalan"]) }),
    title: (p) => ({ henneberg: "Henneberg surface", bour: "Bour's minimal surface",
                     richmond: "Richmond surface", catalan: "Catalan's minimal surface" })[p.form],
    wikiFor: (p) => ({ henneberg: "Henneberg_surface", bour: "Bour's_minimal_surface",
                       richmond: "Richmond_surface", catalan: "Catalan's_minimal_surface" })[p.form],
    spec: (p) => ({
      henneberg: {
        f: (u, v) => [2 * sinh(u) * cos(v) - (2 / 3) * sinh(3 * u) * cos(3 * v),
                      2 * sinh(u) * sin(v) + (2 / 3) * sinh(3 * u) * sin(3 * v),
                      2 * cosh(2 * u) * cos(2 * v)],
        u: [0, 0.95], v: [0, TAU], nu: 60, nv: 180 },
      bour: {
        f: (r, t) => [r * cos(t) - 0.5 * r * r * cos(2 * t), -r * sin(t) - 0.5 * r * r * sin(2 * t),
                      (4 / 3) * r ** 1.5 * cos(1.5 * t)],
        u: [0, 1.15], v: [0, 2 * TAU], nu: 50, nv: 240 },
      richmond: {
        f: (r, t) => [-cos(t) / (2 * r) - (r ** 3 * cos(3 * t)) / 6,
                      -sin(t) / (2 * r) + (r ** 3 * sin(3 * t)) / 6, r * cos(t)],
        u: [0.38, 1.3], v: [0, TAU], nu: 60, nv: 180 },
      catalan: {
        f: (u, v) => [u - sin(u) * cosh(v), 1 - cos(u) * cosh(v), 4 * sin(u / 2) * sinh(v / 2)],
        u: [-TAU, TAU], v: [-1.4, 1.4], nu: 220, nv: 50 },
    })[p.form],
  }),

  classicsurf: surfaceKind("Algebraic surface", "Algebraic_surface", {
    params: (rng) => ({
      form: genPick(rng, ["dupin", "dupin", "plucker", "whitney", "bohemian", "crosscap"]),
      b: 0.55 + rng() * 0.4, d: 0.15 + rng() * 0.45, n: genPick(rng, [2, 2, 3, 4]),
    }),
    title: (p) => ({ dupin: "Dupin cyclide", plucker: p.n === 2 ? "Plücker's conoid" : `Plücker's conoid, n = ${p.n}`,
                     whitney: "Whitney umbrella", bohemian: "Bohemian dome", crosscap: "Cross-cap" })[p.form],
    wikiFor: (p) => ({ dupin: "Dupin_cyclide", plucker: "Plücker's_conoid", whitney: "Whitney_umbrella",
                       bohemian: "Bohemian_dome", crosscap: "Cross-cap" })[p.form],
    spec: (p) => {
      if (p.form === "dupin") {
        const a = 1, b = p.b, c = sqrt(a * a - b * b), d = p.d;
        return { f: (u, v) => {
          const den = a - c * cos(u) * cos(v);
          return [(d * (c - a * cos(u) * cos(v)) + b * b * cos(u)) / den,
                  (b * sin(u) * (a - d * cos(v))) / den, (b * sin(v) * (c * cos(u) - d)) / den];
        }, u: [0, TAU], v: [0, TAU], nu: 140, nv: 90 };
      }
      if (p.form === "plucker") {
        return { f: (r, t) => [r * cos(t), r * sin(t), 0.8 * sin(p.n * t)],
                 u: [-1, 1], v: [0, Math.PI], nu: 50, nv: 200 };
      }
      if (p.form === "whitney") {
        return { f: (u, v) => [u * v, u, v * v], u: [-1, 1], v: [-1, 1], nu: 90, nv: 90 };
      }
      if (p.form === "bohemian") {
        return { f: (u, v) => [0.5 * cos(u), 1 * cos(v) + 0.5 * sin(u), sin(v)],
                 u: [0, TAU], v: [0, TAU], nu: 120, nv: 120 };
      }
      return { f: (u, v) => [cos(u) * sin(2 * v), sin(u) * sin(2 * v),
                             cos(v) ** 2 - cos(u) ** 2 * sin(v) ** 2],
               u: [0, TAU], v: [0, Math.PI / 2], nu: 140, nv: 70 };
    },
  }),

  superquadric: surfaceKind("Superquadric", "Superquadrics", {
    params: (rng) => ({
      toroid: rng() < 0.45,
      m: genPick(rng, [0.25, 0.4, 0.6, 1, 1.6, 2.5, 3]),
      n: genPick(rng, [0.25, 0.4, 0.6, 1, 1.6, 2.5, 3]),
      r: 0.3 + rng() * 0.25,
    }),
    title: (p) => `${p.toroid ? "Supertoroid" : "Superellipsoid"}, exponents ${p.m} and ${p.n}`,
    spec: (p) => (p.toroid
      ? { f: (u, v) => {
            const k = 1 + p.r * spow(cos(v), p.n);
            return [k * spow(cos(u), p.m), k * spow(sin(u), p.m), p.r * spow(sin(v), p.n)];
          }, u: [-Math.PI, Math.PI], v: [-Math.PI, Math.PI], nu: 150, nv: 80 }
      : { f: (u, v) => [spow(cos(v), p.n) * spow(cos(u), p.m), spow(cos(v), p.n) * spow(sin(u), p.m),
                        spow(sin(v), p.n)],
          u: [-Math.PI, Math.PI], v: [-Math.PI / 2, Math.PI / 2], nu: 150, nv: 90 }),
  }),

  sievert: surfaceKind("Sievert's surface", "Gaussian_curvature", {
    title: () => "Sievert's surface, constant positive curvature",
    spec: () => ({
      f: (u, v) => {
        const C = 1, k = sqrt(C + 1);
        const phi = -u / k + Math.atan(k * tan(u));
        const a = 2 / (C + 1 - C * sin(v) ** 2 * cos(u) ** 2);
        const r = (a * sqrt((C + 1) * (1 + C * sin(u) ** 2)) * sin(v)) / sqrt(C);
        return [r * cos(phi), r * sin(phi), (log(tan(v / 2)) + a * (C + 1) * cos(v)) / sqrt(C)];
      }, u: [-Math.PI / 2 + 0.12, Math.PI / 2 - 0.12], v: [0.12, Math.PI - 0.12], nu: 160, nv: 100 }),
  }),

  breather: surfaceKind("Breather surface", "Breather_surface", {
    title: () => "Breather surface, constant negative curvature",
    spec: () => {
      const b = 0.4, r = 1 - b * b, w = sqrt(r);
      return {
        f: (u, v) => {
          const den = b * ((w * cosh(b * u)) ** 2 + (b * sin(w * v)) ** 2);
          return [-u + (2 * r * cosh(b * u) * sinh(b * u)) / den,
                  (2 * w * cosh(b * u) * (-(w * cos(v) * cos(w * v)) - sin(v) * sin(w * v))) / den,
                  (2 * w * cosh(b * u) * (-(w * sin(v) * cos(w * v)) + cos(v) * sin(w * v))) / den];
        }, u: [-13.2, 13.2], v: [-37.4, 37.4], nu: 130, nv: 320, fill: 0.4 };
    },
  }),
});

/* ---------- cellular & modular forms ----------

   Space divided into repeated cells. Muqarnas belong here: a star or
   girih tessellation lifted into tiers, each cell a corbelled niche,
   each tier offset half a cell from the one below. */

/* one muqarnas niche: a faceted concave cell between two pendant tips
   (the tier's bottom edge) and the tier above, pushed outward in the
   middle — pointed across, rounded upward */
function muqarnasCell(rad, z0, z1, a0, a1, depth, star, n) {
  const shape = (th) => 1 + star * Math.cos(n * th);
  return (u, v) => {
    const th = a0 + (a1 - a0) * u;
    const across = Math.pow(1 - Math.abs(2 * u - 1), 0.65);   // pointed niche
    const r = (rad(0) + (rad(1) - rad(0)) * v + depth * across * Math.sin(Math.PI * v)) * shape(th);
    return [r * Math.cos(th), r * Math.sin(th), z0 + (z1 - z0) * v];
  };
}

/* box [x0..x1]×[y0..y1]×[z0..z1] as a convex point set for solidTris */
const boxPts = (x0, x1, y0, y1, z0, z1) =>
  [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
   [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];

/* translate a prototype's hull faces instead of re-hulling every cell */
function cellTris(faces, center, shrink, tone, out) {
  for (const f of faces) {
    polyTris(f.pts.map((p) => vadd(center, vscale(p, shrink))), tone, 1, out);
  }
}

const HONEYCOMBS = {
  kelvin: {
    name: "Bitruncated cubic honeycomb (Kelvin cells)", wiki: "Bitruncated_cubic_honeycomb",
    // every permutation of (0, ±1, ±2)
    cell: () => dedupePoints([[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
      .flatMap((perm) => signs(perm))),
    centers: (R) => {
      const out = [];
      for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (let k = -R; k <= R; k++) {
        out.push([4 * i, 4 * j, 4 * k], [4 * i + 2, 4 * j + 2, 4 * k + 2]);
      }
      return out;
    },
    scale: 4,
  },
  rhombic: {
    name: "Rhombic dodecahedral honeycomb", wiki: "Rhombic_dodecahedral_honeycomb",
    cell: () => [...signs([1, 1, 1]), [2, 0, 0], [-2, 0, 0], [0, 2, 0], [0, -2, 0], [0, 0, 2], [0, 0, -2]],
    centers: (R) => {
      const out = [];
      for (let i = -2 * R; i <= 2 * R; i++) for (let j = -2 * R; j <= 2 * R; j++) for (let k = -2 * R; k <= 2 * R; k++) {
        if ((i + j + k) % 2 === 0) out.push([2 * i, 2 * j, 2 * k]);
      }
      return out;
    },
    scale: 2.8,
  },
  hexprism: {
    name: "Hexagonal prismatic honeycomb", wiki: "Hexagonal_prismatic_honeycomb",
    cell: () => Array.from({ length: 6 }, (_, k) => {
      const a = (k * Math.PI) / 3;
      return [[cos(a), sin(a), -0.6], [cos(a), sin(a), 0.6]];
    }).flat(),
    centers: (R) => {
      const out = [];
      for (let i = -2 * R; i <= 2 * R; i++) for (let j = -2 * R; j <= 2 * R; j++) for (let k = -2 * R; k <= 2 * R; k++) {
        out.push([1.5 * i, Math.sqrt(3) * (j + (i & 1 ? 0.5 : 0)), 1.2 * k]);
      }
      return out;
    },
    scale: 1.6,
  },
  cubic: {
    name: "Cubic honeycomb", wiki: "Cubic_honeycomb",
    cell: () => signs([1, 1, 1]),
    centers: (R) => {
      const out = [];
      for (let i = -2 * R; i <= 2 * R; i++) for (let j = -2 * R; j <= 2 * R; j++) for (let k = -2 * R; k <= 2 * R; k++) {
        out.push([2 * i, 2 * j, 2 * k]);
      }
      return out;
    },
    scale: 2,
  },
};

/* cellular noise for the foam: jittered cell points from a hash of the
   cell index; F1/F2 = nearest and second-nearest distances. GLSL here,
   and a JS twin (hash3Matched) that must match it term for term. */
const CELLULAR_GLSL = (s, jit) => `
vec3 hash3(vec3 c) {
  return fract(sin(vec3(dot(c, vec3(127.1, 311.7, 74.7)), dot(c, vec3(144.1, 294.7, 108.7)),
                        dot(c, vec3(168.1, 270.7, 156.7))) + ${glf(s)}) * 43758.5453);
}
vec2 cellular(vec3 p) {
  vec3 i = floor(p);
  float f1 = 1e9, f2 = 1e9;
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) {
    vec3 g = i + vec3(float(a), float(b), float(c));
    vec3 q = g + 0.5 + ${glf(jit)} * (hash3(g) - 0.5);
    float d = length(q - p);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
  }
  return vec2(f1, f2);
}`;

/* the JS hash has to match the GLSL one term for term */
function hash3Matched(x, y, z, s) {
  const fr = (t) => t - Math.floor(t);
  return [
    fr(Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s) * 43758.5453),
    fr(Math.sin(x * 144.1 + y * 294.7 + z * 108.7 + s) * 43758.5453),
    fr(Math.sin(x * 168.1 + y * 270.7 + z * 156.7 + s) * 43758.5453),
  ];
}

Object.assign(GENERATORS, {
  muqarnas: surfaceKind("Muqarnas", "Muqarnas", {
    params: (rng) => ({
      form: genPick(rng, ["dome", "dome", "hood", "star"]),
      n: genPick(rng, [8, 8, 12, 16]),
      tiers: 5 + Math.floor(rng() * 3),
      depth: 0.5 + rng() * 0.4,
      star: 0.06 + rng() * 0.08,
    }),
    title: (p) => ({ dome: `Muqarnas dome, ${p.n} cells, ${p.tiers} tiers`,
                     hood: `Muqarnas semi-dome (portal hood), ${p.tiers} tiers`,
                     star: `Muqarnas dome on a ${p.n / 2}-pointed star plan` })[p.form],
    spec: (p) => {
      const T = p.tiers;
      // dome profile: radius shrinks and height rises along a flattened quarter circle
      const phi = (k) => (k / T) * (Math.PI / 2) * 0.93;
      const R = (k) => Math.cos(phi(k)), Z = (k) => 0.9 * Math.sin(phi(k));
      const half = p.form === "hood";
      const patches = [];
      for (let k = 0; k < T; k++) {
        // fewer, larger cells near the crown, as the star pattern closes
        const n = k >= T - 2 ? Math.max(4, p.n / 2) : p.n;
        const span = half ? Math.PI : TAU;
        const cells = half ? n / 2 : n;
        const off = (k % 2 ? 0.5 : 0) * (span / cells);
        const width = (span / cells) * R(k);
        for (let i = 0; i < cells + (half && k % 2 ? -1 : 0); i++) {
          const a0 = (half ? 0 : 0) + off + (i * span) / cells, a1 = a0 + span / cells;
          patches.push(muqarnasCell((t) => (t === 0 ? R(k) : R(k + 1)), Z(k), Z(k + 1), a0, a1,
            p.depth * width, p.form === "star" ? p.star : 0, p.n / 2));
        }
      }
      return { patches, u: [0, 1], v: [0, 1], nu: 7, nv: 6, fill: 0.42, flat: true,
               style: "smooth", view: { axis: [0, 0, 1], lo: 0.55, hi: 0.93, side: "below" } };
    },
  }),

  honeycomb: {
    name: "Honeycomb", wiki: "Honeycomb_(geometry)", view: "3d",
    params: (rng) => ({
      form: genPick(rng, Object.keys(HONEYCOMBS)),
      cut: genPick(rng, ["ball", "octant", "slab"]),
      shrink: 0.84 + rng() * 0.12,
    }),
    title: (p) => `${HONEYCOMBS[p.form].name}${p.cut === "octant" ? ", cut away" : p.cut === "slab" ? ", a slab" : ""}`,
    wikiFor: (p) => HONEYCOMBS[p.form].wiki,
    render(ctx, p, rng, pal, W, H) {
      const hc = HONEYCOMBS[p.form];
      const faces = hullFaces(hc.cell());
      const rad = 2.2 * hc.scale;
      const keep = (c) => {
        const r = vlen(c);
        if (p.cut === "slab") return Math.abs(c[2]) <= hc.scale * 0.6 && Math.hypot(c[0], c[1]) <= rad;
        if (r > rad) return false;
        return !(p.cut === "octant" && c[0] > 0 && c[1] > 0 && c[2] > 0);
      };
      const centers = hc.centers(3).filter(keep);
      const tris = [];
      for (const c of centers) {
        cellTris(faces, c, p.shrink, 0.15 + 0.8 * clamp01(vlen(c) / rad), tris);
      }
      renderTris(ctx, rng, pal, tris, W, H, { fill: 0.42, edgeWidth: 1.1 });
    },
  },

  voronoifoam: {
    name: "Voronoi foam", wiki: "Voronoi_diagram", view: "3d",
    params: (rng) => ({ seed: rng() * 100, jit: 0.7 + rng() * 0.3, w: 0.025 + rng() * 0.035,
                        R: 2.2 + rng() * 1.3 }),
    title: (p) => "Voronoi foam, the cell walls of a random point set",
    render(ctx, p, rng, pal, W, H) {
      const F = (x, y, z) => {
        const fr = (t) => t - Math.floor(t);
        const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
        let f1 = 1e9, f2 = 1e9;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
          const g = [ix + a, iy + b, iz + c];
          const h = hash3Matched(g[0], g[1], g[2], p.seed);
          const d = Math.hypot(g[0] + 0.5 + p.jit * (h[0] - 0.5) - x,
                               g[1] + 0.5 + p.jit * (h[1] - 0.5) - y,
                               g[2] + 0.5 + p.jit * (h[2] - 0.5) - z);
          if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
        }
        return smoothMax((f2 - f1) * 0.5 - p.w, Math.hypot(x, y, z) - p.R, 0.08);
      };
      if (genCapture) {
        const glsl = CELLULAR_GLSL(p.seed, p.jit) +
          `\nfloat F(vec3 p) { vec2 c = cellular(p); return smax((c.y - c.x) * 0.5 - ${glf(p.w)}, length(p) - ${glf(p.R)}, 0.08); }`;
        // the walls are thin for a coarse framing mesh, so frame on the ball they fill
        const ball = [];
        for (let i = 0; i < 400; i++) {
          const z = 1 - (2 * (i + 0.5)) / 400, r = Math.sqrt(1 - z * z), a = i * 2.39996;
          ball.push([p.R * r * cos(a), p.R * r * sin(a), p.R * z]);
        }
        captureImplicit(F, glsl, { box: p.R + 0.2, ball: p.R + 0.1 }, rng, pal, W, H, 0.4, 0.4, ball);
        return;
      }
      const tris = toneTris(implicitMesh(F, p.R + 0.2, 96), rng);
      renderTris(ctx, rng, pal, tris, W, H, { fill: 0.4, edgeWidth: 0, gloss: 0.4 });
    },
  },

  origami: {
    name: "Origami tessellation", wiki: "Miura_fold", view: "3d",
    params: (rng) => ({
      form: genPick(rng, ["miura", "miura", "yoshimura", "kresling"]),
      fold: 0.35 + rng() * 0.5, nx: 8 + Math.floor(rng() * 8), ny: 6 + Math.floor(rng() * 6),
      n: genPick(rng, [6, 8, 10, 12]), twist: 0.25 + rng() * 0.35,
    }),
    title: (p) => ({ miura: "Miura-ori fold", yoshimura: `Yoshimura pattern, ${p.n}-fold`,
                     kresling: `Kresling pattern, ${p.n}-fold` })[p.form],
    wikiFor: (p) => (p.form === "miura" ? "Miura_fold" : "Origami_techniques"),
    render(ctx, p, rng, pal, W, H) {
      const tris = [];
      if (p.form === "miura") {
        // rows of planar parallelograms: x zigzags in y by V, alternate rows rise by H
        const Wd = 1, S = 1, V = 0.55 * p.fold, Hh = 0.85 * p.fold;
        const P = (i, j) => [i * Wd, j * S + (i % 2) * V, (j % 2) * Hh];
        for (let i = 0; i < p.nx; i++) for (let j = 0; j < p.ny; j++) {
          polyTris([P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)],
                   0.2 + 0.6 * (j / p.ny) + ((i + j) % 2) * 0.12, 1, tris);
        }
      } else {
        const n = p.n, m = 6 + (p.n % 4), r = 1, h = p.form === "yoshimura" ? 0.55 : 0.45 + 0.4 * p.fold;
        const P = (i, j) => {
          const a = (TAU * (i + (p.form === "yoshimura" ? 0.5 * (j % 2) : 0))) / n +
                    (p.form === "kresling" ? j * p.twist : 0);
          return [r * cos(a), r * sin(a), j * h];
        };
        for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
          const tone = 0.15 + 0.75 * (j / m);
          if (p.form === "yoshimura" && j % 2) {
            subdivideTri(P(i, j), P(i + 1, j + 1), P(i, j + 1), 7, 1, tone, tris);
            subdivideTri(P(i, j), P(i + 1, j), P(i + 1, j + 1), 7, 1, tone + 0.08, tris);
          } else {
            subdivideTri(P(i, j), P(i + 1, j), P(i, j + 1), 7, 1, tone, tris);
            subdivideTri(P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), 7, 1, tone + 0.08, tris);
          }
        }
      }
      renderTris(ctx, rng, pal, tris, W, H, { fill: 0.42, edgeWidth: 1.4 });
    },
  },

  stepped: {
    name: "Stepped form", wiki: "Corbel_arch", view: "3d",
    params: (rng) => ({
      form: genPick(rng, ["ziggurat", "corbel", "stepwell"]),
      levels: 5 + Math.floor(rng() * 4), sides: genPick(rng, [8, 12, 16, 24]),
    }),
    title: (p) => ({ ziggurat: `Stepped pyramid, ${p.levels} terraces`,
                     corbel: `Corbelled dome, ${p.levels} courses`,
                     stepwell: `Stepwell, ${p.levels} levels` })[p.form],
    wikiFor: (p) => ({ ziggurat: "Step_pyramid", corbel: "Corbel_arch", stepwell: "Stepwell" })[p.form],
    render(ctx, p, rng, pal, W, H) {
      const tris = [];
      const L = p.levels;
      if (p.form === "ziggurat") {
        for (let k = 0; k < L; k++) {
          const s = 1 - (k / L) * 0.82, h = 0.22;
          solidTris(boxPts(-s, s, -s * 0.8, s * 0.8, k * h, (k + 1) * h), 0.15 + 0.7 * (k / L) + (k % 2) * 0.1, 1, tris);
        }
      } else if (p.form === "corbel") {
        // courses of masonry each stepping inward, closing into a beehive
        for (let k = 0; k < L; k++) {
          const r = Math.cos((k / L) * (Math.PI / 2) * 0.96), h = 0.9 / L;
          const ring = Array.from({ length: p.sides }, (_, i) => {
            const a = (TAU * i) / p.sides;
            return [[r * cos(a), r * sin(a), k * h], [r * cos(a), r * sin(a), (k + 1) * h]];
          }).flat();
          solidTris(ring, 0.15 + 0.7 * (k / L) + (k % 2) * 0.12, 1, tris);
        }
      } else {
        // an inverted terrace: each level a square frame of four slabs
        for (let k = 0; k < L; k++) {
          const outer = 1.6 - (k / L) * 1.1, inner = outer - 1.1 / L, z0 = -(k + 1) * 0.2, z1 = z0 + 0.2;
          const tone = 0.15 + 0.75 * (k / L);
          solidTris(boxPts(-outer, outer, inner, outer, z0, z1), tone, 1, tris);
          solidTris(boxPts(-outer, outer, -outer, -inner, z0, z1), tone, 1, tris);
          solidTris(boxPts(inner, outer, -inner, inner, z0, z1), tone, 1, tris);
          solidTris(boxPts(-outer, -inner, -inner, inner, z0, z1), tone, 1, tris);
        }
      }
      renderTris(ctx, rng, pal, tris, W, H,
        { fill: 0.42, edgeWidth: 1.4,
          view: { axis: [0, 0, 1], lo: 0.35, hi: 0.78, side: "above", upright: true } });
    },
  },
});

/* palette is always the first draw, then the generator's parameters, so
   the title can be recomputed from the seed without rendering anything */
function genSetup(kind, seed) {
  const g = GENERATORS[kind];
  const rng = seededRng(seed);
  const pal = GEN_PALETTES[Math.floor(rng() * GEN_PALETTES.length)];
  const params = g.params(rng);
  return { g, rng, pal, params };
}

function generatedTitle(kind, seed) {
  const { g, params } = genSetup(kind, seed);
  return g.title(params);
}

function generatedLink(kind, seed) {
  const { g, params } = genSetup(kind, seed);
  const page = g.wikiFor ? g.wikiFor(params) : g.wiki;
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(page)}`;
}

/* inert stand-in for a 2D context: renderers set a few canvas properties
   before they reach their capture branch */
const NULL_CTX = new Proxy({}, { get: () => () => {}, set: () => true });

/* geometry of a "gen:" item for the 3D viewer, or null if it is flat */
function captureGenerated(src) {
  const [, kind, seedStr] = String(src).split(":");
  const g = GENERATORS[kind];
  if (!g?.view) return null;
  const { rng, pal, params } = genSetup(kind, Number(seedStr));
  genCapture = { tris: [], lines: [], pal, smooth: false, gloss: 0.45, mode: "3d" };
  try {
    g.render(NULL_CTX, params, rng, pal, GEN_W, GEN_H);
    return genCapture;
  } finally {
    genCapture = null;
  }
}

function generatedViewable(src) {
  if (typeof src !== "string" || !src.startsWith("gen:")) return false;
  return !!GENERATORS[src.split(":")[1]]?.view;
}

const genCache = new Map();

async function renderGenerated(src) {
  if (genCache.has(src)) return genCache.get(src);
  const [, kind, seedStr] = src.split(":");
  const g = GENERATORS[kind];
  if (!g) throw new Error(`unknown generator ${kind}`);
  // let the loading state paint before the main thread is busy rendering
  await new Promise((r) => setTimeout(r, 30));
  /* 3D shapes go through WebGL when it's there: its depth buffer gets
     interpenetrating faces right, which painter's sorting cannot */
  let gl = null;
  if (g.view && typeof renderGeneratedGL === "function") {
    try { gl = renderGeneratedGL(src, GEN_W, GEN_H); } catch (err) { console.warn(err); }
  }
  if (gl) {
    genCache.set(src, gl);
    if (genCache.size > 24) genCache.delete(genCache.keys().next().value);
    return gl;
  }
  const { rng, pal, params } = genSetup(kind, Number(seedStr));
  const canvas = document.createElement("canvas");
  canvas.width = GEN_W;
  canvas.height = GEN_H;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, GEN_W, GEN_H);
  g.render(ctx, params, rng, pal, GEN_W, GEN_H);
  const url = canvas.toDataURL("image/jpeg", 0.9);
  genCache.set(src, url);
  if (genCache.size > 24) genCache.delete(genCache.keys().next().value);
  return url;
}

/* every image load goes through this, so "gen:" strings work anywhere an
   ordinary URL does — slots, history, downloads */
function resolveImageSrc(src) {
  return typeof src === "string" && src.startsWith("gen:")
    ? renderGenerated(src)
    : Promise.resolve(src);
}
