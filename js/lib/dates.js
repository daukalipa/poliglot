// Дни и время. Ключ дня — 'YYYY-MM-DD'; арифметика ключей только через UTC (DST-безопасно).
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    P.dates = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DAY_MS = 86400000;
  var KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function pad4(n) { var s = String(n); while (s.length < 4) s = '0' + s; return s; }

  // UTC-миллисекунды полуночи дня по ключу (ключ считается валидным)
  function keyToUtc(key) {
    var m = KEY_RE.exec(key);
    if (!m) throw new Error('dates: некорректный ключ дня ' + String(key));
    return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  }

  function utcToKey(ms) {
    var d = new Date(ms);
    return pad4(d.getUTCFullYear()) + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  // Ключ из локальных компонентов Date
  function localKey(d) {
    return pad4(d.getFullYear()) + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function hourOf(dayStartHour) {
    var h = Number(dayStartHour);
    return Number.isFinite(h) && h > 0 ? Math.floor(h) : 0;
  }

  // «День приложения»: до dayStartHour:00 локального времени — ещё вчера
  function todayKey(now, dayStartHour) {
    var key = localKey(now);
    if (now.getHours() < hourOf(dayStartHour)) key = addDays(key, -1);
    return key;
  }

  function isValidDateKey(s) {
    if (typeof s !== 'string') return false;
    var m = KEY_RE.exec(s);
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1) return false;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }

  function addDays(key, n) { return utcToKey(keyToUtc(key) + Math.round(n) * DAY_MS); }

  function diffDays(from, to) { return Math.round((keyToUtc(to) - keyToUtc(from)) / DAY_MS); }

  function weekdayIso(key) { return ((new Date(keyToUtc(key)).getUTCDay() + 6) % 7) + 1; }

  function startOfWeek(key) { return addDays(key, 1 - weekdayIso(key)); }

  function rangeDays(from, to) {
    var out = [];
    var n = diffDays(from, to);
    for (var i = 0; i <= n; i++) out.push(addDays(from, i));
    return out;
  }

  function isValidTime(hhmm) { return typeof hhmm === 'string' && TIME_RE.test(hhmm); }

  function timeToMinutes(hhmm) {
    var m = TIME_RE.exec(hhmm);
    if (!m) throw new Error('dates: некорректное время ' + String(hhmm));
    return +m[1] * 60 + +m[2];
  }

  function minutesToTime(min) {
    var t = ((Math.floor(min) % 1440) + 1440) % 1440;
    return pad2(Math.floor(t / 60)) + ':' + pad2(t % 60);
  }

  function minutesOfDay(now) { return now.getHours() * 60 + now.getMinutes(); }

  // Минуты от начала СУТОК ДНЯ ПРИЛОЖЕНИЯ: до dayStartHour:00 день ещё вчерашний, поэтому
  // к локальным минутам добавляются 24 ч (01:30 при dayStartHour=3 → 1530, вечерние приёмы уже прошли)
  function minutesOfAppDay(now, dayStartHour) {
    return minutesOfDay(now) + (now.getHours() < hourOf(dayStartHour) ? 1440 : 0);
  }

  // Мс до следующей границы дня (dayStartHour:00 локально); учитывает DST
  function msUntilNextDay(now, dayStartHour) {
    var h = hourOf(dayStartHour);
    var y = now.getFullYear(), mo = now.getMonth(), d = now.getDate();
    var next = now.getHours() < h ? new Date(y, mo, d, h, 0, 0, 0) : new Date(y, mo, d + 1, h, 0, 0, 0);
    return next.getTime() - now.getTime();
  }

  return {
    todayKey: todayKey,
    isValidDateKey: isValidDateKey,
    addDays: addDays,
    diffDays: diffDays,
    weekdayIso: weekdayIso,
    startOfWeek: startOfWeek,
    rangeDays: rangeDays,
    isValidTime: isValidTime,
    timeToMinutes: timeToMinutes,
    minutesToTime: minutesToTime,
    minutesOfDay: minutesOfDay,
    minutesOfAppDay: minutesOfAppDay,
    msUntilNextDay: msUntilNextDay,
    localKey: localKey
  };
});
