#!/usr/bin/env node
// Генератор PNG-иконок Poliglot без зависимостей (только node-builtins).
// Рисунок: чёрный четырёхконечный сюрикен (8 вершин, повёрнут на 20°, круглое отверстие)
// на диагональном градиенте #F97316 → #EA580C. Рендер: SDF + суперсэмплинг 4×4.
// require() — только экспорт encodePng; файлы пишутся лишь при прямом запуске.
'use strict';

const zlib = require('node:zlib');

// ---------- PNG ----------
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// CRC32: zlib.crc32 (Node ≥ 22.2), иначе табличный запасной вариант
let crcTable = null;
function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

// Фильтрация строк: для каждой строки выбирается фильтр 0..4 с минимальной суммой |байт|
function filterRows(pixels, w, h, bpp) {
  const stride = w * bpp;
  const out = Buffer.alloc(h * (stride + 1));
  const cand = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
  for (let y = 0; y < h; y++) {
    const row = y * stride;
    const prev = row - stride;
    for (let x = 0; x < stride; x++) {
      const v = pixels[row + x];
      const a = x >= bpp ? pixels[row + x - bpp] : 0;
      const b = y > 0 ? pixels[prev + x] : 0;
      const c = x >= bpp && y > 0 ? pixels[prev + x - bpp] : 0;
      cand[0][x] = v;
      cand[1][x] = (v - a) & 255;
      cand[2][x] = (v - b) & 255;
      cand[3][x] = (v - ((a + b) >> 1)) & 255;
      cand[4][x] = (v - paeth(a, b, c)) & 255;
    }
    let best = 0, bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      let sum = 0;
      for (let x = 0; x < stride; x++) { const v = cand[f][x]; sum += v < 128 ? v : 256 - v; }
      if (sum < bestSum) { bestSum = sum; best = f; }
    }
    const o = y * (stride + 1);
    out[o] = best;
    cand[best].copy(out, o + 1);
  }
  return out;
}

// encodePng(w, h, pixels, {alpha}) → Buffer. alpha:false (по умолчанию) — RGB, true — RGBA
function encodePng(width, height, pixels, opts) {
  const alpha = !!(opts && opts.alpha);
  const bpp = alpha ? 4 : 3;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new Error('encodePng: некорректный размер');
  if (!pixels || pixels.length !== width * height * bpp) throw new Error('encodePng: размер буфера должен быть ' + width * height * bpp + ' байт');
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;               // глубина цвета
  ihdr[9] = alpha ? 6 : 2;   // RGBA / RGB
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const idat = zlib.deflateSync(filterRows(Buffer.from(pixels), width, height, bpp), { level: 9 });
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- геометрия иконки (единичный квадрат 0..1) ----------
const C_START = [0xf9, 0x73, 0x16]; // #F97316
const C_END = [0xea, 0x58, 0x0c];   // #EA580C
const C_INK = [0x11, 0x11, 0x11];   // тушь
const ROTATE_DEG = 20;              // поворот сюрикена
const R_OUT = 0.40;                 // радиус лучей
const R_IN = 0.13;                  // радиус впадин между лучами
const R_HOLE = 0.065;               // круглое отверстие в центре
const CORNER = 0.225;               // радиус скругления (для «any»-иконок)

// 8 вершин звезды: лучи (R_OUT) через 90°, между ними впадины (R_IN); центр (0.5, 0.5)
function starPoints(scale) {
  const pts = [];
  for (let k = 0; k < 8; k++) {
    const rad = (k % 2 === 0 ? R_OUT : R_IN) * scale;
    const a = ((ROTATE_DEG - 90) + k * 45) * Math.PI / 180;
    pts.push([0.5 + rad * Math.cos(a), 0.5 + rad * Math.sin(a)]);
  }
  return pts;
}

// SDF произвольного простого многоугольника: <0 — внутри
function polygonSdf(x, y, pts) {
  let d = Infinity;
  let s = 1;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i++) {
    const [ax, ay] = pts[j], [bx, by] = pts[i];
    const ex = bx - ax, ey = by - ay;
    const wx = x - ax, wy = y - ay;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    const qx = wx - ex * t, qy = wy - ey * t;
    d = Math.min(d, qx * qx + qy * qy);
    const c1 = y >= ay, c2 = y < by, c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}

// SDF сюрикена с отверстием (масштаб scale относительно центра)
function shurikenSdf(x, y, scale, pts) {
  const star = polygonSdf(x, y, pts);
  const hole = Math.hypot(x - 0.5, y - 0.5) - R_HOLE * scale;
  return Math.max(star, -hole);
}

// SDF квадрата со скруглёнными углами на весь холст
function roundRectSdf(x, y, r) {
  const qx = Math.abs(x - 0.5) - (0.5 - r);
  const qy = Math.abs(y - 0.5) - (0.5 - r);
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
  return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - r;
}

// Покрытие по SDF с мягким краем шириной в один субпиксель
function coverage(sdf, size) { return Math.max(0, Math.min(1, 0.5 - sdf * size * 4)); }

// render(size, {rounded, scale, alpha}) → Buffer пикселей
function render(size, o) {
  const bpp = o.alpha ? 4 : 3;
  const px = Buffer.alloc(size * size * bpp);
  const SS = 4;
  const scale = o.scale || 1;
  const pts = starPoints(scale);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = (x + (sx + 0.5) / SS) / size;
          const v = (y + (sy + 0.5) / SS) / size;
          const t = Math.max(0, Math.min(1, (u + v) / 2)); // диагональный градиент
          let cr = C_START[0] + (C_END[0] - C_START[0]) * t;
          let cg = C_START[1] + (C_END[1] - C_START[1]) * t;
          let cb = C_START[2] + (C_END[2] - C_START[2]) * t;
          const k = coverage(shurikenSdf(u, v, scale, pts), size);
          cr += (C_INK[0] - cr) * k; cg += (C_INK[1] - cg) * k; cb += (C_INK[2] - cb) * k;
          const sa = o.rounded ? coverage(roundRectSdf(u, v, CORNER), size) : 1;
          r += cr * sa; g += cg * sa; b += cb * sa; a += sa;
        }
      }
      const i = (y * size + x) * bpp;
      const n = SS * SS;
      if (o.alpha) {
        // непремультиплицированный цвет
        px[i] = a > 0 ? Math.round(r / a) : 0;
        px[i + 1] = a > 0 ? Math.round(g / a) : 0;
        px[i + 2] = a > 0 ? Math.round(b / a) : 0;
        px[i + 3] = Math.round((a / n) * 255);
      } else {
        px[i] = Math.round(r / n);
        px[i + 1] = Math.round(g / n);
        px[i + 2] = Math.round(b / n);
      }
    }
  }
  return px;
}

