// 合画 Hehua — browser app: screens, drawing input, sharing and the room protocol.

import { Net } from './net.js';
import { Half, compose } from './canvas.js';
import { t, lang, setLang, applyAll } from './i18n.js';
import { PACKS, MIX_PACKS, MODIFIERS, NOUN_PACKS, MOD_IDS, NOUN_IDS, promptText as textOf } from './prompts.js';
import { HALF_W, HALF_H, PALETTE, BRUSH_SIZES, ERASER, REACTIONS, CODE_LENGTH } from './config.js';

// Change this after forking so the footer links to your repository.
const REPO_URL = 'https://github.com/sq2820-code/Hehua';

const $ = (id) => document.getElementById(id);
const other = (side) => (side === 'L' ? 'R' : 'L');

// ------------------------------------------------------------------ session (per tab)

const SESSION_KEY = 'hehua.session';

function loadSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY));
  } catch {
    return null;
  }
}

function saveSession(s) {
  try {
    if (s) sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* private mode: resume just won't survive a reload */
  }
}

function inviteCodeFromUrl() {
  const m = location.pathname.match(/^\/join\/(\d{6})\/?$/);
  if (m) return m[1];
  const q = new URLSearchParams(location.search).get('code');
  return q && /^\d{6}$/.test(q) ? q : null;
}

// ------------------------------------------------------------------ state

const S = {
  session: loadSession(),
  sync: null, // last full snapshot from the server
  screen: 'home',
  side: null,
  mode: 'blind',
  peer: null, // { online } or null
  round: null, // { n, prompt, startAt, endAt, total } (performance.now() clock)
  doneMe: false,
  donePeer: false,
  revealedN: 0,
  rematchMe: false,
  rematchPeer: false,
  tool: 'pen',
  color: PALETTE[0],
  size: BRUSH_SIZES[1],
  strokeId: 0,
  drawing: null,
  pendingJoin: inviteCodeFromUrl(),
};

if (S.pendingJoin && S.session && S.session.code !== S.pendingJoin) {
  S.session = null; // a new invite link wins over an old room in this tab
  saveSession(null);
}
if (S.pendingJoin && S.session) S.pendingJoin = null;

const halves = { L: new Half($('canvasL')), R: new Half($('canvasR')) };
const mine = () => (S.side ? halves[S.side] : null);
const theirs = () => (S.side ? halves[other(S.side)] : null);

// ------------------------------------------------------------------ network

const net = new Net({
  onOpen() {
    $('netStatus').hidden = true;
    if (S.session) net.send({ t: 'resume', ...S.session });
    else if (S.pendingJoin) net.send({ t: 'join', code: S.pendingJoin });
  },
  onDown() {
    if (S.session) $('netStatus').hidden = false;
  },
  onMessage(msg) {
    switch (msg.t) {
      case 'sync':
        return onSync(msg);
      case 'error':
        return onError(msg.code);
      case 'peer':
        S.peer = msg.peer;
        renderPeer();
        if (S.screen === 'wait') renderWait();
        return;
      case 'op':
        if (S.sync?.state === 'playing' && S.mode === 'live') theirs()?.apply(msg.op);
        return;
      case 'pa':
        return flashActivity();
      case 'pdone':
        S.donePeer = true;
        return renderPeer();
      case 'react':
        return floatEmoji(msg.e);
      case 'prematch':
        S.rematchPeer = true;
        return renderRematch();
    }
  },
});

function onSync(m) {
  const prev = S.sync;
  S.sync = m;
  S.session = { code: m.code, token: m.token };
  saveSession(S.session);
  S.pendingJoin = null;
  if (location.pathname !== '/' || location.search) history.replaceState(null, '', '/');
  S.side = m.side;
  S.mode = m.opts.mode;
  S.peer = m.peer;

  if (m.state === 'waiting') {
    if (prev && prev.state !== 'waiting' && !m.peer) toast(t('peerLeft'));
    stopTimer();
    S.round = null;
    showScreen('wait');
    renderWait();
  } else if (m.state === 'playing') {
    enterPlaying(m);
  } else if (m.state === 'reveal') {
    enterReveal(m);
  }
}

