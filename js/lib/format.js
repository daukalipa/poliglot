// Русские тексты: числительные, даты, минуты. Без зависимостей (день недели считается здесь же через UTC).
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    P.format = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  var WEEKDAYS = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];

  // День недели ключа 'YYYY-MM-DD': 1 = понедельник … 7 = воскресенье (как dates.weekdayIso; UTC — DST-безопасно)
  function weekdayIso(key) {
    var d = new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)));
    return ((d.getUTCDay() + 6) % 7) + 1;
  }

  // forms = [one, few, many]
  function pluralRu(n, forms) {
    var a = Math.abs(Math.trunc(Number(n) || 0));
    var m100 = a % 100, m10 = a % 10;
    if (m100 >= 11 && m100 <= 14) return forms[2];
    if (m10 === 1) return forms[0];
    if (m10 >= 2 && m10 <= 4) return forms[1];
    return forms[2];
  }

  // «30 ноября», «понедельник, 30 ноября», «30 ноября 2025» (year:true или todayKey другого года)
  function formatDateRu(key, opts) {
    var o = opts || {};
    var y = key.slice(0, 4), m = +key.slice(5, 7), d = +key.slice(8, 10);
    var s = d + ' ' + MONTHS_GEN[m - 1];
    var withYear = o.year === true || (typeof o.todayKey === 'string' && o.todayKey.slice(0, 4) !== y);
    if (withYear) s += ' ' + String(+y);
    if (o.weekday) s = WEEKDAYS[weekdayIso(key) - 1] + ', ' + s;
    return s;
  }

  // 0 → «0 мин», 65 → «1 ч 5 мин», 120 → «2 ч»
  function formatMinutes(min) {
    var t = Math.max(0, Math.round(Number(min) || 0));
    var h = Math.floor(t / 60), r = t % 60;
    if (h === 0) return r + ' мин';
    return r === 0 ? h + ' ч' : h + ' ч ' + r + ' мин';
  }

  return { pluralRu: pluralRu, formatDateRu: formatDateRu, formatMinutes: formatMinutes, MONTHS_GEN: MONTHS_GEN, WEEKDAYS: WEEKDAYS };
});
