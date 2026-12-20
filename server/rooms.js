// Room, pairing and round logic. One Hub per server process; all state is in memory.

import crypto from 'node:crypto';
import { PACKS, MIX_PACKS, PACK_IDS, MODIFIERS, MOD_IDS, NOUN_PACKS, NOUN_IDS } from '../public/js/prompts.js';
import {
  CODE_LENGTH, HALF_W, HALF_H, DURATIONS, MODES, COUNTDOWN_MS, REACTIONS,
} from '../public/js/config.js';

export const DEFAULTS = {
  durations: DURATIONS,
  countdownMs: COUNTDOWN_MS,
  endGraceMs: 600, // accept late strokes/give stragglers a moment before reveal
  staleMs: 60_000, // an offline player can be replaced by a new joiner after this
  offlineMaxMs: 10 * 60_000, // an offline player's seat is released after this
  roomMaxAgeMs: 6 * 3600_000,
  maxRooms: 5000,
  maxConnsPerIp: 30,
  createMax: 30, // room creations per IP per window
  createWindowMs: 10 * 60_000,
  joinFailMax: 15, // wrong codes per IP per window (stops code guessing)
  joinFailWindowMs: 10 * 60_000,
  bucketSize: 120, // per-connection message rate limit (token bucket)
  bucketRate: 60, // tokens per second
  maxOps: 1500, // per player per round
  maxPoints: 40_000, // per player per round
  maxPointsPerMsg: 400,
  maxCustomPrompts: 50,
  maxCustomLength: 40,
  sweepMs: 15_000,
  heartbeatMs: 30_000,
};

export class Hub {
  constructor(options = {}) {
    this.cfg = { ...DEFAULTS, ...options };
    this.rooms = new Map();
    this.clients = new Set();
    this.ips = new Map();
    this._sweep = setInterval(() => this.sweep(), this.cfg.sweepMs);
    this._heart = setInterval(() => this.heartbeat(), this.cfg.heartbeatMs);
    this._sweep.unref();
    this._heart.unref();
  }

  stats() {
    return { rooms: this.rooms.size, clients: this.clients.size };
  }

  stop() {
    clearInterval(this._sweep);
    clearInterval(this._heart);
    for (const room of this.rooms.values()) clearTimeout(room.timer);
    for (const c of this.clients) c.ws.close(1001, 'server shutting down');
  }

  // ---------------------------------------------------------------- connections

  connect(ws, ip = 'unknown') {
    const entry = this.ip(ip);
    if (entry.conns >= this.cfg.maxConnsPerIp) {
      ws.close(1008, 'too many connections');
      return;
    }
    entry.conns++;
    const client = { ws, ip, room: null, player: null, tokens: this.cfg.bucketSize, last: Date.now() };
    this.clients.add(client);
    ws.on('message', (raw) => this.onMessage(client, raw));
    ws.on('close', () => {
      entry.conns--;
      this.clients.delete(client);
      this.onDisconnect(client);
    });
  }

