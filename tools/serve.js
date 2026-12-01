'use strict';
// Статический сервер для проверки PWA/service worker на localhost (secure context).
// Запуск: node tools/serve.js [порт]  (или PORT=8080). Без зависимостей, только node:*.
// POLIGLOT_BASE=/poliglot/ — приложение отдаётся из подкаталога, как на GitHub Pages (https://<user>.github.io/poliglot/);
// по умолчанию '/'.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = fs.realpathSync(path.resolve(__dirname, '..'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ics': 'text/calendar; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

// Путь запроса → файл внутри ROOT (null, если выходит за пределы или скрытый)
function resolveFile(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0].split('#')[0]); } catch (e) { return null; }
  if (p.indexOf('\0') >= 0) return null;
  const abs = path.resolve(ROOT, '.' + path.posix.normalize('/' + p));
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) return null;
  const rel = path.relative(ROOT, abs);
  if (rel.split(path.sep).some((seg) => seg.startsWith('.') && seg.length > 1)) return null;
  return abs;
}

// '/poliglot', 'poliglot/', '/poliglot/' → '/poliglot/'; пусто или '/' → '/'. Только [A-Za-z0-9._-] в сегментах.
function normalizeBase(base) {
  const segs = String(base || '').split('/').filter(Boolean);
  if (!segs.length) return '/';
  for (const seg of segs) {
    if (!/^[A-Za-z0-9._-]+$/.test(seg) || seg === '.' || seg === '..') throw new Error('POLIGLOT_BASE: недопустимый сегмент «' + seg + '»');
  }
  return '/' + segs.join('/') + '/';
}

// URL запроса → путь внутри приложения с учётом base; null — запрос вне base (или битый URL).
// Путь сначала декодируется и нормализуется: '/poliglot/../package.json' — это '/package.json', вне base
function stripBase(url, base) {
  let p;
  try { p = decodeURIComponent(String(url).split('?')[0].split('#')[0]); } catch (e) { return null; }
  if (p.indexOf('\0') >= 0) return null;
  p = path.posix.normalize('/' + p);
  if (base === '/') return p;
  return p.indexOf(base) === 0 ? '/' + p.slice(base.length) : null;
}

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(body);
}

// Host только localhost:PORT / 127.0.0.1:PORT — защита от DNS rebinding (чужой сайт с доменом на 127.0.0.1)
function isAllowedHost(host, port) {
  if (typeof host !== 'string') return false;
  const h = host.toLowerCase();
  return h === 'localhost:' + port || h === '127.0.0.1:' + port;
}

// Настоящий путь (симлинки раскрыты) должен остаться внутри ROOT; иначе null
function realInsideRoot(file, cb) {
  fs.realpath(file, (err, real) => {
    if (err) return cb(err);
    if (real !== ROOT && !real.startsWith(ROOT + path.sep)) return cb(null, null);
    cb(null, real);
  });
}

function createHandler(opts) {
  const base = normalizeBase(opts && opts.base);
  return function handler(req, res) {
    // Порт берётся из фактического соединения — проверка верна и при listen(0)
    if (!isAllowedHost(req.headers.host, req.socket.localPort)) return send(res, 403, 'Forbidden host');
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method Not Allowed');
    const url = req.url || '/';
    const pathOnly = url.split('?')[0].split('#')[0];
    if (base !== '/' && pathOnly === base.slice(0, -1)) {
      res.writeHead(301, { Location: base, 'Cache-Control': 'no-cache' });
      return res.end();
    }
    const inner = stripBase(url, base);
    if (inner === null) return send(res, 404, 'Not Found (приложение доступно по ' + base + ')');
    const file = resolveFile(encodeURI(inner));
    if (!file) return send(res, 403, 'Forbidden');
    realInsideRoot(file, (err, real) => {
      if (err) return send(res, 404, 'Not Found');
      if (!real) return send(res, 403, 'Forbidden');
      fs.stat(real, (e1, st) => {
        if (e1) return send(res, 404, 'Not Found');
        if (st.isDirectory()) {
          return realInsideRoot(path.join(real, 'index.html'), (e2, idx) => {
            if (e2) return send(res, 404, 'Not Found');
            if (!idx) return send(res, 403, 'Forbidden');
            fs.stat(idx, (e3, st2) => (e3 || !st2.isFile() ? send(res, 404, 'Not Found') : stream(req, res, idx, st2)));
          });
        }
        if (!st.isFile()) return send(res, 404, 'Not Found');
        stream(req, res, real, st);
      });
    });
  };
}

function stream(req, res, file, st) {
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': st.size,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff'
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

// createServer({base}) — base как POLIGLOT_BASE (по умолчанию '/')
function createServer(opts) { return http.createServer(createHandler(opts)); }

if (require.main === module) {
  const port = Number(process.argv[2] || process.env.PORT || 8080);
  let base;
  try { base = normalizeBase(process.env.POLIGLOT_BASE); } catch (e) { console.error(e.message); process.exit(1); }
  const server = createServer({ base: base });
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? 'Порт ' + port + ' занят — укажите другой: node tools/serve.js 8081' : e.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('Poliglot: http://localhost:' + port + base + '  (Ctrl+C — остановить)');
  });
}

module.exports = { createServer, resolveFile, isAllowedHost, normalizeBase, stripBase, MIME, ROOT };
