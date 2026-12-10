// Mafia Night — game server.
// No packages needed: just Node.js 18 or newer. Start with `npm start` (or `node server.js`).
// Every game lives in memory under a 4-letter room code. Roles and night picks never leave
// the server except to the one phone they belong to.

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, "public");
const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/manifest.webmanifest": ["manifest.webmanifest", "application/manifest+json"],
  "/icon.svg": ["icon.svg", "image/svg+xml"],
  "/icon-192.png": ["icon-192.png", "image/png"],
  "/icon-512.png": ["icon-512.png", "image/png"],
};

const rooms = new Map();
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const newCode = () => { let c; do c = Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join(""); while (rooms.has(c)); return c; };
const secret = () => crypto.randomBytes(16).toString("hex");
const shortId = () => crypto.randomBytes(4).toString("hex");
const suggested = n => (n >= 8 ? 2 : 1);
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function cleanName(s) { return String(s || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 16); }

function makeRoom() {
  return {
    code: newCode(), players: [], host: null, phase: "lobby", night: 0, order: [],
    set: { mafia: 1, spy: 1, min: 3, reveal: true, auto: true },
    picks: {}, checks: [], votes: {}, lastVotes: null, kill: null, lastKill: null, out: null,
    revealed: [], winner: null, deadline: 0, timer: null, touched: Date.now(),
  };
}
function makePlayer(name) { return { id: shortId(), token: secret(), name, role: null, alive: true, streams: new Set(), lastSeen: Date.now() }; }
const byId = (r, id) => r.players.find(p => p.id === id);
const online = p => p.streams.size > 0;
const living = r => r.order.map(id => byId(r, id)).filter(p => p && p.alive);
const livingRole = (r, role) => living(r).filter(p => p.role === role);
function winner(r) { const m = livingRole(r, "mafia").length, o = living(r).length - m; return m === 0 ? "village" : m >= o ? "mafia" : null; }

function rolesError(n, m, s) {
  if (n < 4) return "You need at least 4 players.";
  if (m * 2 >= n || m + s >= n - 1) return "Too many special roles for this many players. Lower the mafia or spy count.";
  return "";
}

// ---------- what each phone gets to see ----------
function viewFor(r, me) {
  const inGame = r.phase !== "lobby" && r.order.includes(me.id);
  const list = r.phase === "lobby" ? r.players : r.order.map(id => byId(r, id)).filter(Boolean);
  const pub = {
    code: r.code, ph: r.phase, n: r.night, host: r.host, me: me.id,
    players: list.map(p => ({ id: p.id, name: p.name, a: p.alive, on: online(p),
      r: r.phase === "end" || r.revealed.includes(p.id) ? p.role : undefined })),
    waiting: r.phase === "lobby" ? [] : r.players.filter(p => !r.order.includes(p.id)).map(p => p.name),
    lk: r.lastKill, out: r.out,
    votes: r.phase === "result" || r.phase === "end" ? r.lastVotes : null,
    vc: r.phase === "vote" ? Object.keys(r.votes).length : 0,
    left: r.phase === "day" ? Math.max(0, r.deadline - Date.now()) : 0,
    win: r.winner, set: r.set,
  };
  let priv = null;
  if (inGame) {
    const mates = me.role === "villager" ? [] : r.order.filter(id => id !== me.id && byId(r, id).role === me.role);
    const myTurn = (r.phase === "mafia" && me.role === "mafia") || (r.phase === "spy" && me.role === "spy");
    priv = {
      role: me.role, mates,
      checks: me.role === "spy" ? r.checks : [],
      pp: myTurn ? Object.fromEntries(mates.map(m => [m, r.picks[m] || null])) : {},
      my: r.phase === "vote" ? r.votes[me.id] || null : myTurn ? r.picks[me.id] || null : null,
    };
  }
  return { pub, priv };
}
function push(r) {
  r.touched = Date.now();
  for (const p of r.players) {
    if (!p.streams.size) continue;
    const msg = `data: ${JSON.stringify(viewFor(r, p))}\n\n`;
    for (const res of p.streams) res.write(msg);
  }
}