function onError(code) {
  const keys = {
    not_found: 'errNotFound',
    full: 'errFull',
    rate_limited: 'errRateLimited',
    expired: 'errExpired',
    busy: 'errBusy',
  };
  if (code === 'expired') {
    const hadRoom = !!S.session;
    resetToHome();
    if (S.pendingJoin) {
      net.send({ t: 'join', code: S.pendingJoin });
      return;
    }
    if (hadRoom) toast(t('errExpired'));
    return;
  }
  if (code === 'not_found' || code === 'full') {
    S.pendingJoin = null;
    shake($('codeField'));
  }
  toast(t(keys[code] || 'errBusy'));
}

function resetToHome() {
  S.session = null;
  saveSession(null);
  S.sync = null;
  S.round = null;
  S.side = null;
  S.peer = null;
  stopTimer();
  showScreen('home');
  $('netStatus').hidden = true;
}

// ------------------------------------------------------------------ screens

function showScreen(name) {
  if (S.screen !== name) window.scrollTo(0, 0);
  S.screen = name;
  $('home').hidden = name !== 'home';
  $('wait').hidden = name !== 'wait';
  $('game').hidden = name !== 'game';
}

function renderWait() {
  const m = S.sync;
  if (!m) return;
  const digits = m.code.split('');
  $('codeDisplay').replaceChildren(
    ...digits.slice(0, 3).map(cell),
    document.createElement('b'),
    ...digits.slice(3).map(cell),
  );
  $('codeDisplay').setAttribute('aria-label', digits.join(' '));
  $('waitTitle').textContent = m.host ? t('sendCode') : t('joinedWaitHost');
  $('shareRow').hidden = !m.host;
  let status = 'waitingFriend';
  if (S.peer && m.host) status = 'waitingFriendBack';
  else if (S.peer && !m.host) status = 'waitingHostBack';
  $('waitStatus').textContent = t(status);
  $('waitOpts').textContent = t('roomOpts', {
    d: m.opts.duration,
    m: t(m.opts.mode === 'live' ? 'modeLive' : 'modeBlind'),
    p: packName(m.opts),
  });
}

function packName(opts) {
  const key = lang === 'zh' ? 'zh' : 'en';
  if (opts.pack === 'custom') return t('packCustomN', { n: opts.count || 0 });
  const nouns = NOUN_PACKS.find((p) => p.id === opts.pack);
  if (nouns) {
    const mods = (opts.mods || MOD_IDS).map((id) => MODIFIERS.find((m) => m.id === id)?.[key]);
    return t('comboName', { p: nouns[key], m: mods.filter(Boolean).join(lang === 'zh' ? '、' : ', ') });
  }
  const pack = PACKS.find((p) => p.id === opts.pack);
  return pack ? pack[key] : t('packMix');
}

function cell(ch) {
  const i = document.createElement('i');
  i.textContent = ch;
  return i;
}

function promptText(prompt) {
  return textOf(prompt, lang);
}

function setSlots() {
  for (const side of ['L', 'R']) {
    const slot = document.querySelector(`.slot-${side}`);
    slot.classList.toggle('mine', side === S.side);
    slot.classList.toggle('theirs', side !== S.side);
  }
}

function enterPlaying(m) {
  const r = m.round;
  const now = performance.now();
  const isNew = !S.round || S.round.n !== r.n;
  S.round = {
    n: r.n,
    prompt: r.prompt,
    startAt: now + r.startIn,
    endAt: now + r.endIn,
    total: m.opts.duration * 1000,
  };
  S.doneMe = r.done.me;
  S.donePeer = r.done.peer;
  if (isNew) {
    S.drawing = null;
    S.rematchMe = S.rematchPeer = false;
  }

  showScreen('game');
  const card = $('card');
  card.classList.remove('revealed');
  card.classList.toggle('blind', S.mode === 'blind');
  setSlots();
  const own = r.ops[S.side] || [];
  mine().load(own);
  theirs().load(S.mode === 'live' ? r.ops[other(S.side)] || [] : []);
  S.strokeId = own.reduce((max, op) => Math.max(max, op.id || 0), 0);

  $('tools').hidden = false;
  $('after').hidden = true;
  $('timer').hidden = false;
  renderRound();
  startTimer();
}

