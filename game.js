// BURGER GOLF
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

  // The golfer's look, and the one-liners that pop up over his head and on result screens.
  const GOLFER = { skin: '#7a4a2e', outfit: '#d8322f', pants: '#1c1c26' };
  const QUIPS = {
    shank: ['My bad.', 'Wind got it.', 'That was a practice one.', 'Club slipped.', 'Who moved the burger?'],
    lava: ['Well done. Too well done.', 'Flame-grilled.', 'That one stung.'],
    laser: ['Zapped.', 'Okay, the lasers are real.'],
    void: ['Where does it even go?', 'Gone. Just gone.'],
    ace: ['Order up!', 'Too easy.', 'Call the news.'],
    good: ['Nasty.', 'Extra cheese on that one.', 'Now we are cooking.'],
    par: ['Respectable.', 'Getting there.'],
    bad: ['We keep that between us.', 'Warm-up round.', 'Send it back to the kitchen.'],
    mercy: ["Let's never speak of this."],
  };

  // The golfer's skills. Index = level 0..5.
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
    mode: 'title',          // title | play | sinking | done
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
    floatText(g.x, g.y - 26, '"' + pick(QUIPS[kind]) + '"', '#ffd9a8', 14, 1.9);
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
    mpTick(dt);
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
    const L = G.level, hole = G.levelIndex, strokes = mercy ? MAX_STROKES : G.strokes;
    const res = scoreName(strokes, L.par, mercy);
    const last = hole === LEVELS.length - 1;
    const line = pick(QUIPS[res.kind]);
    const online = MP.on;
    if (online) {
      // Online there are no retries, so the score counts the moment the hole ends.
      G.scores[hole] = strokes; P.rep += res.rep; G.pending = null;
      MP.stage = 'result';
      mpSend({ t: 'holed', strokes });
      updateHud();
    } else {
      G.pending = { strokes, rep: res.rep };
    }
    setTimeout(() => {
      if (G.mode !== 'done' || G.levelIndex !== hole || (online && MP.stage !== 'result')) return;
      showOverlay(
        `<div class="kicker">HOLE ${hole + 1} &middot; ${L.name}</div>
         <h2 class="result ${res.kind}">${res.title}</h2>
         <div class="sub">${strokes} stroke${strokes === 1 ? '' : 's'} on a par ${L.par}</div>
         <div class="quote">"${line}"</div>
         <div class="rep-earned ${res.rep ? '' : 'none'}">${res.rep ? '+' + res.rep + ' REP' : 'NO REP'}</div>
         <div class="row">
           <button class="primary" data-act="next">${last ? (online ? 'SEE STANDINGS' : 'FINISH THE ROUND') : 'HIT THE RANGE'}</button>
           ${online ? '' : '<button data-act="retry">RETRY HOLE</button>'}
         </div>
         <div class="hint">REP: bogey 1 &middot; par 2 &middot; birdie 4 &middot; eagle 6 &middot; ace 8.${online ? '' : ' Retrying gives up this score.'}</div>`,
        {
          next() {
            if (online) {
              if (!MP.on) return;
              if (last) mpReady(); else { MP.stage = 'training'; showTraining(); }
              return;
            }
            G.scores[hole] = G.pending.strokes;
            P.rep += G.pending.rep;
            updateHud();
            if (last) showScorecard(); else showTraining();
          },
          retry() { beginHole(hole); },
        }
      );
    }, mercy ? 500 : 250);
  }

  function holeBanner() {
    const L = G.level;
    floatText(W / 2, 46, `HOLE ${G.levelIndex + 1}  ${L.name}  PAR ${L.par}`, '#ffffff', 24, 2.6, true);
  }

  function beginHole(i) {
    hideOverlay();
    loadLevel(i);
    G.mode = 'play';
    holeBanner();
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
  }

  function showTitle() {
    G.mode = 'title';
    const best = store.get('bag_best');
    showOverlay(
      `<h1 class="logo">BURGER<br>GOLF</h1>
       <div class="tagline">9 HOLES &middot; LAVA &middot; LASERS &middot; BLACK HOLES</div>
       <p class="pitch">Putt a burger through nine holes of mini-golf mayhem. Your swing starts out shaky. Earn REP on every hole and train it up.</p>
       <div class="row">
         <button class="primary big" data-act="start">PLAY SOLO</button>
         <button class="big" data-act="online">PLAY ONLINE</button>
       </div>
       <div class="howto">Drag back anywhere and release to swing &middot; R restarts a hole &middot; M mutes</div>
       ${best ? `<div class="hint">Best round: ${best} strokes</div>` : ''}`,
      { start() { newGame(); }, online() { showOnline(); } }, 'title'
    );
  }

  function showTraining(note) {
    const totalLevels = STAT_KEYS.reduce((s, k) => s + P[k], 0);
    const cheapest = Math.min(...STAT_KEYS.filter((k) => P[k] < MAX_LEVEL).map((k) => COST[P[k]]), 99);
    let tip = 'Spend REP to sharpen your swing. Fix what hurts most.';
    if (totalLevels === MAX_LEVEL * 4) tip = 'Everything is maxed. Nothing left to train.';
    else if (P.rep < cheapest) tip = 'Not enough REP to train. Score a bogey or better to earn some.';
    if (note) tip = note + ' ' + tip;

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
      `<div class="kicker">THE RANGE</div>
       <h2 class="chapter">TRAINING</h2>
       <div class="sub">${tip}</div>
       <div class="rep-bank">REP <b>${P.rep}</b></div>
       <div class="stats">${rows}</div>
       <button class="primary" data-act="go">${MP.on ? 'READY' : 'NEXT HOLE'}</button>`,
      {
        train(el) {
          const k = el.dataset.stat, cost = COST[P[k]];
          if (P[k] >= MAX_LEVEL || P.rep < cost) return;
          P.rep -= cost; P[k]++;
          Sfx.train();
          updateHud();
          showTraining(note);
        },
        go() { if (MP.on) mpReady(); else beginHole(G.levelIndex + 1); },
      }, 'training'
    );
  }

  function showScorecard() {
    const total = G.scores.reduce((s, v) => s + v, 0);
    const par = LEVELS.reduce((s, l) => s + l.par, 0);
    const diff = total - par;
    const best = parseInt(store.get('bag_best') || '0', 10);
    const newBest = !best || total < best;
    if (newBest) store.set('bag_best', String(total));
    let rating = ['STILL RAW', 'bad'];
    if (diff <= -5) rating = ['GRILL MASTER', 'ace'];
    else if (diff < 0) rating = ['WELL DONE', 'good'];
    else if (diff === 0) rating = ['PAR FOR THE COURSE', 'par'];
    else if (diff <= 6) rating = ['MEDIUM RARE', 'par'];
    if (diff <= 0) Sfx.win();
    const cells = (fn) => LEVELS.map((l, i) => `<td>${fn(l, i)}</td>`).join('');
    showOverlay(
      `<div class="kicker">ROUND COMPLETE</div>
       <h2 class="result ${rating[1]}">${rating[0]}</h2>
       <table class="card">
         <tr><th>HOLE</th>${cells((l, i) => i + 1)}<th>TOT</th></tr>
         <tr><th>PAR</th>${cells((l) => l.par)}<td>${par}</td></tr>
         <tr><th>YOU</th>${cells((l, i) => {
           const s = G.scores[i], c = s < l.par ? 'under' : s > l.par ? 'over' : '';
           return `<span class="${c}">${s}</span>`;
         })}<td><b>${total}</b></td></tr>
       </table>
       <div class="sub">${total} strokes (${diff === 0 ? 'even par' : (diff > 0 ? '+' : '') + diff})${newBest ? ' &middot; new best round' : ''}</div>
       <button class="primary" data-act="again">PLAY AGAIN</button>`,
      { again() { loadLevel(0); showTitle(); } }, 'final'
    );
  }

  // -------------------------------------------------------------- multiplayer
  // Everyone plays the same hole at once. Each browser runs its own burger and
  // shares its position and score through the room server (server/server.js).
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const board = $('mpBoard');
  const MP = {
    ws: null, on: false, room: null, seq: -1, stage: 'play',   // play | result | training | waiting | final
    ghosts: new Map(), sentAt: 0, sent: '', strokes: 0, deadlineAt: 0,
    name: store.get('bag_name') || '',
  };

  function serverUrl() {
    const q = new URLSearchParams(location.search).get('server');
    const base = (q || window.BURGER_GOLF_SERVER || '').trim();
    if (base) return base.replace(/^http/i, 'ws').replace(/\/+$/, '') + '/ws';
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  }
  function mpSend(o) { if (MP.ws && MP.ws.readyState === 1) MP.ws.send(JSON.stringify(o)); }
  const mpMe = () => MP.room.players.find((p) => p.id === MP.room.you);
  const mpTotal = (p) => p.scores.reduce((a, v) => a + (v || 0), 0);
  const mpDiff = (p) => {
    let d = 0;
    p.scores.forEach((v, i) => { if (v != null && LEVELS[i]) d += v - LEVELS[i].par; });
    return d;
  };
  const mpRel = (p) => { const d = mpDiff(p); return d === 0 ? 'E' : (d > 0 ? '+' : '') + d; };
  const mpRank = (a, b) => mpDiff(a) - mpDiff(b) || mpTotal(a) - mpTotal(b);
  const mpSecondsLeft = () => (MP.deadlineAt ? Math.max(0, Math.ceil((MP.deadlineAt - performance.now()) / 1000)) : 0);

  function mpReset() {
    MP.on = false; MP.room = null; MP.seq = -1; MP.stage = 'play'; MP.deadlineAt = 0;
    MP.ghosts.clear();
    board.className = 'hidden'; board.innerHTML = '';
    $('btnRestart').disabled = false;
  }
  function mpClose() {
    const ws = MP.ws;
    MP.ws = null;
    if (ws) { try { ws.close(); } catch (err) { /* already closed */ } }
    mpReset();
  }
  function mpLeave() {
    mpSend({ t: 'leave' });
    mpClose();
    loadLevel(0);
    showTitle();
  }

  function mpConnect(first) {
    mpClose();
    showOverlay(
      '<div class="kicker">PLAY ONLINE</div><h2 class="chapter">CONNECTING</h2><button class="quiet" data-act="cancel">CANCEL</button>',
      { cancel() { mpClose(); showOnline(); } }
    );
    let ws;
    try { ws = new WebSocket(serverUrl()); } catch (err) { showOnline("Can't reach the multiplayer server."); return; }
    MP.ws = ws;
    ws.onopen = () => { if (MP.ws === ws) mpSend(first); };
    ws.onmessage = (e) => {
      if (MP.ws !== ws) return;
      let m;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      if (m.t === 'room') mpRoom(m);
      else if (m.t === 'pos') mpGhostPos(m);
      else if (m.t === 'left') MP.ghosts.delete(m.id);
      else if (m.t === 'error') { mpClose(); showOnline(String(m.msg || 'Something went wrong.')); }
    };
    ws.onclose = () => {
      if (MP.ws !== ws) return;          // we closed it ourselves
      const was = MP.on;
      MP.ws = null;
      mpReset();
      G.aim = null;
      loadLevel(0);
      G.mode = 'title';
      showOnline(was ? 'Connection lost.' : "Can't reach the multiplayer server.");
    };
  }

  function mpGhost(p) {
    let g = MP.ghosts.get(p.id);
    if (!g) {
      const t = G.level.tee;
      g = { x: t.x, y: t.y, tx: t.x, ty: t.y, vx: 0, vy: 0, visible: true, fire: false, scale: 1, spin: 0, fresh: true };
      MP.ghosts.set(p.id, g);
    }
    g.name = p.name; g.color = p.color;
    return g;
  }
  function mpGhostPos(m) {
    const r = MP.room;
    if (!r || r.phase !== 'play') return;
    const p = r.players.find((q) => q.id === m.id);
    if (!p || p.id === r.you) return;
    const g = mpGhost(p);
    g.tx = +m.x || 0; g.ty = +m.y || 0; g.visible = !!m.v; g.fire = !!m.f;
    if (g.fresh) { g.x = g.tx; g.y = g.ty; g.fresh = false; }
  }

  function mpRoom(r) {
    MP.room = r; MP.on = true;
    MP.deadlineAt = r.deadline ? performance.now() + r.deadline : 0;
    $('btnRestart').disabled = true;
    for (const id of [...MP.ghosts.keys()]) if (!r.players.some((p) => p.id === id)) MP.ghosts.delete(id);

    if (r.phase === 'lobby') {
      MP.seq = -1; MP.stage = 'play'; MP.ghosts.clear();
      G.mode = 'title'; G.aim = null;
      renderBoard();
      showLobby();
      return;
    }

    if (r.phase === 'play' && r.seq !== MP.seq) {
      // a new hole for everyone
      MP.seq = r.seq; MP.stage = 'play'; MP.strokes = 0; MP.sent = '';
      if (r.hole === 0) { P.power = P.aim = P.touch = P.grit = 0; P.rep = 0; G.scores = []; }
      MP.ghosts.clear();
      beginHole(r.hole);
      for (const p of r.players) if (p.id !== r.you) mpGhost(p);
    } else if ((r.phase === 'between' || r.phase === 'final') && (G.mode === 'play' || G.mode === 'sinking')) {
      // time ran out before we holed out; the server gave us the mercy score
      G.mode = 'done'; G.aim = null;
      G.scores[r.hole] = mpMe().scores[r.hole];
      updateHud();
      if (r.phase === 'between') { MP.stage = 'training'; showTraining('Time ran out on that hole.'); }
      else MP.stage = 'waiting';
    }

    if (r.phase !== 'play') {
      const mine = mpMe().scores[r.hole];
      if (mine != null && G.scores[r.hole] !== mine) { G.scores[r.hole] = mine; updateHud(); }
    }
    for (const p of r.players) {
      if (p.id === r.you) continue;
      const g = mpGhost(p);
      if (p.done) g.visible = false;
    }
    renderBoard();
    if (MP.stage === 'waiting' || MP.stage === 'final') { if (r.phase === 'final') showFinalBoard(); else showWaiting(); }
  }

  // Sent from update(): our burger's position, a dozen times a second while it changes.
  function mpTick(dt) {
    if (!MP.on || !(dt > 0)) return;
    for (const g of MP.ghosts.values()) {
      const px = g.x, py = g.y, k = Math.min(1, dt * 14);
      g.x += (g.tx - g.x) * k; g.y += (g.ty - g.y) * k;
      g.vx = (g.x - px) / dt; g.vy = (g.y - py) / dt;
    }
    if (!MP.room || MP.room.phase !== 'play') return;
    const now = performance.now();
    if (now - MP.sentAt < 80) return;
    const b = G.ball, vis = b.visible && G.mode !== 'done';
    const key = `${b.x.toFixed(1)},${b.y.toFixed(1)},${vis ? 1 : 0},${b.fire ? 1 : 0}`;
    if (key === MP.sent) return;
    MP.sent = key; MP.sentAt = now;
    mpSend({ t: 'pos', x: +b.x.toFixed(1), y: +b.y.toFixed(1), v: vis, f: b.fire });
  }

  function mpReady() {
    mpSend({ t: 'ready' });
    MP.stage = 'waiting';
    if (MP.room.phase === 'final') showFinalBoard(); else showWaiting();
  }

  function renderBoard() {
    const r = MP.room;
    if (!MP.on || !r || r.phase === 'lobby') { board.className = 'hidden'; return; }
    const rows = r.players.map((p) => {
      const now = p.done ? `&#10003; ${p.scores[r.hole]}` : p.strokes;
      return `<div class="mp-row ${p.id === r.you ? 'me' : ''}"><i style="background:${esc(p.color)}"></i>
              <span class="n">${esc(p.name)}</span><span class="h">${r.phase === 'play' ? now : ''}</span><span class="t">${mpRel(p)}</span></div>`;
    }).join('');
    const secs = mpSecondsLeft();
    const timer = secs ? `<div class="mp-timer">${r.phase === 'play' ? 'Hole closes' : 'Next hole'} in ${secs}s</div>` : '';
    board.className = '';
    board.innerHTML = `<div class="mp-code">ROOM ${esc(r.code)}<button id="mpLeave" title="Leave the room">LEAVE</button></div>${rows}${timer}`;
    $('mpLeave').addEventListener('click', mpLeave);
  }
  setInterval(() => {
    if (!MP.on || !MP.deadlineAt) return;
    renderBoard();
    const el = overlay.querySelector('.mp-count');
    if (el) el.textContent = mpSecondsLeft() + 's';
  }, 500);

  function showOnline(error) {
    G.mode = 'title';
    const code = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    showOverlay(
      `<div class="kicker">PLAY ONLINE</div>
       <h2 class="chapter">GRAB A TABLE</h2>
       <div class="sub">Up to 8 players. Everyone plays each hole at the same time.</div>
       ${error ? `<div class="mp-error">${esc(error)}</div>` : ''}
       <div class="mp-form">
         <label>YOUR NAME<input id="mpName" maxlength="14" autocomplete="off" spellcheck="false" value="${esc(MP.name)}" placeholder="Player"></label>
         <button class="primary" data-act="create">CREATE A ROOM</button>
         <div class="mp-or">or join one</div>
         <label>ROOM CODE<input id="mpCode" maxlength="4" autocomplete="off" spellcheck="false" value="${esc(code)}" placeholder="ABCD"></label>
         <button data-act="join">JOIN ROOM</button>
       </div>
       <button class="quiet" data-act="back">BACK</button>`,
      {
        create() { mpConnect({ t: 'create', name: readName() }); },
        join() {
          const c = $('mpCode').value.toUpperCase().replace(/[^A-Z]/g, '');
          if (c.length !== 4) { showOnline('Room codes are four letters.'); return; }
          mpConnect({ t: 'join', code: c, name: readName() });
        },
        back() { showTitle(); },
      }, 'online'
    );
    $('mpCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') overlay.querySelector('[data-act=join]').click(); });
    $('mpName').focus();
  }
  function readName() {
    MP.name = ($('mpName').value || '').trim().slice(0, 14);
    store.set('bag_name', MP.name);
    return MP.name || 'Player';
  }

  function showLobby() {
    const r = MP.room, host = r.host === r.you;
    const link = location.origin + location.pathname + '?room=' + r.code;
    const hostName = (r.players.find((p) => p.id === r.host) || {}).name || 'the host';
    const list = r.players.map((p) => `<div class="mp-row ${p.id === r.you ? 'me' : ''}"><i style="background:${esc(p.color)}"></i>
      <span class="n">${esc(p.name)}${p.id === r.you ? ' (you)' : ''}</span><span class="t">${p.id === r.host ? 'HOST' : ''}</span></div>`).join('');
    showOverlay(
      `<div class="kicker">ROOM CODE</div>
       <h2 class="result par mp-bigcode">${esc(r.code)}</h2>
       <div class="mp-share"><input id="mpLink" readonly value="${esc(link)}"><button data-act="copy">COPY LINK</button></div>
       <div class="mp-list">${list}</div>
       <div class="row">
         ${host ? `<button class="primary" data-act="start">START ROUND</button>` : ''}
         <button class="quiet" data-act="leave">LEAVE</button>
       </div>
       <div class="hint">${host ? 'Start when everyone is in. Nobody can join once the round begins.' : `Waiting for ${esc(hostName)} to start the round.`}</div>`,
      {
        start() { mpSend({ t: 'start', holes: LEVELS.length }); },
        leave() { mpLeave(); },
        copy(el) {
          const done = () => { el.textContent = 'COPIED'; };
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(done, () => $('mpLink').select());
          else $('mpLink').select();
        },
      }, 'lobby'
    );
  }

  function standings(r, hole) {
    const rows = [...r.players].sort(mpRank).map((p) => {
      const h = p.scores[hole] != null && p.done ? p.scores[hole] : `on ${p.strokes}`;
      return `<tr class="${p.id === r.you ? 'me' : ''}"><td class="who"><i style="background:${esc(p.color)}"></i>${esc(p.name)}</td><td>${h}</td><td>${mpTotal(p)}</td><td>${mpRel(p)}</td></tr>`;
    }).join('');
    return `<table class="card mp-table"><tr><th>PLAYER</th><th>HOLE ${hole + 1}</th><th>TOTAL</th><th>+/-</th></tr>${rows}</table>`;
  }

  function showWaiting() {
    const r = MP.room;
    const still = r.players.filter((p) => (r.phase === 'play' ? !p.done : !p.ready) && p.id !== r.you).map((p) => p.name);
    const what = r.phase === 'play' ? 'still playing' : 'still training';
    const secs = mpSecondsLeft();
    showOverlay(
      `<div class="kicker">HOLE ${r.hole + 1} OF ${r.holes}</div>
       <h2 class="chapter">STANDINGS</h2>
       ${standings(r, r.hole)}
       <div class="sub">${still.length ? `${esc(still.join(', '))} ${what}.` : 'Everyone is ready.'}
         ${secs ? `${r.phase === 'play' ? 'Hole closes' : 'Next hole'} in <span class="mp-count">${secs}s</span>.` : ''}</div>`,
      {}, 'waiting'
    );
  }

  function showFinalBoard() {
    const r = MP.room, host = r.host === r.you;
    MP.stage = 'final';
    const ranked = [...r.players].sort((a, b) => mpTotal(a) - mpTotal(b));
    const top = mpTotal(ranked[0]), winners = ranked.filter((p) => mpTotal(p) === top);
    const iWon = winners.some((p) => p.id === r.you);
    const title = winners.length > 1 ? (iWon ? 'YOU TIED FOR THE WIN' : 'TIE GAME') : (iWon ? 'YOU WIN' : esc(ranked[0].name) + ' WINS');
    if (iWon) Sfx.win();
    const holes = LEVELS.slice(0, r.holes);
    const head = holes.map((_, i) => `<th>${i + 1}</th>`).join('');
    const rows = ranked.map((p, n) => `<tr class="${p.id === r.you ? 'me' : ''}"><td>${n + 1}</td><td class="who"><i style="background:${esc(p.color)}"></i>${esc(p.name)}</td>
      ${holes.map((l, i) => { const v = p.scores[i]; const c = v < l.par ? 'under' : v > l.par ? 'over' : ''; return `<td><span class="${c}">${v == null ? '-' : v}</span></td>`; }).join('')}
      <td><b>${mpTotal(p)}</b></td><td>${mpRel(p)}</td></tr>`).join('');
    showOverlay(
      `<div class="kicker">ROUND COMPLETE</div>
       <h2 class="result ${iWon ? 'ace' : 'par'} mp-winner">${title}</h2>
       <table class="card mp-table"><tr><th>#</th><th>PLAYER</th>${head}<th>TOT</th><th>+/-</th></tr>${rows}</table>
       <div class="row">
         ${host ? '<button class="primary" data-act="again">BACK TO THE LOBBY</button>' : ''}
         <button class="quiet" data-act="leave">LEAVE</button>
       </div>
       ${host ? '' : '<div class="hint">The host can start another round.</div>'}`,
      { again() { mpSend({ t: 'lobby' }); }, leave() { mpLeave(); } }, 'final'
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
    if (MP.on && MP.room && MP.room.phase === 'play' && G.mode !== 'done' && G.strokes !== MP.strokes) {
      MP.strokes = G.strokes;
      mpSend({ t: 'stroke', n: G.strokes });
    }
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
    if (G.mode !== 'play' || MP.on) return;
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
    if (e.target && e.target.tagName === 'INPUT') return;      // typing a name or room code
    if (e.key === 'Escape') G.aim = null;
    else if (e.key === 'r' || e.key === 'R') restartHole();
    else if (e.key === 'm' || e.key === 'M') toggleMute();
    else if (e.key === 'Enter' || e.key === ' ') {
      if (overlay.classList.contains('hidden')) return;
      e.preventDefault();
      const btn = overlay.querySelector('button.primary');
      if (btn) btn.click();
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

  const has3d = R.init($('gl'), canvas, { G, P, GOLFER, spinnerSegs, sliderRect, laserState, predict, skill, ghosts: () => (MP.on ? [...MP.ghosts.values()] : []) });
  R.resize();
  loadLevel(0);
  if (has3d) { if (new URLSearchParams(location.search).get('room')) showOnline(); else showTitle(); }
  else showOverlay('<h2 class="chapter">3D NOT AVAILABLE</h2><div class="sub">This game needs WebGL. Try a current version of Chrome, Safari, Firefox or Edge.</div>', {});
  requestAnimationFrame(frame);
})();