// ---------- game flow ----------
function start(r) {
  const n = r.players.length;
  const err = rolesError(n, r.set.mafia, r.set.spy);
  if (err) return err;
  const roles = [...Array(r.set.mafia).fill("mafia"), ...Array(r.set.spy).fill("spy")];
  while (roles.length < n) roles.push("villager");
  const dealt = shuffle(roles);
  r.order = r.players.map(p => p.id);
  r.players.forEach((p, i) => { p.role = dealt[i]; p.alive = true; });
  Object.assign(r, { phase: "mafia", night: 1, picks: {}, checks: [], votes: {}, lastVotes: null, kill: null, lastKill: null, out: null, revealed: [], winner: null });
  return "";
}
function afterMafia(r) { if (livingRole(r, "spy").length) { r.phase = "spy"; r.picks = {}; } else dawn(r); }
function dawn(r) {
  const victim = r.kill && byId(r, r.kill);
  if (victim) victim.alive = false;
  r.lastKill = victim ? victim.id : null; r.kill = null; r.picks = {};
  const w = winner(r); if (w) return end(r, w);
  r.phase = "day"; r.deadline = Date.now() + r.set.min * 60000;
  clearTimeout(r.timer);
  r.timer = setTimeout(() => { if (r.phase === "day") { startVote(r); push(r); } }, r.set.min * 60000 + 200);
}
function startVote(r) { clearTimeout(r.timer); r.phase = "vote"; r.votes = {}; }
function tally(r) {
  const counts = {};
  for (const p of living(r)) { const t = r.votes[p.id]; if (t) counts[t] = (counts[t] || 0) + 1; }
  const max = Math.max(0, ...Object.values(counts)), top = Object.keys(counts).filter(k => counts[k] === max);
  r.lastVotes = { ...r.votes };
  r.out = top.length === 1 && top[0] !== "none" ? top[0] : null;
  if (r.out) { byId(r, r.out).alive = false; if (r.set.reveal) r.revealed.push(r.out); }
  const w = winner(r); if (w) return end(r, w);
  r.phase = "result";
}
function end(r, w) { clearTimeout(r.timer); r.winner = w; r.phase = "end"; }
function backToLobby(r) {
  clearTimeout(r.timer);
  // drop players who left long ago
  r.players = r.players.filter(p => online(p) || Date.now() - p.lastSeen < 120000);
  if (!byId(r, r.host) && r.players[0]) r.host = r.players[0].id;
  for (const p of r.players) { p.role = null; p.alive = true; }
  Object.assign(r, { phase: "lobby", night: 0, order: [], picks: {}, checks: [], votes: {}, lastVotes: null, lastKill: null, out: null, revealed: [], winner: null });
  autoCounts(r);
}
function autoCounts(r) { if (r.set.auto) { const s = suggested(r.players.length); r.set.mafia = s; r.set.spy = s; } }

function act(r, p, a) {
  const isHost = r.host === p.id;
  const t = typeof a.t === "string" ? a.t : null;
  const target = t && byId(r, t);
  const inGame = r.order.includes(p.id) && p.alive;
  switch (a.type) {
    case "settings": {
      if (!isHost || r.phase !== "lobby") return "Only the host can change settings.";
      const clamp = (v, lo, hi, d) => (Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : d);
      if ("mafia" in a || "spy" in a) r.set.auto = false;
      r.set.mafia = clamp(a.mafia, 1, 3, r.set.mafia);
      r.set.spy = clamp(a.spy, 0, 2, r.set.spy);
      r.set.min = clamp(a.min, 1, 10, r.set.min);
      if (typeof a.reveal === "boolean") r.set.reveal = a.reveal;
      return "";
    }
    case "start": if (!isHost || r.phase !== "lobby") return "Only the host can start."; return start(r);
    case "kick": if (!isHost || r.phase !== "lobby" || !target || target === p) return "Can't remove that player.";
      for (const s of target.streams) s.end(); r.players = r.players.filter(x => x !== target); autoCounts(r); return "";
    case "pick": {
      if (!inGame) return "You're not in this game.";
      if (r.phase === "mafia" && p.role === "mafia" && target && target.alive && target.role !== "mafia") {
        r.picks[p.id] = t;
        const picks = livingRole(r, "mafia").map(m => r.picks[m.id]);
        if (picks.every(Boolean) && picks.every(x => x === picks[0])) { r.kill = picks[0]; afterMafia(r); }
        return "";
      }
      if (r.phase === "spy" && p.role === "spy" && target && target.alive && target.role !== "spy") {
        r.picks[p.id] = t;
        const picks = livingRole(r, "spy").map(m => r.picks[m.id]);
        if (picks.every(Boolean) && picks.every(x => x === picks[0])) { r.checks.push({ n: r.night, t: picks[0], m: target.role === "mafia" }); dawn(r); }
        return "";
      }
      return "That pick isn't allowed right now.";
    }
    case "vote": {
      if (!inGame || r.phase !== "vote") return "Voting isn't open.";
      if (!(t === "none" || (target && target.alive && target !== p))) return "You can't vote for that player.";
      r.votes[p.id] = t;
      if (living(r).every(x => r.votes[x.id])) tally(r);
      return "";
    }
    case "startVote": if (!isHost || r.phase !== "day") return "Only the host can start the vote."; startVote(r); return "";
    case "closeVote": if (!isHost || r.phase !== "vote") return "Only the host can close the vote."; tally(r); return "";
    case "nextNight": if (!isHost || r.phase !== "result") return "Only the host can start the night.";
      r.night++; r.phase = "mafia"; r.picks = {}; r.out = null; r.lastVotes = null; return "";
    case "skip":
      if (!isHost) return "Only the host can skip.";
      if (r.phase === "mafia") { r.kill = null; afterMafia(r); return ""; }
      if (r.phase === "spy") { dawn(r); return ""; }
      return "Nothing to skip.";
    case "newGame": if (!isHost) return "Only the host can start a new game."; backToLobby(r); return "";
    case "leave": {
      for (const s of p.streams) s.end();
      if (r.phase === "lobby" || !r.order.includes(p.id)) r.players = r.players.filter(x => x !== p);
      if (r.host === p.id) { const next = r.players.find(x => x !== p && online(x)) || r.players.find(x => x !== p); r.host = next ? next.id : null; }
      if (r.phase === "lobby") autoCounts(r);
      if (!r.players.length) { clearTimeout(r.timer); rooms.delete(r.code); }
      return "";
    }
  }
  return "Unknown action.";
}

