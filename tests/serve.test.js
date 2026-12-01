'use strict';
// tools/serve.js (локальная проверка PWA): Host только localhost/127.0.0.1 с тем же портом (DNS rebinding),
// реальный путь (симлинки раскрыты) — внутри корня проекта.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const serve = require('../tools/serve.js');

function get(port, urlPath, host) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method: 'GET', headers: { Host: host } }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

function withServer(fn, opts) {
  return new Promise((resolve, reject) => {
    const srv = serve.createServer(opts);
    srv.listen(0, '127.0.0.1', async () => {
      const port = srv.address().port;
      try { await fn(port); resolve(); } catch (e) { reject(e); } finally { srv.close(); }
    });
  });
}

test('isAllowedHost: только localhost:PORT и 127.0.0.1:PORT', () => {
  assert.equal(serve.isAllowedHost('localhost:8080', 8080), true);
  assert.equal(serve.isAllowedHost('127.0.0.1:8080', 8080), true);
  assert.equal(serve.isAllowedHost('LOCALHOST:8080', 8080), true);
  assert.equal(serve.isAllowedHost('localhost:8081', 8080), false);
  assert.equal(serve.isAllowedHost('evil.example:8080', 8080), false);
  assert.equal(serve.isAllowedHost('localhost', 8080), false);
  assert.equal(serve.isAllowedHost(undefined, 8080), false);
});

test('serve: чужой Host → 403, свой → 200', async () => {
  await withServer(async (port) => {
    assert.equal((await get(port, '/index.html', 'evil.example:' + port)).status, 403);
    assert.equal((await get(port, '/index.html', 'localhost:' + port)).status, 200);
    assert.equal((await get(port, '/', '127.0.0.1:' + port)).status, 200);
  });
});

test('serve: симлинк внутри проекта на файл вне корня → 403', async () => {
  const outside = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'poliglot-serve-')), 'secret.txt');
  fs.writeFileSync(outside, 'secret');
  const link = path.join(serve.ROOT, 'tests', 'fixtures', 'tmp-link-' + process.pid + '.txt');
  try {
    fs.symlinkSync(outside, link);
    await withServer(async (port) => {
      const r = await get(port, '/tests/fixtures/' + path.basename(link), 'localhost:' + port);
      assert.equal(r.status, 403);
      assert.equal(r.body.includes('secret'), false);
    });
  } finally {
    try { fs.unlinkSync(link); } catch (e) { /* нет ссылки */ }
    fs.rmSync(path.dirname(outside), { recursive: true, force: true });
  }
});

test('normalizeBase: приведение к /x/, по умолчанию /, опасные сегменты запрещены', () => {
  assert.equal(serve.normalizeBase(undefined), '/');
  assert.equal(serve.normalizeBase(''), '/');
  assert.equal(serve.normalizeBase('/'), '/');
  assert.equal(serve.normalizeBase('poliglot'), '/poliglot/');
  assert.equal(serve.normalizeBase('/poliglot'), '/poliglot/');
  assert.equal(serve.normalizeBase('/poliglot/'), '/poliglot/');
  assert.throws(() => serve.normalizeBase('/../etc/'));
  assert.throws(() => serve.normalizeBase('/a b/'));
});

test('serve: base=/poliglot/ — файлы под префиксом, вне префикса 404, /poliglot → 301 на /poliglot/', async () => {
  await withServer(async (port) => {
    const host = 'localhost:' + port;
    assert.equal((await get(port, '/poliglot/', host)).status, 200);
    assert.equal((await get(port, '/poliglot/index.html', host)).status, 200);
    assert.equal((await get(port, '/poliglot/sw.js', host)).status, 200);
    assert.equal((await get(port, '/index.html', host)).status, 404);
    assert.equal((await get(port, '/', host)).status, 404);
    assert.equal((await get(port, '/poliglot', host)).status, 301);
    assert.equal((await get(port, '/poliglot/../package.json', host)).status, 404, 'выход из base не даёт корень (сервер нормализует путь внутри base)');
  }, { base: '/poliglot/' });
});
