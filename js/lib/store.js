// Хранилище состояния поверх {getItem, setItem, removeItem}; время — через now() → Date.
// День ротации автокопии считается с часом 0 (локальная полночь; dayStartHour не хранится).
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./dates.js'), require('./schema.js'), require('./validate.js'), require('./migrations.js'));
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    if (!P.dates) throw new Error('poliglot: dates.js должен грузиться раньше store.js');
    if (!P.schema) throw new Error('poliglot: schema.js должен грузиться раньше store.js');
    if (!P.validate) throw new Error('poliglot: validate.js должен грузиться раньше store.js');
    if (!P.migrations) throw new Error('poliglot: migrations.js должен грузиться раньше store.js');
    P.store = factory(P.dates, P.schema, P.validate, P.migrations);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (dates, schema, validate, migrations) {
  'use strict';

  var K = schema.STORAGE_KEYS;

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function err(msg, code) { var e = new Error(msg); e.code = code; return e; }
  var DAY_MS = 86400000;
  var DAY_START_HOUR = 0;

  function createStore(opts) {
    var storage = opts.storage;
    var now = opts.now;
    var state = null;
    var readOnly = false;
    var listeners = [];

    var unavailable = false; // getItem бросил при load: readOnly по другой причине, чем «данные новее»

    function nowIso() { return now().toISOString(); }
    function readOnlyError() {
      return unavailable
        ? err('Хранилище недоступно: запись отключена, чтобы не затереть данные', 'READ_ONLY')
        : err('Режим только чтения: данные из более новой версии', 'READ_ONLY');
    }

    // Чтение без исключений
    function readRaw(key) {
      try { return storage.getItem(key); } catch (e) { return null; }
    }
    function readJson(key) {
      var raw = readRaw(key);
      if (raw === null || raw === undefined) return null;
      try { return JSON.parse(raw); } catch (e) { return null; }
    }
    // Запись служебного ключа: ошибка не роняет основной поток
    function writeSoft(key, value) {
      try { storage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
    }

    function emit(info) {
      listeners.slice().forEach(function (fn) {
        try { fn(state, info); } catch (e) { /* подписчик не должен ломать запись */ }
      });
    }

    // Полный цикл для произвольного объекта: migrate → sanitize; null при ошибке
    function restoreFrom(raw) {
      if (!isObj(raw)) return null;
      try {
        var m = migrations.migrate(raw);
        var s = validate.sanitizeState(m.state);
        return s.fatal ? null : s.state;
      } catch (e) { return null; }
    }

    function corruptPath(rawText, reason) {
      writeSoft(K.corrupt, { savedAt: nowIso(), raw: rawText });
      readOnly = false;
      var daily = readJson(K.daily);
      var recovered = isObj(daily) ? restoreFrom(daily.state) : null;
      if (recovered) {
        state = recovered;
        writeSoft(K.state, state);
        return { status: 'recovered', readOnly: false, warnings: [reason, 'Восстановлено из резервной копии за ' + String(daily.day)] };
      }
      state = schema.createEmptyState(nowIso());
      return { status: 'corrupt', readOnly: false, warnings: [reason] };
    }

    function removeSoft(key) {
      try { storage.removeItem(key); return true; } catch (e) { return false; }
    }

    // Снимок (до импорта / до миграции) старше PREIMPORT_TTL_DAYS (или без метки времени) удаляется
    function expireSnapshot(key) {
      var raw = readRaw(key);
      if (raw === null || raw === undefined) return;
      var snap = null;
      try { snap = JSON.parse(raw); } catch (e) { snap = null; }
      var at = isObj(snap) && typeof snap.savedAt === 'string' ? Date.parse(snap.savedAt) : NaN;
      if (isNaN(at) || now().getTime() - at > schema.PREIMPORT_TTL_DAYS * DAY_MS) removeSoft(key);
    }

    function load() {
      unavailable = false;
      expireSnapshot(K.preimport);
      expireSnapshot(K.premigration);
      var raw;
      try {
        raw = storage.getItem(K.state);
      } catch (e) {
        // Прочитать не удалось, но реальные данные там могут быть: запись запрещена,
        // чтобы первое же update не затёрло их пустым состоянием
        state = schema.createEmptyState(nowIso());
        readOnly = true;
        unavailable = true;
        return { status: 'unavailable', readOnly: true, warnings: ['Хранилище недоступно: ' + (e && e.message ? e.message : String(e))] };
      }
      if (raw === null || raw === undefined) {
        state = schema.createEmptyState(nowIso());
        readOnly = false;
        return { status: 'empty', readOnly: false, warnings: [] };
      }
      var parsed;
      try { parsed = JSON.parse(raw); } catch (e) { return corruptPath(raw, 'Повреждённый JSON'); }
      if (!isObj(parsed)) return corruptPath(raw, 'Данные не являются объектом');

      var v = parsed.schemaVersion;
      if (typeof v === 'number' && Number.isInteger(v) && v > schema.CURRENT_SCHEMA_VERSION) {
        // Данные новой версии: показываем как есть (по возможности), запись запрещена
        var view = validate.sanitizeState(parsed);
        state = view.state || schema.createEmptyState(nowIso());
        readOnly = true;
        return { status: 'too-new', readOnly: true, warnings: [] };
      }

      var m;
      try { m = migrations.migrate(parsed); } catch (e) { return corruptPath(raw, e.message); }
      var migrated = m.from < m.to;
      if (migrated) writeSoft(K.premigration, { fromVersion: m.from, savedAt: nowIso(), raw: raw });
      var s = validate.sanitizeState(m.state);
      if (s.fatal) return corruptPath(raw, s.fatal);
      if (s.warnings.length) writeSoft(K.corrupt, { savedAt: nowIso(), raw: raw });
      state = s.state;
      readOnly = false;
      if (migrated || s.warnings.length) writeSoft(K.state, state);
      return { status: migrated ? 'migrated' : 'ok', readOnly: false, warnings: s.warnings };
    }

    function get() { return state; }

    // Ротация дневной копии (до изменения) + запись состояния.
    // update: в памяти next остаётся при любой ошибке записи (изменения не теряются до закрытия), emit всегда.
    // o.atomic (replaceAll / restorePreimport): при ошибке записи state возвращается к prev, emit не вызывается.
    // o.onResult(res) — служебные действия после записи, но до уведомления подписчиков
    function persist(next, prev, info, o) {
      o = o || {};
      var day = dates.todayKey(now(), DAY_START_HOUR);
      var daily = readJson(K.daily);
      if (prev && (!isObj(daily) || daily.day !== day)) writeSoft(K.daily, { day: day, savedAt: nowIso(), state: prev });
      state = next;
      var res;
      try {
        storage.setItem(K.state, JSON.stringify(next));
        res = { ok: true };
      } catch (e) {
        res = { ok: false, error: e };
      }
      if (o.onResult) o.onResult(res);
      if (!res.ok && o.atomic) { state = prev; return res; }
      emit(info);
      return res;
    }

    function ensureLoaded() { if (state === null) load(); }

    // Мутатор на копии: возврат принимается только как целое состояние; иначе — правленый draft
    function applyMutator(mutator, base) {
      var draft = clone(base);
      var ret = mutator(draft);
      return isObj(ret) && ret !== draft && Object.prototype.hasOwnProperty.call(ret, 'schemaVersion') ? ret : draft;
    }

    function update(mutator) {
      ensureLoaded();
      if (readOnly) return { ok: false, error: readOnlyError() };
      var prev = state;
      var next;
      try {
        next = applyMutator(mutator, prev);
      } catch (e) {
        return { ok: false, error: e };
      }
      if (!isObj(next.meta)) next.meta = { createdAt: nowIso(), updatedAt: nowIso(), lastExportAt: null };
      next.meta.updatedAt = nowIso();
      return persist(next, prev, { type: 'update' });
    }

    // Повреждённая копия больше не нужна (скачана)
    function discardCorrupt() { return removeSoft(K.corrupt); }

    // Полная замена (импорт). reason 'import' — сначала снимок poliglot.backup.preimport
    // (в том числе снимок пустого состояния: откат импорта доступен и в «чистом» приложении)
    function replaceAll(incoming, o) {
      ensureLoaded();
      if (readOnly) return { ok: false, error: readOnlyError() };
      var s = validate.sanitizeState(incoming);
      if (s.fatal) return { ok: false, error: err(s.fatal, 'INVALID') };
      var reason = o && o.reason ? o.reason : 'replace';
      var prev = state;
      var prevSnap = null;
      if (reason === 'import') {
        prevSnap = readRaw(K.preimport);
        try {
          storage.setItem(K.preimport, JSON.stringify({ savedAt: nowIso(), state: prev }));
        } catch (e) {
          return { ok: false, error: e }; // без снимка откат невозможен — импорт не выполняем
        }
      }
      return persist(s.state, prev, { type: 'replace', reason: reason }, {
        atomic: true,
        onResult: function (res) {
          if (res.ok || reason !== 'import') return;
          // Импорт не записался: снимок этой операции убирается, прежний (если был) возвращается
          if (prevSnap === null || prevSnap === undefined) removeSoft(K.preimport);
          else { try { storage.setItem(K.preimport, prevSnap); } catch (e) { /* остаётся новый снимок = текущее состояние */ } }
        }
      });
    }

    function hasPreimport() {
      var snap = readJson(K.preimport);
      return isObj(snap) && isObj(snap.state);
    }

    function restorePreimport() {
      ensureLoaded();
      if (readOnly) return { ok: false, error: readOnlyError() };
      var snap = readJson(K.preimport);
      var restored = isObj(snap) ? restoreFrom(snap.state) : null;
      if (!restored) return { ok: false, error: err('Нет снимка до импорта', 'NO_SNAPSHOT') };
      // Снимок удаляется только после успешной записи отката
      return persist(restored, state, { type: 'replace', reason: 'restore-preimport' }, {
        atomic: true,
        onResult: function (res) { if (res.ok) removeSoft(K.preimport); }
      });
    }

    // Сырые повреждённые данные для скачивания: {savedAt, raw} | null
    function readCorrupt() {
      var c = readJson(K.corrupt);
      return isObj(c) && typeof c.raw === 'string' ? c : null;
    }

    function subscribe(fn) {
      listeners.push(fn);
      return function unsubscribe() {
        var i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    }

    return {
      load: load,
      get: get,
      update: update,
      replaceAll: replaceAll,
      restorePreimport: restorePreimport,
      hasPreimport: hasPreimport,
      readCorrupt: readCorrupt,
      discardCorrupt: discardCorrupt,
      isReadOnly: function () { return readOnly; },
      isUnavailable: function () { return unavailable; },
      subscribe: subscribe
    };
  }

  return { createStore: createStore };
});