// ---------- housekeeping ----------
setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) {
    if (now - r.touched > 6 * 3600e3 && !r.players.some(online)) { clearTimeout(r.timer); rooms.delete(r.code); continue; }
    const h = byId(r, r.host);
    if (h && !online(h) && now - h.lastSeen > 45000) { // host's phone went away: hand hosting to someone still here
      const next = r.players.find(online);
      if (next) { r.host = next.id; push(r); }
    }
  }
}, 10000);
setInterval(() => { for (const r of rooms.values()) for (const p of r.players) for (const s of p.streams) s.write(": ping\n\n"); }, 25000);

// ---------- http ----------
function json(res, code, obj) { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); }
function body(req) {
  return new Promise((ok, bad) => {
    let s = ""; req.on("data", c => { s += c; if (s.length > 10000) { bad(new Error("too big")); req.destroy(); } });
    req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } });
  });
}
function find(a) {
  const r = rooms.get(String(a.code || "").toUpperCase());
  const p = r && r.players.find(x => x.token === a.token);
  return { r, p };
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    if (req.method === "GET" && FILES[url.pathname]) {
      const [file, type] = FILES[url.pathname];
      // look in the public folder first, then next to server.js (in case the files were uploaded without the folder)
      return fs.readFile(path.join(PUBLIC, file), (err, data) => {
        if (err) return fs.readFile(path.join(__dirname, file), (err2, data2) => {
          if (err2) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end(`Missing file: ${file}. Upload it to GitHub inside a folder named "public".`); }
          res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" }); res.end(data2);
        });
        res.writeHead(200, { "Content-Type": type, "Cache-Control": file === "index.html" ? "no-cache" : "max-age=86400" }); res.end(data);
      });
    }
    if (req.method === "GET" && url.pathname === "/api/events") {
      const { r, p } = find({ code: url.searchParams.get("code"), token: url.searchParams.get("token") });
      if (!p) return json(res, 404, { error: "gone" });
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
      res.write("retry: 2000\n\n");
      p.streams.add(res); p.lastSeen = Date.now();
      if (!byId(r, r.host)) r.host = p.id;
      push(r);
      req.on("close", () => { p.streams.delete(res); p.lastSeen = Date.now(); if (rooms.has(r.code)) push(r); });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/create") {
      const a = await body(req), name = cleanName(a.name);
      if (!name) return json(res, 400, { error: "Type your name first." });
      const r = makeRoom(), p = makePlayer(name);
      r.players.push(p); r.host = p.id; rooms.set(r.code, r);
      return json(res, 200, { code: r.code, token: p.token });
    }
    if (req.method === "POST" && url.pathname === "/api/join") {
      const a = await body(req), name = cleanName(a.name);
      const r = rooms.get(String(a.code || "").toUpperCase().trim());
      if (!r) return json(res, 404, { error: "No game with that code. Check the letters with the host." });
      if (!name) return json(res, 400, { error: "Type your name first." });
      if (r.players.some(p => p.name.toLowerCase() === name.toLowerCase())) return json(res, 409, { error: "Someone in this game already has that name. Add an initial." });
      if (r.players.length >= 20) return json(res, 409, { error: "This game is full (20 players)." });
      const p = makePlayer(name); r.players.push(p);
      if (r.phase === "lobby") autoCounts(r);
      push(r);
      return json(res, 200, { code: r.code, token: p.token });
    }
    if (req.method === "POST" && url.pathname === "/api/action") {
      const a = await body(req), { r, p } = find(a);
      if (!p) return json(res, 404, { error: "gone" });
      const err = act(r, p, a);
      if (rooms.has(r.code)) push(r);
      return json(res, err ? 400 : 200, err ? { error: err } : { ok: true });
    }
    res.writeHead(404); res.end("Not found");
  } catch (e) {
    json(res, 400, { error: "Bad request." });
  }
}).listen(PORT, () => console.log(`Mafia Night running on http://localhost:${PORT}`));
