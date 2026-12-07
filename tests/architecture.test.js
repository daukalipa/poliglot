'use strict';
// Архитектурные инварианты (ARCHITECTURE.md §1–§13): статический анализ исходников, index.html, sw.js, manifest, иконок.
// Все файлы читаются лениво внутри тестов, чтобы каждая проверка падала отдельно.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT } = require('./helpers/fixtures.js');

const P = (...p) => path.join(ROOT, ...p);
const read = (...p) => fs.readFileSync(P(...p), 'utf8');
const exists = (rel) => fs.existsSync(P(rel)) && fs.statSync(P(rel)).isFile();
const norm = (p) => { const s = p.replace(/^\.\//, ''); return s === '' || s === '.' ? 'index.html' : s; };

function walk(dir) {
  const abs = P(dir);
  if (!fs.existsSync(abs)) return [];
  const out = [];
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(rel));
    else if (e.name.endsWith('.js')) out.push(rel);
  }
  return out.sort();
}
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
}
const LIB_MODULES = ['dates', 'format', 'ids', 'route', 'schema', 'validate', 'migrations', 'store', 'backup',
  'srs', 'deck', 'study', 'speech', 'swupdate'];
const DATA_FILES = ['a1', 'a2', 'b1', 'b2', 'c1'];
const UI_FILES = ['app', 'components', 'dom', 'platform', 'registry', 'router'];
const SCREEN_FILES = ['learn', 'levels', 'more', 'words'];
const ICON_FILES = ['icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/icon.svg'];
const ALL_JS = () => walk('js');
const stripNoise = stripComments;

// ---------- js/lib: чистая логика ----------
test('js/lib: присутствуют все ' + LIB_MODULES.length + ' модулей и js/version.js', () => {
  for (const m of LIB_MODULES) assert.ok(exists('js/lib/' + m + '.js'), 'нет js/lib/' + m + '.js');
  assert.ok(exists('js/version.js'));
  assert.equal(walk('js/lib').length, LIB_MODULES.length, 'в js/lib нет лишних файлов');
});

test('js/lib: нет document / window / localStorage / navigator', () => {
  const files = walk('js/lib');
  assert.ok(files.length > 0, 'js/lib пуст');
  for (const f of files) {
    const src = stripComments(read(f));
    for (const w of ['document', 'window', 'localStorage', 'navigator']) {
      assert.equal(new RegExp('\\b' + w + '\\b').test(src), false, f + ': запрещено ' + w);
    }
  }
});

