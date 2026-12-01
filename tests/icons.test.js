'use strict';
// Тесты tools/make-icons.js. Зафиксированный контракт:
//   * module.exports.encodePng(width, height, pixelBuffer, {alpha}) → Buffer PNG
//     (alpha:false/по умолчанию — RGB, 3 байта на пиксель, color type 2; alpha:true — RGBA, color type 6);
//   * при require() побочных эффектов нет; при запуске напрямую (require.main === module) скрипт
//     самодостаточен (только node-builtins) и пишет в <папка скрипта>/../icons:
//     apple-touch-icon.png (180×180 RGB), icon-192.png, icon-512.png, icon-maskable-512.png.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const { ROOT } = require('./helpers/fixtures.js');

const SCRIPT = path.join(ROOT, 'tools', 'make-icons.js');
const SIG = '89504e470d0a1a0a';

function parsePng(buf) {
  assert.equal(buf.subarray(0, 8).toString('hex'), SIG, 'сигнатура PNG');
  const chunks = [];
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString('ascii');
    const data = buf.subarray(off + 8, off + 8 + len);
    const crc = buf.readUInt32BE(off + 8 + len);
    chunks.push({ type, data, crc, crcCalc: zlib.crc32(buf.subarray(off + 4, off + 8 + len)) >>> 0 });
    off += 12 + len;
  }
  assert.equal(off, buf.length, 'нет лишних байт после последнего чанка');
  const ih = chunks[0].data;
  const info = { w: ih.readUInt32BE(0), h: ih.readUInt32BE(4), depth: ih[8], colorType: ih[9], compression: ih[10], filter: ih[11], interlace: ih[12] };
  return { chunks, info };
}

// Декодер без интерлейса, 8 бит: возвращает Buffer пикселей (w*h*bpp).
function decode(buf) {
  const { chunks, info } = parsePng(buf);
  const bpp = info.colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)));
  const stride = info.w * bpp;
  assert.equal(raw.length, info.h * (1 + stride), 'размер распакованных IDAT');
  const out = Buffer.alloc(info.h * stride);
  for (let y = 0; y < info.h; y++) {
    const ft = raw[y * (1 + stride)];
    assert.ok(ft <= 4, 'фильтр строки ' + y + ' = ' + ft);
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (1 + stride) + 1 + x];
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      let p;
      if (ft === 0) p = 0;
      else if (ft === 1) p = a;
      else if (ft === 2) p = b;
      else if (ft === 3) p = (a + b) >> 1;
      else {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = (v + p) & 255;
    }
  }
  return { info, pixels: out, bpp };
}

function gradient(w, h, bpp) {
  const b = Buffer.alloc(w * h * bpp);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * bpp;
    b[i] = (x * 255 / Math.max(1, w - 1)) | 0;
    b[i + 1] = (y * 255 / Math.max(1, h - 1)) | 0;
    b[i + 2] = ((x * y) % 256);
    if (bpp === 4) b[i + 3] = (x * 7 + y * 3) % 256;
  }
  return b;
}

test('make-icons.js экспортирует encodePng', () => {
  const mod = require(SCRIPT);
  assert.equal(typeof mod.encodePng, 'function');
});

test('encodePng RGB: сигнатура, порядок чанков IHDR → IDAT+ → IEND, поля IHDR', () => {
  const { encodePng } = require(SCRIPT);
  const png = encodePng(3, 2, gradient(3, 2, 3), { alpha: false });
  assert.ok(Buffer.isBuffer(png));
  const { chunks, info } = parsePng(png);
  assert.equal(chunks[0].type, 'IHDR');
  assert.equal(chunks[0].data.length, 13);
  assert.equal(chunks[chunks.length - 1].type, 'IEND');
  assert.equal(chunks[chunks.length - 1].data.length, 0);
  assert.ok(chunks.slice(1, -1).length >= 1 && chunks.slice(1, -1).every((c) => c.type === 'IDAT'));
  assert.deepEqual(info, { w: 3, h: 2, depth: 8, colorType: 2, compression: 0, filter: 0, interlace: 0 });
});

test('encodePng RGBA (alpha:true): color type 6', () => {
  const { encodePng } = require(SCRIPT);
  const { info } = parsePng(encodePng(4, 4, gradient(4, 4, 4), { alpha: true }));
  assert.equal(info.colorType, 6);
  assert.equal(info.depth, 8);
});

test('encodePng: без опций — RGB (alpha по умолчанию false)', () => {
  const { encodePng } = require(SCRIPT);
  assert.equal(parsePng(encodePng(2, 2, gradient(2, 2, 3))).info.colorType, 2);
});

test('encodePng: CRC каждого чанка корректен (zlib.crc32), IEND CRC = AE426082', () => {
  const { encodePng } = require(SCRIPT);
  const { chunks } = parsePng(encodePng(16, 16, gradient(16, 16, 3), { alpha: false }));
  for (const c of chunks) assert.equal(c.crc, c.crcCalc, 'CRC чанка ' + c.type);
  assert.equal(chunks[chunks.length - 1].crc, 0xAE426082);
});