function svgSource() {
  const f = (n) => (n * 512).toFixed(1);
  const star = starPoints(1).map(([x, y], i) => (i ? 'L' : 'M') + f(x) + ' ' + f(y)).join(' ') + ' Z';
  const h = R_HOLE;
  const hole = 'M' + f(0.5 - h) + ' ' + f(0.5) + ' A' + f(h) + ' ' + f(h) + ' 0 1 0 ' + f(0.5 + h) + ' ' + f(0.5) +
    ' A' + f(h) + ' ' + f(h) + ' 0 1 0 ' + f(0.5 - h) + ' ' + f(0.5) + ' Z';
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">',
    '  <defs>',
    '    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">',
    '      <stop offset="0" stop-color="#F97316"/>',
    '      <stop offset="1" stop-color="#EA580C"/>',
    '    </linearGradient>',
    '  </defs>',
    '  <rect width="512" height="512" fill="url(#g)"/>',
    '  <path d="' + star + ' ' + hole + '" fill="#111111" fill-rule="evenodd"/>',
    '</svg>',
    ''
  ].join('\n');
}

// Набор иконок: apple — RGB без скруглений; any — RGBA со скруглением; maskable — RGB, рисунок в safe zone 80%
const ICONS = [
  { file: 'apple-touch-icon.png', size: 180, rounded: false, alpha: false, scale: 1 },
  { file: 'icon-192.png', size: 192, rounded: true, alpha: true, scale: 1 },
  { file: 'icon-512.png', size: 512, rounded: true, alpha: true, scale: 1 },
  { file: 'icon-maskable-512.png', size: 512, rounded: false, alpha: false, scale: 0.8 }
];

function main() {
  const fs = require('node:fs');
  const path = require('node:path');
  const outDir = path.join(__dirname, '..', 'icons');
  fs.mkdirSync(outDir, { recursive: true });
  for (const ic of ICONS) {
    const png = encodePng(ic.size, ic.size, render(ic.size, ic), { alpha: ic.alpha });
    fs.writeFileSync(path.join(outDir, ic.file), png);
    process.stdout.write('icons/' + ic.file + ' ' + ic.size + '×' + ic.size + ' ' + png.length + ' байт\n');
  }
  fs.writeFileSync(path.join(outDir, 'icon.svg'), svgSource());
  process.stdout.write('icons/icon.svg\n');
}

module.exports = { encodePng: encodePng, render: render };

if (require.main === module) main();
