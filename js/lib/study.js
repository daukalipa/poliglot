// Учёба: очередь дня, ответ, счётчики, статистика слов и уровней, ранг, серия, ближайший повтор, сброс.
// Все функции чистые: today передаётся явно, вход не мутируется, записи прогресса вне колоды игнорируются.
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./dates.js'), require('./schema.js'), require('./srs.js'));
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    if (!P.dates) throw new Error('poliglot: dates.js должен грузиться раньше study.js');
    if (!P.schema) throw new Error('poliglot: schema.js должен грузиться раньше study.js');
    if (!P.srs) throw new Error('poliglot: srs.js должен грузиться раньше study.js');
    P.study = factory(P.dates, P.schema, P.srs);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (dates, schema, srs) {
  'use strict';

  var hasOwn = Object.prototype.hasOwnProperty;

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function entryOf(progress, id) { return isObj(progress) && hasOwn.call(progress, id) && isObj(progress[id]) ? progress[id] : null; }
  function cardsOf(deck) { return deck && Array.isArray(deck.cards) ? deck.cards : []; }
  function dayOf(log, day) { return isObj(log) && hasOwn.call(log, day) && isObj(log[day]) ? log[day] : null; }
  function num(v) { return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0; }
  function copy(o) {
    var out = {};
    if (isObj(o)) Object.keys(o).forEach(function (k) { out[k] = o[k]; });
    return out;
  }

  function newDoneToday(log, today) {
    var d = dayOf(log, today);
    return d ? num(d['new']) : 0;
  }

  // answer(progress, log, cardId, known, today) → {progress, log, wasNew, ignored}
  // Второй ответ за день по той же карточке игнорируется (возвращаются исходные progress и log).
  function answer(progress, log, cardId, known, today) {
    var prev = entryOf(progress, cardId);
    if (prev && prev.lastReviewed === today) {
      return { progress: progress, log: log, wasNew: false, ignored: true };
    }
    var nextProgress = copy(progress);
    nextProgress[cardId] = srs.answer(prev, known, today);
    var wasNew = prev === null;
    var nextLog = copy(log);
    var d = dayOf(log, today);
    var day = { new: d ? num(d['new']) : 0, reviews: d ? num(d.reviews) : 0 };
    if (wasNew) day['new'] += 1; else day.reviews += 1;
    nextLog[today] = day;
    return { progress: nextProgress, log: nextLog, wasNew: wasNew, ignored: false };
  }

  // buildQueue(deck, progress, today, {newPerDay, newDoneToday}) → {due, fresh}
  // 1.2: fresh — все карточки колоды без записи (уровень и флаг custom не важны), в порядке колоды, с лимитом
  function buildQueue(deck, progress, today, opts) {
    var o = opts || {};
    var due = [];
    var freshAll = [];
    cardsOf(deck).forEach(function (card) {
      var e = entryOf(progress, card.id);
      if (e) {
        if (srs.isDue(e, today)) due.push({ card: card, e: e });
      } else {
        freshAll.push(card);
      }
    });
    due.sort(function (a, b) {
      if (a.e.due !== b.e.due) return a.e.due < b.e.due ? -1 : 1;
      if (a.e.box !== b.e.box) return a.e.box - b.e.box;
      return a.card.id < b.card.id ? -1 : a.card.id > b.card.id ? 1 : 0;
    });
    var limit = Math.max(0, num(o.newPerDay) - num(o.newDoneToday));
    return { due: due.map(function (x) { return x.card; }), fresh: freshAll.slice(0, limit) };
  }

  // Текущая карточка: due → new → первый retry-id из колоды → null
  function pickCurrent(queue, retryIds, deck) {
    var q = queue || {};
    if (Array.isArray(q.due) && q.due.length) return { card: q.due[0], kind: 'due' };
    if (Array.isArray(q.fresh) && q.fresh.length) return { card: q.fresh[0], kind: 'new' };
    var byId = deck && deck.byId;
    var list = Array.isArray(retryIds) ? retryIds : [];
    for (var i = 0; i < list.length; i++) {
      if (byId && typeof byId.get === 'function' && byId.has(list[i])) return { card: byId.get(list[i]), kind: 'retry' };
    }
    return null;
  }

  // «Знаю» убирает id; «Не знаю» переносит id в конец (без дублей). Новый массив.
  function updateRetry(retryIds, cardId, known) {
    var out = (Array.isArray(retryIds) ? retryIds : []).filter(function (id) { return id !== cardId; });
    if (!known) out.push(cardId);
    return out;
  }

  function dayCounts(queue, log, today) {
    var q = queue || {};
    var d = dayOf(log, today);
    return {
      newDone: d ? num(d['new']) : 0,
      newLeft: Array.isArray(q.fresh) ? q.fresh.length : 0,
      reviewsDone: d ? num(d.reviews) : 0,
      reviewsLeft: Array.isArray(q.due) ? q.due.length : 0
    };
  }

  // levelStats(deck, progress, today) → {A1: {total, started, learned, due, fresh, exhausted, mastered}, …}
  function levelStats(deck, progress, today) {
    var out = {};
    schema.LEVELS.forEach(function (l) {
      out[l] = { total: 0, started: 0, learned: 0, due: 0, fresh: 0, exhausted: true, mastered: false };
    });
    cardsOf(deck).forEach(function (card) {
      if (!hasOwn.call(out, card.level)) return;
      var s = out[card.level];
      var e = entryOf(progress, card.id);
      s.total++;
      if (!e) { s.fresh++; return; }
      s.started++;
      if (srs.isLearned(e)) s.learned++;
      if (srs.isDue(e, today)) s.due++;
    });
    schema.LEVELS.forEach(function (l) {
      var s = out[l];
      s.exhausted = s.fresh === 0;
      s.mastered = s.total > 0 && s.learned === s.total;
    });
    return out;
  }

  // wordStats(deck, progress, today) → {total, started, learned, due, fresh} по всем карточкам колоды
  function wordStats(deck, progress, today) {
    var s = { total: 0, started: 0, learned: 0, due: 0, fresh: 0 };
    cardsOf(deck).forEach(function (card) {
      var e = entryOf(progress, card.id);
      s.total++;
      if (!e) { s.fresh++; return; }
      s.started++;
      if (srs.isLearned(e)) s.learned++;
      if (srs.isDue(e, today)) s.due++;
    });
    return s;
  }

  // rank(learned) → {index, name, min, next: {min, name}|null, toNext, progress (0..1)} по schema.RANK_STEPS.
  // Мусорный вход (не число, NaN, < 0) — как 0; дробное округляется вниз.
  function rank(learned) {
    var n = typeof learned === 'number' && Number.isFinite(learned) && learned > 0 ? Math.floor(learned) : 0;
    var steps = schema.RANK_STEPS;
    var i = 0;
    while (i + 1 < steps.length && n >= steps[i + 1].min) i++;
    var cur = steps[i];
    var nx = i + 1 < steps.length ? steps[i + 1] : null;
    var progress = 1;
    if (nx) progress = Math.min(1, Math.max(0, (n - cur.min) / (nx.min - cur.min)));
    return {
      index: i,
      name: cur.name,
      min: cur.min,
      next: nx ? { min: nx.min, name: nx.name } : null,
      toNext: nx ? nx.min - n : 0,
      progress: progress
    };
  }

  function counted(log, day) {
    var d = dayOf(log, day);
    return !!d && num(d['new']) + num(d.reviews) >= 1;
  }

  // Серия: старт с today, если засчитан, иначе со вчера; шаг назад, пока дни засчитаны
  function streak(log, today) {
    var doneToday = counted(log, today);
    var day = doneToday ? today : dates.addDays(today, -1);
    var count = 0;
    while (counted(log, day)) {
      count++;
      day = dates.addDays(day, -1);
    }
    return { count: count, doneToday: doneToday };
  }

  // Ближайшая due > today среди карточек колоды с записью и число карточек на эту дату; иначе null
  function nextDue(deck, progress, today) {
    var best = null, count = 0;
    cardsOf(deck).forEach(function (card) {
      var e = entryOf(progress, card.id);
      if (!e || typeof e.due !== 'string' || !(e.due > today)) return;
      if (best === null || e.due < best) { best = e.due; count = 1; }
      else if (e.due === best) count++;
    });
    return best === null ? null : { date: best, count: count };
  }

  // Удаляет записи карточек уровня (встроенных и своих с этой меткой); лог и серия не трогаются
  function resetLevel(progress, deck, level) {
    var drop = Object.create(null);
    cardsOf(deck).forEach(function (card) { if (card.level === level) drop[card.id] = true; });
    var out = {};
    if (isObj(progress)) Object.keys(progress).forEach(function (id) { if (drop[id] !== true) out[id] = progress[id]; });
    return out;
  }

  // Удаляет записи всех карточек колоды (свои слова); записи вне колоды (старые b_*) остаются. Лог и серия не трогаются
  function resetAll(progress, deck) {
    var drop = Object.create(null);
    cardsOf(deck).forEach(function (card) { drop[card.id] = true; });
    var out = {};
    if (isObj(progress)) Object.keys(progress).forEach(function (id) { if (drop[id] !== true) out[id] = progress[id]; });
    return out;
  }

  function removeCard(progress, cardId) {
    var out = {};
    if (isObj(progress)) Object.keys(progress).forEach(function (id) { if (id !== cardId) out[id] = progress[id]; });
    return out;
  }

  return {
    newDoneToday: newDoneToday,
    answer: answer,
    buildQueue: buildQueue,
    pickCurrent: pickCurrent,
    updateRetry: updateRetry,
    dayCounts: dayCounts,
    levelStats: levelStats,
    wordStats: wordStats,
    rank: rank,
    streak: streak,
    nextDue: nextDue,
    resetLevel: resetLevel,
    resetAll: resetAll,
    removeCard: removeCard
  };
});
