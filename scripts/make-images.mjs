// Renders public/og.png (link preview) and public/icon-192.png from SVG.
// Usage: node scripts/make-images.mjs   (needs `sharp`; only maintainers need to run this)

import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let sharp;
try {
  sharp = require('sharp');
} catch {
  sharp = require(process.env.SHARP_PATH || 'sharp');
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const font = "'Noto Sans CJK SC', 'PingFang SC', 'Microsoft YaHei', sans-serif";

const doodle = `
  <g fill="none" stroke="#2b4bb8" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M120 40H82v52M58 92h62M82 80h38"/><path d="M120 92a48 48 0 0 0 0 96"/>
    <path d="M84 104 70 82l26 12"/><path d="M88 156l-30-6M88 164l-28 4M120 150l-8-3"/>
  </g>
  <circle cx="98" cy="132" r="6" fill="#2b4bb8"/>
  <g fill="none" stroke="#e0452b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M152 92V66"/><circle cx="152" cy="58" r="7"/><path d="M120 92h58v96h-58"/>
    <rect x="136" y="120" width="20" height="20"/><path d="M120 166h42M132 158v16M144 158v16M156 158v16"/>
    <path d="M178 140h14"/>
  </g>
  <line x1="120" y1="20" x2="120" y2="220" stroke="#5e616d" stroke-width="2" stroke-dasharray="6 7"/>`;

const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#eeefea"/>
  <g transform="translate(80 92)">
    <rect x="0" y="6" width="34" height="62" rx="4" fill="#2b4bb8"/>
    <rect x="28" y="6" width="34" height="62" rx="4" fill="#e0452b" opacity=".92"/>
    <text x="84" y="56" font-family="${font}" font-size="44" font-weight="700" fill="#1b1c24">合画 Hehua</text>
  </g>
  <text font-family="${font}" font-weight="900" font-size="78" fill="#1b1c24">
    <tspan x="80" y="300">你画一半，</tspan><tspan x="80" y="396">我画一半。</tspan>
  </text>
  <text x="80" y="480" font-family="${font}" font-size="30" fill="#5e616d">输入 6 位验证码，和好友一起画一张</text>
  <g transform="translate(722 95)">
    <rect x="12" y="12" width="420" height="420" rx="20" fill="#1b1c24"/>
    <rect x="0" y="0" width="420" height="420" rx="20" fill="#ffffff" stroke="#1b1c24" stroke-width="3"/>
    <g transform="scale(1.75)">${doodle}</g>
  </g>
</svg>`;

const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">
  <rect width="192" height="192" fill="#eeefea"/>
  <rect x="34" y="30" width="68" height="132" rx="10" fill="#2b4bb8"/>
  <rect x="90" y="30" width="68" height="132" rx="10" fill="#e0452b" opacity=".92"/>
</svg>`;

await sharp(Buffer.from(og)).png().toFile(path.join(root, 'public/og.png'));
await sharp(Buffer.from(icon)).resize(192, 192).png().toFile(path.join(root, 'public/icon-192.png'));
console.log('wrote public/og.png and public/icon-192.png');
