// Protocol tests: two WebSocket clients pair by code, draw, reveal, rematch, resume.
// Run with `npm test` (Node 22+, uses the built-in WebSocket client).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server/index.js';

let server;
let hub;
let url;

before(async () => {
  ({ server, hub } = createServer({ durations: [1, 25, 120], countdownMs: 150, endGraceMs: 100, staleMs: 200 }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = `ws://127.0.0.1:${server.address().port}/ws`;
});

after(() => {
  hub.stop();
  server.close();
});

class Client {
  constructor() {
    this.queue = [];
    this.waiters = [];
    this.ws = new WebSocket(url);
    this.ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      const i = this.waiters.findIndex((w) => w.match(msg));
      if (i >= 0) this.waiters.splice(i, 1)[0].resolve(msg);
      else this.queue.push(msg);
    };
    this.opened = new Promise((r, j) => {
      this.ws.onopen = r;
      this.ws.onerror = j;
    });
  }
  send(msg) {
    this.ws.send(JSON.stringify(msg));
  }
  next(match, timeout = 3000) {
    const fn = typeof match === 'string' ? (m) => m.t === match : match;
    const i = this.queue.findIndex(fn);
    if (i >= 0) return Promise.resolve(this.queue.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const w = { match: fn, resolve };
      this.waiters.push(w);
      setTimeout(() => {
        const k = this.waiters.indexOf(w);
        if (k >= 0) {
          this.waiters.splice(k, 1);
          reject(new Error(`timeout waiting for ${typeof match === 'string' ? match : 'message'}`));
        }
      }, timeout);
    });
  }
  close() {
    this.ws.close();
  }
}

