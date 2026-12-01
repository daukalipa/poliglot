// Экспорт/импорт: конверт резервной копии, разбор файла, сводка. Импорт — только замена состояния.
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./schema.js'), require('./validate.js'), require('./migrations.js'));
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    if (!P.schema) throw new Error('poliglot: schema.js должен грузиться раньше backup.js');
    if (!P.validate) throw new Error('poliglot: validate.js должен грузиться раньше backup.js');
    if (!P.migrations) throw new Error('poliglot: migrations.js должен грузиться раньше backup.js');
    P.backup = factory(P.schema, P.validate, P.migrations);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (schema, validate, migrations) {
  'use strict';

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function keysOf(o) { return isObj(o) ? Object.keys(o) : []; }
  function listOf(a) { return Array.isArray(a) ? a : []; }

  // Длина строки в байтах UTF-8 (без Buffer/TextEncoder)
  function utf8Length(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) {
        var d = s.charCodeAt(i + 1);
        if (d >= 0xDC00 && d <= 0xDFFF) { n += 4; i++; } else n += 3;
      } else n += 3;
    }
    return n;
  }

  function buildBackup(state, o) {
    return {
      app: 'poliglot',
      kind: 'backup',
      schemaVersion: schema.CURRENT_SCHEMA_VERSION,
      appVersion: o.appVersion,
      exportedAt: o.nowIso,
      state: JSON.parse(JSON.stringify(state))
    };
  }

  function serializeBackup(env) { return JSON.stringify(env, null, 2); }

  function backupFileName(todayKey) { return 'poliglot-backup-' + todayKey + '.json'; }

  // Сводка для превью импорта: записи прогресса, свои слова, дни в журнале, текущий уровень
  function summarizeState(state) {
    var s = state || {};
    return {
      progress: keysOf(s.progress).length,
      words: listOf(s.words).length,
      days: keysOf(s.log).length,
      level: s.settings && typeof s.settings.level === 'string' ? s.settings.level : schema.DEFAULT_SETTINGS.level
    };
  }

  function fail(msg) { return { ok: false, error: msg }; }
  var TOO_COMPLEX = 'Файл повреждён или слишком сложный';

  // parseBackup(text, {maxBytes}) → {ok:true, state, summary, warnings, fromVersion} | {ok:false, error}
  function parseBackup(text, o) {
    var maxBytes = o && typeof o.maxBytes === 'number' ? o.maxBytes : schema.LIMITS.maxImportBytes;
    if (typeof text !== 'string') return fail('Файл не прочитан');
    if (utf8Length(text) > maxBytes) return fail('Файл слишком большой (больше ' + Math.round(maxBytes / 1e6 * 10) / 10 + ' МБ)');
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var env;
    try { env = JSON.parse(text); } catch (e) { return fail('Это не JSON-файл резервной копии'); }
    if (!isObj(env) || env.app !== 'poliglot' || env.kind !== 'backup') return fail('Это не резервная копия Poliglot');
    var v = env.schemaVersion;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) return fail('Неподдерживаемая версия резервной копии');
    if (v > schema.CURRENT_SCHEMA_VERSION) return fail('Копия из более новой версии приложения — обновите приложение');
    if (!isObj(env.state)) return fail('В файле нет данных');
    var raw = env.state;
    if (raw.schemaVersion === undefined) {
      // JSON-клон, а не Object.assign: собственный ключ «__proto__» из JSON.parse при assign сменил бы прототип копии.
      // Глубоко вложенный JSON (RangeError в stringify) — понятная ошибка вместо исключения
      try { raw = JSON.parse(JSON.stringify(raw)); } catch (e) { return fail(TOO_COMPLEX); }
      raw.schemaVersion = v;
    }
    var m;
    try { m = migrations.migrate(raw); } catch (e) {
      return fail(e instanceof RangeError ? TOO_COMPLEX : 'Не удалось обновить данные копии: ' + e.message);
    }
    var s;
    try { s = validate.sanitizeState(m.state); } catch (e) { return fail(TOO_COMPLEX); }
    if (s.fatal) return fail('Данные копии повреждены: ' + s.fatal);
    return { ok: true, state: s.state, summary: summarizeState(s.state), warnings: s.warnings, fromVersion: m.from };
  }

  return {
    buildBackup: buildBackup,
    serializeBackup: serializeBackup,
    parseBackup: parseBackup,
    summarizeState: summarizeState,
    backupFileName: backupFileName,
    utf8Length: utf8Length
  };
});