function enterReveal(m) {
  const r = m.round;
  stopTimer();
  endStroke();
  S.round = { n: r.n, prompt: r.prompt, startAt: 0, endAt: 0, total: 1 };
  S.rematchMe = m.rematch.me;
  S.rematchPeer = m.rematch.peer;
  const already = S.revealedN === r.n && S.screen === 'game' && $('card').classList.contains('revealed');
  renderRematch();
  if (already) return;
  S.revealedN = r.n;

  showScreen('game');
  setSlots();
  halves.L.load(r.ops.L || []);
  halves.R.load(r.ops.R || []);
  const card = $('card');
  card.classList.remove('blind');
  $('countdown').hidden = true;
  $('seamFill').style.transform = 'scaleY(0)';
  $('tools').hidden = true;
  $('after').hidden = false;
  $('timer').hidden = true;
  renderRound();
  // close the seam on the next frame so the transition runs
  requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('revealed')));
}

function renderRound() {
  if (!S.round) return;
  $('promptText').textContent = promptText(S.round.prompt);
  const playing = S.sync?.state === 'playing';
  $('sideNote').innerHTML = playing
    ? t('youDraw', { s: S.side, half: t(S.side === 'L' ? 'halfL' : 'halfR') })
    : '';
  renderPeer();
  renderDone();
}

function renderPeer() {
  const el = $('peerNote');
  if (!el) return;
  el.classList.toggle('offline', !!S.peer && !S.peer.online);
  if (!S.peer) el.textContent = '';
  else if (!S.peer.online) el.textContent = t('peerOffline');
  else if (S.donePeer && S.sync?.state === 'playing') el.textContent = t('peerDone');
  else el.textContent = t('peerOnline');
}

function renderDone() {
  const btn = $('doneBtn');
  const timeUp = S.round && performance.now() >= S.round.endAt;
  btn.disabled = S.doneMe || timeUp || !canDraw();
  btn.textContent = timeUp ? t('timeUp') : S.doneMe ? t('waitPeerDone') : t('done');
}

function renderRematch() {
  const b = $('rematchBtn');
  b.classList.toggle('peer-wants', S.rematchPeer && !S.rematchMe);
  b.disabled = S.rematchMe || !S.peer || !S.peer.online;
  b.textContent = S.rematchMe ? t('rematchWaiting') : S.rematchPeer ? t('rematchPeer') : t('rematch');
}

// ------------------------------------------------------------------ timer & seam

let raf = 0;
let lastLocked = null;
let lastSecond = null;

function startTimer() {
  cancelAnimationFrame(raf);
  lastLocked = null;
  lastSecond = null;
  raf = requestAnimationFrame(tick);
}

function stopTimer() {
  cancelAnimationFrame(raf);
  raf = 0;
}

function tick() {
  if (!S.round || S.sync?.state !== 'playing') return;
  const now = performance.now();
  const toStart = S.round.startAt - now;
  const cd = $('countdown');
  let second;
  if (toStart > 0) {
    cd.hidden = false;
    cd.textContent = String(Math.ceil(toStart / 1000));
    second = Math.round(S.round.total / 1000);
    $('seamFill').style.transform = 'scaleY(1)';
  } else {
    cd.hidden = true;
    const left = Math.max(0, S.round.endAt - now);
    second = Math.ceil(left / 1000);
    $('seamFill').style.transform = `scaleY(${left / S.round.total})`;
    const hurry = left <= 5000;
    $('seamFill').classList.toggle('hurry', hurry);
    $('timer').classList.toggle('hurry', hurry);
  }
  if (second !== lastSecond) {
    lastSecond = second;
    $('timer').textContent = String(second);
  }
  const locked = !canDraw();
  if (locked !== lastLocked) {
    lastLocked = locked;
    $('tools').classList.toggle('locked', locked);
    if (locked) endStroke();
    renderDone();
  }
  raf = requestAnimationFrame(tick);
}

function canDraw() {
  if (!S.round || S.sync?.state !== 'playing' || S.doneMe) return false;
  const now = performance.now();
  return now >= S.round.startAt && now < S.round.endAt;
}

// ------------------------------------------------------------------ drawing input

let flushTimer = 0;

function sendOp(op) {
  net.send({ t: 'op', op }, false);
}

function pos(e, canvas) {
  const r = canvas.getBoundingClientRect();
  return [
    Math.round(((e.clientX - r.left) / r.width) * HALF_W),
    Math.round(((e.clientY - r.top) / r.height) * HALF_H),
  ];
}

