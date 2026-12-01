// Service worker Poliglot: предкеш всех файлов приложения и офлайн-работа.
// Релиз: поднять CACHE_VERSION вместе с APP_VERSION в js/version.js и обновить ASSETS.
'use strict';

var CACHE_VERSION = 'poliglot-1.0.0';

// './' не включён: тест нормализует его в index.html (дубль); навигация на './' всё равно отдаёт кэшированный index.html
var ASSETS = [
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/icon.svg',
  'js/version.js',
  'js/lib/dates.js',
  'js/lib/format.js',
  'js/lib/ids.js',
  'js/lib/route.js',
  'js/lib/schema.js',
  'js/lib/validate.js',
  'js/lib/migrations.js',
  'js/lib/store.js',
  'js/lib/backup.js',
  'js/lib/srs.js',
  'js/lib/deck.js',
  'js/lib/study.js',
  'js/lib/speech.js',
  'js/lib/swupdate.js',
  'js/data/a1.js',
  'js/data/a2.js',
  'js/data/b1.js',
  'js/data/b2.js',
  'js/data/c1.js',
  'js/ui/dom.js',
  'js/ui/components.js',
  'js/ui/registry.js',
  'js/ui/router.js',
  'js/ui/platform.js',
  'js/ui/screens/levels.js',
  'js/ui/screens/learn.js',
  'js/ui/screens/words.js',
  'js/ui/screens/more.js',
  'js/ui/app.js'
];

// Запрос в обход HTTP-кэша браузера (cache:'reload'), чтобы предкеш был свежим
function reloadRequest(url) {
  return typeof Request === 'function' ? new Request(url, { cache: 'reload' }) : url;
}

// Установка: без автоматического skipWaiting — новая версия ждёт подтверждения из баннера
self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(function (cache) {
      return cache.addAll(ASSETS.map(reloadRequest));
    })
  );
});

// Активация: удалить только старые кэши poliglot-x.y.z; чужие (других проектов на общем origin,
// в том числе с похожим префиксом вроде poliglot-de-1) не трогать
var OWN_CACHE_RE = /^poliglot-\d+\.\d+\.\d+$/;
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return OWN_CACHE_RE.test(k) && k !== CACHE_VERSION;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// Явное обновление по кнопке «Обновить» в баннере
self.addEventListener('message', function (event) {
  var d = event && event.data;
  if (d === 'SKIP_WAITING' || (d && d.type === 'SKIP_WAITING')) self.skipWaiting();
});

// Поиск только в СВОЁМ кэше CACHE_VERSION: на общем origin (github.io) глобальный caches.match
// мог бы отдать ответ из кэша другого проекта
function fromCache(req) {
  return caches.open(CACHE_VERSION).then(function (cache) {
    return cache.match(req, { ignoreSearch: true });
  });
}

// Только GET своего origin; навигация → кэшированный index.html; остальное — кэш, затем сеть
self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (!req || req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    var indexUrl = new URL('index.html', self.registration.scope).href;
    event.respondWith(
      fromCache(indexUrl).then(function (cached) {
        return cached || fetch(req);
      })
    );
    return;
  }

  event.respondWith(
    fromCache(req).then(function (cached) {
      return cached || fetch(req);
    })
  );
});
