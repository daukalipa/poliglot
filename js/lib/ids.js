// Идентификаторы: prefix_<base36(nowMs)><8 base36 случайных>. Случайность передаётся параметром.
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    P.ids = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var ID_RE = /^[a-z]_[a-z0-9]{6,24}$/;
  var RND_LEN = 8;
  var RND_SPACE = Math.pow(36, RND_LEN);

  function makeId(prefix, nowMs, rnd) {
    if (typeof prefix !== 'string' || !/^[a-z]$/.test(prefix)) throw new Error('ids: префикс — одна латинская буква');
    var t = Math.floor(Math.abs(Number(nowMs) || 0));
    if (!Number.isSafeInteger(t)) t = 0;
    var r = Number(rnd());
    if (!(r >= 0 && r < 1)) r = 0;
    var tail = Math.floor(r * RND_SPACE).toString(36);
    while (tail.length < RND_LEN) tail = '0' + tail;
    return prefix + '_' + t.toString(36) + tail.slice(-RND_LEN);
  }

  function isValidId(id, prefix) {
    return typeof id === 'string' && ID_RE.test(id) && (!prefix || id.charAt(0) === prefix);
  }

  return { makeId: makeId, isValidId: isValidId, ID_RE: ID_RE };
});