function onPointerDown(e) {
  const half = mine();
  if (!half || e.currentTarget !== half.canvas || !canDraw() || S.drawing) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  const [x, y] = pos(e, half.canvas);
  if (S.tool === 'fill') {
    const op = { k: 'f', x, y, c: S.color };
    half.apply(op);
    sendOp(op);
    return;
  }
  half.canvas.setPointerCapture?.(e.pointerId);
  const id = ++S.strokeId;
  const eraser = S.tool === 'eraser';
  const op = { k: 's', id, c: eraser ? ERASER : S.color, w: eraser ? Math.round(S.size * 1.8) : S.size, p: [x, y] };
  S.drawing = { pid: e.pointerId, id, last: [x, y], pending: [] };
  half.apply(op);
  sendOp(op);
}

function onPointerMove(e) {
  const d = S.drawing;
  if (!d || e.pointerId !== d.pid) return;
  if (!canDraw()) return endStroke();
  const canvas = mine().canvas;
  const evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
  const pts = [];
  for (const ev of evs.length ? evs : [e]) {
    const [x, y] = pos(ev, canvas);
    if (Math.hypot(x - d.last[0], y - d.last[1]) < 2) continue;
    pts.push(x, y);
    d.last = [x, y];
  }
  if (!pts.length) return;
  mine().apply({ k: 'm', id: d.id, p: pts });
  for (const v of pts) d.pending.push(v);
  if (!flushTimer) flushTimer = setTimeout(flush, 40);
}

function onPointerUp(e) {
  if (S.drawing && e.pointerId === S.drawing.pid) endStroke();
}

function flush() {
  clearTimeout(flushTimer);
  flushTimer = 0;
  const d = S.drawing;
  if (!d) return;
  while (d.pending.length) sendOp({ k: 'm', id: d.id, p: d.pending.splice(0, 800) });
}

function endStroke() {
  flush();
  S.drawing = null;
}

for (const c of [halves.L.canvas, halves.R.canvas]) {
  c.addEventListener('pointerdown', onPointerDown);
  c.addEventListener('pointermove', onPointerMove);
  c.addEventListener('pointerup', onPointerUp);
  c.addEventListener('pointercancel', onPointerUp);
  c.addEventListener('lostpointercapture', onPointerUp);
  c.addEventListener('contextmenu', (e) => e.preventDefault());
}

// Mobile browsers start text selection, the magnifier or a callout on long-press.
// Cancelling the touch's default action keeps drawing working (pointer events still fire).
$('card').addEventListener(
  'touchstart',
  (e) => {
    if (e.target instanceof HTMLCanvasElement) e.preventDefault();
  },
  { passive: false },
);
$('card').addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
document.addEventListener('selectstart', (e) => {
  if (S.screen === 'game') e.preventDefault();
});

function undo() {
  const half = mine();
  if (!canDraw() || !half.ops.length) return;
  endStroke();
  half.apply({ k: 'u' });
  sendOp({ k: 'u' });
}

function clearMine() {
  const half = mine();
  if (!canDraw() || half.isBlank()) return;
  endStroke();
  half.apply({ k: 'x' });
  sendOp({ k: 'x' });
}

// ------------------------------------------------------------------ tool UI

function buildTools() {
  const palette = $('palette');
  palette.replaceChildren(
    ...PALETTE.map((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.setAttribute('role', 'radio');
      b.dataset.color = c;
      b.style.background = c;
      b.setAttribute('aria-label', `${t('colors')} ${i + 1}`);
      b.addEventListener('click', () => {
        S.color = c;
        if (S.tool === 'eraser') S.tool = 'pen';
        renderTools();
      });
      return b;
    }),
  );
  const sizes = $('sizes');
  sizes.replaceChildren(
    ...BRUSH_SIZES.map((s, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'size-btn';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', `${t('brushSize')} ${i + 1}`);
      const dot = document.createElement('span');
      dot.style.width = dot.style.height = `${[6, 11, 18][i]}px`;
      b.append(dot);
      b.addEventListener('click', () => {
        S.size = s;
        renderTools();
      });
      return b;
    }),
  );
  for (const b of document.querySelectorAll('[data-tool]')) {
    b.addEventListener('click', () => {
      S.tool = b.dataset.tool;
      renderTools();
    });
  }
  $('emojiRow').replaceChildren(
    ...REACTIONS.map((e) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'emoji-btn';
      b.textContent = e;
      b.addEventListener('click', () => {
        net.send({ t: 'react', e }, false);
        floatEmoji(e);
      });
      return b;
    }),
  );
  renderTools();
}