test('encodePng: IDAT распаковывается и пиксели восстанавливаются без потерь (RGB 16×16)', () => {
  const { encodePng } = require(SCRIPT);
  const px = gradient(16, 16, 3);
  const d = decode(encodePng(16, 16, px, { alpha: false }));
  assert.deepEqual(d.pixels, px);
});

test('encodePng: пиксели восстанавливаются без потерь (RGBA 7×5, нечётные размеры)', () => {
  const { encodePng } = require(SCRIPT);
  const px = gradient(7, 5, 4);
  const d = decode(encodePng(7, 5, px, { alpha: true }));
  assert.deepEqual(d.pixels, px);
});

test('encodePng: 1×1 и крупное изображение 180×180', () => {
  const { encodePng } = require(SCRIPT);
  assert.deepEqual(decode(encodePng(1, 1, Buffer.from([10, 20, 30]), { alpha: false })).pixels, Buffer.from([10, 20, 30]));
  const px = gradient(180, 180, 3);
  assert.deepEqual(decode(encodePng(180, 180, px, { alpha: false })).pixels, px);
});

test('encodePng: неверный размер буфера → throw', () => {
  const { encodePng } = require(SCRIPT);
  assert.throws(() => encodePng(2, 2, Buffer.alloc(5), { alpha: false }));
  assert.throws(() => encodePng(2, 2, Buffer.alloc(12), { alpha: true }));
});

test('make-icons.js: require() не пишет файлов (побочных эффектов нет)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'poliglot-icons-req-'));
  fs.mkdirSync(path.join(tmp, 'tools'));
  fs.copyFileSync(SCRIPT, path.join(tmp, 'tools', 'make-icons.js'));
  execFileSync(process.execPath, ['-e', "require(require('path').join(process.argv[1],'tools','make-icons.js'))", tmp], { cwd: tmp });
  assert.equal(fs.existsSync(path.join(tmp, 'icons')), false);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('make-icons.js при прямом запуске генерирует 4 PNG (самодостаточно, в ../icons)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'poliglot-icons-run-'));
  fs.mkdirSync(path.join(tmp, 'tools'));
  fs.copyFileSync(SCRIPT, path.join(tmp, 'tools', 'make-icons.js'));
  execFileSync(process.execPath, [path.join(tmp, 'tools', 'make-icons.js')], { cwd: tmp });
  const expect = { 'apple-touch-icon.png': 180, 'icon-192.png': 192, 'icon-512.png': 512, 'icon-maskable-512.png': 512 };
  for (const [name, size] of Object.entries(expect)) {
    const file = path.join(tmp, 'icons', name);
    assert.ok(fs.existsSync(file), 'не создан ' + name);
    const { chunks, info } = parsePng(fs.readFileSync(file));
    assert.equal(info.w, size, name);
    assert.equal(info.h, size, name);
    for (const c of chunks) assert.equal(c.crc, c.crcCalc, name + ' CRC ' + c.type);
    if (name === 'apple-touch-icon.png') assert.equal(info.colorType, 2, 'apple-touch-icon без альфы');
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('make-icons.js: apple-touch-icon — оранжевый градиент #F97316→#EA580C и чёрный сюрикен', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'poliglot-icons-px-'));
  fs.mkdirSync(path.join(tmp, 'tools'));
  fs.copyFileSync(SCRIPT, path.join(tmp, 'tools', 'make-icons.js'));
  execFileSync(process.execPath, [path.join(tmp, 'tools', 'make-icons.js')], { cwd: tmp });
  const { pixels, bpp } = decode(fs.readFileSync(path.join(tmp, 'icons', 'apple-touch-icon.png')));
  const dist = (i, r, g, b) => Math.hypot(pixels[i] - r, pixels[i + 1] - g, pixels[i + 2] - b);
  let nearStart = Infinity, nearEnd = Infinity, black = 0, white = 0;
  for (let i = 0; i < pixels.length; i += bpp) {
    nearStart = Math.min(nearStart, dist(i, 0xF9, 0x73, 0x16));
    nearEnd = Math.min(nearEnd, dist(i, 0xEA, 0x58, 0x0C));
    if (pixels[i] < 40 && pixels[i + 1] < 40 && pixels[i + 2] < 40) black++;
    if (pixels[i] > 240 && pixels[i + 1] > 240 && pixels[i + 2] > 240) white++;
  }
  const total = pixels.length / bpp;
  assert.ok(nearStart < 40, 'нет цвета начала градиента #F97316');
  assert.ok(nearEnd < 40, 'нет цвета конца градиента #EA580C');
  assert.ok(black > total * 0.05, 'чёрного (сюрикен) слишком мало: ' + black);
  assert.ok(black < total * 0.5, 'чёрного слишком много: ' + black);
  assert.ok(white < total * 0.01, 'белых пикселей быть не должно (рисунок чёрный)');
  fs.rmSync(tmp, { recursive: true, force: true });
});
