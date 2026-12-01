// Миграции схемы: MIGRATIONS[n] переводит состояние (n-1) → n. В v1 таблица пуста.
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./schema.js'));
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    if (!P.schema) throw new Error('poliglot: schema.js должен грузиться раньше migrations.js');
    P.migrations = factory(P.schema);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (schema) {
  'use strict';

  // Пример будущей записи: MIGRATIONS[2] = function (s) { ...; return s; };
  var MIGRATIONS = {};

  function fail(code, msg) {
    var e = new Error(msg);
    e.code = code;
    return e;
  }

  // migrate(raw) → {state, from, to}; бросает при неподдерживаемой версии. Вход не мутируется.
  function migrate(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw fail('NOT_OBJECT', 'Данные не являются объектом');
    var from = raw.schemaVersion;
    if (typeof from !== 'number' || !Number.isInteger(from) || from < 1) throw fail('BAD_VERSION', 'Некорректная версия схемы');
    var to = schema.CURRENT_SCHEMA_VERSION;
    if (from > to) throw fail('TOO_NEW', 'Данные из более новой версии приложения (схема ' + from + ')');
    var state = JSON.parse(JSON.stringify(raw));
    for (var v = from + 1; v <= to; v++) {
      var step = MIGRATIONS[v];
      if (typeof step !== 'function') throw fail('NO_MIGRATION', 'Нет миграции до версии ' + v);
      state = step(state);
      state.schemaVersion = v;
    }
    return { state: state, from: from, to: to };
  }

  return { migrate: migrate, MIGRATIONS: MIGRATIONS };
});
