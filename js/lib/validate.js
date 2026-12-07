// Санитизация состояния по белому списку и нормализация формы своего слова.
// Объекты строятся заново; ключи проверяются регулярками (дата / id), поэтому
// __proto__ / constructor / prototype в результат попасть не могут.
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./dates.js'), require('./schema.js'));
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    if (!P.dates) throw new Error('poliglot: dates.js должен грузиться раньше validate.js');
    if (!P.schema) throw new Error('poliglot: schema.js должен грузиться раньше validate.js');
    P.validate = factory(P.dates, P.schema);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (dates, schema) {
  'use strict';

  var L = schema.LIMITS;
  var R = schema.RANGES;
  var DEF = schema.DEFAULT_SETTINGS;
  var LEVELS = schema.LEVELS;
  var EPOCH_ISO = '1970-01-01T00:00:00.000Z';
  var hasOwn = Object.prototype.hasOwnProperty;

  // ---------- примитивы ----------
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function own(o, k) { return isObj(o) && hasOwn.call(o, k) ? o[k] : undefined; }
  function isIso(v) { return typeof v === 'string' && v.length <= 40 && /^\d{4}-\d{2}-\d{2}T/.test(v) && !isNaN(Date.parse(v)); }
  function isInt(v) { return typeof v === 'number' && Number.isInteger(v); }
  function inRange(v, r) { return isInt(v) && v >= r[0] && v <= r[1]; }
  function isLevel(v) { return typeof v === 'string' && LEVELS.indexOf(v) >= 0; }

  // Обрезка по длине без разрыва суррогатной пары
  function cut(s, max) {
    if (s.length <= max) return s;
    var out = s.slice(0, max);
    var last = out.charCodeAt(out.length - 1);
    if (last >= 0xD800 && last <= 0xDBFF) out = out.slice(0, -1);
    return out;
  }

  function createSanitizer() {
    var warnings = [];
    function warn(msg) { warnings.push(msg); }

    // Строка: trim, обрезка по лимиту; required — пустая недопустима (null)
    function str(v, max, path, required) {
      if (v === undefined || v === null) {
        if (required) { warn(path + ': нет значения'); return null; }
        return '';
      }
      if (typeof v !== 'string') { warn(path + ': не строка'); return required ? null : ''; }
      var t = v.trim();
      if (required && t === '') { warn(path + ': пустое значение'); return null; }
      if (t.length > max) { warn(path + ': обрезано до ' + max + ' символов'); return cut(t, max); }
      return t;
    }

    function iso(v, path, fallback) {
      if (isIso(v)) return v;
      warn(path + ': некорректная метка времени');
      return fallback;
    }

    // Настройка: не число → по умолчанию; вне диапазона → зажим
    function setting(v, range, def, path) {
      if (v === undefined) return def;
      if (typeof v !== 'number' || !Number.isFinite(v)) { warn(path + ': не число — по умолчанию'); return def; }
      var n = Math.round(v);
      if (n !== v) warn(path + ': округлено');
      if (n < range[0]) { warn(path + ': меньше минимума'); n = range[0]; }
      if (n > range[1]) { warn(path + ': больше максимума'); n = range[1]; }
      return n;
    }

    function count(v, path) {
      if (v === undefined) return 0;
      if (isInt(v) && v >= 0) return v;
      warn(path + ': некорректный счётчик — 0');
      return 0;
    }

    function section(raw, key) {
      var s = own(raw, key);
      if (s !== undefined && !isObj(s)) { warn(key + ': не объект'); return undefined; }
      return s;
    }

    // ---------- секции ----------
    function meta(raw) {
      var m = section(raw, 'meta');
      var c = own(m, 'createdAt'), u = own(m, 'updatedAt'), e = own(m, 'lastExportAt');
      var createdAt = c === undefined ? (isIso(u) ? u : EPOCH_ISO) : iso(c, 'meta.createdAt', isIso(u) ? u : EPOCH_ISO);
      var updatedAt = u === undefined ? createdAt : iso(u, 'meta.updatedAt', createdAt);
      var lastExportAt = null;
      if (e !== undefined && e !== null) lastExportAt = iso(e, 'meta.lastExportAt', null);
      return { createdAt: createdAt, updatedAt: updatedAt, lastExportAt: lastExportAt };
    }

    function settings(raw) {
      var s = section(raw, 'settings');
      var lv = own(s, 'level');
      var level = DEF.level;
      if (lv !== undefined) {
        if (isLevel(lv)) level = lv;
        else warn('settings.level: неизвестный уровень — ' + DEF.level);
      }
      // direction: отсутствует (данные до 1.1.0) → по умолчанию молча; есть, но невалидно → по умолчанию с предупреждением
      var dir = own(s, 'direction');
      var direction = DEF.direction;
      if (dir !== undefined) {
        if (typeof dir === 'string' && schema.DIRECTIONS.indexOf(dir) >= 0) direction = dir;
        else warn('settings.direction: неизвестное направление — ' + DEF.direction);
      }
      return {
        level: level,
        newPerDay: setting(own(s, 'newPerDay'), R.newPerDay, DEF.newPerDay, 'settings.newPerDay'),
        direction: direction
      };
    }

    function progress(raw) {
      var p = section(raw, 'progress');
      var out = {};
      if (p === undefined) return out;
      var n = 0, over = 0;
      Object.keys(p).forEach(function (id) {
        var path = 'progress.' + cut(id, 60);
        if (!schema.isCardId(id)) { warn(path + ': некорректный id — отброшено'); return; }
        var e = p[id];
        if (!isObj(e)) { warn(path + ': не объект — отброшено'); return; }
        if (!inRange(e.box, R.box)) { warn(path + ': box вне 1..6 — отброшено'); return; }
        if (!dates.isValidDateKey(e.due)) { warn(path + ': некорректная due — отброшено'); return; }
        if (n >= L.maxProgress) { over++; return; }
        var lastReviewed = null;
        if (e.lastReviewed !== undefined && e.lastReviewed !== null) {
          if (dates.isValidDateKey(e.lastReviewed)) lastReviewed = e.lastReviewed;
          else warn(path + '.lastReviewed: некорректная дата — сброшена');
        }
        out[id] = {
          box: e.box, due: e.due, lastReviewed: lastReviewed,
          reps: count(e.reps, path + '.reps'), lapses: count(e.lapses, path + '.lapses')
        };
        n++;
      });
      if (over) warn('progress: больше ' + L.maxProgress + ' записей — лишние ' + over + ' отброшены');
      return out;
    }

    function words(raw, metaCreated, defLevel) {
      var list = own(raw, 'words');
      if (list === undefined) return [];
      if (!Array.isArray(list)) { warn('words: не массив'); return []; }
      var out = [];
      var seen = Object.create(null);
      list.forEach(function (w, i) {
        var path = 'words[' + i + ']';
        if (!isObj(w)) { warn(path + ': не объект — отброшено'); return; }
        if (!schema.isCustomId(w.id)) { warn(path + ': некорректный id — отброшено'); return; }
        var en = str(w.en, L.en, path + '.en', true);
        var ru = str(w.ru, L.ru, path + '.ru', true);
        if (en === null || ru === null) { warn(path + ': отброшено'); return; }
        if (seen[w.id] === true) { warn(path + ': дубль id ' + w.id + ' — отброшено'); return; }
        seen[w.id] = true;
        var level = defLevel;
        if (isLevel(w.level)) level = w.level;
        else warn(path + '.level: неизвестный уровень — ' + defLevel);
        out.push({
          id: w.id, en: en, ru: ru,
          example: str(w.example, L.example, path + '.example', false),
          level: level,
          createdAt: iso(w.createdAt, path + '.createdAt', metaCreated)
        });
      });
      if (out.length > L.maxWords) {
        warn('words: больше ' + L.maxWords + ' слов — лишние ' + (out.length - L.maxWords) + ' отброшены');
        out = out.slice(0, L.maxWords);
      }
      return out;
    }

    function log(raw) {
      var lg = section(raw, 'log');
      var out = {};
      if (lg === undefined) return out;
      var keys = [];
      Object.keys(lg).forEach(function (k) {
        if (!dates.isValidDateKey(k)) { warn('log: некорректная дата «' + cut(k, 20) + '»'); return; }
        var d = lg[k];
        var path = 'log.' + k;
        if (!isObj(d)) { warn(path + ': не объект — отброшено'); return; }
        var nw = count(d['new'], path + '.new');
        var rv = count(d.reviews, path + '.reviews');
        if (nw === 0 && rv === 0) return; // пустые дни не храним
        out[k] = { new: nw, reviews: rv };
        keys.push(k);
      });
      if (keys.length > L.maxLogDays) {
        keys.sort();
        var drop = keys.length - L.maxLogDays;
        warn('log: больше ' + L.maxLogDays + ' дней — самые ранние ' + drop + ' отброшены');
        var kept = {};
        keys.slice(drop).forEach(function (k) { kept[k] = out[k]; });
        out = kept;
      }
      return out;
    }

    return { warnings: warnings, warn: warn, meta: meta, settings: settings, progress: progress, words: words, log: log };
  }

  var KNOWN_ROOT = ['schemaVersion', 'meta', 'settings', 'progress', 'words', 'log'];

  // sanitizeState(raw) → {state|null, warnings, fatal|null}
  function sanitizeState(raw) {
    if (!isObj(raw)) return { state: null, warnings: [], fatal: 'Данные не являются объектом' };
    var known = KNOWN_ROOT.filter(function (k) { return hasOwn.call(raw, k); });
    if (!known.length) return { state: null, warnings: [], fatal: 'Нет данных Poliglot' };
    // Только schemaVersion и чужие ключи (например, состояние другого приложения) — тоже не данные Poliglot
    var foreign = Object.keys(raw).some(function (k) { return KNOWN_ROOT.indexOf(k) < 0; });
    if (foreign && known.length === 1 && known[0] === 'schemaVersion') return { state: null, warnings: [], fatal: 'Нет данных Poliglot' };
    var s = createSanitizer();
    Object.keys(raw).forEach(function (k) {
      if (KNOWN_ROOT.indexOf(k) < 0) s.warn('лишний ключ «' + cut(k, 30) + '» отброшен');
    });
    var v = own(raw, 'schemaVersion');
    if (v !== undefined && v !== schema.CURRENT_SCHEMA_VERSION) s.warn('schemaVersion: ожидалась ' + schema.CURRENT_SCHEMA_VERSION);
    var m = s.meta(raw);
    var st = s.settings(raw);
    var state = {
      schemaVersion: schema.CURRENT_SCHEMA_VERSION,
      meta: m,
      settings: st,
      progress: s.progress(raw),
      words: s.words(raw, m.createdAt, st.level),
      log: s.log(raw)
    };
    return { state: state, warnings: s.warnings, fatal: null };
  }

  // ---------- форма своего слова ----------
  function text(v) {
    if (v === undefined || v === null) return '';
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    return typeof v === 'string' ? v.trim() : '';
  }

  function field(errors, key, raw, max, required, emptyMsg) {
    var v = text(raw);
    if (required && !v) errors[key] = emptyMsg;
    else if (v.length > max) errors[key] = 'Не длиннее ' + max + ' симв.';
    return v;
  }

  // normalizeWordInput(form) → {ok, errors:{field:'текст'}, value:{en, ru, example, level}}
  // Дубль по колоде проверяет UI (deck.findDuplicate), не эта функция.
  function normalizeWordInput(form) {
    var f = isObj(form) ? form : {};
    var e = {};
    var en = field(e, 'en', f.en, L.en, true, 'Введите слово');
    var ru = field(e, 'ru', f.ru, L.ru, true, 'Введите перевод');
    var example = field(e, 'example', f.example, L.example, false);
    var level = text(f.level);
    if (!isLevel(level)) e.level = 'Выберите уровень';
    return { ok: Object.keys(e).length === 0, errors: e, value: { en: en, ru: ru, example: example, level: level } };
  }

  function canAddWord(words) {
    var n = Array.isArray(words) ? words.length : 0;
    return n < L.maxWords;
  }

  // isValidId(id, prefix): 'b' — встроенное слово, 'w' — своё; без префикса — любой id карточки
  function isValidId(id, prefix) {
    if (prefix === 'b') return schema.isBuiltinId(id);
    if (prefix === 'w') return schema.isCustomId(id);
    if (prefix === undefined) return schema.isCardId(id);
    return false;
  }

  // ---------- вставка списком ----------
  var LIST_MARKER_RE = /^\s*(?:\d+[.)]\s+|[-•*·]\s+)/;
  // Разделители в порядке приоритета: строка режется только первым найденным типом
  var SEPARATORS = [/\t/, /\s*[—–]\s*/, /\s+-\s+/, /=/, /:/, /;/];
  var CYR_RE = /[\u0400-\u04FF]/;
  var LAT_RE = /[A-Za-z]/;
  var NO_PAIR_MSG = 'Нет перевода — используй «слово — перевод»';
  // Строка длиннее трёх полей с запасом заведомо не пара — в ошибки сразу, без регулярок
  // (длинные серии пробелов дают квадратичный перебор в разделителях вида \s*—\s*)
  var MAX_LINE = L.en + L.ru + L.example + 20;
  var TOO_LONG_MSG = 'Слишком длинная строка';

  // Тот же ключ, что deck.normalizeWord (validate не зависит от deck)
  function wordKey(s) { return String(s).trim().toLowerCase().replace(/\s+/g, ' '); }

  // Не больше 3 частей: по первым двум вхождениям разделителя, остаток целиком — третья часть
  function splitLine(line) {
    for (var i = 0; i < SEPARATORS.length; i++) {
      var re = SEPARATORS[i];
      var m = re.exec(line);
      if (!m) continue;
      var parts = [line.slice(0, m.index)];
      var rest = line.slice(m.index + m[0].length);
      var m2 = re.exec(rest);
      if (m2) { parts.push(rest.slice(0, m2.index)); parts.push(rest.slice(m2.index + m2[0].length)); }
      else parts.push(rest);
      return parts.map(function (p) { return p.trim(); });
    }
    return [line.trim()];
  }

  function onlyCyr(s) { return CYR_RE.test(s) && !LAT_RE.test(s); }
  function onlyLat(s) { return LAT_RE.test(s) && !CYR_RE.test(s); }

  // parseWordList(text, {level, maxLines}) → {items:[{line, en, ru, example, level}], errors:[{line, text, reason}], tooMany}
  function parseWordList(input, opts) {
    var o = isObj(opts) ? opts : {};
    var level = isLevel(o.level) ? o.level : 'A1';
    var maxLines = isInt(o.maxLines) && o.maxLines > 0 ? o.maxLines : 500;
    var lines = typeof input === 'string' ? input.split(/\r\n|\n|\r/) : [];
    var counted = [];
    lines.forEach(function (raw, i) {
      if (raw.length > MAX_LINE) { counted.push({ line: i + 1, raw: raw, tooLong: true }); return; }
      var t = raw.trim();
      if (t === '' || t.charAt(0) === '#') return;
      counted.push({ line: i + 1, raw: raw });
    });
    if (counted.length > maxLines) return { items: [], errors: [], tooMany: true };
    var items = [], errors = [];
    var firstLine = Object.create(null);
    counted.forEach(function (c) {
      function fail(reason) { errors.push({ line: c.line, text: cut(c.raw, 80), reason: reason }); }
      if (c.tooLong) { fail(TOO_LONG_MSG); return; }
      var parts = splitLine(c.raw.replace(LIST_MARKER_RE, ''));
      if (parts.length < 2) { fail(NO_PAIR_MSG); return; }
      var en = parts[0], ru = parts[1], example = parts.length > 2 ? parts[2] : '';
      if (onlyCyr(en) && onlyLat(ru)) { var tmp = en; en = ru; ru = tmp; }
      var f = normalizeWordInput({ en: en, ru: ru, example: example, level: level });
      if (!f.ok) { fail(f.errors[Object.keys(f.errors)[0]]); return; }
      var key = wordKey(f.value.en);
      if (firstLine[key] !== undefined) { fail('Повтор в списке (строка ' + firstLine[key] + ')'); return; }
      firstLine[key] = c.line;
      items.push({ line: c.line, en: f.value.en, ru: f.value.ru, example: f.value.example, level: level });
    });
    return { items: items, errors: errors, tooMany: false };
  }

  return {
    sanitizeState: sanitizeState,
    normalizeWordInput: normalizeWordInput,
    parseWordList: parseWordList,
    canAddWord: canAddWord,
    isValidId: isValidId
  };
});