function renderTools() {
  for (const b of document.querySelectorAll('.swatch')) {
    b.setAttribute('aria-checked', String(b.dataset.color === S.color && S.tool !== 'eraser'));
  }
  document.querySelectorAll('.size-btn').forEach((b, i) => {
    b.setAttribute('aria-checked', String(BRUSH_SIZES[i] === S.size));
  });
  for (const b of document.querySelectorAll('[data-tool]')) {
    b.setAttribute('aria-pressed', String(b.dataset.tool === S.tool));
  }
}

let activityTimer = 0;
function flashActivity() {
  const veil = document.querySelector('.slot.theirs .veil');
  if (!veil) return;
  veil.classList.add('active');
  clearTimeout(activityTimer);
  activityTimer = setTimeout(() => veil.classList.remove('active'), 1200);
}

function floatEmoji(e) {
  if (!REACTIONS.includes(e)) return;
  const span = document.createElement('span');
  span.className = 'float-emoji';
  span.textContent = e;
  span.style.left = `${10 + Math.random() * 70}%`;
  $('reactionsLayer').append(span);
  setTimeout(() => span.remove(), 2000);
}

// ------------------------------------------------------------------ sharing & saving

function inviteUrl() {
  return `${location.origin}/join/${S.sync.code}`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      /* ignore */
    }
    ta.remove();
    return ok;
  }
}

async function shareInvite() {
  if (!S.sync) return;
  const text = t('inviteText', { code: S.sync.code });
  const url = inviteUrl();
  if (navigator.share) {
    try {
      await navigator.share({ title: t('brand'), text, url });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  await copyInvite();
}

async function copyInvite() {
  if (!S.sync) return;
  const ok = await copyText(`${t('inviteText', { code: S.sync.code })} ${inviteUrl()}`);
  toast(ok ? t('linkCopied') : t('copyFailed'));
}

const inAppBrowser = () => /MicroMessenger|QQ\/|Weibo|DingTalk|Lark/i.test(navigator.userAgent);

function composedCard() {
  return compose(halves.L, halves.R, promptText(S.round.prompt), lang === 'zh' ? '合画 Hehua' : 'Hehua');
}

function fileName() {
  return `hehua-${S.sync?.code || ''}-${S.round?.n || 1}.png`;
}

function toBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

function showImage(canvas) {
  $('imagePreview').src = canvas.toDataURL('image/png');
  $('imageSheet').showModal();
}

async function saveImage() {
  if (!S.round) return;
  const canvas = composedCard();
  if (inAppBrowser()) return showImage(canvas);
  const blob = await toBlob(canvas);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName();
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function shareImage() {
  if (!S.round) return;
  const canvas = composedCard();
  const blob = await toBlob(canvas);
  const file = new File([blob], fileName(), { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: t('brand'), text: promptText(S.round.prompt) });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  if (inAppBrowser()) return showImage(canvas);
  return saveImage();
}

// ------------------------------------------------------------------ toast & helpers

let toastTimer = 0;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2800);
}

function shake(el) {
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
}

// ------------------------------------------------------------------ home: create & join

const codeInput = $('codeInput');
const codeCells = [...document.querySelectorAll('#codeField .cells i')];

function renderCells() {
  const v = codeInput.value;
  codeCells.forEach((c, i) => {
    c.textContent = v[i] || '';
    c.classList.toggle('active', i === Math.min(v.length, CODE_LENGTH - 1));
  });
}

codeInput.addEventListener('input', () => {
  codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, CODE_LENGTH);
  renderCells();
  if (codeInput.value.length === CODE_LENGTH) joinWith(codeInput.value);
});
let keyboardUsed = false;
document.addEventListener('keydown', (e) => e.key === 'Tab' && (keyboardUsed = true));
document.addEventListener('pointerdown', () => (keyboardUsed = false));
codeInput.addEventListener('focus', () => {
  $('codeField').classList.add('focused');
  $('codeField').classList.toggle('kbd', keyboardUsed);
});
codeInput.addEventListener('blur', () => $('codeField').classList.remove('focused', 'kbd'));

