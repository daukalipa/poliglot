// Hash-роутер: перерисовка по hashchange, навигация, восстановление прокрутки для каждого маршрута.
(function (root) {
  'use strict';
  var D = root.Poliglot = root.Poliglot || {};
  var ui = D.ui = D.ui || {};
  if (!ui.registry) throw new Error('poliglot: ui/registry.js должен грузиться раньше ui/router.js');

  var renderFn = null;
  var lastHash = null;
  var scrollPos = {};

  function currentHash() {
    var hsh = root.location.hash;
    return hsh && hsh.indexOf('#/') === 0 ? hsh : '#/learn';
  }

  function onScroll() { if (lastHash) scrollPos[lastHash] = root.scrollY; }

  // Пустой / неизвестный хеш показывается как «Учить» (адрес → #/learn), старая закладка #/levels — как
  // «Мои слова» (адрес → #/words): history.replaceState, без новой записи в истории и без лишнего hashchange
  function canonicalize() {
    var raw = root.location.hash;
    var r = D.route.parseHash(raw);
    var m = /^#\/([^\/?]*)/.exec(raw || '');
    if (m && m[1] === r.section) return;
    try {
      root.history.replaceState(root.history.state, '', '#/' + r.section);
    } catch (e) {
      // file:// в некоторых браузерах запрещает replaceState — адрес оставляем, экран всё равно нужный
    }
  }

  function onHashChange() {
    canonicalize();
    var hsh = currentHash();
    var changed = hsh !== lastHash;
    var y = root.scrollY;
    lastHash = hsh;
    renderFn({ routeChanged: changed });
    root.scrollTo(0, changed ? (scrollPos[hsh] || 0) : y);
    if (changed) {
      // Фокус на новый экран — для VoiceOver; без прокрутки. Фокус переносится, если он «потерян»
      // (на body, нет активного или элемент удалён перерисовкой) либо остался вне экрана (таб-бар)
      var view = document.getElementById('view');
      var ae = document.activeElement;
      var lost = !ae || ae === document.body || !ae.isConnected;
      if (view && (lost || !view.contains(ae))) {
        try { view.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }
    }
  }

  function start(render) {
    renderFn = render;
    root.addEventListener('hashchange', onHashChange);
    root.addEventListener('scroll', onScroll, { passive: true });
    if ('scrollRestoration' in root.history) root.history.scrollRestoration = 'manual';
    onHashChange();
  }

  // Перерисовка текущего маршрута с сохранением прокрутки
  function refresh() {
    if (!renderFn) return;
    var y = root.scrollY;
    renderFn({ routeChanged: false });
    root.scrollTo(0, y);
  }

  // nav('#/words', {replace}) — replace не плодит записи истории (после сохранения формы)
  function nav(hash, opts) {
    if (hash === currentHash() && hash === root.location.hash) { refresh(); return; }
    if (opts && opts.replace) {
      scrollPos[hash] = scrollPos[hash] || 0;
      root.location.replace(hash);
    } else {
      root.location.hash = hash;
    }
  }

  ui.router = { start: start, refresh: refresh, nav: nav, currentHash: currentHash };
})(typeof globalThis !== 'undefined' ? globalThis : this);
