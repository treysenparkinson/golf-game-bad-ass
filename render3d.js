// 3D renderer: a small WebGL scene plus a 2D overlay for glow, particles and UI.
// Level coordinates (x, y) map to world (X, Z); Y is up.
(() => {
  'use strict';

  const W = 960, H = 600, TAU = Math.PI * 2;
  const WALL_H = 20, WALL_T = 9, BLOCK_H = 24, SLAB = 30;
  const FOV = (38 * Math.PI) / 180, PITCH = (45 * Math.PI) / 180;
  const BG = [0.024, 0.02, 0.047];
  const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

  let gl = null, fx = null, glCanvas = null, fxCanvas = null, api = null;
  let prog = null, U = {}, meshes = {}, level = null, staticMesh = null, glowLines = [];
  let fxScale = 1, introT = 1;
  // 'burger' is the default ball. 'classic' is the plain white golf ball.
  const BALL_STYLE = 'burger';
  const BALL_VIS = 1.3;            // the burger is drawn a little larger than the physics ball
  const cam = { base: { tx: 480, tz: 300, dist: 900 }, tx: 480, tz: 300, eye: [0, 0, 0], right: [1, 0, 0], up: [0, 1, 0], fwd: [0, 0, -1], vp: new Float32Array(16), tanHalf: Math.tan(FOV / 2), aspect: W / H };

  // ---------------------------------------------------------------- vectors
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
    m[0] = f / aspect; m[5] = f; m[10] = (far + near) / (near - far); m[11] = -1; m[14] = (2 * far * near) / (near - far);
    return m;
  }
  function lookAt(eye, c, up) {
    const z = norm(sub(eye, c)), x = norm(cross(up, z)), y = cross(z, x);
    return { m: new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]), x, y, z };
  }
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  const mBasis = (o, ax, ay, az) => new Float32Array([ax[0], ax[1], ax[2], 0, ay[0], ay[1], ay[2], 0, az[0], az[1], az[2], 0, o[0], o[1], o[2], 1]);
  // Local +X follows level angle `a`; scaled sx, sy, sz.
  const mDir = (x, y, z, a, sx, sy, sz) => {
    const c = Math.cos(a), s = Math.sin(a);
    return mBasis([x, y, z], [c * sx, 0, s * sx], [0, sy, 0], [-s * sz, 0, c * sz]);
  };
  const mTS = (x, y, z, sx, sy, sz) => mBasis([x, y, z], [sx, 0, 0], [0, sy, 0], [0, 0, sz]);
  // Stretch a unit (y 0..1) cylinder or box from p0 to p1 with radius r.
  function mSeg(p0, p1, r) {
    const y = sub(p1, p0), ref = Math.abs(y[1]) > 0.95 * Math.hypot(y[0], y[1], y[2]) ? [1, 0, 0] : [0, 1, 0];
    const x = norm(cross(y, ref)), z = norm(cross(x, y));
    return mBasis(p0, [x[0] * r, x[1] * r, x[2] * r], y, [z[0] * r, z[1] * r, z[2] * r]);
  }

  // ----------------------------------------------------------------- shaders
  const VS = `
    attribute vec3 aPos; attribute vec3 aNor; attribute vec3 aCol; attribute float aKind;
    uniform mat4 uVP, uM;
    varying vec3 vCol, vNor, vWorld; varying float vKind;
    void main() {
      vec4 w = uM * vec4(aPos, 1.0);
      vWorld = w.xyz; vNor = mat3(uM) * aNor; vCol = aCol; vKind = aKind;
      gl_Position = uVP * w;
    }`;
  const FS = `
    precision mediump float;
    uniform vec3 uLight, uEye, uBg; uniform vec2 uFog; uniform float uTime, uEmis, uAlpha;
    varying vec3 vCol, vNor, vWorld; varying float vKind;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main() {
      vec3 n = normalize(vNor);
      float d = max(dot(n, uLight), 0.0);
      vec3 base = vCol; float emis = uEmis;
      if (vKind > 0.5 && vKind < 1.5) {            // fairway: mowing stripes
        float s = step(0.5, fract((vWorld.x + vWorld.z) / 84.0));
        base *= 0.9 + 0.16 * s;
      } else if (vKind < 2.5 && vKind > 1.5) {     // lava
        float f = sin(vWorld.x * 0.06 + uTime * 1.3) * sin(vWorld.z * 0.08 - uTime * 1.1)
                + 0.5 * sin((vWorld.x + vWorld.z) * 0.15 + uTime * 2.3);
        base = mix(vec3(0.86, 0.1, 0.0), vec3(1.0, 0.78, 0.12), clamp(0.5 + 0.45 * f, 0.0, 1.0));
        emis = 1.0;
      } else if (vKind < 3.5 && vKind > 2.5) {     // neon
        emis = 1.0;
      } else if (vKind < 4.5 && vKind > 3.5) {     // the void grid far below
        vec2 g = abs(fract(vWorld.xz / 60.0) - 0.5);
        float line = step(0.47, max(g.x, g.y));
        base = mix(uBg, vCol, line * 0.26);
        emis = 1.0;
      } else if (vKind > 4.5) {                    // sand
        base *= 0.86 + 0.28 * hash(floor(vWorld.xz * 0.9));
      }
      vec3 col = mix(base * (0.4 + 0.72 * d), base, emis);
      float fog = smoothstep(uFog.x, uFog.y, length(vWorld - uEye));
      gl_FragColor = vec4(mix(col, uBg, fog), uAlpha);
    }`;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  // ------------------------------------------------------------- primitives
  // Dynamic meshes are [pos3, nor3]; colour and kind come from constant attributes.
  function makeMesh(data) {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    return { buf, count: data.length / 6 };
  }
  function boxData() {   // x,z in [-.5,.5], y in [0,1]
    const d = [], f = (n, a, b, c, e) => { for (const p of [a, b, c, a, c, e]) d.push(p[0], p[1], p[2], n[0], n[1], n[2]); };
    const p = (x, y, z) => [x, y, z];
    f([0, 1, 0], p(-.5, 1, -.5), p(-.5, 1, .5), p(.5, 1, .5), p(.5, 1, -.5));
    f([0, -1, 0], p(-.5, 0, -.5), p(.5, 0, -.5), p(.5, 0, .5), p(-.5, 0, .5));
    f([0, 0, 1], p(-.5, 0, .5), p(.5, 0, .5), p(.5, 1, .5), p(-.5, 1, .5));
    f([0, 0, -1], p(.5, 0, -.5), p(-.5, 0, -.5), p(-.5, 1, -.5), p(.5, 1, -.5));
    f([1, 0, 0], p(.5, 0, .5), p(.5, 0, -.5), p(.5, 1, -.5), p(.5, 1, .5));
    f([-1, 0, 0], p(-.5, 0, -.5), p(-.5, 0, .5), p(-.5, 1, .5), p(-.5, 1, -.5));
    return d;
  }
  function cylData(seg) {   // radius 1, y in [0,1]
    const d = [];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      d.push(c0, 0, s0, c0, 0, s0, c1, 0, s1, c1, 0, s1, c1, 1, s1, c1, 0, s1);
      d.push(c0, 0, s0, c0, 0, s0, c1, 1, s1, c1, 0, s1, c0, 1, s0, c0, 0, s0);
      d.push(0, 1, 0, 0, 1, 0, c0, 1, s0, 0, 1, 0, c1, 1, s1, 0, 1, 0);
      d.push(0, 0, 0, 0, -1, 0, c1, 0, s1, 0, -1, 0, c0, 0, s0, 0, -1, 0);
    }
    return d;
  }
  function sphereData(lat, lon) {   // radius 1, centred
    const d = [], pt = (i, j) => {
      const t = (i / lat) * Math.PI, p = (j / lon) * TAU;
      return [Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p)];
    };
    for (let i = 0; i < lat; i++) for (let j = 0; j < lon; j++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), e = pt(i, j + 1);
      for (const q of [a, b, c, a, c, e]) d.push(q[0], q[1], q[2], q[0], q[1], q[2]);
    }
    return d;
  }
  function torusData(minor, seg, ring) {   // major radius 1, lying in XZ
    const d = [], pt = (i, j) => {
      const a = (i / seg) * TAU, b = (j / ring) * TAU, cx = Math.cos(a), cz = Math.sin(a);
      const nx = cx * Math.cos(b), ny = Math.sin(b), nz = cz * Math.cos(b);
      return [cx + nx * minor, ny * minor, cz + nz * minor, nx, ny, nz];
    };
    for (let i = 0; i < seg; i++) for (let j = 0; j < ring; j++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), e = pt(i, j + 1);
      for (const q of [a, b, c, a, c, e]) d.push(...q);
    }
    return d;
  }

  // ----------------------------------------------------------- static level
  const area = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
  const oriented = (p) => (area(p) < 0 ? p.slice().reverse() : p);   // positive shoelace area
  function triangulate(poly) {
    const idx = poly.map((_, i) => i), tris = [];
    const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    const inside = (p, a, b, c) => cr(a, b, p) >= 0 && cr(b, c, p) >= 0 && cr(c, a, p) >= 0;
    let guard = 0;
    while (idx.length > 3 && guard++ < 2000) {
      let cut = false;
      for (let i = 0; i < idx.length; i++) {
        const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
        if (cr(poly[a], poly[b], poly[c]) <= 0) continue;
        let ok = true;
        for (const j of idx) { if (j !== a && j !== b && j !== c && inside(poly[j], poly[a], poly[b], poly[c])) { ok = false; break; } }
        if (ok) { tris.push([a, b, c]); idx.splice(i, 1); cut = true; break; }
      }
      if (!cut) break;
    }
    if (idx.length === 3) tris.push(idx.slice());
    return tris;
  }

  function buildStatic(L) {
    const v = [];
    glowLines = [];
    const push = (p, n, col, kind) => v.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2], kind);
    const flat = (poly, y, col, kind) => {
      const p = oriented(poly);
      for (const t of triangulate(p)) for (const i of t) push([p[i][0], y, p[i][1]], [0, 1, 0], col, kind);
    };
    const sides = (poly, y0, y1, col, kind) => {
      const p = oriented(poly);
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const n = [(b[1] - a[1]) / l, 0, -(b[0] - a[0]) / l];
        const q = [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]];
        for (const k of [0, 1, 2, 0, 2, 3]) push(q[k], n, col, kind);
      }
    };
    const prism = (poly, y0, y1, sideCol, topCol, kind) => { sides(poly, y0, y1, sideCol, kind); flat(poly, y1, topCol, kind); };
    const ring = (cx, cz, r0, r1, y, col, kind) => {
      for (let i = 0; i < 32; i++) {
        const a0 = (i / 32) * TAU, a1 = ((i + 1) / 32) * TAU;
        const q = [[cx + Math.cos(a0) * r0, y, cz + Math.sin(a0) * r0], [cx + Math.cos(a1) * r0, y, cz + Math.sin(a1) * r0],
          [cx + Math.cos(a1) * r1, y, cz + Math.sin(a1) * r1], [cx + Math.cos(a0) * r1, y, cz + Math.sin(a0) * r1]];
        for (const k of [0, 1, 2, 0, 2, 3]) push(q[k], [0, 1, 0], col, kind);
      }
    };
    // Strip along edge a->b, growing `t` toward normal side `dir` (+1 out, -1 in), mitred at convex corners.
    const strip = (p, i, t, dir) => {
      const n = p.length, a = p[i], b = p[(i + 1) % n], pa = p[(i + n - 1) % n], pb = p[(i + 2) % n];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], nn = [d[1] * dir, -d[0] * dir];
      const cr = (u, w, x) => (w[0] - u[0]) * (x[1] - w[1]) - (w[1] - u[1]) * (x[0] - w[0]);
      const ea = cr(pa, a, b) * dir > 0 ? t : 0, eb = cr(a, b, pb) * dir > 0 ? t : 0;
      return [a, b, [b[0] + nn[0] * t + d[0] * eb, b[1] + nn[1] * t + d[1] * eb], [a[0] + nn[0] * t - d[0] * ea, a[1] + nn[1] * t - d[1] * ea]];
    };

    // void grid
    { const s = 5000, y = -150, c = [0.5, 0.3, 1.0];
      const q = [[480 - s, y, 300 - s], [480 + s, y, 300 - s], [480 + s, y, 300 + s], [480 - s, y, 300 + s]];
      for (const k of [0, 1, 2, 0, 2, 3]) push(q[k], [0, 1, 0], c, 4); }

    for (const poly of L.outlines) {
      const p = oriented(poly);
      flat(p, 0, [0.07, 0.34, 0.26], 1);
      for (let i = 0; i < p.length; i++) {
        prism(strip(p, i, WALL_T, 1), -SLAB, WALL_H, [0.04, 0.2, 0.25], [0.06, 0.3, 0.36], 0);
        prism(strip(p, i, 3, 1), WALL_H, WALL_H + 1.6, [0.24, 0.96, 1], [0.55, 1, 1], 3);
        const a = p[i], b = p[(i + 1) % p.length];
        glowLines.push({ a, b, h: WALL_H + 1.6, color: '61,245,255' });
      }
    }
    for (const poly of L.blocks) {
      const p = oriented(poly);
      prism(p, 0, BLOCK_H, [0.2, 0.06, 0.24], [0.1, 0.05, 0.16], 0);
      for (let i = 0; i < p.length; i++) {
        prism(strip(p, i, 3, -1), BLOCK_H, BLOCK_H + 1.6, [1, 0.24, 0.94], [1, 0.6, 0.97], 3);
        glowLines.push({ a: p[i], b: p[(i + 1) % p.length], h: BLOCK_H + 1.6, color: '255,61,240' });
      }
    }
    for (const poly of L.sand) flat(poly, 0.35, [0.82, 0.67, 0.38], 5);
    for (const poly of L.lava) flat(poly, 0.4, [1, 0.4, 0], 2);
    ring(L.tee.x, L.tee.y, 12, 13.6, 0.3, [0.75, 0.9, 0.85], 3);
    ring(L.hole.x, L.hole.y, 0, 12, 0.45, [0, 0, 0], 3);
    ring(L.hole.x, L.hole.y, 12, 14.2, 0.5, [0.72, 1, 0.86], 3);

    if (staticMesh) gl.deleteBuffer(staticMesh.buf);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    staticMesh = { buf, count: v.length / 10 };
  }

  // ------------------------------------------------------------------ camera
  function setCamera(tx, tz, dist, yaw, pitch) {
    const eye = [tx + Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, tz + Math.cos(yaw) * Math.cos(pitch) * dist];
    const v = lookAt(eye, [tx, 0, tz], [0, 1, 0]);
    cam.eye = eye; cam.right = v.x; cam.up = v.y; cam.fwd = [-v.z[0], -v.z[1], -v.z[2]];
    cam.vp = mul(perspective(FOV, cam.aspect, 20, 12000), v.m);
    cam.dist = dist;
  }
  function ndc(x, y, z) {
    const m = cam.vp, w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, w];
  }
  function project(x, h, z) {
    const n = ndc(x, h, z);
    return { x: (n[0] * 0.5 + 0.5) * W, y: (1 - (n[1] * 0.5 + 0.5)) * H, k: (H / 2 / cam.tanHalf) / n[2] };
  }
  function toGround(sx, sy) {
    const nx = (sx / W) * 2 - 1, ny = 1 - (sy / H) * 2, t = cam.tanHalf;
    const d = [0, 1, 2].map((i) => cam.fwd[i] + cam.right[i] * nx * t * cam.aspect + cam.up[i] * ny * t);
    if (d[1] > -1e-4) return null;
    const k = -cam.eye[1] / d[1];
    return { x: cam.eye[0] + d[0] * k, y: cam.eye[2] + d[2] * k };
  }
  // Find the camera distance and target that frame the whole course.
  function fitCamera(L) {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const poly of L.outlines) for (const p of poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    x0 -= WALL_T; x1 += WALL_T; z0 -= WALL_T; z1 += WALL_T;
    const pts = [];
    for (const x of [x0, x1]) for (const z of [z0, z1]) for (const y of [-SLAB, WALL_H + 30]) pts.push([x, y, z]);
    const tx = (x0 + x1) / 2; let tz = (z0 + z1) / 2, dist = 900;
    for (let it = 0; it < 5; it++) {
      let lo = 250, hi = 4000;
      for (let k = 0; k < 22; k++) {
        dist = (lo + hi) / 2;
        setCamera(tx, tz, dist, 0, PITCH);
        let mx = 0, ymin = 9, ymax = -9;
        for (const p of pts) { const n = ndc(p[0], p[1], p[2]); mx = Math.max(mx, Math.abs(n[0])); ymin = Math.min(ymin, n[1]); ymax = Math.max(ymax, n[1]); }
        if (mx < 0.93 && ymax - ymin < 1.5) hi = dist; else lo = dist;
      }
      dist = hi;
      setCamera(tx, tz, dist, 0, PITCH);
      let ymin = 9, ymax = -9;
      for (const p of pts) { const n = ndc(p[0], p[1], p[2]); ymin = Math.min(ymin, n[1]); ymax = Math.max(ymax, n[1]); }
      tz -= ((ymin + ymax) / 2 + 0.06) * dist * cam.tanHalf / Math.sin(PITCH);
    }
    cam.base = { tx, tz, dist };
    cam.tx = tx; cam.tz = tz;
  }

  // -------------------------------------------------------------------- draw
  function bindDynamic(mesh) {
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
    gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.disableVertexAttribArray(2); gl.disableVertexAttribArray(3);
    gl.vertexAttrib1f(3, 0);
  }
  function draw(mesh, m, col, emis, alpha) {
    bindDynamic(mesh);
    gl.vertexAttrib3f(2, col[0], col[1], col[2]);
    gl.uniformMatrix4fv(U.uM, false, m);
    gl.uniform1f(U.uEmis, emis || 0);
    gl.uniform1f(U.uAlpha, alpha == null ? 1 : alpha);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }
  const IDENT = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

  function drawGolfer(G) {
    const g = G.golfer, look = api.GOLFER;
    const outfit = hex(look.outfit), skin = hex(look.skin), pants = hex(look.pants), cap = [0.07, 0.07, 0.09], shoe = [0.93, 0.93, 0.95];
    const S = 1.5;                                   // figure scale
    const d = [Math.cos(g.ang), Math.sin(g.ang)], f = [-Math.sin(g.ang) * g.side, Math.cos(g.ang) * g.side];
    // local (along the shot, toward the ball, up) -> world
    const P = (u, v, h) => [g.x + (d[0] * u + f[0] * v) * S, h * S, g.y + (d[1] * u + f[1] * v) * S];
    const limb = (p0, p1, r, col) => draw(meshes.cyl, mSeg(p0, p1, r * S), col);
    const ball = (p, rx, ry, rz, col) => draw(meshes.sphere, mTS(p[0], p[1], p[2], rx * S, ry * S, rz * S), col);
    const slab = (p, along, thick, toward, col) => draw(meshes.box,
      mBasis(p, [d[0] * along * S, 0, d[1] * along * S], [0, thick * S, 0], [f[0] * toward * S, 0, f[1] * toward * S]), col);
    const off = 19 / S;                              // where the ball sits in local units

    limb(P(-3.6, -1, 0), P(-3.2, 0, 17), 2.7, pants);
    limb(P(3.6, -1, 0), P(3.2, 0, 17), 2.7, pants);
    slab(P(-3.8, 1.2, 0), 4.4, 2.2, 8, shoe);
    slab(P(3.8, 1.2, 0), 4.4, 2.2, 8, shoe);
    // torso leans over the ball
    limb(P(0, 0, 16.5), P(0, 3.2, 31.5), 6.2, outfit);
    ball(P(0, 3.2, 31.5), 6.2, 3, 6.2, outfit);
    // head + cap, brim toward the ball
    ball(P(0, 5, 38.5), 5.1, 5.4, 5.1, skin);
    ball(P(0, 5, 40.7), 5.5, 3.9, 5.5, cap);
    slab(P(0, 11.4, 39.6), 8, 0.9, 6.4, cap);
    ball(P(0, 5, 44.3), 1.1, 0.7, 1.1, outfit);

    // club: backswing follows drag power, then the follow-through plays out
    const a = G.aim && G.aim.valid ? G.aim.power : 0;
    let headPos;
    if (g.swing < 1) {
      const s = g.swing, arc = Math.sin(s * Math.PI);
      headPos = P(-8 + 24 * s, off - 1.5 - arc * 2, 1.5 + 15 * s * s);
    } else {
      headPos = P(-(7 + a * 16), off - a * 4, 1.2 + a * a * 20);
    }
    const hands = P(-a * 5 + (g.swing < 1 ? 6 * g.swing : 0), 9.5, 17.5 + a * 3);
    limb(hands, headPos, 0.6, [0.8, 0.84, 0.9]);
    slab(headPos, 4.4, 2, 2, [0.62, 0.66, 0.74]);
    limb(P(-6.4, 3, 30), hands, 1.9, outfit);
    limb(P(6.4, 3, 30), hands, 1.9, outfit);
    ball(hands, 2.4, 2.4, 2.4, skin);
  }

  function drawBall(b, dt) {
    const sink = b.scale < 1 ? (1 - b.scale) * 12 : 0;
    if (BALL_STYLE !== 'burger') {
      draw(meshes.sphere, mTS(b.x, 7 * b.scale - sink + 0.2, b.y, 7 * b.scale, 7 * b.scale, 7 * b.scale), b.fire ? [1, 0.82, 0.5] : [1, 1, 1], b.fire ? 0.85 : 0.12);
      return;
    }
    // The burger slides upright: it spins as it travels and leans into its speed.
    const sp = Math.hypot(b.vx, b.vy), k = b.scale * BALL_VIS;
    b.spin = (b.spin || 0) + sp * dt * 0.07;
    const tilt = Math.min(0.38, sp / 2400), dir = sp > 1 ? [b.vx / sp, b.vy / sp] : [1, 0];
    const up = norm([dir[0] * Math.sin(tilt), Math.cos(tilt), dir[1] * Math.sin(tilt)]);
    const x0 = norm(cross([0, 0, 1], up)), z0 = cross(x0, up);
    const c = Math.cos(b.spin), sn = Math.sin(b.spin);
    const ax = [0, 1, 2].map((i) => x0[i] * c + z0[i] * sn), az = [0, 1, 2].map((i) => z0[i] * c - x0[i] * sn);
    const at = (h) => [b.x + up[0] * h * k, 0.2 - sink + up[1] * h * k, b.y + up[2] * h * k];
    const sc = (v, m) => [v[0] * m * k, v[1] * m * k, v[2] * m * k];
    const hot = b.fire ? 0.55 : 0;
    const bun = [0.86, 0.58, 0.26], patty = [0.3, 0.15, 0.08], cheese = [1, 0.78, 0.14], lettuce = [0.36, 0.78, 0.24], seed = [1, 0.95, 0.8];
    const disc = (h0, h, r, col, emis) => draw(meshes.cyl, mBasis(at(h0), sc(ax, r), sc(up, h), sc(az, r)), col, emis + hot);

    disc(0, 2.6, 6.9, bun, 0.12);                                   // bottom bun
    disc(2.6, 2.5, 7.5, patty, 0.05);                               // patty
    const d1 = [0, 1, 2].map((i) => (ax[i] + az[i]) * 0.7071), d2 = [0, 1, 2].map((i) => (az[i] - ax[i]) * 0.7071);
    draw(meshes.box, mBasis(at(5.1), sc(d1, 13.4), sc(up, 0.7), sc(d2, 13.4)), cheese, 0.3 + hot);   // cheese, corners poking out
    disc(5.8, 0.8, 8, lettuce, 0.15);                               // lettuce
    const top = at(6.6);
    draw(meshes.sphere, mBasis(top, sc(ax, 7), sc(up, 5.4), sc(az, 7)), bun, 0.12 + hot);          // top bun
    for (let i = 0; i < 7; i++) {                                    // sesame seeds
      const th = i === 6 ? 0 : 0.62, ph = (i / 6) * TAU + 0.4;
      const lx = Math.sin(th) * Math.cos(ph) * 7, ly = Math.cos(th) * 5.4, lz = Math.sin(th) * Math.sin(ph) * 7;
      const p = [0, 1, 2].map((j) => top[j] + (ax[j] * lx + up[j] * ly + az[j] * lz) * k);
      draw(meshes.sphere, mTS(p[0], p[1], p[2], 0.95 * k, 0.6 * k, 0.95 * k), seed, 0.4);
    }
  }

  function frame(dt) {
    if (!gl) return;
    const G = api.G, L = G.level, t = G.t, b = G.ball;
    if (!L) return;

    // camera: intro swoop, gentle follow, slow drift on the title screen
    introT = Math.min(1, introT + dt / 1.4);
    const e = 1 - Math.pow(1 - introT, 3);
    const title = G.mode === 'title';
    const fx0 = b.visible ? (b.x - cam.base.tx) * 0.1 : 0, fz0 = b.visible ? (b.y - cam.base.tz) * 0.1 : 0;
    const k = Math.min(1, dt * 3);
    cam.tx += (cam.base.tx + fx0 - cam.tx) * k; cam.tz += (cam.base.tz + fz0 - cam.tz) * k;
    const yaw = title ? Math.sin(G.clock * 0.25) * 0.35 : (1 - e) * -0.55;
    const shake = G.shake * 0.6;
    setCamera(cam.tx + (Math.random() - 0.5) * shake, cam.tz + (Math.random() - 0.5) * shake,
      cam.base.dist * (title ? 1.12 : 1 + (1 - e) * 0.45), yaw, PITCH + (1 - e) * 0.3);

    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    gl.clearColor(BG[0], BG[1], BG[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(U.uVP, false, cam.vp);
    gl.uniform3fv(U.uLight, norm([0.35, 0.85, 0.42]));
    gl.uniform3fv(U.uEye, cam.eye);
    gl.uniform3fv(U.uBg, BG);
    gl.uniform2f(U.uFog, cam.base.dist * 1.5, cam.base.dist * 4.2);
    gl.uniform1f(U.uTime, t);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true);

    // static course
    gl.bindBuffer(gl.ARRAY_BUFFER, staticMesh.buf);
    for (let i = 0; i < 4; i++) gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 40, 24);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 36);
    gl.uniformMatrix4fv(U.uM, false, IDENT);
    gl.uniform1f(U.uEmis, 0); gl.uniform1f(U.uAlpha, 1);
    gl.drawArrays(gl.TRIANGLES, 0, staticMesh.count);

    // --- opaque dynamic objects
    for (const m of L.bumpers) {
      const s = 1 + m.flash * 0.14, hot = m.flash > 0.4;
      draw(meshes.cyl, mTS(m.x, 0, m.y, m.r * s, 13, m.r * s), hot ? [1, 0.9, 0.97] : [0.5, 0.12, 0.4], hot ? 1 : 0.15);
      draw(meshes.cyl, mTS(m.x, 13, m.y, m.r * s * 0.96, 2, m.r * s * 0.96), [1, 0.48, 0.85], 1);
      draw(meshes.cyl, mTS(m.x, 15, m.y, m.r * 0.45, 1.5, m.r * 0.45), [1, 0.9, 0.97], 1);
    }
    for (const s of L.spinners) {
      for (const sg of api.spinnerSegs(s, t)) {
        const a = Math.atan2(sg[3] - sg[1], sg[2] - sg[0]);
        draw(meshes.box, mDir(s.x, 3, s.y, a, s.len * 2, 15, 6), [0.85, 0.16, 0.78], 0.35);
        draw(meshes.box, mDir(s.x, 18, s.y, a, s.len * 2, 1.6, 4), [1, 0.55, 0.96], 1);
      }
      draw(meshes.cyl, mTS(s.x, 0, s.y, 6, 24, 6), [0.92, 0.92, 0.98], 0.2);
    }
    for (const s of L.sliders) {
      const r = api.sliderRect(s, t);
      draw(meshes.box, mTS(r.x + r.w / 2, 0, r.y + r.h / 2, r.w, 20, r.h), [0.42, 0.36, 0.08], 0.1);
      draw(meshes.box, mTS(r.x + r.w / 2, 20, r.y + r.h / 2, r.w, 1.6, r.h), [1, 0.88, 0.3], 1);
    }
    for (const l of L.lasers) {
      const st = api.laserState(l, t);
      for (const [x, y] of [[l.x1, l.y1], [l.x2, l.y2]]) {
        draw(meshes.cyl, mTS(x, 0, y, 4.5, 15, 4.5), [0.2, 0.05, 0.08], 0);
        draw(meshes.sphere, mTS(x, 15, y, 4, 4, 4), st ? [1, 0.2, 0.3] : [0.45, 0.08, 0.14], st ? 1 : 0.3);
      }
      if (st === 2) draw(meshes.cyl, mSeg([l.x1, 9, l.y1], [l.x2, 9, l.y2], 1.6 + Math.random() * 0.6), [1, 0.5, 0.55], 1);
    }
    for (const p of L.portals) for (const q of [p.a, p.b]) {
      draw(meshes.torus, mDir(q.x, 2.4, q.y, t * 1.6, 15, 15, 15), [0.24, 1, 0.66], 1);
      draw(meshes.torus, mDir(q.x, 9 + Math.sin(t * 3 + q.x) * 3, q.y, -t * 2.2, 10, 10, 10), [0.7, 1, 0.86], 1);
    }
    for (const w of L.wells) draw(meshes.sphere, mTS(w.x, 3, w.y, w.core, w.core * 0.8, w.core), [0, 0, 0], 1);
    for (const z of L.boosts) {
      const span = (Math.abs(Math.cos(z.dir)) > 0.5 ? z.w : z.h), cx = z.x + z.w / 2, cy = z.y + z.h / 2;
      for (let i = 0; i < 3; i++) {
        const o = ((t * 70 + (i * span) / 3) % span) - span / 2;
        const px = cx + Math.cos(z.dir) * o, py = cy + Math.sin(z.dir) * o;
        for (const sgn of [-1, 1]) {
          const a = z.dir + sgn * 2.3;
          draw(meshes.box, mDir(px + Math.cos(a) * 8, 0.6, py + Math.sin(a) * 8, a, 18, 1.2, 4), [1, 0.88, 0.3], 1);
        }
      }
    }
    // flag
    if (G.mode !== 'sinking' && Math.hypot(b.x - L.hole.x, b.y - L.hole.y) > 46) {
      draw(meshes.cyl, mTS(L.hole.x, 0, L.hole.y, 0.9, 46, 0.9), [0.95, 0.95, 0.95], 0.4);
      const a = Math.sin(t * 3) * 0.25 - 0.2;
      draw(meshes.box, mDir(L.hole.x + Math.cos(a) * 9, 35, L.hole.y + Math.sin(a) * 9, a, 18, 11, 0.8), [1, 0.18, 0.37], 0.6);
    }
    // ball
    if (b.visible) drawBall(b, dt);
    // other players' burgers, each on a ring in its player's colour
    const ghosts = api.ghosts();
    for (const g of ghosts) {
      if (!g.visible) continue;
      drawBall(g, dt);
      draw(meshes.torus, mTS(g.x, 0.9, g.y, 12.5, 12.5, 12.5), hex(g.color), 1);
    }
    const showGolfer = G.mode !== 'title';
    // --- blended pass
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    for (const w of L.wells) {
      draw(meshes.cyl, mTS(w.x, 0.5, w.y, w.r, 0.1, w.r), [0.3, 0.12, 0.7], 1, 0.16);
      draw(meshes.cyl, mTS(w.x, 0.6, w.y, w.r * 0.62, 0.1, w.r * 0.62), [0.16, 0.04, 0.4], 1, 0.3);
      draw(meshes.cyl, mTS(w.x, 0.7, w.y, w.r * 0.3, 0.1, w.r * 0.3), [0.02, 0, 0.08], 1, 0.6);
    }
    for (const z of L.boosts) draw(meshes.box, mTS(z.x + z.w / 2, 0.3, z.y + z.h / 2, z.w, 0.1, z.h), [1, 0.88, 0.3], 1, 0.16);
    for (const p of L.portals) for (const q of [p.a, p.b]) draw(meshes.cyl, mTS(q.x, 0.4, q.y, 13, 30, 13), [0.24, 1, 0.66], 1, 0.13);
    if (b.visible) draw(meshes.cyl, mTS(b.x + 2, 0.25, b.y + 1, 9.5 * b.scale, 0.1, 9.5 * b.scale), [0, 0, 0], 1, 0.4);
    gl.depthMask(true);
    if (showGolfer) {
      // shadow first (blended), then the solid figure
      gl.depthMask(false);
      draw(meshes.cyl, mTS(G.golfer.x, 0.25, G.golfer.y, 15, 0.1, 15), [0, 0, 0], 1, 0.32);
      gl.depthMask(true); gl.disable(gl.BLEND);
      drawGolfer(G);
    }
    gl.disable(gl.BLEND);

    drawOverlay(G, L, t);
  }
  // ----------------------------------------------------------------- overlay
  function groundPath(c, pts, h, close) {
    c.beginPath();
    pts.forEach((p, i) => { const s = project(p[0], h, p[1]); if (i) c.lineTo(s.x, s.y); else c.moveTo(s.x, s.y); });
    if (close) c.closePath();
  }
  const circlePts = (x, y, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [x + Math.cos(a) * r, y + Math.sin(a) * r]; });
  function glowStroke(c, color, w, alpha) {
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.strokeStyle = `rgba(${color},${0.1 * alpha})`; c.lineWidth = w * 3.4; c.stroke();
    c.strokeStyle = `rgba(${color},${0.22 * alpha})`; c.lineWidth = w * 1.7; c.stroke();
  }

  function drawOverlay(G, L, t) {
    const c = fx, b = G.ball;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
    c.setTransform(fxScale, 0, 0, fxScale, 0, 0);
    c.globalCompositeOperation = 'lighter';

    // neon tube glow
    for (const g of glowLines) { groundPath(c, [g.a, g.b], g.h); glowStroke(c, g.color, 3, 1); }
    for (const s of L.spinners) for (const sg of api.spinnerSegs(s, t)) { groundPath(c, [[sg[0], sg[1]], [sg[2], sg[3]]], 19); glowStroke(c, '255,61,240', 3.4, 1.3); }
    for (const m of L.bumpers) { groundPath(c, circlePts(m.x, m.y, m.r, 0, TAU, 28), 15, true); glowStroke(c, '255,122,217', 3, 1 + m.flash * 3); }
    for (const s of L.sliders) { const r = api.sliderRect(s, t); groundPath(c, [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]], 21, true); glowStroke(c, '255,225,77', 2.6, 1); }
    for (const p of L.portals) for (const q of [p.a, p.b]) { groundPath(c, circlePts(q.x, q.y, 15, 0, TAU, 28), 3, true); glowStroke(c, '61,255,168', 3.4, 1.4); }
    for (const z of L.boosts) { groundPath(c, [[z.x, z.y], [z.x + z.w, z.y], [z.x + z.w, z.y + z.h], [z.x, z.y + z.h]], 0.5, true); glowStroke(c, '255,225,77', 1.6, 1); }
    for (const poly of L.lava) { groundPath(c, poly, 0.5, true); glowStroke(c, '255,120,20', 3.4, 1.2 + 0.5 * Math.sin(t * 2.2 + poly[0][0])); }
    for (const l of L.lasers) {
      const st = api.laserState(l, t);
      groundPath(c, [[l.x1, l.y1], [l.x2, l.y2]], 9);
      if (st === 2) glowStroke(c, '255,42,77', 4.4, 1.8);
      else { c.setLineDash([4, 7]); c.lineWidth = 1.2; c.strokeStyle = st === 1 && Math.floor(t * 20) % 2 ? 'rgba(255,42,77,0.9)' : 'rgba(255,42,77,0.22)'; c.stroke(); c.setLineDash([]); }
    }
    for (const w of L.wells) {
      for (let k = 0; k < 4; k++) {
        const rr = w.r * ((((k / 4 + 1 - ((t * 0.22) % 1)) % 1) * 0.92) + 0.08);
        groundPath(c, circlePts(w.x, w.y, rr, t * 1.5 + k, t * 1.5 + k + 4.4, 26), 1);
        c.strokeStyle = `rgba(169,112,255,${0.15 + 0.55 * (1 - rr / w.r)})`; c.lineWidth = 1.6; c.stroke();
      }
      groundPath(c, circlePts(w.x, w.y, w.core + 2, 0, TAU, 20), 3, true); glowStroke(c, '201,163,255', 2.4, 1.6);
    }
    { // cup glow
      const pulse = 0.8 + 0.5 * Math.sin(t * 3);
      groundPath(c, circlePts(L.hole.x, L.hole.y, 13, 0, TAU, 24), 0.6, true); glowStroke(c, '61,255,168', 2.6, pulse);
    }

    // trail
    for (let i = 0; i < G.trail.length; i++) {
      const p = G.trail[i], k = (i + 1) / G.trail.length, s = project(p.x, 7, p.y);
      c.fillStyle = b.fire ? `rgba(255,138,30,${k * 0.4})` : `rgba(180,255,255,${k * 0.3})`;
      c.beginPath(); c.arc(s.x, s.y, 7 * k * s.k, 0, TAU); c.fill();
    }
    if (b.visible && b.fire) {
      const s = project(b.x, 7, b.y);
      const g = c.createRadialGradient(s.x, s.y, 0, s.x, s.y, 26 * s.k);
      g.addColorStop(0, 'rgba(255,150,30,0.55)'); g.addColorStop(1, 'rgba(255,90,0,0)');
      c.fillStyle = g; c.beginPath(); c.arc(s.x, s.y, 26 * s.k, 0, TAU); c.fill();
    }
    // particles
    for (const p of G.particles) {
      const s = project(p.x, 6 + (1 - p.life / p.max) * 10, p.y), a = Math.max(0, Math.min(1, p.life / p.max));
      c.globalAlpha = a; c.fillStyle = p.color;
      c.beginPath(); c.arc(s.x, s.y, Math.max(0.8, p.size * (0.4 + 0.6 * a) * s.k * 1.25), 0, TAU); c.fill();
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';

    // name tags over other players
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '800 12px "Avenir Next", "Segoe UI", system-ui, sans-serif';
    for (const g of api.ghosts()) {
      if (!g.visible) continue;
      const s = project(g.x, 30, g.y);
      c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,0.8)'; c.strokeText(g.name, s.x, s.y);
      c.fillStyle = g.color; c.fillText(g.name, s.x, s.y);
    }

    drawAim(c, G);

    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const tx of G.texts) {
      const s = tx.screen ? { x: tx.x, y: tx.y } : project(tx.x, 26, tx.y);
      c.globalAlpha = Math.max(0, Math.min(1, tx.life / (tx.max * 0.4)));
      c.font = `italic 900 ${tx.size}px "Arial Black", Impact, sans-serif`;
      c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,0.78)'; c.strokeText(tx.text, s.x, s.y);
      c.fillStyle = tx.color; c.fillText(tx.text, s.x, s.y);
    }
    c.globalAlpha = 1;
  }

  function drawAim(c, G) {
    const a = G.aim, b = G.ball;
    if (!a || !a.valid) return;
    const pw = a.power, hue = 185 - 185 * pw, color = `hsl(${hue}, 100%, 62%)`;
    const fire = pw >= 0.93 && api.skill.fireShot();
    const dx = Math.cos(a.angle), dy = Math.sin(a.angle);

    const base = a.angle - a.wob, amp = api.skill.wobble();
    if (amp > 0.012) {
      groundPath(c, [[b.x, b.y], ...circlePts(b.x, b.y, 40 + pw * 70, base - amp, base + amp, 10)], 0.6, true);
      c.fillStyle = `hsla(${hue}, 100%, 62%, 0.13)`; c.fill();
    }
    const pts = api.predict(b.x, b.y, a.angle, pw);
    c.fillStyle = color;
    pts.forEach((p, i) => {
      const s = project(p.x, 4, p.y);
      c.globalAlpha = 0.95 * (1 - i / (pts.length + 2));
      c.beginPath(); c.arc(s.x, s.y, Math.max(1.6, 3 * s.k), 0, TAU); c.fill();
    });
    c.globalAlpha = 1;

    groundPath(c, [[b.x, b.y], [b.x - dx * (14 + pw * 46), b.y - dy * (14 + pw * 46)]], 1);
    c.strokeStyle = 'rgba(255,255,255,0.4)'; c.lineWidth = 2; c.stroke();

    groundPath(c, circlePts(b.x, b.y, 16, -Math.PI / 2, -Math.PI / 2 + TAU * pw, 30), 0.8);
    c.shadowColor = fire ? '#ff5a00' : color; c.shadowBlur = 10 * fxScale;
    c.strokeStyle = fire ? '#ff7a00' : color; c.lineWidth = 3.5; c.lineCap = 'round'; c.stroke();
    c.shadowBlur = 0;

    const lr = 34 + pw * 46, s = project(b.x - dx * lr, 1, b.y - dy * lr);
    c.font = '900 13px "Arial Black", Impact, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,0.7)';
    const label = fire ? 'FIRE SHOT' : Math.round(pw * 100) + '%';
    c.strokeText(label, s.x, s.y);
    c.fillStyle = fire ? '#ffb300' : '#fff'; c.fillText(label, s.x, s.y);
  }

  // ------------------------------------------------------------------ public
  function init(glc, fxc, gameApi) {
    glCanvas = glc; fxCanvas = fxc; api = gameApi;
    fx = fxc.getContext('2d');
    try {
      gl = glc.getContext('webgl', { antialias: true, alpha: false }) || glc.getContext('experimental-webgl');
      if (!gl) return false;
      prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
      ['aPos', 'aNor', 'aCol', 'aKind'].forEach((n, i) => gl.bindAttribLocation(prog, i, n));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      for (const n of ['uVP', 'uM', 'uLight', 'uEye', 'uBg', 'uFog', 'uTime', 'uEmis', 'uAlpha']) U[n] = gl.getUniformLocation(prog, n);
      meshes = { box: makeMesh(boxData()), cyl: makeMesh(cylData(24)), sphere: makeMesh(sphereData(12, 18)), torus: makeMesh(torusData(0.11, 28, 8)) };
    } catch (err) {
      console.error('WebGL setup failed:', err);
      gl = null;
      return false;
    }
    return true;
  }
  function resize() {
    const r = fxCanvas.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(r.width * dpr), h = Math.round(r.width * dpr * (H / W));
    for (const cv of [glCanvas, fxCanvas]) { cv.width = w; cv.height = h; }
    fxScale = w / W;
  }
  function setLevel(L, swoop) {
    if (!gl) return;
    level = L;
    buildStatic(L);
    fitCamera(L);
    introT = swoop ? 0 : 1;
  }

  window.GOLF_RENDER = { init, resize, setLevel, frame, toGround, project: (x, y, h) => project(x, h || 0, y) };
})();
