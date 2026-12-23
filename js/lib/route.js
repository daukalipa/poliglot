// Hash-маршруты: #/section/part1/part2?k=v
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    P.route = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SECTIONS = ['learn', 'words', 'more'];
  var TAB_ROOTS = ['words', 'learn', 'more'];
  // Старые закладки (до 1.2.0): раздел → канонический корень вкладки
  var LEGACY = { levels: 'words' };
  var hasOwn = Object.prototype.hasOwnProperty;
  var BAD_KEYS = ['__proto__', 'constructor', 'prototype'];

  function defaultRoute() { return { section: 'learn', parts: [], query: {} }; }

  function safeDecode(s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  }

  function parseHash(hash) {
    if (typeof hash !== 'string' || hash.slice(0, 2) !== '#/') return defaultRoute();
    var body = hash.slice(2);
    var qi = body.indexOf('?');
    var path = qi >= 0 ? body.slice(0, qi) : body;
    var qs = qi >= 0 ? body.slice(qi + 1) : '';
    var parts = path.split('/').filter(function (p) { return p !== ''; }).map(safeDecode);
    if (parts.length && hasOwn.call(LEGACY, parts[0])) parts = [LEGACY[parts[0]]];
    if (!parts.length || SECTIONS.indexOf(parts[0]) < 0) return defaultRoute();
    // Обычный {} (тесты сравнивают deepStrictEqual с литералом), поэтому опасные ключи отсекаются явно,
    // а запись идёт только собственным свойством
    var query = {};
    qs.split('&').forEach(function (pair) {
      if (!pair) return;
      var ei = pair.indexOf('=');
      var k = safeDecode((ei >= 0 ? pair.slice(0, ei) : pair).replace(/\+/g, ' '));
      var v = safeDecode((ei >= 0 ? pair.slice(ei + 1) : '').replace(/\+/g, ' '));
      if (!k || BAD_KEYS.indexOf(k) >= 0) return;
      Object.defineProperty(query, k, { value: v, enumerable: true, writable: true, configurable: true });
    });
    return { section: parts[0], parts: parts.slice(1), query: query };
  }

  function buildHash(section) {
    var parts = [section];
    for (var i = 1; i < arguments.length; i++) parts.push(arguments[i]);
    return '#/' + parts.map(function (p) { return encodeURIComponent(String(p)); }).join('/');
  }

  // Родитель для кнопки «Назад»: у корней вкладок (words, learn, more) родителя нет (null);
  // #/words/… (new, edit/<id>, bulk) → #/words
  function parentRoute(route) {
    var r = typeof route === 'string' ? parseHash(route) : (route && route.section ? route : defaultRoute());
    var parts = r.parts || [];
    if (!parts.length) return TAB_ROOTS.indexOf(r.section) >= 0 ? null : '#/learn';
    return '#/' + r.section;
  }

  return { parseHash: parseHash, buildHash: buildHash, parentRoute: parentRoute, SECTIONS: SECTIONS };
});