$('joinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (codeInput.value.length === CODE_LENGTH) joinWith(codeInput.value);
  else {
    shake($('codeField'));
    codeInput.focus();
  }
});

function joinWith(code) {
  codeInput.blur();
  net.send({ t: 'join', code });
}

$('createBtn').addEventListener('click', () => $('createSheet').showModal());
// mirror radio state onto labels (avoids relying on :has() in older in-app browsers)
function syncModeLabels() {
  for (const input of $('createForm').querySelectorAll('.mode input')) {
    input.closest('.mode').classList.toggle('checked', input.checked);
  }
}
for (const input of $('createForm').querySelectorAll('.mode input')) {
  input.addEventListener('change', syncModeLabels);
  input.addEventListener('focus', () => input.closest('.mode').classList.toggle('focus', input.matches(':focus-visible')));
  input.addEventListener('blur', () => input.closest('.mode').classList.remove('focus'));
}
syncModeLabels();

// theme packs: chips built from PACKS, plus "mix" and "write your own"
const PREFS_KEY = 'hehua.createPrefs';

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY)) || {};
  } catch {
    return {};
  }
}

function makeChip({ id, label }, type, name, checked, extra = '') {
  const el = document.createElement('label');
  el.className = `chip ${extra}`.trim();
  const input = document.createElement('input');
  input.type = type;
  input.name = name;
  input.value = id;
  input.checked = checked;
  const span = document.createElement('span');
  span.textContent = label;
  el.append(input, span);
  return el;
}

function selectedMods() {
  return [...$('createForm').querySelectorAll('input[name="mods"]:checked')].map((i) => i.value);
}

function buildPackChips(selected, mods) {
  const form = $('createForm');
  const key = lang === 'zh' ? 'zh' : 'en';
  const current = selected || form.elements.pack?.value || 'mix';
  const currentMods = mods || (form.querySelector('input[name="mods"]') ? selectedMods() : MOD_IDS);
  const whole = [
    { id: 'mix', label: t('packMix') },
    ...MIX_PACKS.map((p) => ({ id: p.id, label: p[key] })),
  ];
  $('packChips').replaceChildren(
    ...whole.map((o) => makeChip(o, 'radio', 'pack', o.id === current)),
    makeChip({ id: 'custom', label: t('packCustom') }, 'radio', 'pack', current === 'custom', 'chip-custom'),
  );
  $('comboChips').replaceChildren(
    ...NOUN_PACKS.map((p) => makeChip({ id: p.id, label: p[key] }, 'radio', 'pack', p.id === current)),
  );
  $('practiceChips').replaceChildren(
    ...PACKS.filter((p) => p.group === 'practice').map((p) =>
      makeChip({ id: p.id, label: p[key] }, 'radio', 'pack', p.id === current),
    ),
  );
  $('modChips').replaceChildren(
    ...MODIFIERS.map((m) => makeChip({ id: m.id, label: m[key] }, 'checkbox', 'mods', currentMods.includes(m.id))),
  );
  for (const input of form.querySelectorAll('input[name="pack"]')) input.addEventListener('change', syncPackBoxes);
  for (const input of form.querySelectorAll('input[name="mods"]')) {
    input.addEventListener('change', () => {
      if (!selectedMods().length) input.checked = true; // keep at least one word type
      renderComboSample();
    });
  }
  if (!selectedMods().length) form.querySelector('input[name="mods"]').checked = true;
  if (!form.elements.pack.value) form.elements.pack[0].checked = true;
  syncPackBoxes();
}

function syncPackBoxes() {
  const pack = $('createForm').elements.pack.value;
  const custom = pack === 'custom';
  $('customBox').hidden = !custom;
  $('modBox').hidden = !NOUN_IDS.includes(pack);
  if (custom && document.activeElement?.name === 'pack') $('customInput').focus();
  renderComboSample();
}

