// BURGER GOLF: The Wiger Toods Story
// 3D mini-golf. Physics run on a flat plane; render3d.js draws it in WebGL.
// No dependencies, no build step.
(() => {
  'use strict';

  // ---------------------------------------------------------------- constants
  const W = 960, H = 600;
  const BALL_R = 7, HOLE_R = 12, PORTAL_R = 15;
  const MIN_SPEED = 90, SPEED_CAP = 1300, DRAG_MAX = 170;
  const FRIC_K = 1.15, FRIC_C = 34;
  const WALL_E = 0.8;
  const MAX_STROKES = 12;
  const TAU = Math.PI * 2, DEG = Math.PI / 180;

  const LEVELS = window.GOLF_LEVELS;
  const STORY = window.GOLF_STORY;

  // Wiger's skills. Index = level 0..5.
  const STATS = {
    power: { label: 'POWER', desc: 'Hits it farther. Level 3 unlocks the fire shot.', vals: [600, 690, 780, 860, 930, 1000] },
    aim: { label: 'AIM', desc: 'Calms the shaky hands.', vals: [9, 6.5, 4.5, 2.8, 1.4, 0.4] },
    touch: { label: 'TOUCH', desc: 'Longer aim line. The cup grabs faster putts.', vals: [0, 1, 2, 3, 4, 5] },
    grit: { label: 'GRIT', desc: 'Fewer shanks. Digs out of sand.', vals: [0.18, 0.12, 0.07, 0.03, 0.01, 0] },
  };
  const STAT_KEYS = ['power', 'aim', 'touch', 'grit'];
  const COST = [1, 1, 2, 2, 3];
  const MAX_LEVEL = 5;

  const $ = (id) => document.getElementById(id);
  const canvas = $('game');           // 2D overlay canvas; also takes pointer input
  const overlay = $('overlay');
  const R = window.GOLF_RENDER;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  };

  // -------------------------------------------------------------------- audio
  const Sfx = (() => {
    let ac = null, master = null, lastWall = 0, lastBoost = 0;
    let muted = store.get('bag_muted') === '1';
    function ensure() {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ac = new AC();
        master = ac.createGain();
        master.gain.value = muted ? 0 : 0.5;
        master.connect(ac.destination);
      }
      if (ac.state === 'suspended') ac.resume();
    }
    function tone(f, f2, d, type, g, delay) {
      if (!ac) return;
      const t = ac.currentTime + (delay || 0);
      const o = ac.createOscillator(), v = ac.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f, t);
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
      v.gain.setValueAtTime(g || 0.25, t);
      v.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(v); v.connect(master);
      o.start(t); o.stop(t + d + 0.02);
    }
    function noise(d, g, freq, delay) {
      if (!ac) return;
      const t = ac.currentTime + (delay || 0);
      const len = Math.max(1, Math.floor(ac.sampleRate * d));
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const s = ac.createBufferSource(); s.buffer = buf;
      const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 1200;
      const v = ac.createGain(); v.gain.value = g || 0.3;
      s.connect(f); f.connect(v); v.connect(master);
      s.start(t);
    }
    return {
      ensure,
      get muted() { return muted; },
      toggle() {
        muted = !muted;
        store.set('bag_muted', muted ? '1' : '0');
        if (master) master.gain.value = muted ? 0 : 0.5;
        return muted;
      },
      hit(p) { noise(0.09, 0.25 + p * 0.3, 700 + p * 1600); tone(190 + p * 80, 55, 0.14, 'triangle', 0.3 + p * 0.25); },
      shank() { tone(320, 90, 0.25, 'sawtooth', 0.18); noise(0.12, 0.2, 500); },
      wall(impact) {
        if (!ac || ac.currentTime - lastWall < 0.04) return;
        lastWall = ac.currentTime;
        tone(rand(200, 260), 120, 0.05, 'square', clamp(impact / 2200, 0.03, 0.2));
      },
      bumper() { tone(620, 980, 0.12, 'triangle', 0.3); tone(1240, 1500, 0.08, 'sine', 0.12, 0.02); },
      clank() { tone(150, 80, 0.09, 'square', 0.2); noise(0.05, 0.15, 3000); },
      sink() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0, 0.2, 'triangle', 0.25, i * 0.08)); },
      burn() { noise(0.55, 0.4, 900); tone(210, 40, 0.5, 'sawtooth', 0.18); },
      zap() { tone(1400, 90, 0.3, 'square', 0.2); noise(0.2, 0.2, 5000); },
      void() { tone(300, 30, 0.7, 'sine', 0.35); tone(450, 40, 0.7, 'sine', 0.15); },
      portal() { tone(280, 1300, 0.22, 'sine', 0.25); },
      boost() {
        if (!ac || ac.currentTime - lastBoost < 0.25) return;
        lastBoost = ac.currentTime;
        tone(220, 880, 0.2, 'sawtooth', 0.12);
      },
      click() { tone(700, 500, 0.05, 'square', 0.1); },
      train() { tone(440, 880, 0.12, 'triangle', 0.25); tone(660, 1320, 0.14, 'triangle', 0.2, 0.08); },
      win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0, 0.35, 'triangle', 0.25, i * 0.12)); },
    };
  })();

  // --------------------------------------------------------------- game state
  const P = { power: 0, aim: 0, touch: 0, grit: 0, rep: 0 };
  const G = {
    mode: 'title',          // title | story | play | sinking | done
    levelIndex: 0, level: null, t: 0, clock: 0,
    strokes: 0, scores: [], pending: null,
    ball: { x: 0, y: 0, vx: 0, vy: 0, rest: true, visible: true, fire: false, safe: false, scale: 1 },
    golfer: { x: 0, y: 0, ang: 0, side: 1, swing: 1 },
    lastPos: { x: 0, y: 0 }, spawn: { x: 0, y: 0 },
    aim: null, inFlight: false, dead: 0, sink: 0, portalLock: null,
    particles: [], texts: [], trail: [], shake: 0,
  };

  const skill = {
    maxSpeed: () => STATS.power.vals[P.power],
    wobble: () => STATS.aim.vals[P.aim] * DEG,
    shank: () => STATS.grit.vals[P.grit],
    sandK: () => 9 - P.grit,
    captureSpeed: () => 250 + P.touch * 42,
    holePull: () => 600 + P.touch * 100,
    previewLen: (pow) => 46 + P.touch * 26 + pow * (80 + P.touch * 34),
    fireShot: () => P.power >= 3,
  };

  // ----------------------------------------------------------------- geometry
  function pointInPoly(poly, x, y) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  const inAny = (polys, x, y) => polys.some((p) => pointInPoly(p, x, y));
  function distToSeg(x, y, ax, ay, bx, by) {
    const abx = bx - ax, aby = by - ay;
    const t = clamp(((x - ax) * abx + (y - ay) * aby) / (abx * abx + aby * aby || 1), 0, 1);
    return Math.hypot(x - (ax + abx * t), y - (ay + aby * t));
  }
  const onFloor = (L, x, y) => inAny(L.outlines, x, y) && !inAny(L.blocks, x, y);

  // Circle vs segment. Returns -1 for no contact, otherwise the impact speed.
  function hitSeg(p, ax, ay, bx, by, rad, e, svx, svy) {
    svx = svx || 0; svy = svy || 0;
    const abx = bx - ax, aby = by - ay, len2 = abx * abx + aby * aby;
    const t = len2 > 0 ? clamp(((p.x - ax) * abx + (p.y - ay) * aby) / len2, 0, 1) : 0;
    const px = ax + abx * t, py = ay + aby * t;
    const dx = p.x - px, dy = p.y - py, d2 = dx * dx + dy * dy;
    if (d2 >= rad * rad) return -1;
    const d = Math.sqrt(d2);
    let nx, ny;
    if (d < 1e-6) {
      const l = Math.sqrt(len2) || 1;
      nx = -aby / l; ny = abx / l;
      if ((p.vx - svx) * nx + (p.vy - svy) * ny > 0) { nx = -nx; ny = -ny; }
    } else { nx = dx / d; ny = dy / d; }
    p.x = px + nx * rad; p.y = py + ny * rad;
    const vn = (p.vx - svx) * nx + (p.vy - svy) * ny;
    if (vn < 0) {
      p.vx -= (1 + e) * vn * nx; p.vy -= (1 + e) * vn * ny;
      return -vn;
    }
    return 0;
  }

  // ------------------------------------------------------------------- levels
  function buildLevel(i) {
    const s = LEVELS[i];
    const L = {
      name: s.name, par: s.par,
      tee: { x: s.tee[0], y: s.tee[1] }, hole: { x: s.hole[0], y: s.hole[1] },
      outlines: s.outlines, blocks: s.blocks || [], sand: s.sand || [], lava: s.lava || [],
      boosts: (s.boosts || []).map((b) => ({ ...b })),
      bumpers: (s.bumpers || []).map(([x, y, r]) => ({ x, y, r, flash: 0 })),
      portals: (s.portals || []).map((p) => ({ a: { x: p.a[0], y: p.a[1] }, b: { x: p.b[0], y: p.b[1] } })),
      spinners: (s.spinners || []).map((sp) => ({ arms: 1, phase: 0, ...sp })),
      sliders: (s.sliders || []).map((sl) => ({ phase: 0, ...sl })),
      wells: (s.wells || []).map((w) => ({ core: 11, ...w })),
      lasers: (s.lasers || []).map((l) => ({ phase: 0, ...l })),
      segs: [],
    };
    for (const poly of [...L.outlines, ...L.blocks]) {
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k], b = poly[(k + 1) % poly.length];
        L.segs.push([a[0], a[1], b[0], b[1]]);
      }
    }
    return L;
  }

  function spinnerSegs(s, t) {
    const out = [];
    for (let k = 0; k < s.arms; k++) {
      const a = s.phase + s.speed * t + (k * Math.PI) / s.arms;
      const cx = Math.cos(a) * s.len, cy = Math.sin(a) * s.len;
      out.push([s.x - cx, s.y - cy, s.x + cx, s.y + cy]);
    }
    return out;
  }
  function sliderRect(s, t) {
    const ph = TAU * (t / s.period + s.phase);
    const o = Math.sin(ph), ov = (Math.cos(ph) * TAU) / s.period;
    return { x: s.x + s.ax * o, y: s.y + s.ay * o, w: s.w, h: s.h, vx: s.ax * ov, vy: s.ay * ov };
  }
  // 0 = off, 1 = about to fire, 2 = live
  function laserState(l, t) {
    const cyc = l.on + l.off;
    const c = (((t + l.phase) % cyc) + cyc) % cyc;
    if (c < l.on) return 2;
    return c > cyc - 0.4 ? 1 : 0;
  }

  function loadLevel(i) {
    G.levelIndex = i;
    G.level = buildLevel(i);
    G.t = 0; G.strokes = 0; G.pending = null;
    G.particles.length = 0; G.texts.length = 0; G.trail.length = 0;
    G.aim = null; G.inFlight = false; G.dead = 0; G.sink = 0; G.portalLock = null; G.shake = 0;
    const b = G.ball, L = G.level;
    b.x = L.tee.x; b.y = L.tee.y; b.vx = b.vy = 0;
    b.rest = true; b.visible = true; b.fire = false; b.safe = false; b.scale = 1;
    G.lastPos = { x: b.x, y: b.y };
    placeGolfer(true);
    R.setLevel(G.level, true);
    updateHud();
  }

  // ---------------------------------------------------------------- particles
  function burst(x, y, n, colors, speed, life, size) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), s = rand(speed * 0.2, speed);
      G.particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: rand(life * 0.5, life), max: life, color: pick(colors), size: rand(size * 0.5, size),
      });
    }
  }
  function floatText(x, y, text, color, size, life, screen) {
    G.texts.push({ x, y, text, color: color || '#fff', size: size || 16, life: life || 1.3, max: life || 1.3, screen: !!screen });
  }
  function quip(kind) {
    const g = G.golfer;
    floatText(g.x, g.y - 26, '"' + pick(STORY.quips[kind]) + '"', '#ffd9a8', 14, 1.9);
  }

  // ------------------------------------------------------------------ physics
  function canShoot() {
    const b = G.ball;
    return G.mode === 'play' && b.rest && b.visible && G.dead <= 0;
  }

  function shoot(angle, power, opts) {
    const b = G.ball;
    if (!canShoot()) return false;
    let shanked = false;
    if (!(opts && opts.clean) && power > 0.3 && Math.random() < skill.shank()) {
      shanked = true;
      angle += (Math.random() < 0.5 ? -1 : 1) * rand(14, 28) * DEG;
      power *= rand(0.55, 0.85);
    }
    const sp = MIN_SPEED + power * (skill.maxSpeed() - MIN_SPEED);
    G.lastPos = { x: b.x, y: b.y };
    b.vx = Math.cos(angle) * sp; b.vy = Math.sin(angle) * sp;
    b.rest = false; b.safe = false;
    b.fire = !shanked && power >= 0.93 && skill.fireShot();
    G.strokes++; G.inFlight = true;
    G.golfer.swing = 0;
    burst(b.x, b.y, 6 + Math.floor(power * 10), b.fire ? ['#ffb300', '#ff5a00', '#fff'] : ['#fff', '#9ff'], 90 + power * 160, 0.4, 3);
    if (b.fire) G.shake = Math.max(G.shake, 5);
    if (shanked) {
      Sfx.shank();
      floatText(b.x, b.y - 22, 'SHANKED!', '#ff4d6d', 20, 1.2);
      quip('shank');
    } else {
      Sfx.hit(power);
    }
    updateHud();
    return true;
  }

  function kill(kind) {
    const b = G.ball;
    if (G.dead > 0) return;
    G.dead = 0.95;
    b.visible = false; b.vx = b.vy = 0; b.fire = false;
    G.strokes++; G.inFlight = false; G.aim = null; G.trail.length = 0;
    if (kind === 'lava') { burst(b.x, b.y, 34, ['#ff5a00', '#ffb300', '#ff2200', '#fff2a8'], 240, 0.8, 5); Sfx.burn(); }
    else if (kind === 'laser') { burst(b.x, b.y, 30, ['#ff2a4d', '#fff', '#ff9ab0'], 300, 0.5, 4); Sfx.zap(); }
    else { burst(b.x, b.y, 26, ['#a970ff', '#3b1a7a', '#fff'], 120, 0.9, 4); Sfx.void(); }
    G.shake = Math.max(G.shake, 9);
    floatText(b.x, b.y - 18, '+1 PENALTY', '#ff4d6d', 18, 1.4);
    quip(kind);
    updateHud();
  }

  function respawn() {
    const b = G.ball;
    b.x = G.lastPos.x; b.y = G.lastPos.y; b.vx = b.vy = 0;
    b.rest = true; b.visible = true; b.safe = true; b.scale = 1;
    G.spawn = { x: b.x, y: b.y };
    G.portalLock = portalAt(b.x, b.y);
    burst(b.x, b.y, 10, ['#fff', '#9ff'], 80, 0.4, 3);
    if (G.strokes >= MAX_STROKES) finishHole(true);
  }

  function outOfBounds() {
    const b = G.ball;
    floatText(b.x, b.y - 18, 'OUT OF BOUNDS', '#ffe14d', 16, 1.3);
    b.x = G.lastPos.x; b.y = G.lastPos.y; b.vx = b.vy = 0; b.rest = true; b.fire = false;
    G.inFlight = false; G.trail.length = 0; G.portalLock = portalAt(b.x, b.y);
    if (G.strokes >= MAX_STROKES) finishHole(true);
  }

  function portalAt(x, y) {
    for (const p of G.level.portals) {
      for (const q of [p.a, p.b]) if (Math.hypot(x - q.x, y - q.y) < PORTAL_R + BALL_R) return q;
    }
    return null;
  }

  function physics(dt) {
    const b = G.ball;
    const speed = Math.hypot(b.vx, b.vy);
    const n = clamp(Math.ceil((speed * dt) / 3), 1, 30);
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      substep(h);
      if (G.mode !== 'play' || G.dead > 0) return;
    }
    const sp = Math.hypot(b.vx, b.vy);
    if (b.fire && sp < 260) b.fire = false;
    if (b.safe && Math.hypot(b.x - G.spawn.x, b.y - G.spawn.y) > 24) b.safe = false;
    if (sp > 20) {
      G.trail.push({ x: b.x, y: b.y });
      if (G.trail.length > 16) G.trail.shift();
      if (b.fire && Math.random() < 0.9) {
        G.particles.push({
          x: b.x + rand(-3, 3), y: b.y + rand(-3, 3), vx: rand(-30, 30) - b.vx * 0.08, vy: rand(-30, 30) - b.vy * 0.08,
          life: rand(0.2, 0.45), max: 0.45, color: pick(['#ffb300', '#ff5a00', '#ff2200']), size: rand(2, 5),
        });
      }
    } else if (G.trail.length) G.trail.shift();
    if (b.rest && G.inFlight) {
      G.inFlight = false;
      if (G.strokes >= MAX_STROKES) finishHole(true);
    }
  }

  function substep(h) {
    const b = G.ball, L = G.level;
    let ax = 0, ay = 0, onBoost = false;

    for (const w of L.wells) {
      const dx = w.x - b.x, dy = w.y - b.y, d = Math.hypot(dx, dy);
      if (d < w.r) {
        if (d < w.core) { kill('void'); return; }
        const a = w.s * (1 - d / w.r);
        ax += (dx / d) * a; ay += (dy / d) * a;
      }
    }
    for (const z of L.boosts) {
      if (b.x > z.x && b.x < z.x + z.w && b.y > z.y && b.y < z.y + z.h) {
        ax += Math.cos(z.dir) * 1500; ay += Math.sin(z.dir) * 1500;
        onBoost = true;
        Sfx.boost();
      }
    }
    {
      const dx = L.hole.x - b.x, dy = L.hole.y - b.y, d = Math.hypot(dx, dy), reach = HOLE_R + BALL_R;
      if (d < reach && d > 0.01) {
        const a = skill.holePull() * (1 - d / reach);
        ax += (dx / d) * a; ay += (dy / d) * a;
      }
    }

    // friction
    let sp = Math.hypot(b.vx, b.vy);
    if (sp > 0 && !onBoost) {
      const k = inAny(L.sand, b.x, b.y) ? skill.sandK() : FRIC_K;
      const ns = Math.max(0, sp - (k * sp + FRIC_C) * h);
      b.vx *= ns / sp; b.vy *= ns / sp;
    }
    b.vx += ax * h; b.vy += ay * h;
    sp = Math.hypot(b.vx, b.vy);
    if (sp > SPEED_CAP) { b.vx *= SPEED_CAP / sp; b.vy *= SPEED_CAP / sp; }
    b.x += b.vx * h; b.y += b.vy * h;

    // static walls
    let impact = 0;
    for (let it = 0; it < 2; it++) {
      for (const s of L.segs) {
        const r = hitSeg(b, s[0], s[1], s[2], s[3], BALL_R, WALL_E);
        if (r > impact) impact = r;
      }
    }
    if (impact > 60) wallFx(impact);

    for (const m of L.bumpers) {
      const dx = b.x - m.x, dy = b.y - m.y, d = Math.hypot(dx, dy), rr = m.r + BALL_R;
      if (d < rr) {
        const nx = d > 0 ? dx / d : 1, ny = d > 0 ? dy / d : 0;
        b.x = m.x + nx * rr; b.y = m.y + ny * rr;
        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) { b.vx -= 2 * vn * nx; b.vy -= 2 * vn * ny; }
        b.vx += nx * 220; b.vy += ny * 220;
        b.rest = false;
        m.flash = 1;
        burst(b.x, b.y, 8, ['#ff7ad9', '#fff'], 160, 0.35, 3);
        G.shake = Math.max(G.shake, 3);
        Sfx.bumper();
      }
    }

    for (const s of L.sliders) {
      const r = sliderRect(s, G.t);
      const x1 = r.x, y1 = r.y, x2 = r.x + r.w, y2 = r.y + r.h;
      if (b.x > x1 && b.x < x2 && b.y > y1 && b.y < y2) {
        // swallowed by the block: shove out through the nearest face
        const dl = b.x - x1, dr = x2 - b.x, dtp = b.y - y1, db = y2 - b.y, m = Math.min(dl, dr, dtp, db);
        if (m === dl) b.x = x1 - BALL_R; else if (m === dr) b.x = x2 + BALL_R;
        else if (m === dtp) b.y = y1 - BALL_R; else b.y = y2 + BALL_R;
        b.vx += r.vx; b.vy += r.vy;
      }
      let hit = -1;
      hit = Math.max(hit, hitSeg(b, x1, y1, x2, y1, BALL_R, WALL_E, r.vx, r.vy));
      hit = Math.max(hit, hitSeg(b, x2, y1, x2, y2, BALL_R, WALL_E, r.vx, r.vy));
      hit = Math.max(hit, hitSeg(b, x2, y2, x1, y2, BALL_R, WALL_E, r.vx, r.vy));
      hit = Math.max(hit, hitSeg(b, x1, y2, x1, y1, BALL_R, WALL_E, r.vx, r.vy));
      if (hit > 0) b.rest = false;
      if (hit > 60) { Sfx.clank(); burst(b.x, b.y, 5, ['#ffe14d', '#fff'], 120, 0.3, 3); }
    }

    for (const s of L.spinners) {
      for (const sg of spinnerSegs(s, G.t)) {
        const svx = -s.speed * (b.y - s.y), svy = s.speed * (b.x - s.x);
        const hit = hitSeg(b, sg[0], sg[1], sg[2], sg[3], BALL_R + 3, 0.85, svx, svy);
        if (hit > 0) b.rest = false;
        if (hit > 60) { Sfx.clank(); burst(b.x, b.y, 6, ['#ff3df0', '#fff'], 140, 0.3, 3); G.shake = Math.max(G.shake, 2.5); }
      }
    }

    // hazards
    if (inAny(L.lava, b.x, b.y)) { kill('lava'); return; }
    if (!b.safe) {
      for (const l of L.lasers) {
        if (laserState(l, G.t) === 2 && distToSeg(b.x, b.y, l.x1, l.y1, l.x2, l.y2) < BALL_R + 2) { kill('laser'); return; }
      }
    }

    // portals
    for (const p of L.portals) {
      for (const [from, to] of [[p.a, p.b], [p.b, p.a]]) {
        if (G.portalLock === from) continue;
        if (Math.hypot(b.x - from.x, b.y - from.y) < PORTAL_R - 3) {
          burst(from.x, from.y, 14, ['#3dffa8', '#fff'], 150, 0.4, 3);
          b.x = to.x; b.y = to.y;
          G.portalLock = to;
          b.rest = false;
          G.trail.length = 0;
          burst(to.x, to.y, 14, ['#3dffa8', '#fff'], 150, 0.4, 3);
          Sfx.portal();
          return;
        }
      }
    }
    if (G.portalLock && Math.hypot(b.x - G.portalLock.x, b.y - G.portalLock.y) > PORTAL_R + BALL_R + 2) G.portalLock = null;

    // the cup
    {
      const d = Math.hypot(L.hole.x - b.x, L.hole.y - b.y);
      if (d < HOLE_R - 2 && Math.hypot(b.vx, b.vy) < skill.captureSpeed()) {
        G.mode = 'sinking'; G.sink = 0.45; G.aim = null; b.fire = false;
        burst(L.hole.x, L.hole.y, 40, ['#3dffa8', '#fff', '#ffe14d', '#3df5ff'], 260, 0.9, 4);
        G.shake = Math.max(G.shake, 4);
        Sfx.sink();
        return;
      }
    }

    if (!onFloor(L, b.x, b.y)) { outOfBounds(); return; }

    // come to rest unless something is still pushing hard
    sp = Math.hypot(b.vx, b.vy);
    if (sp < 7 && Math.hypot(ax, ay) < 60) { b.vx = b.vy = 0; b.rest = true; }
    else if (sp >= 7) b.rest = false;
  }

  function wallFx(impact) {
    const b = G.ball;
    Sfx.wall(impact);
    if (impact > 260) burst(b.x, b.y, b.fire ? 10 : 4, b.fire ? ['#ffb300', '#ff5a00', '#fff'] : ['#3df5ff', '#fff'], impact * 0.3, 0.3, 3);
    if (b.fire) G.shake = Math.max(G.shake, 6);
    else if (impact > 500) G.shake = Math.max(G.shake, 2.5);
  }

  // Short look-ahead for the aim line. Static walls only.
  function predict(x, y, angle, power) {
    const L = G.level, pts = [];
    const sp0 = MIN_SPEED + power * (skill.maxSpeed() - MIN_SPEED);
    const p = { x, y, vx: Math.cos(angle) * sp0, vy: Math.sin(angle) * sp0 };
    const maxDist = skill.previewLen(power), h = 1 / 240;
    let dist = 0, next = 12, bounces = 0;
    for (let i = 0; i < 1500 && dist < maxDist && bounces < 2; i++) {
      const sp = Math.hypot(p.vx, p.vy);
      if (sp < 12) break;
      const ns = Math.max(0, sp - (FRIC_K * sp + FRIC_C) * h);
      p.vx *= ns / sp; p.vy *= ns / sp;
      p.x += p.vx * h; p.y += p.vy * h; dist += ns * h;
      for (const s of L.segs) if (hitSeg(p, s[0], s[1], s[2], s[3], BALL_R, WALL_E) > 1) bounces++;
      if (dist >= next) { pts.push({ x: p.x, y: p.y }); next += 13; }
    }
    return pts;
  }

  // ------------------------------------------------------------------- golfer
  function stanceAngle() {
    const b = G.ball, L = G.level;
    if (G.aim && G.aim.valid) return G.aim.angle;
    return Math.atan2(L.hole.y - b.y, L.hole.x - b.x);
  }
  function placeGolfer(snap, dt) {
    const g = G.golfer, b = G.ball, L = G.level;
    const a = stanceAngle();
    // Stand on the far side of the ball so he never blocks the camera's view of it.
    const ca = Math.cos(a);
    let side = Math.abs(ca) > 0.25 ? (ca >= 0 ? 1 : -1) : g.side;
    const pos = (s) => ({ x: b.x + Math.sin(a) * 19 * s, y: b.y - Math.cos(a) * 19 * s });
    let t = pos(side);
    if (!onFloor(L, t.x, t.y)) {
      const o = pos(-side);
      if (onFloor(L, o.x, o.y)) { side = -side; t = o; }
    }
    if (snap) { g.x = t.x; g.y = t.y; g.ang = a; g.side = side; g.swing = 1; return; }
    const k = Math.min(1, dt * 9);
    g.x += (t.x - g.x) * k; g.y += (t.y - g.y) * k;
    let da = a - g.ang;
    while (da > Math.PI) da -= TAU;
    while (da < -Math.PI) da += TAU;
    g.ang += da * Math.min(1, dt * 14);
    g.side = side;
  }

  // ------------------------------------------------------------------- update
  function update(dt) {
    G.clock += dt;
    if (G.mode === 'play' || G.mode === 'sinking' || G.mode === 'done') G.t += dt;

    for (let i = G.particles.length - 1; i >= 0; i--) {
      const p = G.particles[i];
      p.life -= dt;
      if (p.life <= 0) { G.particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 1 - 2.5 * dt; p.vy *= 1 - 2.5 * dt;
    }
    for (let i = G.texts.length - 1; i >= 0; i--) {
      const t = G.texts[i];
      t.life -= dt; if (!t.screen) t.y -= 22 * dt;
      if (t.life <= 0) G.texts.splice(i, 1);
    }
    G.shake = Math.max(0, G.shake - 26 * dt);
    if (G.level) for (const m of G.level.bumpers) m.flash = Math.max(0, m.flash - 4 * dt);
    if (G.golfer.swing < 1) G.golfer.swing = Math.min(1, G.golfer.swing + dt * 5);

    if (G.level && G.mode !== 'title') {
      // lava bubbles
      for (const poly of G.level.lava) {
        if (Math.random() < dt * 4) {
          const x = rand(poly[0][0], poly[2][0]), y = rand(poly[0][1], poly[2][1]);
          if (pointInPoly(poly, x, y)) {
            G.particles.push({ x, y, vx: rand(-8, 8), vy: rand(-26, -8), life: rand(0.5, 1), max: 1, color: pick(['#ffd36b', '#ff8a1e']), size: rand(2, 4) });
          }
        }
      }
    }

    if (G.mode === 'play') {
      if (G.dead > 0) {
        G.dead -= dt;
        if (G.dead <= 0) respawn();
      } else {
        physics(dt);
      }
      if (G.mode === 'play' && G.ball.rest && G.ball.visible) placeGolfer(false, dt);
      updateAim();
    } else if (G.mode === 'sinking') {
      const b = G.ball, L = G.level;
      G.sink -= dt;
      b.x += (L.hole.x - b.x) * Math.min(1, dt * 16);
      b.y += (L.hole.y - b.y) * Math.min(1, dt * 16);
      b.scale = clamp(G.sink / 0.45, 0, 1);
      if (G.sink <= 0) { b.visible = false; finishHole(false); }
    }
  }

  function updateAim() {
    const a = G.aim;
    if (!a) return;
    // pointer positions are screen points; aim is measured on the ground under them
    const s = R.toGround(a.sx, a.sy), c = R.toGround(a.cx, a.cy);
    if (!s || !c) { a.valid = false; return; }
    const dx = s.x - c.x, dy = s.y - c.y, len = Math.hypot(dx, dy);
    a.valid = len > 10 && canShoot();
    if (!a.valid) return;
    a.power = clamp(len / DRAG_MAX, 0, 1);
    const amp = skill.wobble();
    const t = G.clock;
    a.wob = amp * (0.72 * Math.sin(t * 3.4) + 0.28 * Math.sin(t * 7.9 + 1.3));
    a.angle = Math.atan2(dy, dx) + a.wob;
  }

  // -------------------------------------------------------------------- flow
  function scoreName(strokes, par, mercy) {
    // REP is hard to come by: nothing for a sloppy hole, real money only under par.
    if (mercy) return { title: 'MERCY RULE', kind: 'mercy', rep: 0 };
    const d = strokes - par;
    if (strokes === 1) return { title: 'HOLE IN ONE', kind: 'ace', rep: 8 };
    if (d <= -3) return { title: 'ALBATROSS', kind: 'ace', rep: 8 };
    if (d === -2) return { title: 'EAGLE', kind: 'good', rep: 6 };
    if (d === -1) return { title: 'BIRDIE', kind: 'good', rep: 4 };
    if (d === 0) return { title: 'PAR', kind: 'par', rep: 2 };
    if (d === 1) return { title: 'BOGEY', kind: 'bad', rep: 1 };
    if (d === 2) return { title: 'DOUBLE BOGEY', kind: 'bad', rep: 0 };
    return { title: '+' + d, kind: 'bad', rep: 0 };
  }

  function finishHole(mercy) {
    if (G.mode === 'done') return;
    G.mode = 'done';
    G.aim = null;
    const L = G.level, strokes = mercy ? MAX_STROKES : G.strokes;
    const res = scoreName(strokes, L.par, mercy);
    G.pending = { strokes, rep: res.rep };
    const last = G.levelIndex === LEVELS.length - 1;
    const line = pick(STORY.quips[res.kind]);
    setTimeout(() => {
      showOverlay(
        `<div class="kicker">HOLE ${G.levelIndex + 1} &middot; ${L.name}</div>
         <h2 class="result ${res.kind}">${res.title}</h2>
         <div class="sub">${strokes} stroke${strokes === 1 ? '' : 's'} on a par ${L.par}</div>
         <div class="quote"><span style="color:${STORY.cast.wiger.color}">WIGER:</span> "${line}"</div>
         <div class="rep-earned ${res.rep ? '' : 'none'}">${res.rep ? '+' + res.rep + ' REP' : 'NO REP'}</div>
         <div class="row">
           <button class="primary" data-act="next">${last ? 'FINISH THE ROUND' : 'HIT THE RANGE'}</button>
           <button data-act="retry">RETRY HOLE</button>
         </div>
         <div class="hint">REP: bogey 1 &middot; par 2 &middot; birdie 4 &middot; eagle 6 &middot; ace 8. Retrying gives up this score.</div>`,
        {
          next() {
            G.scores[G.levelIndex] = G.pending.strokes;
            P.rep += G.pending.rep;
            updateHud();
            if (last) showEnding(); else showTraining();
          },
          retry() { hideOverlay(); loadLevel(G.levelIndex); G.mode = 'play'; holeBanner(); },
        }
      );
    }, mercy ? 500 : 250);
  }

  function holeBanner() {
    const L = G.level;
    floatText(W / 2, 46, `HOLE ${G.levelIndex + 1}  ${L.name}  PAR ${L.par}`, '#ffffff', 24, 2.6, true);
  }

  function beginHole(i) {
    loadLevel(i);
    G.mode = 'story';
    const steps = [];
    if (i === 0) steps.push((cb) => showDialog(STORY.intro, cb));
    if (STORY.chapters[i]) steps.push((cb) => showChapter(STORY.chapters[i], cb));
    steps.push((cb) => showDialog(STORY.holes[i], cb));
    let k = 0;
    const run = () => {
      if (k < steps.length) steps[k++](run);
      else { hideOverlay(); G.mode = 'play'; holeBanner(); }
    };
    run();
  }

  function newGame() {
    P.power = P.aim = P.touch = P.grit = 0; P.rep = 0;
    G.scores = [];
    beginHole(0);
  }

  // ----------------------------------------------------------------- overlays
  function showOverlay(html, actions, cls) {
    overlay.className = 'overlay ' + (cls || '');
    overlay.innerHTML = `<div class="panel">${html}</div>`;
    overlay.onclick = null;
    overlay.querySelectorAll('[data-act]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        Sfx.ensure(); Sfx.click();
        actions[el.dataset.act](el);
      });
    });
  }
  function hideOverlay() {
    overlay.className = 'overlay hidden';
    overlay.innerHTML = '';
    overlay.onclick = null;
  }

  function portrait(look) {
    if (!look) return '';
    let hat = '';
    if (look.style === 'cap') {
      hat = `<path d="M24 31 Q23 12 40 12 Q57 12 56 31 Z" fill="${look.hat}"/>
             <path d="M22 29 H60 Q67 30 68 35 H22 Z" fill="${look.hat}"/>`;
    } else if (look.style === 'visor') {
      hat = `<path d="M25 24 Q26 12 40 12 Q54 12 55 24 Z" fill="${look.hair}"/>
             <rect x="24" y="23" width="32" height="6" rx="2" fill="${look.hat}"/>
             <path d="M24 28 H60 Q67 29 68 34 H24 Z" fill="${look.hat}"/>`;
    } else {
      hat = `<path d="M25 28 Q24 12 40 12 Q56 12 55 28 Q48 20 40 20 Q32 20 25 28 Z" fill="${look.hair}"/>`;
    }
    return `<svg class="portrait" viewBox="0 0 80 80" aria-hidden="true">
      <rect width="80" height="80" rx="12" fill="#151226"/>
      <path d="M8 80 Q10 57 40 57 Q70 57 72 80 Z" fill="${look.top}"/>
      <rect x="34" y="46" width="12" height="15" rx="4" fill="${look.skin}"/>
      <ellipse cx="40" cy="34" rx="15" ry="17" fill="${look.skin}"/>
      ${hat}
      <circle cx="34" cy="37" r="1.8" fill="#14101a"/><circle cx="46" cy="37" r="1.8" fill="#14101a"/>
      <path d="M35 45 Q40 48 45 45" stroke="#14101a" stroke-width="1.6" fill="none" stroke-linecap="round"/>
    </svg>`;
  }

  function showDialog(lines, done) {
    let i = 0;
    const step = () => {
      if (i >= lines.length) { done(); return; }
      const ln = lines[i++], who = STORY.cast[ln.who];
      const look = who.look ? { ...who.look } : null;
      if (ln.who === 'wiger' && look) look.top = STORY.outfits[chapterOf(G.levelIndex)];
      showOverlay(
        `${portrait(look)}
         <div class="speech">
           ${who.name ? `<div class="who" style="color:${who.color}">${who.name}</div>` : ''}
           <div class="line ${who.name ? '' : 'narration'}">${ln.text}</div>
           <div class="hint">click or press space &rsaquo;</div>
         </div>`,
        {}, 'dialog'
      );
      overlay.onclick = () => { Sfx.ensure(); Sfx.click(); step(); };
    };
    step();
  }

  function showChapter(ch, done) {
    showOverlay(
      `<div class="kicker">${ch.tag}</div>
       <h2 class="chapter">${ch.title}</h2>
       <div class="sub">${ch.blurb}</div>
       <div class="hint">click or press space &rsaquo;</div>`,
      {}, 'chapter-card'
    );
    overlay.onclick = () => { Sfx.ensure(); Sfx.click(); done(); };
  }

  const chapterOf = (i) => (i >= 6 ? 2 : i >= 3 ? 1 : 0);

  function showTitle() {
    G.mode = 'title';
    const best = store.get('bag_best');
    showOverlay(
      `<h1 class="logo">BURGER<br>GOLF</h1>
       <div class="tagline">THE WIGER TOODS STORY</div>
       <p class="pitch">Fresh out of County. Never swung a club. Nine holes of lava, lasers and black holes stand between him and the Sterling Cup. He's terrible. Make him great.</p>
       <button class="primary big" data-act="start">START HIS STORY</button>
       <div class="howto">Drag back anywhere and release to swing &middot; R restarts a hole &middot; M mutes</div>
       ${best ? `<div class="hint">Best round: ${best} strokes</div>` : ''}
       <div class="fine">A work of fiction. Every character and event is made up.</div>`,
      { start() { newGame(); } }, 'title'
    );
  }

  function showTraining() {
    const totalLevels = STAT_KEYS.reduce((s, k) => s + P[k], 0);
    const cheapest = Math.min(...STAT_KEYS.filter((k) => P[k] < MAX_LEVEL).map((k) => COST[P[k]]), 99);
    let coach = STORY.coach.some;
    if (totalLevels === MAX_LEVEL * 4) coach = STORY.coach.maxed;
    else if (P.rep < cheapest) coach = STORY.coach.broke;
    else if (P.rep >= 8) coach = STORY.coach.rich;

    const rows = STAT_KEYS.map((k) => {
      const lv = P[k], st = STATS[k];
      const pips = Array.from({ length: MAX_LEVEL }, (_, n) => `<i class="${n < lv ? 'on' : ''}"></i>`).join('');
      const maxed = lv >= MAX_LEVEL, cost = maxed ? 0 : COST[lv];
      const btn = maxed
        ? '<button disabled>MAXED</button>'
        : `<button data-act="train" data-stat="${k}" ${P.rep < cost ? 'disabled' : ''}>TRAIN &middot; ${cost} REP</button>`;
      return `<div class="stat-row"><div class="stat-name">${st.label}</div><div class="pips">${pips}</div>
              <div class="stat-desc">${st.desc}</div>${btn}</div>`;
    }).join('');

    showOverlay(
      `<div class="kicker">COACH DOT'S RANGE</div>
       <h2 class="chapter">TRAINING</h2>
       <div class="quote"><span style="color:${STORY.cast.dot.color}">DOT:</span> "${coach}"</div>
       <div class="rep-bank">REP <b>${P.rep}</b></div>
       <div class="stats">${rows}</div>
       <button class="primary" data-act="go">NEXT HOLE</button>`,
      {
        train(el) {
          const k = el.dataset.stat, cost = COST[P[k]];
          if (P[k] >= MAX_LEVEL || P.rep < cost) return;
          P.rep -= cost; P[k]++;
          Sfx.train();
          updateHud();
          showTraining();
        },
        go() { beginHole(G.levelIndex + 1); },
      }, 'training'
    );
  }

  function showEnding() {
    const finalThree = G.scores[6] + G.scores[7] + G.scores[8];
    const won = finalThree <= STORY.rivalScore;
    G.mode = 'story';
    if (won) Sfx.win();
    showDialog(won ? STORY.win : STORY.lose, () => showScorecard(won, finalThree));
  }

  function showScorecard(won, finalThree) {
    const total = G.scores.reduce((s, v) => s + v, 0);
    const par = LEVELS.reduce((s, l) => s + l.par, 0);
    const best = parseInt(store.get('bag_best') || '0', 10);
    if (!best || total < best) store.set('bag_best', String(total));
    const cells = (fn) => LEVELS.map((l, i) => `<td class="${i >= 6 ? 'cup' : ''}">${fn(l, i)}</td>`).join('');
    const diff = total - par;
    showOverlay(
      `<div class="kicker">${won ? 'STERLING CUP CHAMPION' : 'STERLING CUP RUNNER-UP'}</div>
       <h2 class="result ${won ? 'ace' : 'bad'}">${won ? 'WIGER WINS' : 'SO CLOSE'}</h2>
       <div class="sub">Final three holes: Wiger ${finalThree}, Chad ${STORY.rivalScore}</div>
       <table class="card">
         <tr><th>HOLE</th>${cells((l, i) => i + 1)}<th>TOT</th></tr>
         <tr><th>PAR</th>${cells((l) => l.par)}<td>${par}</td></tr>
         <tr><th>WIGER</th>${cells((l, i) => {
           const s = G.scores[i], c = s < l.par ? 'under' : s > l.par ? 'over' : '';
           return `<span class="${c}">${s}</span>`;
         })}<td><b>${total}</b></td></tr>
       </table>
       <div class="sub">${total} strokes (${diff === 0 ? 'even par' : (diff > 0 ? '+' : '') + diff})</div>
       <button class="primary" data-act="again">${won ? 'PLAY AGAIN' : 'RUN IT BACK'}</button>`,
      { again() { showTitle(); loadLevel(0); G.mode = 'title'; } }, 'final'
    );
  }

  // ---------------------------------------------------------------------- HUD
  function updateHud() {
    const L = G.level;
    if (!L) return;
    $('hudHole').textContent = `${G.levelIndex + 1}/${LEVELS.length}`;
    $('hudName').textContent = L.name;
    $('hudPar').textContent = L.par;
    $('hudStrokes').textContent = G.strokes;
    let d = 0;
    G.scores.forEach((s, i) => { if (s != null) d += s - LEVELS[i].par; });
    $('hudTotal').textContent = d === 0 ? 'E' : (d > 0 ? '+' : '') + d;
    $('hudRep').textContent = P.rep;
  }

  // -------------------------------------------------------------------- input
  function toLocal(e) {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (G.mode !== 'play' || e.button > 0) return;
    Sfx.ensure();
    const p = toLocal(e);
    G.aim = { sx: p.x, sy: p.y, cx: p.x, cy: p.y, id: e.pointerId, valid: false, power: 0, angle: 0, wob: 0 };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!G.aim || e.pointerId !== G.aim.id) return;
    const p = toLocal(e);
    G.aim.cx = p.x; G.aim.cy = p.y;
  });
  const release = (e) => {
    const a = G.aim;
    if (!a || e.pointerId !== a.id) return;
    updateAim();
    G.aim = null;
    if (e.type === 'pointerup' && a.valid) shoot(a.angle, a.power);
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); G.aim = null; });

  function restartHole() {
    if (G.mode !== 'play') return;
    loadLevel(G.levelIndex);
    G.mode = 'play';
    holeBanner();
  }
  function toggleMute() {
    Sfx.ensure();
    $('btnMute').classList.toggle('off', Sfx.toggle());
  }
  $('btnRestart').addEventListener('click', () => { Sfx.ensure(); restartHole(); });
  $('btnMute').addEventListener('click', toggleMute);
  $('btnMute').classList.toggle('off', Sfx.muted);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') G.aim = null;
    else if (e.key === 'r' || e.key === 'R') restartHole();
    else if (e.key === 'm' || e.key === 'M') toggleMute();
    else if (e.key === 'Enter' || e.key === ' ') {
      if (overlay.classList.contains('hidden')) return;
      e.preventDefault();
      const btn = overlay.querySelector('button.primary');
      if (btn) btn.click(); else if (overlay.onclick) overlay.onclick();
    }
  });

  // --------------------------------------------------------------------- loop
  window.addEventListener('resize', () => R.resize());

  let last = performance.now();
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    update(dt);
    R.frame(dt);
    requestAnimationFrame(frame);
  }

  // Handy for testing from the console: BAG.goto(4), BAG.P.rep = 30, BAG.shoot(0, 0.8)
  window.BAG = {
    G, P, LEVELS,
    goto(n) { hideOverlay(); loadLevel(n - 1); G.mode = 'play'; holeBanner(); },
    shoot(deg, power) { return shoot(deg * DEG, power, { clean: true }); },
    step(seconds) { for (let i = 0; i < seconds * 120; i++) update(1 / 120); },
  };

  const has3d = R.init($('gl'), canvas, { G, P, STORY, spinnerSegs, sliderRect, laserState, predict, skill, chapterOf });
  R.resize();
  loadLevel(0);
  if (has3d) showTitle();
  else showOverlay('<h2 class="chapter">3D NOT AVAILABLE</h2><div class="sub">This game needs WebGL. Try a current version of Chrome, Safari, Firefox or Edge.</div>', {});
  requestAnimationFrame(frame);
})();
