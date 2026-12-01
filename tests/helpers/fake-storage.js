'use strict';
// Фейковое localStorage на Map для тестов store.
// Режимы:
//   'normal' — обычная работа;
//   'quota'  — setItem бросает ошибку с name='QuotaExceededError' (код 22), как переполненный localStorage;
//   'broken' — getItem бросает (например, доступ к хранилищу запрещён политикой браузера).
// opts.failKeys / setFailKeys([...]) — setItem бросает QuotaExceededError только для этих ключей
//   (например, снимок записался, а само состояние — уже нет).
// Начальное содержимое (initial) не попадает в журнал writes — туда пишутся только вызовы после создания.

function quotaError() {
  var e = new Error('The quota has been exceeded.');
  e.name = 'QuotaExceededError';
  e.code = 22;
  return e;
}

function createFakeStorage(initial, opts) {
  var map = new Map(Object.entries(initial || {}));
  var mode = (opts && opts.mode) || 'normal';
  var writes = [];
  var failKeys = (opts && opts.failKeys) || [];
  var storage = {
    getItem: function (k) {
      if (mode === 'broken') throw new Error('storage broken: getItem');
      return map.has(k) ? map.get(k) : null;
    },
    setItem: function (k, v) {
      if (mode === 'quota' || failKeys.indexOf(k) >= 0) throw quotaError();
      writes.push({ op: 'set', key: k });
      map.set(k, String(v));
    },
    removeItem: function (k) {
      writes.push({ op: 'remove', key: k });
      map.delete(k);
    },
    setMode: function (m) { mode = m; },
    setFailKeys: function (keys) { failKeys = keys || []; },
    // вспомогательные (не часть интерфейса Storage)
    raw: function (k) { return map.has(k) ? map.get(k) : null; },
    json: function (k) { return map.has(k) ? JSON.parse(map.get(k)) : null; },
    has: function (k) { return map.has(k); },
    keys: function () { return Array.from(map.keys()); },
    writes: writes
  };
  return storage;
}

module.exports = { createFakeStorage: createFakeStorage, quotaError: quotaError };