  onMessage(client, raw) {
    if (!this.take(client)) return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg.t !== 'string') return;
    switch (msg.t) {
      case 'create': return this.create(client, msg);
      case 'join': return this.join(client, msg);
      case 'resume': return this.resume(client, msg);
      case 'leave': return this.leave(client);
      case 'op': return this.op(client, msg.op);
      case 'done': return this.done(client);
      case 'react': return this.react(client, msg.e);
      case 'rematch': return this.rematch(client);
      default: return; // 'ping' and unknown messages are ignored
    }
  }

  onDisconnect(client) {
    const { room, player } = client;
    if (!player || player.client !== client) return;
    player.client = null;
    player.online = false;
    player.offlineSince = Date.now();
    this.sendPeer(room, player);
  }

  // ---------------------------------------------------------------- room lifecycle

  create(client, msg) {
    if (client.player) this.leave(client);
    if (this.limited(client.ip, 'creates', this.cfg.createMax, this.cfg.createWindowMs)) {
      return this.error(client, 'rate_limited');
    }
    if (this.rooms.size >= this.cfg.maxRooms) return this.error(client, 'busy');
    this.hit(client.ip, 'creates');

    const duration = this.cfg.durations.includes(msg.duration) ? msg.duration : this.cfg.durations[0];
    const mode = MODES.includes(msg.mode) ? msg.mode : MODES[0];
    const custom = msg.pack === 'custom' ? cleanCustom(msg.custom, this.cfg) : [];
    const known = msg.pack === 'custom' || PACK_IDS.includes(msg.pack) || NOUN_IDS.includes(msg.pack);
    let pack = known ? msg.pack : 'mix';
    if (pack === 'custom' && !custom.length) pack = 'mix';
    // character packs combine with modifiers: 形容词 / 状词 / 动词 (all by default)
    let mods;
    if (NOUN_IDS.includes(pack)) {
      mods = Array.isArray(msg.mods) ? MOD_IDS.filter((id) => msg.mods.includes(id)) : [];
      if (!mods.length) mods = MOD_IDS.slice();
    }
    const room = {
      code: this.newCode(),
      // the custom list stays on the server so the guest can't read the prompts ahead of time
      opts: { duration, mode, pack, mods, count: custom.length || undefined },
      custom,
      queue: [],
      state: 'waiting', // waiting | playing | reveal
      players: [],
      round: null,
      roundNo: 0,
      rematch: new Set(),
      recent: [],
      createdAt: Date.now(),
      timer: null,
    };
    this.rooms.set(room.code, room);
    const player = this.addPlayer(room, client, 'L', true);
    this.sync(room, player);
  }

  join(client, msg) {
    const code = String(msg.code ?? '').replace(/\D/g, '');
    if (client.player) {
      if (client.room.code === code) return this.sync(client.room, client.player);
      this.leave(client);
    }
    if (this.limited(client.ip, 'joinFails', this.cfg.joinFailMax, this.cfg.joinFailWindowMs)) {
      return this.error(client, 'rate_limited');
    }
    const room = code.length === CODE_LENGTH ? this.rooms.get(code) : undefined;
    if (!room) {
      this.hit(client.ip, 'joinFails');
      return this.error(client, 'not_found');
    }
    if (room.players.length >= 2) this.evictStale(room);
    if (room.players.length >= 2) return this.error(client, 'full');

    const other = room.players[0];
    const side = other && other.side === 'L' ? 'R' : 'L';
    const player = this.addPlayer(room, client, side, !other);
    if (other) this.sendPeer(room, player);
    this.maybeStart(room) || this.sync(room, player);
  }

  resume(client, msg) {
    const room = this.rooms.get(String(msg.code ?? ''));
    const player =
      room && typeof msg.token === 'string' ? room.players.find((p) => p.token === msg.token) : undefined;
    if (!player) return this.error(client, 'expired');
    if (client.player && client.player !== player) this.leave(client);

    const old = player.client;
    if (old && old !== client) {
      old.room = null;
      old.player = null;
      old.ws.close(4000, 'replaced');
    }
    this.attach(client, room, player);
    this.sendPeer(room, player);
    this.maybeStart(room) || this.maybeRematch(room) || this.sync(room, player);
  }

  leave(client) {
    const { room, player } = client;
    if (!player) return;
    client.room = null;
    client.player = null;
    player.client = null;
    this.removePlayer(room, player);
  }

  addPlayer(room, client, side, host) {
    const player = {
      token: crypto.randomBytes(16).toString('hex'),
      side,
      host,
      client: null,
      online: false,
      offlineSince: null,
      lastActivity: 0,
    };
    room.players.push(player);
    this.attach(client, room, player);
    return player;
  }

  attach(client, room, player) {
    client.room = room;
    client.player = player;
    player.client = client;
    player.online = true;
    player.offlineSince = null;
  }

  removePlayer(room, player) {
    room.players = room.players.filter((p) => p !== player);
    if (player.client) {
      player.client.room = null;
      player.client.player = null;
      player.client = null;
    }
    if (room.players.length === 0) return this.deleteRoom(room);
    room.players[0].host = true;
    if (room.state !== 'waiting') this.resetToWaiting(room);
    else this.syncAll(room);
  }

  evictStale(room) {
    const now = Date.now();
    const stale = room.players
      .filter((p) => !p.online && now - p.offlineSince > this.cfg.staleMs)
      .sort((a, b) => Number(a.host) - Number(b.host)); // prefer evicting the guest
    if (stale.length) this.removePlayer(room, stale[0]);
  }

  deleteRoom(room) {
    clearTimeout(room.timer);
    this.rooms.delete(room.code);
  }

  resetToWaiting(room) {
    clearTimeout(room.timer);
    room.state = 'waiting';
    room.round = null;
    room.rematch.clear();
    this.syncAll(room);
  }

  // ---------------------------------------------------------------- rounds

  maybeStart(room) {
    if (room.state !== 'waiting' || room.players.length < 2) return false;
    if (!room.players.every((p) => p.online)) return false;
    this.startRound(room);
    return true;
  }

  startRound(room) {
    clearTimeout(room.timer);
    const now = Date.now();
    const startAt = now + this.cfg.countdownMs;
    const endAt = startAt + room.opts.duration * 1000;
    room.roundNo++;
    room.state = 'playing';
    room.rematch.clear();
    room.round = {
      n: room.roundNo,
      prompt: this.pickPrompt(room),
      startAt,
      endAt,
      ops: { L: [], R: [] },
      pts: { L: 0, R: 0 },
      done: { L: false, R: false },
    };
    room.timer = setTimeout(() => this.reveal(room), endAt - now + this.cfg.endGraceMs);
    this.syncAll(room);
  }

  /** Returns { p: packId, i } for a theme pack, or { t: text } for the host's own prompts. */
  pickPrompt(room) {
    if (room.opts.pack === 'custom') {
      // go through the host's list in a shuffled order before repeating
      if (!room.queue.length) room.queue = shuffle(room.custom.slice());
      return { t: room.queue.pop() };
    }
    if (room.opts.mods) return this.pickCombo(room);
    const packs = room.opts.pack === 'mix' ? MIX_PACKS : PACKS.filter((p) => p.id === room.opts.pack);
    const pool = packs.reduce((n, p) => n + p.prompts.length, 0);
    let pick;
    for (let tries = 0; tries < 30; tries++) {
      let k = crypto.randomInt(pool); // uniform over all prompts in the chosen packs
      let pack = packs[0];
      for (const p of packs) {
        if (k < p.prompts.length) {
          pack = p;
          break;
        }
        k -= p.prompts.length;
      }
      pick = { p: pack.id, i: k };
      if (!room.recent.includes(`${pick.p}:${pick.i}`)) break;
    }
    room.recent.push(`${pick.p}:${pick.i}`);
    if (room.recent.length > 40) room.recent.shift();
    return pick;
  }

  /** Modifier + character: pick a modifier type evenly, then avoid recently used words. */
  pickCombo(room) {
    const nouns = NOUN_PACKS.find((p) => p.id === room.opts.pack).nouns;
    let pick;
    for (let tries = 0; tries < 30; tries++) {
      const m = room.opts.mods[crypto.randomInt(room.opts.mods.length)];
      const items = MODIFIERS.find((x) => x.id === m).items;
      pick = { m, mi: crypto.randomInt(items.length), n: room.opts.pack, ni: crypto.randomInt(nouns.length) };
      const fresh = !room.recent.includes(`m:${m}:${pick.mi}`) && !room.recent.includes(`n:${pick.ni}`);
      if (fresh) break;
    }
    room.recent.push(`m:${pick.m}:${pick.mi}`, `n:${pick.ni}`);
    if (room.recent.length > 24) room.recent.splice(0, room.recent.length - 24);
    return pick;
  }

  op(client, raw) {
    const { room, player } = client;
    if (!room || room.state !== 'playing') return;
    const r = room.round;
    const now = Date.now();
    if (now < r.startAt - 250 || now > r.endAt + this.cfg.endGraceMs) return;
    const side = player.side;
    if (r.done[side]) return;
    const op = sanitizeOp(raw, this.cfg.maxPointsPerMsg);
    if (!op) return;

    const ops = r.ops[side];
    const n = op.p ? op.p.length / 2 : 0;
    switch (op.k) {
      case 's':
      case 'f':
      case 'x':
        if (ops.length >= this.cfg.maxOps || r.pts[side] + n > this.cfg.maxPoints) return;
        ops.push(op);
        r.pts[side] += n;
        break;
      case 'm': {
        const last = ops[ops.length - 1];
        if (!last || last.k !== 's' || last.id !== op.id) return;
        if (r.pts[side] + n > this.cfg.maxPoints) return;
        for (const v of op.p) last.p.push(v);
        r.pts[side] += n;
        break;
      }
      case 'u': {
        const popped = ops.pop();
        if (!popped) return;
        if (popped.p) r.pts[side] -= popped.p.length / 2;
        break;
      }
    }

    const partner = this.partner(room, player);
    if (!partner) return;
    if (room.opts.mode === 'live') {
      this.send(partner, { t: 'op', op });
    } else if (now - player.lastActivity > 400) {
      player.lastActivity = now;
      this.send(partner, { t: 'pa' }); // "partner is drawing" hint, no content
    }
  }

  done(client) {
    const { room, player } = client;
    if (!room || room.state !== 'playing' || Date.now() < room.round.startAt) return;
    const r = room.round;
    if (r.done[player.side]) return;
    r.done[player.side] = true;
    const partner = this.partner(room, player);
    if (partner) this.send(partner, { t: 'pdone' });
    if (r.done.L && r.done.R) this.reveal(room);
  }

  reveal(room) {
    if (room.state !== 'playing') return;
    clearTimeout(room.timer);
    room.state = 'reveal';
    room.rematch.clear();
    this.syncAll(room);
  }

  react(client, e) {
    const { room, player } = client;
    if (!room || !REACTIONS.includes(e)) return;
    const partner = this.partner(room, player);
    if (partner) this.send(partner, { t: 'react', e });
  }

  rematch(client) {
    const { room, player } = client;
    if (!room || room.state !== 'reveal') return;
    room.rematch.add(player.token);
    const partner = this.partner(room, player);
    if (!partner) return;
    if (!this.maybeRematch(room)) this.send(partner, { t: 'prematch' });
  }

  maybeRematch(room) {
    if (room.state !== 'reveal' || room.players.length < 2) return false;
    if (!room.players.every((p) => p.online && room.rematch.has(p.token))) return false;
    for (const p of room.players) p.side = p.side === 'L' ? 'R' : 'L'; // swap halves each rematch
    this.startRound(room);
    return true;
  }

  // ---------------------------------------------------------------- messaging

  partner(room, player) {
    return room.players.find((p) => p !== player);
  }

  send(player, msg) {
    const c = player && player.client;
    if (c) c.ws.send(JSON.stringify(msg));
  }

  error(client, code) {
    client.ws.send(JSON.stringify({ t: 'error', code }));
  }

  sendPeer(room, player) {
    const partner = this.partner(room, player);
    if (partner) this.send(partner, { t: 'peer', peer: { online: player.online } });
  }

  syncAll(room) {
    for (const p of room.players) this.sync(room, p);
  }

  sync(room, player) {
    const now = Date.now();
    const partner = this.partner(room, player);
    const msg = {
      t: 'sync',
      code: room.code,
      token: player.token,
      side: player.side,
      host: player.host,
      opts: room.opts,
      state: room.state,
      peer: partner ? { online: partner.online } : null,
    };
    const r = room.round;
    if (r && room.state !== 'waiting') {
      const seeAll = room.state === 'reveal' || room.opts.mode === 'live';
      msg.round = {
        n: r.n,
        prompt: r.prompt,
        startIn: r.startAt - now,
        endIn: r.endAt - now,
        done: { me: r.done[player.side], peer: partner ? r.done[partner.side] : false },
        ops: seeAll ? r.ops : { [player.side]: r.ops[player.side] },
      };
      if (room.state === 'reveal') {
        msg.rematch = {
          me: room.rematch.has(player.token),
          peer: partner ? room.rematch.has(partner.token) : false,
        };
      }
    }
    this.send(player, msg);
  }

  // ---------------------------------------------------------------- housekeeping

  sweep() {
    const now = Date.now();
    for (const room of [...this.rooms.values()]) {
      if (now - room.createdAt > this.cfg.roomMaxAgeMs) {
        for (const p of room.players) {
          if (p.client) {
            this.error(p.client, 'expired');
            p.client.room = null;
            p.client.player = null;
          }
        }
        this.deleteRoom(room);
        continue;
      }
      for (const p of [...room.players]) {
        if (!p.online && now - p.offlineSince > this.cfg.offlineMaxMs) this.removePlayer(room, p);
      }
    }
    for (const [ip, e] of this.ips) {
      e.creates = e.creates.filter((t) => now - t < this.cfg.createWindowMs);
      e.joinFails = e.joinFails.filter((t) => now - t < this.cfg.joinFailWindowMs);
      if (!e.conns && !e.creates.length && !e.joinFails.length) this.ips.delete(ip);
    }
  }

  heartbeat() {
    for (const c of this.clients) {
      if (!c.ws.isAlive) {
        c.ws.terminate();
        continue;
      }
      c.ws.isAlive = false;
      c.ws.ping();
    }
  }

  newCode() {
    for (;;) {
      const code = String(crypto.randomInt(10 ** CODE_LENGTH)).padStart(CODE_LENGTH, '0');
      if (!this.rooms.has(code)) return code;
    }
  }

  take(client) {
    const now = Date.now();
    client.tokens = Math.min(
      this.cfg.bucketSize,
      client.tokens + ((now - client.last) / 1000) * this.cfg.bucketRate,
    );
    client.last = now;
    if (client.tokens < 1) return false;
    client.tokens -= 1;
    return true;
  }

  ip(ip) {
    let e = this.ips.get(ip);
    if (!e) {
      e = { conns: 0, creates: [], joinFails: [] };
      this.ips.set(ip, e);
    }
    return e;
  }

  limited(ip, key, max, windowMs) {
    const e = this.ip(ip);
    const now = Date.now();
    e[key] = e[key].filter((t) => now - t < windowMs);
    return e[key].length >= max;
  }

  hit(ip, key) {
    this.ip(ip)[key].push(Date.now());
  }
}