async function pair(opts = { duration: 1, mode: 'blind' }) {
  const a = new Client();
  const b = new Client();
  await Promise.all([a.opened, b.opened]);
  a.send({ t: 'create', ...opts });
  const created = await a.next('sync');
  b.send({ t: 'join', code: created.code });
  const sa = await a.next((m) => m.t === 'sync' && m.state === 'playing');
  const sb = await b.next((m) => m.t === 'sync' && m.state === 'playing');
  return { a, b, created, sa, sb };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('create returns a 6-digit code and waiting state', async () => {
  const a = new Client();
  await a.opened;
  a.send({ t: 'create', duration: 25, mode: 'live' });
  const m = await a.next('sync');
  assert.match(m.code, /^\d{6}$/);
  assert.equal(m.state, 'waiting');
  assert.equal(m.side, 'L');
  assert.equal(m.host, true);
  assert.deepEqual(m.opts, { duration: 25, mode: 'live', pack: 'mix' });
  assert.equal(m.peer, null);
  a.close();
});

test('theme pack: prompts come from the chosen pack', async () => {
  const { a, b, sa } = await pair({ duration: 25, mode: 'blind', pack: 'food' });
  assert.equal(sa.opts.pack, 'food');
  assert.equal(sa.round.prompt.p, 'food');
  assert.ok(Number.isInteger(sa.round.prompt.i));
  a.close();
  b.close();
});

test('character pack: modifier + character, only from the ticked word types', async () => {
  const { a, b, sa, sb } = await pair({ duration: 25, mode: 'blind', pack: 'chuhan', mods: ['verb', 'bogus'] });
  assert.equal(sa.opts.pack, 'chuhan');
  assert.deepEqual(sa.opts.mods, ['verb']);
  assert.equal(sa.round.prompt.m, 'verb');
  assert.equal(sa.round.prompt.n, 'chuhan');
  assert.deepEqual(sa.round.prompt, sb.round.prompt);
  const { promptText } = await import('../public/js/prompts.js');
  assert.match(promptText(sa.round.prompt, 'zh'), /的/);
  assert.ok(promptText({ m: 'verb', mi: 0, n: 'chuhan', ni: 0 }, 'zh') === '喷火的刘邦');
  assert.ok(promptText({ m: 'state', mi: 0, n: 'pokemon', ni: 24 }, 'zh') === '画家皮卡丘');
  a.close();
  b.close();
});

test('character pack with no valid word types uses all three', async () => {
  const a = new Client();
  await a.opened;
  a.send({ t: 'create', duration: 25, mode: 'blind', pack: 'pokemon', mods: [] });
  const m = await a.next('sync');
  assert.deepEqual(m.opts.mods, ['adj', 'state', 'verb']);
  a.close();
});

test('custom prompts: guest never receives the list, rounds use host prompts', async () => {
  const list = ['  我们班主任 ', '周末的我', '周末的我', '', 'x'.repeat(80), 42];
  const { a, b, sa, sb } = await pair({ duration: 1, mode: 'blind', pack: 'custom', custom: list });
  assert.equal(sa.opts.pack, 'custom');
  assert.equal(sa.opts.count, 3); // trimmed, de-duplicated, empties and non-strings dropped
  const allowed = ['我们班主任', '周末的我', 'x'.repeat(40)];
  assert.ok(allowed.includes(sa.round.prompt.t));
  // the guest only ever sees the current round's prompt, never the host's list
  const unseen = allowed.filter((x) => x !== sb.round.prompt.t);
  assert.ok(unseen.every((x) => !JSON.stringify(sb).includes(x)));
  assert.deepEqual(sa.round.prompt, sb.round.prompt);
  a.close();
  b.close();
});

test('custom pack with no usable prompts falls back to the mix', async () => {
  const a = new Client();
  await a.opened;
  a.send({ t: 'create', duration: 25, mode: 'blind', pack: 'custom', custom: ['   ', ''] });
  const m = await a.next('sync');
  assert.equal(m.opts.pack, 'mix');
  a.close();
});

test('practice pack with a 120-second round; the mix never uses practice packs', async () => {
  const { a, b, sa } = await pair({ duration: 120, mode: 'live', pack: 'poses' });
  assert.equal(sa.opts.duration, 120);
  assert.equal(sa.round.prompt.p, 'poses');
  a.close();
  b.close();
  const { MIX_PACKS } = await import('../public/js/prompts.js');
  assert.ok(!MIX_PACKS.some((p) => ['creatures', 'poses', 'scenes'].includes(p.id)));
});

test('wrong code is rejected', async () => {
  const a = new Client();
  await a.opened;
  a.send({ t: 'join', code: '000000' });
  const m = await a.next('error');
  assert.ok(['not_found', 'rate_limited'].includes(m.code));
  a.close();
});

test('blind round: pairing, hidden strokes, done → reveal with both halves', async () => {
  const { a, b, sa, sb } = await pair();
  assert.equal(sa.side, 'L');
  assert.equal(sb.side, 'R');
  assert.deepEqual(sa.round.prompt, sb.round.prompt);
  assert.ok(sa.round.startIn > 0);

  await sleep(200); // countdown
  a.send({ t: 'op', op: { k: 's', id: 1, c: '#E0452B', w: 14, p: [10, 10, 20, 20] } });
  a.send({ t: 'op', op: { k: 'm', id: 1, p: [30, 30, 40, 40] } });
  b.send({ t: 'op', op: { k: 'f', x: 100, y: 100, c: '#2b4bb8' } });
  b.send({ t: 'op', op: { k: 's', id: 1, c: 'red', w: 14, p: [1, 1] } }); // invalid colour → dropped

  // blind mode: partner only gets an activity hint, never the stroke
  const hint = await b.next('pa');
  assert.deepEqual(hint, { t: 'pa' });
  assert.equal(b.queue.some((m) => m.t === 'op'), false);

  a.send({ t: 'done' });
  await b.next('pdone');
  b.send({ t: 'done' });
  const ra = await a.next((m) => m.t === 'sync' && m.state === 'reveal');
  assert.deepEqual(ra.round.ops.L, [{ k: 's', id: 1, c: '#e0452b', w: 14, p: [10, 10, 20, 20, 30, 30, 40, 40] }]);
  assert.deepEqual(ra.round.ops.R, [{ k: 'f', x: 100, y: 100, c: '#2b4bb8' }]);
  a.close();
  b.close();
});

test('live round: partner receives strokes as they are drawn; undo is forwarded', async () => {
  const { a, b } = await pair({ duration: 1, mode: 'live' });
  await sleep(200);
  a.send({ t: 'op', op: { k: 's', id: 7, c: '#1b1c24', w: 6, p: [5, 5] } });
  const op1 = await b.next('op');
  assert.equal(op1.op.k, 's');
  a.send({ t: 'op', op: { k: 'u' } });
  const op2 = await b.next('op');
  assert.equal(op2.op.k, 'u');
  a.close();
  b.close();
});

test('round ends by timer, rematch swaps sides', async () => {
  const { a, b, sa } = await pair();
  const ra = await a.next((m) => m.t === 'sync' && m.state === 'reveal', 4000);
  await b.next((m) => m.t === 'sync' && m.state === 'reveal', 4000);
  assert.equal(ra.round.n, sa.round.n);

  a.send({ t: 'rematch' });
  await b.next('prematch');
  b.send({ t: 'rematch' });
  const na = await a.next((m) => m.t === 'sync' && m.state === 'playing');
  const nb = await b.next((m) => m.t === 'sync' && m.state === 'playing');
  assert.equal(na.side, 'R');
  assert.equal(nb.side, 'L');
  assert.equal(na.round.n, sa.round.n + 1);
  a.close();
  b.close();
});

test('room is full for a third player', async () => {
  const { a, b, created } = await pair({ duration: 25, mode: 'blind' });
  const c = new Client();
  await c.opened;
  c.send({ t: 'join', code: created.code });
  const m = await c.next('error');
  assert.equal(m.code, 'full');
  a.close();
  b.close();
  c.close();
});

test('host can drop and resume with token; round waits until both are online', async () => {
  const a = new Client();
  await a.opened;
  a.send({ t: 'create', duration: 25, mode: 'blind' });
  const created = await a.next('sync');
  a.close(); // host switches apps to share the link
  await new Promise((r) => (a.ws.onclose = r));
  await sleep(50);

  const b = new Client();
  await b.opened;
  b.send({ t: 'join', code: created.code });
  const sb = await b.next('sync');
  assert.equal(sb.state, 'waiting');
  assert.deepEqual(sb.peer, { online: false });

  const a2 = new Client();
  await a2.opened;
  a2.send({ t: 'resume', code: created.code, token: created.token });
  const sa = await a2.next((m) => m.t === 'sync' && m.state === 'playing');
  assert.equal(sa.side, 'L');
  await b.next((m) => m.t === 'sync' && m.state === 'playing');

  a2.send({ t: 'resume', code: created.code, token: 'nope' });
  assert.equal((await a2.next('error')).code, 'expired');
  a2.close();
  b.close();
});

test('stale offline guest is replaced by a new joiner', async () => {
  const { a, b, created } = await pair({ duration: 25, mode: 'blind' });
  b.close();
  await a.next((m) => m.t === 'peer' && m.peer.online === false);
  await sleep(300); // > staleMs
  const c = new Client();
  await c.opened;
  c.send({ t: 'join', code: created.code });
  const sc = await c.next((m) => m.t === 'sync' && m.state === 'playing');
  assert.equal(sc.side, 'R');
  a.close();
  c.close();
});

test('leaving returns the room to waiting for the remaining player', async () => {
  const { a, b } = await pair({ duration: 25, mode: 'blind' });
  b.send({ t: 'leave' });
  const m = await a.next((x) => x.t === 'sync' && x.state === 'waiting');
  assert.equal(m.peer, null);
  assert.equal(m.host, true);
  a.close();
  b.close();
});

test('serves the app, invite links and blocks path traversal', async () => {
  const base = url.replace('ws://', 'http://').replace('/ws', '');
  const home = await fetch(base + '/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /text\/html/);
  const invite = await fetch(base + '/join/123456');
  assert.equal(invite.status, 200);
  const js = await fetch(base + '/js/config.js');
  assert.equal(js.status, 200);
  const evil = await fetch(base + '/..%2fserver%2frooms.js');
  assert.ok([403, 404].includes(evil.status));
  assert.equal(js.headers.get('cache-control'), 'no-cache');
  const again = await fetch(base + '/js/config.js', { headers: { 'If-Modified-Since': js.headers.get('last-modified') } });
  assert.equal(again.status, 304);
  const health = await (await fetch(base + '/healthz')).json();
  assert.equal(health.ok, true);
});