test('js/lib: нет Date.now() и new Date() без аргументов (время передаётся параметрами)', () => {
  const files = walk('js/lib');
  assert.ok(files.length > 0, 'js/lib пуст');
  for (const f of files) {
    const src = stripComments(read(f));
    assert.equal(/\bDate\.now\s*\(/.test(src), false, f + ': Date.now()');
    assert.equal(/new\s+Date\s*\(\s*\)/.test(src), false, f + ': new Date()');
  }
});

test('js/lib: UMD-шаблон — "use strict" и ветка module.exports / root.Poliglot', () => {
  const files = walk('js/lib');
  assert.ok(files.length > 0, 'js/lib пуст');
  for (const f of files) {
    const src = read(f);
    assert.match(src, /['"]use strict['"]/, f);
    assert.match(src, /module\.exports/, f);
    assert.match(src, /\.Poliglot\b/, f);
  }
});

test('js/data: ровно a1,a2,b1,b2,c1; UMD — use strict, module.exports, Poliglot.data[level]', () => {
  const files = walk('js/data');
  assert.deepEqual(files, DATA_FILES.map((f) => 'js/data/' + f + '.js'));
  for (const f of files) {
    const src = read(f);
    assert.match(src, /['"]use strict['"]/, f);
    assert.match(src, /module\.exports/, f);
    assert.match(src, /\.Poliglot\b/, f);
    assert.match(src, /\.data\b/, f);
    // строковые литералы (слова словаря, например «window») не проверяются — ищем только обращения в коде
    const code = stripComments(src).replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
    assert.equal(/\b(document|window|localStorage|navigator)\b/.test(code), false, f);
  }
});

test('js/data: каждая запись словаря начинается с новой строки с «{» (соглашение формата)', () => {
  for (const f of walk('js/data')) {
    const lines = read(f).split('\n').filter((l) => /\ben\s*:/.test(l));
    assert.ok(lines.length >= 150, f);
    for (const l of lines) assert.match(l, /^\s*\{/, f + ': ' + l.slice(0, 40));
  }
});

test('js/ui: ровно 6 файлов + js/ui/screens: ровно levels, learn, words, more', () => {
  const ui = walk('js/ui').filter((f) => !f.startsWith('js/ui/screens/'));
  assert.deepEqual(ui, UI_FILES.map((f) => 'js/ui/' + f + '.js'));
  assert.deepEqual(walk('js/ui/screens'), SCREEN_FILES.map((f) => 'js/ui/screens/' + f + '.js'));
});

test('js/**: никаких следов Damu (namespace полностью заменён) и терминов чужой франшизы', () => {
  for (const f of ALL_JS().concat(['sw.js'])) {
    const src = stripComments(read(f));
    assert.equal(/damu/i.test(src), false, f + ': остался Damu');
    assert.equal(/naruto|sasuke|konoha|sharingan|akatsuki|hokage|rasengan/i.test(src), false, f + ': термин франшизы');
  }
  for (const f of ['index.html', 'manifest.webmanifest', 'css/app.css']) {
    const src = read(f);
    assert.equal(/damu/i.test(src), false, f + ': остался Damu');
    assert.equal(/naruto|sasuke|konoha|sharingan|akatsuki|hokage|rasengan/i.test(src), false, f + ': термин франшизы');
  }
});

test('js/ui: иконки динамика и огня — SVG из спрайта, не эмодзи', () => {
  for (const f of walk('js/ui')) {
    const src = read(f);
    assert.equal(/[\u{1F50A}\u{1F525}\u{1F508}\u{1F509}]/u.test(src), false, f + ': эмодзи вместо SVG');
  }
});

test('версия: APP_VERSION — semver x.y.z, CACHE_VERSION === "poliglot-" + APP_VERSION (без хардкода номера)', () => {
  const v = require('../js/version.js').APP_VERSION;
  assert.match(v, /^\d+\.\d+\.\d+$/);
  assert.equal(loadSw().ctx.CACHE_VERSION, 'poliglot-' + v);
});

// ---------- js/**: запрещённые API ----------
test('js/**: нет innerHTML / outerHTML / insertAdjacentHTML / document.write / eval( / new Function', () => {
  const files = walk('js');
  assert.ok(files.length >= LIB_MODULES.length, 'js/ пуст');
  const bad = [
    [/\binnerHTML\b/, 'innerHTML'], [/\bouterHTML\b/, 'outerHTML'], [/\binsertAdjacentHTML\b/, 'insertAdjacentHTML'],
    [/\bdocument\s*\.\s*write(ln)?\s*\(/, 'document.write'], [/\beval\s*\(/, 'eval('], [/\bnew\s+Function\b/, 'new Function']
  ];
  for (const f of files) {
    const src = stripComments(read(f));
    for (const [re, name] of bad) assert.equal(re.test(src), false, f + ': ' + name);
  }
});

test('js/**: нет ES-модулей (строки, начинающиеся с import / export)', () => {
  const files = walk('js');
  assert.ok(files.length >= LIB_MODULES.length, 'js/ пуст');
  for (const f of files) {
    assert.equal(/^\s*(import|export)\s/m.test(stripComments(read(f))), false, f);
  }
});

// ---------- index.html ----------
test('index.html: нет type="module", inline-скриптов с содержимым и <style>', () => {
  const html = read('index.html');
  assert.equal(/type\s*=\s*["']module["']/i.test(html), false);
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m, n = 0;
  while ((m = re.exec(html))) {
    n++;
    assert.match(m[1], /\bsrc\s*=/i, 'inline-скрипт без src');
    assert.equal(m[2].trim(), '', 'внутри <script src> не должно быть кода');
  }
  assert.ok(n > 0);
  assert.equal(/<style\b/i.test(html), false, 'inline <style> запрещён CSP');
});

test('index.html: нет on*-атрибутов и inline style=""', () => {
  const html = read('index.html');
  const tags = html.match(/<[a-zA-Z][^>]*>/g) || [];
  assert.ok(tags.length > 0);
  for (const t of tags) {
    const stripped = t.replace(/"[^"]*"|'[^']*'/g, '""');
    assert.equal(/\son[a-z]+\s*=/i.test(stripped), false, 'on*-атрибут: ' + t);
    assert.equal(/\sstyle\s*=/i.test(stripped), false, 'inline style: ' + t);
  }
});

test('index.html: все <script src> — относительные, defer, существуют на диске', () => {
  const html = read('index.html');
  const re = /<script\b([^>]*)>/gi;
  let m, n = 0;
  while ((m = re.exec(html))) {
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(m[1]);
    if (!src) continue;
    n++;
    assert.equal(/^(\/|[a-z]+:)/i.test(src[1]), false, 'не относительный путь: ' + src[1]);
    assert.match(m[1], /\bdefer\b/i, 'нет defer: ' + src[1]);
    assert.ok(exists(norm(src[1])), 'нет файла ' + src[1]);
  }
  assert.equal(n, 30, 'version + 14 lib + 5 data + 5 ui + 4 screens + app');
});

test('index.html: CSP meta по ARCHITECTURE §11, без unsafe-inline/unsafe-eval', () => {
  const html = read('index.html');
  const m = /<meta\b[^>]*http-equiv\s*=\s*["']Content-Security-Policy["'][^>]*>/i.exec(html);
  assert.ok(m, 'нет CSP meta');
  const c = /content\s*=\s*"([^"]*)"/i.exec(m[0]) || /content\s*=\s*'([^']*)'/i.exec(m[0]);
  assert.ok(c, 'нет content у CSP');
  const csp = c[1].replace(/\s+/g, ' ');
  for (const d of ["default-src 'self' file:", "script-src 'self' file:", "style-src 'self' file:", "img-src 'self' file: data: blob:",
    "connect-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
    "frame-src 'none'", "worker-src 'self'", "manifest-src 'self' file:"]) {
    assert.ok(csp.includes(d), 'нет директивы: ' + d);
  }
  assert.equal(/unsafe-(inline|eval)/.test(csp), false);
});

test('index.html: iOS-мета (viewport-fit=cover, standalone, title, два theme-color), manifest и apple-touch-icon', () => {
  const html = read('index.html');
  assert.match(html, /<meta[^>]*name\s*=\s*["']viewport["'][^>]*viewport-fit=cover/i);
  assert.match(html, /<meta[^>]*name\s*=\s*["']apple-mobile-web-app-capable["'][^>]*content\s*=\s*["']yes["']/i);
  assert.match(html, /<meta[^>]*name\s*=\s*["']apple-mobile-web-app-title["'][^>]*content\s*=\s*["']Poliglot["']/i);
  assert.match(html, /<meta[^>]*name\s*=\s*["']apple-mobile-web-app-status-bar-style["'][^>]*content\s*=\s*["']default["']/i);
  assert.equal((html.match(/<meta[^>]*name\s*=\s*["']theme-color["'][^>]*media\s*=\s*["'][^"']*prefers-color-scheme/gi) || []).length, 2);
  assert.match(html, /<meta[^>]*name\s*=\s*["']color-scheme["'][^>]*light dark/i);
  assert.match(html, /<link[^>]*rel\s*=\s*["']manifest["'][^>]*href\s*=\s*["'](\.\/)?manifest\.webmanifest["']/i);
  assert.match(html, /<link[^>]*rel\s*=\s*["']apple-touch-icon["'][^>]*href\s*=\s*["'](\.\/)?icons\/apple-touch-icon\.png["']/i);
  assert.match(html, /<link[^>]*rel\s*=\s*["']stylesheet["'][^>]*href\s*=\s*["'](\.\/)?css\/app\.css["']/i);
});

// ---------- sw.js ----------
function loadSw(opts) {
  opts = opts || {};
  const listeners = {};
  // matchCalls — вызовы match у кэша, открытого через caches.open (в нём и должен идти поиск, L2);
  // globalMatchCalls — глобальный caches.match (на общем origin запрещён: может отдать чужой кэш)
  const rec = { skipWaiting: 0, claim: 0, deleted: [], opened: [], added: null, matchCalls: [], matchCaches: [], globalMatchCalls: [] };
  const names = opts.cacheNames || [];
  const ctx = {
    console: console, URL: URL, Promise: Promise, Response: typeof Response === 'undefined' ? undefined : Response,
    location: { origin: 'http://localhost', href: 'http://localhost/' },
    registration: { scope: 'http://localhost/' },
    addEventListener: (t, fn) => { listeners[t] = fn; },
    skipWaiting: () => { rec.skipWaiting++; return Promise.resolve(); },
    clients: { claim: () => { rec.claim++; return Promise.resolve(); }, matchAll: () => Promise.resolve([]) },
    caches: {
      keys: () => Promise.resolve(names.slice()),
      delete: (k) => { rec.deleted.push(k); return Promise.resolve(true); },
      open: (n) => {
        rec.opened.push(n);
        return Promise.resolve({
          addAll: (a) => { rec.added = a; return Promise.resolve(); },
          put: () => Promise.resolve(),
          match: (req, o) => { rec.matchCalls.push([req, o]); rec.matchCaches.push(n); return Promise.resolve({ tag: 'cached' }); }
        });
      },
      match: (req, o) => { rec.globalMatchCalls.push([req, o]); return Promise.resolve({ tag: 'global' }); }
    }
  };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('sw.js'), ctx, { filename: 'sw.js' });
  return { ctx: ctx, listeners: listeners, rec: rec };
}
const evt = (extra) => { const e = Object.assign({ p: null, waitUntil(p) { e.p = p; }, respondWith(p) { e.responded = true; e.resp = p; } }, extra); return e; };

test('sw.js: CACHE_VERSION === "poliglot-" + APP_VERSION', () => {
  const { ctx } = loadSw();
  assert.equal(ctx.CACHE_VERSION, 'poliglot-' + require('../js/version.js').APP_VERSION);
});

test('sw.js: ASSETS — массив без дублей, каждый пункт существует на диске', () => {
  const { ctx } = loadSw();
  assert.ok(Array.isArray(ctx.ASSETS) && ctx.ASSETS.length > 0);
  const n = ctx.ASSETS.map(norm);
  assert.equal(new Set(n).size, n.length, 'дубли в ASSETS');
  for (const a of n) assert.ok(exists(a), 'ASSETS: нет файла ' + a);
});

test('sw.js: ASSETS — ровно 38 путей без «./»; совпадают с файлами приложения на диске', () => {
  const { ctx } = loadSw();
  const raw = Array.from(ctx.ASSETS);
  assert.equal(raw.length, 38);
  for (const a of raw) assert.equal(/^\.\/?$|^\.\//.test(a), false, "'./' не должен быть в ASSETS: " + a);
  const expected = ['index.html', 'manifest.webmanifest', 'css/app.css'].concat(ICON_FILES, walk('js')).sort();
  assert.equal(expected.length, 38, 'на диске должно быть ровно 38 файлов приложения');
  assert.deepEqual(raw.slice().sort(), expected);
});

test('sw.js: ASSETS содержат index.html, manifest, css, иконки и НЕ содержат tests/tools/package.json/README/_docs', () => {
  const { ctx } = loadSw();
  const n = ctx.ASSETS.map(norm);
  for (const a of ['index.html', 'manifest.webmanifest', 'css/app.css'].concat(ICON_FILES)) assert.ok(n.includes(a), 'нет в ASSETS: ' + a);
  for (const a of n) assert.equal(/^(tests|tools|_docs)\/|^package\.json$|readme/i.test(a), false, 'лишнее в ASSETS: ' + a);
});

test('sw.js: каждый <script src> из index.html и каждый js-файл на диске есть в ASSETS', () => {
  const { ctx } = loadSw();
  const n = ctx.ASSETS.map(norm);
  const html = read('index.html');
  const re = /<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi;
  let m;
  const srcs = [];
  while ((m = re.exec(html))) srcs.push(norm(m[1]));
  for (const s of srcs) assert.ok(n.includes(s), 'нет в ASSETS: ' + s);
  for (const f of walk('js')) assert.ok(n.includes(f), 'js-файл вне ASSETS: ' + f);
  for (const f of walk('js')) assert.ok(srcs.includes(f), 'js-файл не подключён в index.html: ' + f);
});

test('sw.js: install не вызывает skipWaiting, открывает кэш CACHE_VERSION и предкеширует ASSETS', async () => {
  const { ctx, listeners, rec } = loadSw();
  const e = evt();
  listeners.install(e);
  await e.p;
  assert.equal(rec.skipWaiting, 0, 'авто-skipWaiting запрещён');
  assert.deepEqual(rec.opened, [ctx.CACHE_VERSION]);
  assert.equal(rec.added.length, ctx.ASSETS.length);
});

test('sw.js: activate удаляет только старые версии poliglot-x.y.z, НЕ трогает damu-1.0.0 и прочие кэши origin, вызывает clients.claim', async () => {
  const cur = loadSw().ctx.CACHE_VERSION;
  const s = loadSw({ cacheNames: ['poliglot-0.9.0', 'poliglot-0.10.12', 'poliglot-old', 'poliglot-de-1', cur, 'damu-1.0.0', 'damu-0.9.0', 'other-cache', 'workbox-x'] });
  const e = evt();
  s.listeners.activate(e);
  await e.p;
  assert.deepEqual(s.rec.deleted.sort(), ['poliglot-0.10.12', 'poliglot-0.9.0']);
  assert.equal(s.rec.deleted.includes('damu-1.0.0'), false, 'кэш Damu на общем origin удалён');
  assert.equal(s.rec.deleted.includes('poliglot-de-1'), false, 'poliglot-de-1 (соседнее приложение с похожим префиксом) удалён');
  assert.equal(s.rec.deleted.includes(cur), false);
  assert.equal(s.rec.claim, 1);
});

test('sw.js: сообщение SKIP_WAITING вызывает skipWaiting, прочие — нет', () => {
  const { listeners, rec } = loadSw();
  listeners.message({ data: 'OTHER' });
  assert.equal(rec.skipWaiting, 0);
  listeners.message({ data: 'SKIP_WAITING' });
  assert.equal(rec.skipWaiting, 1);
});

test('sw.js: fetch — не-GET и cross-origin не перехватываются', () => {
  const { listeners } = loadSw();
  const post = evt({ request: { method: 'POST', url: 'http://localhost/x', mode: 'cors' } });
  listeners.fetch(post);
  assert.equal(post.responded, undefined);
  const cross = evt({ request: { method: 'GET', url: 'https://example.com/x.js', mode: 'cors' } });
  listeners.fetch(cross);
  assert.equal(cross.responded, undefined);
});

test('sw.js: fetch — навигация отдаёт кэшированный index.html', async () => {
  const { listeners, rec } = loadSw();
  const nav = evt({ request: { method: 'GET', url: 'http://localhost/some/path', mode: 'navigate' } });
  listeners.fetch(nav);
  assert.equal(nav.responded, true);
  assert.deepEqual(await nav.resp, { tag: 'cached' });
  const first = rec.matchCalls[0][0];
  assert.ok(String(first && first.url ? first.url : first).includes('index.html'));
});

test('sw.js: fetch — ресурсы ищутся в кэше с ignoreSearch', async () => {
  const { listeners, rec } = loadSw();
  const r = evt({ request: { method: 'GET', url: 'http://localhost/js/lib/dates.js?v=2', mode: 'no-cors' } });
  listeners.fetch(r);
  assert.equal(r.responded, true);
  assert.deepEqual(await r.resp, { tag: 'cached' });
  assert.equal(rec.matchCalls[0][1] && rec.matchCalls[0][1].ignoreSearch, true);
});

test('sw.js: fetch — поиск только в своём кэше CACHE_VERSION, глобальный caches.match не используется (общий origin)', async () => {
  const { ctx, listeners, rec } = loadSw();
  const nav = evt({ request: { method: 'GET', url: 'http://localhost/', mode: 'navigate' } });
  listeners.fetch(nav);
  await nav.resp;
  const r = evt({ request: { method: 'GET', url: 'http://localhost/css/app.css', mode: 'no-cors' } });
  listeners.fetch(r);
  await r.resp;
  assert.deepEqual(rec.globalMatchCalls, []);
  assert.deepEqual(rec.matchCaches, [ctx.CACHE_VERSION, ctx.CACHE_VERSION]);
  assert.equal(rec.matchCalls[0][1] && rec.matchCalls[0][1].ignoreSearch, true);
  assert.equal(/\bcaches\.match\s*\(/.test(stripComments(read('sw.js'))), false);
});

test('sw.js: регистрация SW только при isSecureContext && http(s) — условие есть в исходниках приложения', () => {
  const files = walk('js/ui');
  assert.ok(files.length > 0, 'js/ui пуст');
  const src = files.map((f) => read(f)).join('\n');
  assert.match(src, /isSecureContext/);
  assert.match(src, /https\?|http:|https:/);
  assert.match(src, /serviceWorker/);
});

// ---------- manifest и иконки ----------
function ihdr(file) {
  const b = fs.readFileSync(P(file));
  assert.equal(b.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', file + ': не PNG');
  assert.equal(b.subarray(12, 16).toString('ascii'), 'IHDR');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), depth: b[24], colorType: b[25] };
}

test('manifest.webmanifest: валидный JSON, обязательные поля PWA', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.short_name, 'Poliglot');
  assert.ok(m.name);
  for (const k of ['id', 'start_url', 'scope']) assert.equal(m[k], './', k);
  assert.equal(m.display, 'standalone');
  assert.equal(m.orientation, 'portrait');
  assert.equal(m.lang, 'ru');
  assert.match(m.background_color, /^#[0-9a-f]{3,8}$/i);
  assert.match(m.theme_color, /^#[0-9a-f]{3,8}$/i);
});

test('manifest.webmanifest: иконки 192, 512 и maskable-512; пути относительные, файлы есть, IHDR совпадает с sizes', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.ok(Array.isArray(m.icons) && m.icons.length >= 3);
  for (const ic of m.icons) {
    assert.equal(/^(\/|[a-z]+:)/i.test(ic.src), false, 'не относительный путь: ' + ic.src);
    const rel = norm(ic.src);
    assert.ok(exists(rel), 'нет файла ' + rel);
    assert.equal(ic.type, 'image/png');
    const [w, h] = ic.sizes.split('x').map(Number);
    const d = ihdr(rel);
    assert.equal(d.w, w, rel + ' ширина');
    assert.equal(d.h, h, rel + ' высота');
  }
  assert.ok(m.icons.some((i) => i.sizes === '192x192' && !/maskable/.test(i.purpose || '')));
  assert.ok(m.icons.some((i) => i.sizes === '512x512' && !/maskable/.test(i.purpose || '')));
  assert.ok(m.icons.some((i) => i.sizes === '512x512' && /maskable/.test(i.purpose || '')));
});

test('apple-touch-icon.png: 180×180, 8 бит, color type 2 (RGB, без альфы)', () => {
  const d = ihdr('icons/apple-touch-icon.png');
  assert.equal(d.w, 180);
  assert.equal(d.h, 180);
  assert.equal(d.depth, 8);
  assert.equal(d.colorType, 2);
});

test('icons: icon.svg, icon-192/512/maskable-512 на месте с нужными размерами; tools/make-icons.js существует', () => {
  assert.ok(exists('icons/icon.svg'));
  assert.ok(exists('tools/make-icons.js'));
  assert.ok(exists('tools/serve.js'));
  assert.equal(ihdr('icons/icon-192.png').w, 192);
  assert.equal(ihdr('icons/icon-512.png').w, 512);
  assert.equal(ihdr('icons/icon-maskable-512.png').w, 512);
});

// ---------- package.json ----------
test('package.json: type commonjs, без зависимостей, скрипты test/test:tz/icons/serve/dict:lock', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.name, 'poliglot');
  assert.equal(pkg.type, 'commonjs');
  assert.equal(pkg.private, true);
  assert.equal(Object.keys(pkg.dependencies || {}).length, 0);
  assert.equal(Object.keys(pkg.devDependencies || {}).length, 0);
  for (const s of ['test', 'test:tz', 'icons', 'serve', 'dict:lock']) assert.ok(pkg.scripts[s], 'нет скрипта ' + s);
  assert.match(pkg.scripts['test:tz'], /TZ=Europe\/Berlin/);
  assert.equal(pkg.scripts['dict:lock'], 'node tools/dict-lock.js');
  assert.ok(exists('tools/dict-lock.js'));
});

test('проектные файлы: .nojekyll, .gitignore (poliglot-*.json, .DS_Store, node_modules/), README с публичным адресом', () => {
  assert.ok(exists('.nojekyll'));
  const gi = read('.gitignore');
  for (const l of ['poliglot-*.json', '.DS_Store', 'node_modules/']) assert.ok(gi.split('\n').map((x) => x.trim()).includes(l), '.gitignore: ' + l);
  assert.ok(read('README.md').includes('https://daukalipa.github.io/poliglot/'));
});

test('package.json: скрипт test реально находит tests/*.test.js (не директорию)', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.scripts.test, /tests\/\*\.test\.js/);
});

// ---------- 8.1: защитные инварианты UI ----------
test('app.js: защита от встраивания во фрейм — проверка top !== self до рендера', () => {
  const src = stripComments(read('js/ui/app.js'));
  assert.match(src, /\.top\s*!==\s*[a-z.]*self/);
  const boot = src.slice(src.indexOf('function boot()'));
  assert.ok(boot.indexOf('isFramed()') >= 0 && boot.indexOf('isFramed()') < boot.indexOf('createStorage'), 'проверка фрейма до createStorage');
});

test('dom.js: белые списки атрибутов проверяются через hasOwnProperty, а не in/[]', () => {
  const src = stripComments(read('js/ui/dom.js'));
  assert.equal(/\bin\s+(PROPS|ATTRS|SVG_ATTRS)\b/.test(src), false);
  assert.equal(/SVG_ATTRS\[/.test(src), false);
  assert.match(src, /hasOwnProperty/);
});

// ---------- речь: правила адаптера в platform.js (ARCHITECTURE §12) ----------
test('platform.js: речевой адаптер — en-US, без явного выбора voice, cancel только при speaking/pending, voiceschanged, stop в фон', () => {
  const src = stripComments(read('js/ui/platform.js'));
  assert.match(src, /speechSynthesis/);
  assert.match(src, /SpeechSynthesisUtterance/);
  assert.match(src, /\.lang\s*=/, 'utterance.lang задаётся');
  assert.equal(/\.voice\s*=/.test(src), false, 'voice выставлять нельзя');
  assert.match(src, /voiceschanged/);
  assert.match(src, /\.speaking/);
  assert.match(src, /\.pending/);
  assert.match(src, /visibilitychange|pagehide/, 'stop() при уходе в фон');
  for (const m of ['init', 'available', 'speak', 'stop']) assert.match(src, new RegExp('\\b' + m + '\\b'), 'адаптер: ' + m);
});

test('learn.js: карточка — div role="button", кнопка речи вне карточки (в .scene) и со stopPropagation', () => {
  const src = stripComments(read('js/ui/screens/learn.js'));
  assert.match(src, /role['"]?\s*:\s*['"]button['"]/);
  assert.match(src, /stopPropagation/);
  // Кнопка не вложена в div role="button": scrollCard её не строит, она — сосед карточки в .scene
  const start = src.indexOf('function scrollCard(');
  assert.ok(start >= 0, 'нет scrollCard');
  const body = src.slice(start, src.indexOf('\n  function ', start + 1));
  assert.equal(/speakButton\s*\(/.test(body), false, 'speakButton внутри scrollCard (вложенная интерактивность)');
  assert.match(src, /'scene'[^\n]*\}\s*,\s*cardEl\s*,\s*speak\b/, 'динамик — сосед карточки в .scene');
});

test('css: динамик скрыт на обороте; .card-tag центрируется без transform; лицо с translateZ(1px)', () => {
  const css = read('css/app.css');
  assert.match(css, /\.scroll-card\.is-flipped\s*~\s*\.speak-btn\s*\{[^}]*visibility:\s*hidden/);
  const tag = /\.card-tag\s*\{([^}]*)\}/.exec(css);
  assert.ok(tag, 'нет .card-tag');
  assert.equal(/(^|[\s;])transform\s*:/.test(tag[1]), false, '.card-tag не должен использовать transform');
  assert.match(css, /\.face-front\s*\{[^}]*translateZ\(1px\)/);
});

// ---------- 1.1.0 ----------
test('1.1.0: APP_VERSION = 1.1.0, CACHE_VERSION = poliglot-1.1.0', () => {
  assert.equal(require('../js/version.js').APP_VERSION, '1.1.0');
  assert.equal(loadSw().ctx.CACHE_VERSION, 'poliglot-1.1.0');
});

test('1.1.0: ASSETS по-прежнему 38 — новых файлов нет (логика в существующих модулях)', () => {
  assert.equal(Array.from(loadSw().ctx.ASSETS).length, 38);
  assert.equal(walk('js').length + 3 + ICON_FILES.length, 38);
});

test('1.1.0: learn.js — свайпы на Pointer Events (pointerdown/move/up/cancel), без touch*/mouse* событий', () => {
  const src = stripComments(read('js/ui/screens/learn.js'));
  for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) assert.match(src, new RegExp(ev), 'нет ' + ev);
  assert.equal(/['"](touchstart|touchmove|touchend|mousedown|mousemove|mouseup)['"]/.test(src), false, 'touch/mouse события вместо Pointer Events');
});

test('1.1.0: learn.js — клавиши ← / → на обороте, общий answer, reduced-motion', () => {
  const src = stripComments(read('js/ui/screens/learn.js'));
  assert.match(src, /ArrowLeft/);
  assert.match(src, /ArrowRight/);
  assert.match(src, /prefers-reduced-motion/);
  assert.match(src, /\banswer\s*\(/);
});

test('1.1.0: css — touch-action: pan-y у обёртки карточки (вертикальная прокрутка не блокируется)', () => {
  const css = read('css/app.css');
  assert.match(css, /touch-action\s*:\s*pan-y/);
  assert.equal(/touch-action\s*:\s*none/.test(css), false, 'touch-action: none блокирует прокрутку страницы');
});

test('1.1.0: learn.js — направление карточки (ru-en, settings.direction)', () => {
  const src = stripComments(read('js/ui/screens/learn.js'));
  assert.match(src, /ru-en/);
  assert.match(src, /direction/);
});

test('1.1.0: more.js — настройка направления карточек', () => {
  const src = stripComments(read('js/ui/screens/more.js'));
  assert.match(src, /direction/);
  assert.match(src, /Направление карточек/);
});

test('1.1.0: words.js — «Вставить списком», маршрут bulk, parseWordList и splitDuplicates', () => {
  const src = stripComments(read('js/ui/screens/words.js'));
  assert.match(src, /Вставить списком/);
  assert.match(src, /bulk/);
  assert.match(src, /parseWordList/);
  assert.match(src, /splitDuplicates/);
});

test('1.1.0: «Вставить списком» — id своих слов через ids.makeId w', () => {
  const src = stripComments(read('js/ui/screens/words.js'));
  assert.match(src, /makeId\(\s*['"]w['"]/);
});

test('1.1.0: .view — overflow-x: clip (без горизонтальной прокрутки при полёте карточки); у цепочки 3D-сцены нет hidden/auto/scroll', () => {
  const css = read('css/app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  css.replace(/([^{}]+)\{([^{}]*)\}/g, (m, sel, body) => { rules.push({ sel: sel.trim(), body: body }); return m; });
  const view = rules.find((r) => r.sel === '.view');
  assert.ok(view, 'правило .view');
  assert.match(view.body, /overflow-x:\s*clip/);
  // Предки и сама цепочка 3D: .view → .page → .page-content → .card-enter → .swipe → .scene → .scroll-card
  const chain = ['.view', '.page', '.page-compact', '.page-learn', '.page-content', '.card-enter', '.swipe', '.scene', '.scroll-card'];
  for (const r of rules) {
    const sels = r.sel.split(',').map((s) => s.trim());
    const hit = sels.some((s) => chain.some((c) => s === c || s.startsWith(c + '.') || s.startsWith(c + ':')));
    if (!hit) continue;
    assert.doesNotMatch(r.body, /overflow(-[xy])?\s*:\s*(hidden|auto|scroll)/, r.sel + ': overflow сплющит 3D-переворот');
    assert.doesNotMatch(r.body, /(^|[;\s])filter\s*:/, r.sel + ': filter сплющит 3D-переворот');
  }
});