/** A live example such as 喷火的刘邦, so the host sees what the combination makes. */
function renderComboSample() {
  const pack = $('createForm').elements.pack.value;
  const nouns = NOUN_PACKS.find((p) => p.id === pack)?.nouns;
  const mods = selectedMods();
  if (!nouns || !mods.length) return;
  const m = mods[Math.floor(Math.random() * mods.length)];
  const items = MODIFIERS.find((x) => x.id === m).items;
  const sample = textOf(
    { m, mi: Math.floor(Math.random() * items.length), n: pack, ni: Math.floor(Math.random() * nouns.length) },
    lang,
  );
  $('comboSample').textContent = t('comboSample', { s: sample });
}

$('comboReroll').addEventListener('click', renderComboSample);

function customLines() {
  return $('customInput')
    .value.split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

$('createForm').addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'create') return;
  if ($('createForm').elements.pack.value === 'custom' && !customLines().length) {
    e.preventDefault(); // keep the dialog open
    shake($('customInput'));
    $('customInput').focus();
    toast(t('errCustomEmpty'));
  }
});

$('createSheet').addEventListener('close', () => {
  const dlg = $('createSheet');
  if (dlg.returnValue !== 'create') return;
  dlg.returnValue = '';
  const form = $('createForm');
  const duration = Number(form.elements.duration.value);
  const mode = form.elements.mode.value;
  const pack = form.elements.pack.value;
  const custom = pack === 'custom' ? customLines() : undefined;
  const mods = NOUN_IDS.includes(pack) ? selectedMods() : undefined;
  try {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({ pack, mods: selectedMods(), custom: $('customInput').value }),
    );
  } catch {
    /* ignore */
  }
  net.send({ t: 'create', duration, mode, pack, custom, mods });
});

// ------------------------------------------------------------------ room actions

for (const b of document.querySelectorAll('[data-action="leave"]')) {
  b.addEventListener('click', () => {
    if (S.sync?.state === 'playing' && S.peer && !confirm(t('confirmLeave'))) return;
    net.send({ t: 'leave' }, false);
    resetToHome();
  });
}

$('shareBtn').addEventListener('click', shareInvite);
$('copyLinkBtn').addEventListener('click', copyInvite);
$('codeDisplay').addEventListener('click', async () => {
  if (S.sync && (await copyText(S.sync.code))) toast(t('codeCopied'));
});
$('undoBtn').addEventListener('click', undo);
$('clearBtn').addEventListener('click', clearMine);
$('doneBtn').addEventListener('click', () => {
  if (!canDraw()) return;
  endStroke();
  S.doneMe = true;
  net.send({ t: 'done' }, false);
  renderDone();
  lastLocked = null;
});
$('saveBtn').addEventListener('click', saveImage);
$('shareImgBtn').addEventListener('click', shareImage);
$('shareImgBtn').hidden = !navigator.share;
$('rematchBtn').addEventListener('click', () => {
  S.rematchMe = true;
  net.send({ t: 'rematch' });
  renderRematch();
});

document.addEventListener('keydown', (e) => {
  if (S.screen !== 'game' || e.target instanceof HTMLInputElement) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    return undo();
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'b' || k === 'p') S.tool = 'pen';
  else if (k === 'f') S.tool = 'fill';
  else if (k === 'e') S.tool = 'eraser';
  else if (k >= '1' && k <= '3') S.size = BRUSH_SIZES[Number(k) - 1];
  else return;
  renderTools();
});

// ------------------------------------------------------------------ language

function renderLangButton() {
  $('langBtn').textContent = lang === 'zh' ? 'EN' : '中文';
  $('langBtn').setAttribute('aria-label', lang === 'zh' ? 'Switch to English' : '切换到中文');
}

$('langBtn').addEventListener('click', () => {
  setLang(lang === 'zh' ? 'en' : 'zh');
  renderLangButton();
  buildTools();
  buildPackChips();
  if (S.screen === 'wait') renderWait();
  if (S.screen === 'game') {
    renderRound();
    renderRematch();
  }
});

// ------------------------------------------------------------------ boot

$('repoLink').href = REPO_URL;
{
  const prefs = loadPrefs();
  if (typeof prefs.custom === 'string') $('customInput').value = prefs.custom;
  buildPackChips(prefs.pack, Array.isArray(prefs.mods) ? prefs.mods : undefined);
}
applyAll();
renderLangButton();
buildTools();
if (S.pendingJoin) {
  codeInput.value = S.pendingJoin;
  renderCells();
}
renderCells();
net.open();
