// Burger Golf room server.
//
// Serves the game's static files and relays multiplayer rooms over WebSocket.
// No dependencies: run it with `node server/server.js [port]`.
//
// Each player's browser simulates its own burger. The server only tracks who is
// in which room, what hole the room is on, and everyone's scores, and relays
// burger positions between players. Scores are reported by the clients, so this
// is built for playing with friends, not for strangers who might cheat.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || process.argv[2] || 3000);
const ROOT = path.join(__dirname, '..');

const MAX_PLAYERS = 8;
const MAX_STROKES = 12;
const FINISH_GRACE_MS = Number(process.env.FINISH_GRACE_MS || 75000);   // after the first player holes out, the rest get this long
const BETWEEN_MS = Number(process.env.BETWEEN_MS || 60000);             // training time between holes
const MAX_ROOMS = 500;
const COLORS = ['#3df5ff', '#ff3df0', '#ffe14d', '#3dffa8', '#ff9d2e', '#a970ff', '#ff4d6d', '#f4f1ff'];
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

// ------------------------------------------------------------ static files
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/config.js': ['config.js', 'text/javascript; charset=utf-8'],
  '/levels.js': ['levels.js', 'text/javascript; charset=utf-8'],
  '/render3d.js': ['render3d.js', 'text/javascript; charset=utf-8'],
  '/game.js': ['game.js', 'text/javascript; charset=utf-8'],
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end(`ok rooms=${rooms.size} players=${conns.size}`);
    return;
  }
  const entry = STATIC[url.pathname];
  if (!entry || (req.method !== 'GET' && req.method !== 'HEAD')) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
    return;
  }
  fs.readFile(path.join(ROOT, entry[0]), (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': entry[1], 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
});

// --------------------------------------------------------------- websocket
const conns = new Set();
let nextId = 1;

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://localhost');
  const key = req.headers['sec-websocket-key'];
  if (url.pathname !== '/ws' || String(req.headers.upgrade || '').toLowerCase() !== 'websocket' || !key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  socket.setNoDelay(true);
  const conn = { socket, buf: Buffer.alloc(0), frags: [], fragBytes: 0, lastSeen: Date.now(), room: null, player: null, posAt: 0 };
  conns.add(conn);
  socket.on('data', (chunk) => onData(conn, chunk));
  socket.on('close', () => drop(conn));
  socket.on('error', () => drop(conn));
});

function drop(conn) {
  if (!conns.has(conn)) return;
  conns.delete(conn);
  leave(conn);
  conn.socket.destroy();
}

function sendFrame(conn, opcode, payload) {
  if (conn.socket.destroyed) return;
  const len = payload.length;
  let head;
  if (len < 126) head = Buffer.from([0x80 | opcode, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  conn.socket.write(Buffer.concat([head, payload]));
}
const send = (conn, obj) => sendFrame(conn, 1, Buffer.from(JSON.stringify(obj)));

function onData(conn, chunk) {
  conn.buf = conn.buf.length ? Buffer.concat([conn.buf, chunk]) : chunk;
  if (conn.buf.length > 1 << 17) return drop(conn);
  for (;;) {
    const b = conn.buf;
    if (b.length < 2) return;
    const fin = b[0] & 0x80, opcode = b[0] & 0x0f, masked = b[1] & 0x80;
    let len = b[1] & 0x7f, off = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) return drop(conn);          // nothing we accept is that large
    if (!masked) return drop(conn);                   // browsers always mask
    if (b.length < off + 4 + len) return;
    const mask = b.subarray(off, off + 4), payload = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i++) payload[i] = b[off + 4 + i] ^ mask[i & 3];
    conn.buf = b.subarray(off + 4 + len);
    conn.lastSeen = Date.now();

    if (opcode === 8) return drop(conn);              // close
    if (opcode === 9) { sendFrame(conn, 10, payload); continue; }   // ping -> pong
    if (opcode === 10) continue;                      // pong
    if (opcode !== 1 && opcode !== 0) return drop(conn);            // text only
    conn.frags.push(payload); conn.fragBytes += len;
    if (conn.fragBytes > 8192) return drop(conn);
    if (fin) {
      const text = Buffer.concat(conn.frags).toString('utf8');
      conn.frags = []; conn.fragBytes = 0;
      try { handle(conn, JSON.parse(text)); } catch (err) { /* ignore malformed messages */ }
      if (!conns.has(conn)) return;
    }
  }
}

// Keep connections alive through proxies and clear out dead ones.
setInterval(() => {
  const now = Date.now();
  for (const conn of [...conns]) {
    if (now - conn.lastSeen > 60000) drop(conn);
    else sendFrame(conn, 9, Buffer.alloc(0));
  }
}, 20000).unref();

// -------------------------------------------------------------------- rooms
const rooms = new Map();

const clampInt = (v, lo, hi, dflt) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v))) : dflt);
const num = (v, lo, hi) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : 0);
function cleanName(raw) {
  const s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14).trim();
  return s || 'Player';
}

function newRoom() {
  let code;
  do { code = Array.from({ length: 4 }, () => CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)]).join(''); } while (rooms.has(code));
  const room = { code, players: new Map(), hostId: null, phase: 'lobby', hole: 0, holes: 9, seq: 0, deadline: 0, timer: null };
  rooms.set(code, room);
  return room;
}

function join(conn, room, name) {
  const used = new Set([...room.players.values()].map((p) => p.color));
  const player = {
    id: nextId++, conn, name: cleanName(name),
    color: COLORS.find((c) => !used.has(c)) || COLORS[0],
    scores: [], strokes: 0, done: false, ready: false,
  };
  room.players.set(player.id, player);
  if (room.hostId == null) room.hostId = player.id;
  conn.room = room; conn.player = player;
  snapshot(room);
}