// ------------------------------------------------------------------ validation

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Host-written prompts: trimmed, no control characters, de-duplicated, length-capped. */
export function cleanCustom(list, cfg = DEFAULTS) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list.slice(0, cfg.maxCustomPrompts * 2)) {
    if (typeof item !== 'string') continue;
    const text = [...item.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, '').trim()]
      .slice(0, cfg.maxCustomLength)
      .join('');
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= cfg.maxCustomPrompts) break;
  }
  return out;
}

const COLOR = /^#[0-9a-f]{6}$/i;

function id(v) {
  return Number.isInteger(v) && v >= 0 && v < 1e9 ? v : null;
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, Math.round(v)));
}

function points(p, max) {
  if (!Array.isArray(p) || p.length < 2 || p.length % 2 || p.length > max * 2) return null;
  const out = new Array(p.length);
  for (let i = 0; i < p.length; i += 2) {
    const x = p[i];
    const y = p[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    out[i] = clamp(x, -50, HALF_W + 50);
    out[i + 1] = clamp(y, -50, HALF_H + 50);
  }
  return out;
}

export function sanitizeOp(op, maxPointsPerMsg = 400) {
  if (!op || typeof op !== 'object') return null;
  switch (op.k) {
    case 's': {
      const sid = id(op.id);
      const p = points(op.p, maxPointsPerMsg);
      if (sid === null || !p || typeof op.c !== 'string' || !COLOR.test(op.c)) return null;
      if (!Number.isFinite(op.w)) return null;
      return { k: 's', id: sid, c: op.c.toLowerCase(), w: clamp(op.w, 1, 120), p };
    }
    case 'm': {
      const sid = id(op.id);
      const p = points(op.p, maxPointsPerMsg);
      if (sid === null || !p) return null;
      return { k: 'm', id: sid, p };
    }
    case 'f': {
      if (!Number.isFinite(op.x) || !Number.isFinite(op.y)) return null;
      if (typeof op.c !== 'string' || !COLOR.test(op.c)) return null;
      return { k: 'f', x: clamp(op.x, 0, HALF_W - 1), y: clamp(op.y, 0, HALF_H - 1), c: op.c.toLowerCase() };
    }
    case 'u':
      return { k: 'u' };
    case 'x':
      return { k: 'x' };
    default:
      return null;
  }
}
