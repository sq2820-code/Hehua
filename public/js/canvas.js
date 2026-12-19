// Drawing engine for one half of the card.
// Everything is described as a list of ops so a half can be replayed on any screen:
//   { k: 's', id, c, w, p: [x0, y0, x1, y1, …] }  stroke (eraser = white stroke)
//   { k: 'm', id, p: […] }                         more points for the current stroke
//   { k: 'f', x, y, c }                            flood fill
//   { k: 'x' }                                     clear
//   { k: 'u' }                                     undo last op

import { HALF_W, HALF_H } from './config.js';

const W = HALF_W;
const H = HALF_H;

export class Half {
  constructor(canvas) {
    this.canvas = canvas;
    canvas.width = W;
    canvas.height = H;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.ops = [];
    this.wipe();
  }

  wipe() {
    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(0, 0, W, H);
  }

  /** Replace everything with a list of ops (from the server). */
  load(ops = []) {
    this.ops = ops.map((op) => (op.p ? { ...op, p: op.p.slice() } : { ...op }));
    this.redraw();
  }

  redraw() {
    this.wipe();
    for (const op of this.ops) this.paint(op, 0);
  }

  /** Apply one op incrementally (local drawing or a live update from the partner). */
  apply(op) {
    switch (op.k) {
      case 's': {
        const s = { ...op, p: op.p.slice() };
        this.ops.push(s);
        this.paint(s, 0);
        break;
      }
      case 'm': {
        const last = this.ops[this.ops.length - 1];
        if (!last || last.k !== 's' || last.id !== op.id) return;
        const from = last.p.length / 2;
        for (const v of op.p) last.p.push(v);
        this.paint(last, from);
        break;
      }
      case 'f':
      case 'x':
        this.ops.push({ ...op });
        this.paint(op, 0);
        break;
      case 'u':
        if (this.ops.length) {
          this.ops.pop();
          this.redraw();
        }
        break;
    }
  }

  paint(op, from) {
    if (op.k === 's') strokeFrom(this.ctx, op, from);
    else if (op.k === 'f') floodFill(this.ctx, op.x, op.y, op.c);
    else if (op.k === 'x') this.wipe();
  }

  isBlank() {
    return !this.ops.some((op) => op.k === 's' || op.k === 'f');
  }
}

/** Draw a stroke starting at point index `from` (0 = whole stroke). */
function strokeFrom(ctx, op, from) {
  const p = op.p;
  const n = p.length / 2;
  ctx.strokeStyle = ctx.fillStyle = op.c;
  ctx.lineWidth = op.w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (from === 0) {
    ctx.beginPath();
    ctx.arc(p[0], p[1], op.w / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  const start = Math.max(1, from);
  if (start >= n) return;
  ctx.beginPath();
  ctx.moveTo(p[(start - 1) * 2], p[(start - 1) * 2 + 1]);
  for (let i = start; i < n; i++) ctx.lineTo(p[i * 2], p[i * 2 + 1]);
  ctx.stroke();
}

function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Scanline flood fill with tolerance, plus 1px growth to swallow anti-aliased edges. */
export function floodFill(ctx, x0, y0, hex) {
  x0 = Math.max(0, Math.min(W - 1, Math.round(x0)));
  y0 = Math.max(0, Math.min(H - 1, Math.round(y0)));
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const [fr, fg, fb] = hexToRgb(hex);
  const s = (y0 * W + x0) * 4;
  const tr = d[s];
  const tg = d[s + 1];
  const tb = d[s + 2];
  if (Math.abs(tr - fr) + Math.abs(tg - fg) + Math.abs(tb - fb) < 8) return;

  const TOL = 96;
  const mask = new Uint8Array(W * H);
  const match = (i) => {
    const j = i * 4;
    return Math.abs(d[j] - tr) + Math.abs(d[j + 1] - tg) + Math.abs(d[j + 2] - tb) <= TOL;
  };

  const stack = [x0, y0];
  while (stack.length) {
    const y = stack.pop();
    let x = stack.pop();
    let i = y * W + x;
    while (x >= 0 && !mask[i] && match(i)) {
      x--;
      i--;
    }
    x++;
    i++;
    let up = false;
    let down = false;
    while (x < W && !mask[i] && match(i)) {
      mask[i] = 1;
      if (y > 0) {
        const a = i - W;
        if (!mask[a] && match(a)) {
          if (!up) {
            stack.push(x, y - 1);
            up = true;
          }
        } else up = false;
      }
      if (y < H - 1) {
        const b = i + W;
        if (!mask[b] && match(b)) {
          if (!down) {
            stack.push(x, y + 1);
            down = true;
          }
        } else down = false;
      }
      x++;
      i++;
    }
  }

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const inside =
        mask[i] === 1 ||
        (x > 0 && mask[i - 1] === 1) ||
        (x < W - 1 && mask[i + 1] === 1) ||
        (y > 0 && mask[i - W] === 1) ||
        (y < H - 1 && mask[i + W] === 1);
      if (inside) {
        const j = i * 4;
        d[j] = fr;
        d[j + 1] = fg;
        d[j + 2] = fb;
        d[j + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Join both halves into one PNG-ready canvas, with the prompt underneath. */
export function compose(left, right, caption, brand) {
  const band = 150;
  const out = document.createElement('canvas');
  out.width = W * 2;
  out.height = H + band;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(left.canvas, 0, 0);
  ctx.drawImage(right.canvas, W, 0);
  ctx.fillStyle = '#1b1c24';
  ctx.fillRect(0, H, out.width, 3);
  const font = getComputedStyle(document.body).fontFamily;
  ctx.textBaseline = 'middle';
  ctx.font = `800 52px ${font}`;
  ctx.fillText(caption, 48, H + band / 2, W * 2 - 360);
  ctx.textAlign = 'right';
  ctx.font = `700 34px ${font}`;
  ctx.fillStyle = '#5e616d';
  ctx.fillText(brand, W * 2 - 48, H + band / 2);
  // two-ink mark beside the brand
  const bw = ctx.measureText(brand).width;
  const mx = W * 2 - 48 - bw - 56;
  ctx.fillStyle = '#2b4bb8';
  ctx.fillRect(mx, H + band / 2 - 20, 20, 40);
  ctx.fillStyle = '#e0452b';
  ctx.fillRect(mx + 20, H + band / 2 - 20, 20, 40);
  return out;
}