function leave(conn) {
  const room = conn.room, player = conn.player;
  conn.room = null; conn.player = null;
  if (!room || !player) return;
  room.players.delete(player.id);
  if (!room.players.size) { clearTimeout(room.timer); rooms.delete(room.code); return; }
  if (room.hostId === player.id) room.hostId = room.players.keys().next().value;
  broadcast(room, { t: 'left', id: player.id });
  // Someone leaving can be what the room was waiting on.
  if (room.phase === 'play' && allOf(room, 'done')) endHole(room);
  else if (room.phase === 'between' && allOf(room, 'ready')) nextHole(room);
  else snapshot(room);
}

const allOf = (room, flag) => [...room.players.values()].every((p) => p[flag]);

function broadcast(room, obj, exceptId) {
  for (const p of room.players.values()) if (p.id !== exceptId) send(p.conn, obj);
}

function snapshot(room) {
  const players = [...room.players.values()].map((p) => ({
    id: p.id, name: p.name, color: p.color, scores: p.scores, strokes: p.strokes, done: p.done, ready: p.ready,
  }));
  const left = room.deadline ? Math.max(0, room.deadline - Date.now()) : 0;
  for (const p of room.players.values()) {
    send(p.conn, { t: 'room', code: room.code, you: p.id, host: room.hostId, phase: room.phase, hole: room.hole, holes: room.holes, seq: room.seq, deadline: left, players });
  }
}

function setTimer(room, ms, fn) {
  clearTimeout(room.timer);
  room.deadline = ms ? Date.now() + ms : 0;
  room.timer = ms ? setTimeout(() => { room.timer = null; room.deadline = 0; fn(room); }, ms) : null;
}

function startHole(room, hole) {
  room.phase = 'play'; room.hole = hole; room.seq++;
  for (const p of room.players.values()) { p.done = false; p.ready = false; p.strokes = 0; }
  setTimer(room, 0);
  snapshot(room);
}

function startRound(room) {
  for (const p of room.players.values()) p.scores = [];
  startHole(room, 0);
}

// Everyone is in, or time ran out. Stragglers take the mercy score.
function endHole(room) {
  for (const p of room.players.values()) {
    if (!p.done) { p.scores[room.hole] = MAX_STROKES; p.done = true; }
  }
  if (room.hole >= room.holes - 1) {
    room.phase = 'final';
    setTimer(room, 0);
    snapshot(room);
    return;
  }
  room.phase = 'between';
  if (allOf(room, 'ready')) return nextHole(room);
  setTimer(room, BETWEEN_MS, nextHole);
  snapshot(room);
}

function nextHole(room) {
  startHole(room, room.hole + 1);
}

function fail(conn, msg) {
  send(conn, { t: 'error', msg });
}

function handle(conn, m) {
  if (!m || typeof m.t !== 'string') return;
  const room = conn.room, p = conn.player;

  if (m.t === 'create') {
    if (room) return;
    if (rooms.size >= MAX_ROOMS) return fail(conn, 'The server is full. Try again in a bit.');
    return join(conn, newRoom(), m.name);
  }
  if (m.t === 'join') {
    if (room) return;
    const target = rooms.get(String(m.code || '').toUpperCase().replace(/[^A-Z]/g, ''));
    if (!target) return fail(conn, 'No room with that code.');
    if (target.phase !== 'lobby') return fail(conn, 'That round has already started.');
    if (target.players.size >= MAX_PLAYERS) return fail(conn, 'That room is full.');
    return join(conn, target, m.name);
  }
  if (!room || !p) return;

  switch (m.t) {
    case 'start':
      if (room.hostId !== p.id || room.phase !== 'lobby') return;
      room.holes = clampInt(m.holes, 1, 36, 9);
      startRound(room);
      break;

    case 'pos': {
      if (room.phase !== 'play') return;
      const now = Date.now();
      if (now - conn.posAt < 30) return;            // cap at ~30 updates a second
      conn.posAt = now;
      broadcast(room, { t: 'pos', id: p.id, x: num(m.x, -2000, 3000), y: num(m.y, -2000, 3000), v: !!m.v, f: !!m.f }, p.id);
      break;
    }

    case 'stroke':
      if (room.phase !== 'play' || p.done) return;
      p.strokes = clampInt(m.n, 0, MAX_STROKES, 0);
      snapshot(room);
      break;

    case 'holed': {
      if (room.phase !== 'play' || p.done) return;
      p.scores[room.hole] = clampInt(m.strokes, 1, MAX_STROKES, MAX_STROKES);
      p.strokes = p.scores[room.hole];
      p.done = true;
      if (allOf(room, 'done')) return endHole(room);
      if (!room.timer) setTimer(room, FINISH_GRACE_MS, endHole);
      snapshot(room);
      break;
    }

    case 'ready':
      if (room.phase !== 'play' && room.phase !== 'between') return;
      if (room.phase === 'play' && !p.done) return;
      p.ready = true;
      if (room.phase === 'between' && allOf(room, 'ready')) return nextHole(room);
      snapshot(room);
      break;

    case 'lobby':
      if (room.hostId !== p.id || room.phase !== 'final') return;
      room.phase = 'lobby'; room.hole = 0;
      for (const q of room.players.values()) { q.scores = []; q.strokes = 0; q.done = false; q.ready = false; }
      snapshot(room);
      break;

    case 'leave':
      leave(conn);
      break;
  }
}

server.listen(PORT, () => {
  console.log(`Burger Golf is up at http://localhost:${PORT}`);
});
