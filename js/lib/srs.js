// Ядро Лейтнера: 6 коробок, интервалы от сегодняшнего дня. Нет записи прогресса = новая карточка (коробка 0).
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./dates.js'));
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    if (!P.dates) throw new Error('poliglot: dates.js должен грузиться раньше srs.js');
    P.srs = factory(P.dates);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (dates) {
  'use strict';

  var INTERVALS = Object.freeze([1, 3, 7, 14, 30, 60]); // дни для коробок 1..6
  var MAX_BOX = 6;
  var LEARNED_BOX = 4;

  function isEntry(e) { return e !== null && typeof e === 'object'; }

  // В очереди повторов: запись есть, box ≥ 1, due ≤ today (сравнение строк YYYY-MM-DD)
  function isDue(entry, today) {
    return isEntry(entry) && entry.box >= 1 && typeof entry.due === 'string' && entry.due <= today;
  }

  function isLearned(entry) {
    return isEntry(entry) && entry.box >= LEARNED_BOX;
  }

  // answer(entry|null, known, today) → новая запись; интервал считается от today, а не от старой due.
  // «Не знаю» увеличивает lapses только у уже существовавшей записи.
  function answer(entry, known, today) {
    var had = isEntry(entry);
    var box = had ? (entry.box || 0) : 0;
    var reps = had ? (entry.reps || 0) : 0;
    var lapses = had ? (entry.lapses || 0) : 0;
    var next = { box: 1, due: today, lastReviewed: today, reps: reps + 1, lapses: lapses };
    if (known === true) {
      next.box = Math.min(box + 1, MAX_BOX);
      next.due = dates.addDays(today, INTERVALS[next.box - 1]);
    } else {
      next.box = 1;
      next.due = dates.addDays(today, 1);
      if (had) next.lapses = lapses + 1;
    }
    return next;
  }

  return {
    INTERVALS: INTERVALS,
    MAX_BOX: MAX_BOX,
    LEARNED_BOX: LEARNED_BOX,
    isDue: isDue,
    isLearned: isLearned,
    answer: answer
  };
});
