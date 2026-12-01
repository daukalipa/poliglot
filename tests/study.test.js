'use strict';
// Тесты js/lib/study.js (LOGIC.md §3–§8, §10). Все функции чистые: today передаётся явно, вход не мутируется,
// записи прогресса вне колоды игнорируются. Колода собирается вручную через mkDeck (независимо от deck.js).
//
// Решения этапа 4 (приняты как спецификация):
//   dayCounts: newLeft = fresh.length, reviewsLeft = due.length;
//   nextDue: ближайшая due > today среди карточек колоды с записью; count — число карточек на эту дату; нет — null;
//   levelStats считает только карточки с этой меткой уровня; mastered = total>0 && learned===total; exhausted = fresh===0;
//   answer при ignored: те же progress и log (по ссылке или равные), wasNew=false, ignored=true.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const study = require('../js/lib/study.js');
const { mkDeck, mkEntry, deepFreeze, deepClone } = require('./helpers/fixtures.js');

const T = '2026-12-01';
const Y = '2026-11-30';
const ids = (cards) => cards.map((c) => c.id);

// ---------- newDoneToday ----------
test('newDoneToday: log[today].new, иначе 0', () => {
  assert.equal(study.newDoneToday({ [T]: { new: 4, reviews: 9 } }, T), 4);
  assert.equal(study.newDoneToday({ [Y]: { new: 4, reviews: 9 } }, T), 0);
  assert.equal(study.newDoneToday({}, T), 0);
  assert.equal(study.newDoneToday({ [T]: { new: 0, reviews: 3 } }, T), 0);
});

// ---------- answer ----------
test('answer: новая карточка «знаю» → запись box 1, due завтра, log.new+1, wasNew', () => {
  const r = study.answer(deepFreeze({}), deepFreeze({}), 'b_apple', true, T);
  assert.equal(r.ignored, false);
  assert.equal(r.wasNew, true);
  assert.deepEqual(r.progress.b_apple, { box: 1, due: '2026-12-02', lastReviewed: T, reps: 1, lapses: 0 });
  assert.deepEqual(r.log[T], { new: 1, reviews: 0 });
});

test('answer: новая карточка «не знаю» → box 1, due завтра, lapses 0, считается как new', () => {
  const r = study.answer({}, {}, 'b_apple', false, T);
  assert.deepEqual(r.progress.b_apple, { box: 1, due: '2026-12-02', lastReviewed: T, reps: 1, lapses: 0 });
  assert.deepEqual(r.log[T], { new: 1, reviews: 0 });
  assert.equal(r.wasNew, true);
});

test('answer: повтор по due-карточке «знаю» → коробка +1, log.reviews+1, wasNew=false', () => {
  const progress = { b_apple: mkEntry({ box: 2, due: T, lastReviewed: Y, reps: 2 }) };
  const r = study.answer(deepFreeze(progress), deepFreeze({ [T]: { new: 3, reviews: 1 } }), 'b_apple', true, T);
  assert.equal(r.wasNew, false);
  assert.equal(r.ignored, false);
  assert.equal(r.progress.b_apple.box, 3);
  assert.equal(r.progress.b_apple.due, '2026-12-08');
  assert.equal(r.progress.b_apple.reps, 3);
  assert.deepEqual(r.log[T], { new: 3, reviews: 2 });
});

test('answer: повтор «не знаю» → box 1, due завтра, lapses+1', () => {
  const progress = { b_apple: mkEntry({ box: 4, due: T, lastReviewed: Y, lapses: 0 }) };
  const r = study.answer(progress, {}, 'b_apple', false, T);
  assert.equal(r.progress.b_apple.box, 1);
  assert.equal(r.progress.b_apple.due, '2026-12-02');
  assert.equal(r.progress.b_apple.lapses, 1);
  assert.deepEqual(r.log[T], { new: 0, reviews: 1 });
});

test('answer: запись с lastReviewed=null (не новая) считается повтором, а не новой', () => {
  const progress = { w_aaaaaaa1: mkEntry({ box: 1, due: T, lastReviewed: null, reps: 0 }) };
  const r = study.answer(progress, {}, 'w_aaaaaaa1', true, T);
  assert.equal(r.wasNew, false);
  assert.deepEqual(r.log[T], { new: 0, reviews: 1 });
});

test('answer: lastReviewed === today → ничего не меняется, ignored:true, wasNew:false', () => {
  const progress = deepFreeze({ b_apple: mkEntry({ box: 1, due: '2026-12-02', lastReviewed: T, reps: 1 }) });
  const log = deepFreeze({ [T]: { new: 1, reviews: 0 } });
  for (const known of [true, false]) {
    const r = study.answer(progress, log, 'b_apple', known, T);
    assert.equal(r.ignored, true);
    assert.equal(r.wasNew, false);
    assert.deepEqual(r.progress, progress);
    assert.deepEqual(r.log, log);
  }
});

test('answer: ответ на вчерашнюю запись сегодня засчитывается (lastReviewed < today)', () => {
  const progress = { b_apple: mkEntry({ box: 1, due: T, lastReviewed: Y }) };
  assert.equal(study.answer(progress, {}, 'b_apple', true, T).ignored, false);
});

test('answer: не мутирует progress и log, возвращает новые объекты', () => {
  const progress = deepFreeze({ b_apple: mkEntry({ box: 2, due: T, lastReviewed: Y }) });
  const log = deepFreeze({ [Y]: { new: 5, reviews: 0 } });
  const r = study.answer(progress, log, 'b_apple', true, T);
  assert.notEqual(r.progress, progress);
  assert.notEqual(r.log, log);
  assert.equal(progress.b_apple.box, 2);
  assert.equal(log[T], undefined);
});

test('answer: остальные записи прогресса и дни лога остаются нетронутыми', () => {
  const progress = { b_apple: mkEntry({ box: 2, due: T, lastReviewed: Y }), b_pear: mkEntry({ box: 5, due: '2027-01-01' }) };
  const log = { [Y]: { new: 5, reviews: 2 } };
  const r = study.answer(progress, log, 'b_apple', true, T);
  assert.deepEqual(r.progress.b_pear, progress.b_pear);
  assert.deepEqual(r.log[Y], { new: 5, reviews: 2 });
});

test('answer: два ответа подряд за один день — второй игнорируется, лог не удваивается', () => {
  const r1 = study.answer({}, {}, 'b_apple', false, T);
  const r2 = study.answer(r1.progress, r1.log, 'b_apple', true, T);
  assert.equal(r2.ignored, true);
  assert.deepEqual(r2.progress, r1.progress);
  assert.deepEqual(r2.log, r1.log);
  assert.deepEqual(r2.log[T], { new: 1, reviews: 0 });
});

test('answer: в день перехода на летнее время (2026-03-29) и осенний (2026-10-25) due считается по датам', () => {
  assert.equal(study.answer({}, {}, 'b_a', true, '2026-03-29').progress.b_a.due, '2026-03-30');
  assert.equal(study.answer({}, {}, 'b_a', true, '2026-10-25').progress.b_a.due, '2026-10-26');
  assert.equal(study.answer({}, {}, 'b_a', false, '2026-10-24').progress.b_a.due, '2026-10-25');
});

// ---------- buildQueue ----------
const Q_DECK = () => mkDeck([
  { id: 'w_own00001', level: 'C1' },          // своё слово другого уровня — подаётся как новое
  { id: 'w_own00002', level: 'A1' },
  { id: 'b_a1x', level: 'A1' }, { id: 'b_a1y', level: 'A1' }, { id: 'b_a1z', level: 'A1' },
  { id: 'b_a2x', level: 'A2' }, { id: 'b_a2y', level: 'A2' },
  { id: 'b_b1x', level: 'B1' }
]);
const OPTS = (level, newPerDay, newDoneToday) => ({ level: level, newPerDay: newPerDay, newDoneToday: newDoneToday });

test('buildQueue: due — все уровни, box≥1 и due ≤ today; сортировка due, box, id', () => {
  const deck = Q_DECK();
  const progress = {
    b_a2y: mkEntry({ box: 1, due: T }),
    b_a1y: mkEntry({ box: 2, due: T }),
    b_b1x: mkEntry({ box: 1, due: '2026-11-25' }),
    b_a1x: mkEntry({ box: 1, due: T }),
    b_a1z: mkEntry({ box: 3, due: '2026-12-05' }),   // не due
    w_own00001: mkEntry({ box: 1, due: T })
  };
  const q = study.buildQueue(deck, deepFreeze(progress), T, OPTS('A1', 0, 0));
  assert.deepEqual(ids(q.due), ['b_b1x', 'b_a1x', 'b_a2y', 'w_own00001', 'b_a1y']);
  assert.deepEqual(q.fresh, []);
});

test('buildQueue: due с одинаковыми due и box сортируются по id (строково)', () => {
  const deck = mkDeck([{ id: 'b_bbb' }, { id: 'b_aaa' }, { id: 'b_ccc' }]);
  const progress = { b_bbb: mkEntry(), b_aaa: mkEntry(), b_ccc: mkEntry() };
  assert.deepEqual(ids(study.buildQueue(deck, progress, T, OPTS('A1', 0, 0)).due), ['b_aaa', 'b_bbb', 'b_ccc']);
});

test('buildQueue: due-карточки не ограничиваются лимитом новых', () => {
  const deck = Q_DECK();
  const progress = { b_a1x: mkEntry({ due: T }), b_a2x: mkEntry({ due: T }), b_b1x: mkEntry({ due: T }) };
  assert.equal(study.buildQueue(deck, progress, T, OPTS('A1', 0, 0)).due.length, 3);
});

test('buildQueue: fresh — без записи; свои любого уровня первыми, затем текущий уровень в порядке колоды', () => {
  const deck = Q_DECK();
  const q = study.buildQueue(deck, {}, T, OPTS('A1', 100, 0));
  assert.deepEqual(ids(q.fresh), ['w_own00001', 'w_own00002', 'b_a1x', 'b_a1y', 'b_a1z']);
  const q2 = study.buildQueue(deck, {}, T, OPTS('A2', 100, 0));
  assert.deepEqual(ids(q2.fresh), ['w_own00001', 'w_own00002', 'b_a2x', 'b_a2y']);
  const q3 = study.buildQueue(deck, {}, T, OPTS('C1', 100, 0));
  assert.deepEqual(ids(q3.fresh), ['w_own00001', 'w_own00002']);
});

test('buildQueue: карточки с записью (даже не due) не попадают в fresh', () => {
  const deck = Q_DECK();
  const progress = { b_a1x: mkEntry({ box: 2, due: '2026-12-10' }), w_own00001: mkEntry({ box: 1, due: '2026-12-02' }) };
  const q = study.buildQueue(deck, progress, T, OPTS('A1', 100, 0));
  assert.deepEqual(ids(q.fresh), ['w_own00002', 'b_a1y', 'b_a1z']);
  assert.deepEqual(q.due, []);
});

test('buildQueue: лимит fresh = max(0, newPerDay − newDoneToday)', () => {
  const deck = Q_DECK();
  const n = (p, d) => study.buildQueue(deck, {}, T, OPTS('A1', p, d)).fresh.length;
  assert.equal(n(3, 0), 3);
  assert.equal(n(3, 2), 1);
  assert.equal(n(3, 3), 0);
  assert.equal(n(3, 10), 0);
  assert.equal(n(0, 0), 0);
  assert.equal(n(100, 0), 5);
});

test('buildQueue: лимит берёт первые карточки порядка (свои раньше встроенных)', () => {
  const deck = Q_DECK();
  assert.deepEqual(ids(study.buildQueue(deck, {}, T, OPTS('A1', 3, 0)).fresh), ['w_own00001', 'w_own00002', 'b_a1x']);
  assert.deepEqual(ids(study.buildQueue(deck, {}, T, OPTS('A1', 3, 1)).fresh), ['w_own00001', 'w_own00002']);
});

test('buildQueue: записи прогресса вне колоды игнорируются', () => {
  const deck = Q_DECK();
  const progress = { b_ghost: mkEntry({ box: 1, due: '2026-01-01' }), w_ghost001: mkEntry({ box: 2, due: T }) };
  const q = study.buildQueue(deck, progress, T, OPTS('A1', 0, 0));
  assert.deepEqual(q.due, []);
});

test('buildQueue: возвращает карточки колоды (те же ссылки)', () => {
  const deck = Q_DECK();
  const q = study.buildQueue(deck, { b_a1x: mkEntry({ due: T }) }, T, OPTS('A1', 2, 0));
  assert.equal(q.due[0], deck.byId.get('b_a1x'));
  assert.equal(q.fresh[0], deck.byId.get('w_own00001'));
});

test('buildQueue: пустая колода → {due:[], fresh:[]}; не мутирует вход', () => {
  assert.deepEqual(study.buildQueue(mkDeck([]), {}, T, OPTS('A1', 10, 0)), { due: [], fresh: [] });
  const deck = deepFreeze(Q_DECK());
  const progress = deepFreeze({ b_a1x: mkEntry({ due: T }) });
  assert.doesNotThrow(() => study.buildQueue(deck, progress, T, OPTS('A1', 5, 0)));
});

test('buildQueue: отвеченная карточка выпадает из очереди сама', () => {
  const deck = Q_DECK();
  const before = study.buildQueue(deck, {}, T, OPTS('A1', 10, 0));
  assert.equal(before.fresh[0].id, 'w_own00001');
  const a = study.answer({}, {}, 'w_own00001', true, T);
  const after = study.buildQueue(deck, a.progress, T, OPTS('A1', 10, study.newDoneToday(a.log, T)));
  assert.equal(after.fresh.some((c) => c.id === 'w_own00001'), false);
  assert.equal(after.due.some((c) => c.id === 'w_own00001'), false);
});

test('buildQueue: «не знаю» на завтра — карточка не due сегодня', () => {
  const deck = Q_DECK();
  const a = study.answer({ b_a1x: mkEntry({ box: 3, due: T, lastReviewed: Y }) }, {}, 'b_a1x', false, T);
  const q = study.buildQueue(deck, a.progress, T, OPTS('A1', 0, 0));
  assert.equal(q.due.length, 0);
  const tomorrow = study.buildQueue(deck, a.progress, '2026-12-02', OPTS('A1', 0, 0));
  assert.deepEqual(ids(tomorrow.due), ['b_a1x']);
});

test('buildQueue: смена уровня посреди дня меняет только fresh, due и остаток лимита прежние', () => {
  const deck = Q_DECK();
  const progress = { b_b1x: mkEntry({ due: T }) };
  const a = study.buildQueue(deck, progress, T, OPTS('A1', 4, 1));
  const b = study.buildQueue(deck, progress, T, OPTS('A2', 4, 1));
  assert.deepEqual(a.due, b.due);
  assert.equal(a.fresh.length, 3);
  assert.equal(b.fresh.length, 3);
  assert.notDeepEqual(ids(a.fresh), ids(b.fresh));
});

// ---------- pickCurrent / updateRetry ----------
test('pickCurrent: сначала due, затем new, затем retry, иначе null', () => {
  const deck = Q_DECK();
  const c = (id) => deck.byId.get(id);
  const queue = { due: [c('b_a1x'), c('b_a1y')], fresh: [c('b_a2x')] };
  assert.deepEqual(study.pickCurrent(queue, ['b_a1z'], deck), { card: c('b_a1x'), kind: 'due' });
  assert.deepEqual(study.pickCurrent({ due: [], fresh: queue.fresh }, ['b_a1z'], deck), { card: c('b_a2x'), kind: 'new' });
  assert.deepEqual(study.pickCurrent({ due: [], fresh: [] }, ['b_a1z', 'b_a1y'], deck), { card: c('b_a1z'), kind: 'retry' });
  assert.equal(study.pickCurrent({ due: [], fresh: [] }, [], deck), null);
});

test('pickCurrent: retry — первый id, который есть в колоде (чужие id пропускаются)', () => {
  const deck = Q_DECK();
  const r = study.pickCurrent({ due: [], fresh: [] }, ['b_ghost', 'w_gone0001', 'b_a2y'], deck);
  assert.equal(r.kind, 'retry');
  assert.equal(r.card.id, 'b_a2y');
  assert.equal(study.pickCurrent({ due: [], fresh: [] }, ['b_ghost'], deck), null);
});

test('pickCurrent: не мутирует вход', () => {
  const deck = Q_DECK();
  const queue = deepFreeze({ due: [deck.byId.get('b_a1x')], fresh: [] });
  assert.doesNotThrow(() => study.pickCurrent(queue, deepFreeze(['b_a1y']), deck));
});

test('updateRetry: «знаю» убирает id, остальные сохраняют порядок', () => {
  assert.deepEqual(study.updateRetry(['a', 'b', 'c'], 'b', true), ['a', 'c']);
  assert.deepEqual(study.updateRetry(['a'], 'a', true), []);
  assert.deepEqual(study.updateRetry(['a', 'b'], 'zzz', true), ['a', 'b']);
});

test('updateRetry: «не знаю» переносит id в конец без дублей; новый id добавляется в конец', () => {
  assert.deepEqual(study.updateRetry(['a', 'b', 'c'], 'a', false), ['b', 'c', 'a']);
  assert.deepEqual(study.updateRetry(['a', 'b', 'c'], 'c', false), ['a', 'b', 'c']);
  assert.deepEqual(study.updateRetry(['a', 'b'], 'x', false), ['a', 'b', 'x']);
  assert.deepEqual(study.updateRetry([], 'x', false), ['x']);
  assert.deepEqual(study.updateRetry(['a', 'a', 'b'], 'a', false), ['b', 'a']);
});

test('updateRetry: возвращает новый массив, вход не мутируется', () => {
  const src = deepFreeze(['a', 'b']);
  const r = study.updateRetry(src, 'a', false);
  assert.notEqual(r, src);
  assert.deepEqual(src, ['a', 'b']);
});

// ---------- dayCounts ----------
test('dayCounts: newLeft = fresh.length, reviewsLeft = due.length, done из лога', () => {
  const queue = { due: [{}, {}, {}], fresh: [{}, {}] };
  const log = { [T]: { new: 4, reviews: 9 }, [Y]: { new: 10, reviews: 10 } };
  assert.deepEqual(study.dayCounts(queue, log, T), { newDone: 4, newLeft: 2, reviewsDone: 9, reviewsLeft: 3 });
});

test('dayCounts: нет записи в логе → done = 0; пустая очередь → left = 0', () => {
  assert.deepEqual(study.dayCounts({ due: [], fresh: [] }, {}, T), { newDone: 0, newLeft: 0, reviewsDone: 0, reviewsLeft: 0 });
  assert.deepEqual(study.dayCounts({ due: [{}], fresh: [] }, { [Y]: { new: 1, reviews: 1 } }, T), { newDone: 0, newLeft: 0, reviewsDone: 0, reviewsLeft: 1 });
});

test('dayCounts: заголовок N = newDone+newLeft, M = reviewsDone+reviewsLeft; при N+M=0 полоса 0% (скрыта в UI)', () => {
  const c = study.dayCounts({ due: [{}, {}], fresh: [{}] }, { [T]: { new: 3, reviews: 1 } }, T);
  assert.equal(c.newDone + c.newLeft, 4);
  assert.equal(c.reviewsDone + c.reviewsLeft, 3);
  const z = study.dayCounts({ due: [], fresh: [] }, {}, T);
  assert.equal(z.newDone + z.newLeft + z.reviewsDone + z.reviewsLeft, 0);
});

test('dayCounts: согласован с buildQueue после ответа', () => {
  const deck = mkDeck([{ id: 'b_a' }, { id: 'b_b' }, { id: 'b_c' }]);
  let progress = {}, log = {};
  const o = () => OPTS('A1', 2, study.newDoneToday(log, T));
  let c = study.dayCounts(study.buildQueue(deck, progress, T, o()), log, T);
  assert.deepEqual(c, { newDone: 0, newLeft: 2, reviewsDone: 0, reviewsLeft: 0 });
  const a = study.answer(progress, log, 'b_a', true, T);
  progress = a.progress; log = a.log;
  c = study.dayCounts(study.buildQueue(deck, progress, T, o()), log, T);
  assert.deepEqual(c, { newDone: 1, newLeft: 1, reviewsDone: 0, reviewsLeft: 0 });
});

// ---------- levelStats ----------
const S_DECK = () => mkDeck([
  { id: 'w_own00001', level: 'A1' }, { id: 'w_own00002', level: 'B1' },
  { id: 'b_a', level: 'A1' }, { id: 'b_b', level: 'A1' }, { id: 'b_c', level: 'A1' }, { id: 'b_d', level: 'A1' },
  { id: 'b_e', level: 'A2' }, { id: 'b_f', level: 'A2' }
]);

test('levelStats: ключи — все пять уровней с полями total/started/learned/due/fresh/exhausted/mastered', () => {
  const s = study.levelStats(S_DECK(), {}, T);
  assert.deepEqual(Object.keys(s).sort(), ['A1', 'A2', 'B1', 'B2', 'C1']);
  for (const l of Object.keys(s)) assert.deepEqual(Object.keys(s[l]).sort(), ['due', 'exhausted', 'fresh', 'learned', 'mastered', 'started', 'total']);
});

test('levelStats: счётчики по уровню (встроенные + свои с этой меткой)', () => {
  const progress = {
    b_a: mkEntry({ box: 4, due: '2026-12-15' }),       // выучено
    b_b: mkEntry({ box: 1, due: T }),                   // в изучении, due
    b_c: mkEntry({ box: 2, due: '2026-12-04' }),        // в изучении, не due
    w_own00001: mkEntry({ box: 5, due: '2026-12-31' }), // своё A1, выучено
    b_ghost: mkEntry({ box: 6, due: '2026-12-31' })     // вне колоды — игнорируется
  };
  const s = study.levelStats(S_DECK(), deepFreeze(progress), T);
  assert.deepEqual(s.A1, { total: 5, started: 4, learned: 2, due: 1, fresh: 1, exhausted: false, mastered: false });
  assert.deepEqual(s.A2, { total: 2, started: 0, learned: 0, due: 0, fresh: 2, exhausted: false, mastered: false });
  assert.deepEqual(s.B1, { total: 1, started: 0, learned: 0, due: 0, fresh: 1, exhausted: false, mastered: false });
});

test('levelStats: уровень без карточек — total 0, mastered false, exhausted true', () => {
  const s = study.levelStats(S_DECK(), {}, T);
  assert.deepEqual(s.C1, { total: 0, started: 0, learned: 0, due: 0, fresh: 0, exhausted: true, mastered: false });
  assert.deepEqual(s.B2, s.C1);
});

test('levelStats: mastered — все карточки уровня выучены (box ≥ 4); exhausted — новых нет', () => {
  const progress = {
    b_e: mkEntry({ box: 4, due: '2026-12-15' }), b_f: mkEntry({ box: 6, due: '2027-01-30' }),
    b_a: mkEntry({ box: 1, due: T }), b_b: mkEntry({ box: 1, due: T }), b_c: mkEntry({ box: 1, due: T }), b_d: mkEntry({ box: 1, due: T }),
    w_own00001: mkEntry({ box: 1, due: T })
  };
  const s = study.levelStats(S_DECK(), progress, T);
  assert.equal(s.A2.mastered, true);
  assert.equal(s.A2.exhausted, true);
  assert.equal(s.A1.mastered, false);
  assert.equal(s.A1.exhausted, true, 'новых нет, хотя не всё выучено');
});

test('levelStats: box 3 — ещё не «выучено» (граница LEARNED_BOX=4)', () => {
  const deck = mkDeck([{ id: 'b_x', level: 'A1' }]);
  assert.equal(study.levelStats(deck, { b_x: mkEntry({ box: 3, due: '2026-12-08' }) }, T).A1.learned, 0);
  assert.equal(study.levelStats(deck, { b_x: mkEntry({ box: 4, due: '2026-12-15' }) }, T).A1.learned, 1);
  assert.equal(study.levelStats(deck, { b_x: mkEntry({ box: 4, due: '2026-12-15' }) }, T).A1.mastered, true);
});

test('levelStats: due учитывает граничный день (due === today — due, завтра — нет)', () => {
  const deck = mkDeck([{ id: 'b_x', level: 'A1' }, { id: 'b_y', level: 'A1' }]);
  const s = study.levelStats(deck, { b_x: mkEntry({ due: T }), b_y: mkEntry({ due: '2026-12-02' }) }, T);
  assert.equal(s.A1.due, 1);
});

test('levelStats: свои слова других уровней на статистику уровня не влияют', () => {
  const deck = mkDeck([{ id: 'b_x', level: 'A1' }, { id: 'w_own00001', level: 'C1' }]);
  const s = study.levelStats(deck, { w_own00001: mkEntry({ box: 6, due: '2027-01-30' }) }, T);
  assert.equal(s.A1.total, 1);
  assert.equal(s.A1.started, 0);
  assert.equal(s.C1.total, 1);
  assert.equal(s.C1.mastered, true);
});

// ---------- streak ----------
const day = (n) => ({ new: n, reviews: 0 });

test('streak: пустой лог → {0,false}', () => {
  assert.deepEqual(study.streak({}, T), { count: 0, doneToday: false });
});

test('streak: примеры из документации', () => {
  // вчера и позавчера, сегодня нет → {2, false}
  assert.deepEqual(study.streak({ '2026-11-30': day(1), '2026-11-29': day(2) }, T), { count: 2, doneToday: false });
  // сегодня и вчера → {2, true}
  assert.deepEqual(study.streak({ [T]: day(1), '2026-11-30': day(1) }, T), { count: 2, doneToday: true });
  // не засчитан вчера и сегодня → {0, false}
  assert.deepEqual(study.streak({ '2026-11-28': day(5) }, T), { count: 0, doneToday: false });
});

test('streak: только сегодня → {1, true}', () => {
  assert.deepEqual(study.streak({ [T]: day(1) }, T), { count: 1, doneToday: true });
});

test('streak: день засчитан при new + reviews ≥ 1 (reviews тоже считается)', () => {
  assert.deepEqual(study.streak({ [T]: { new: 0, reviews: 1 } }, T), { count: 1, doneToday: true });
  assert.deepEqual(study.streak({ [T]: { new: 0, reviews: 0 }, '2026-11-30': day(1) }, T), { count: 1, doneToday: false });
});

test('streak: невыполненный сегодняшний день серию не рвёт', () => {
  const log = { '2026-11-30': day(3), '2026-11-29': day(3), '2026-11-28': day(3) };
  assert.deepEqual(study.streak(log, T), { count: 3, doneToday: false });
});

test('streak: пропуск дня обрывает серию', () => {
  const log = { [T]: day(1), '2026-11-30': day(1), '2026-11-28': day(1), '2026-11-27': day(1) };
  assert.deepEqual(study.streak(log, T), { count: 2, doneToday: true });
});

test('streak: через границу месяца и года', () => {
  const log = { '2027-01-02': day(1), '2027-01-01': day(1), '2026-12-31': day(1), '2026-12-30': day(1) };
  assert.deepEqual(study.streak(log, '2027-01-02'), { count: 4, doneToday: true });
  assert.deepEqual(study.streak(log, '2027-01-03'), { count: 4, doneToday: false });
});

test('streak: через дни перехода DST (Europe/Berlin 2026-03-29, 2026-10-25) — по датам, не по часам', () => {
  const spring = { '2026-03-30': day(1), '2026-03-29': day(1), '2026-03-28': day(1), '2026-03-27': day(1) };
  assert.deepEqual(study.streak(spring, '2026-03-30'), { count: 4, doneToday: true });
  const autumn = { '2026-10-26': day(1), '2026-10-25': day(1), '2026-10-24': day(1) };
  assert.deepEqual(study.streak(autumn, '2026-10-27'), { count: 3, doneToday: false });
  assert.deepEqual(study.streak(autumn, '2026-10-26'), { count: 3, doneToday: true });
});

test('streak: високосный день 2028-02-29', () => {
  const log = { '2028-03-01': day(1), '2028-02-29': day(1), '2028-02-28': day(1) };
  assert.deepEqual(study.streak(log, '2028-03-01'), { count: 3, doneToday: true });
});

test('streak: будущие дни в логе игнорируются (отсчёт от today)', () => {
  assert.deepEqual(study.streak({ '2026-12-05': day(1), [T]: day(1) }, T), { count: 1, doneToday: true });
});

test('streak: не мутирует лог', () => {
  assert.doesNotThrow(() => study.streak(deepFreeze({ [T]: day(1) }), T));
});

// ---------- nextDue ----------
test('nextDue: ближайшая due > today и число карточек на эту дату', () => {
  const deck = mkDeck([{ id: 'b_a' }, { id: 'b_b' }, { id: 'b_c' }, { id: 'b_d' }]);
  const progress = {
    b_a: mkEntry({ due: '2026-12-04' }), b_b: mkEntry({ due: '2026-12-02' }), b_c: mkEntry({ due: '2026-12-02' }), b_d: mkEntry({ due: '2026-12-09' })
  };
  assert.deepEqual(study.nextDue(deck, deepFreeze(progress), T), { date: '2026-12-02', count: 2 });
});

test('nextDue: due ≤ today не учитываются (они в очереди, а не «ближайший повтор»)', () => {
  const deck = mkDeck([{ id: 'b_a' }, { id: 'b_b' }]);
  const progress = { b_a: mkEntry({ due: T }), b_b: mkEntry({ due: '2026-11-20' }) };
  assert.equal(study.nextDue(deck, progress, T), null);
  progress.b_b = mkEntry({ due: '2026-12-03' });
  assert.deepEqual(study.nextDue(deck, progress, T), { date: '2026-12-03', count: 1 });
});

test('nextDue: нет записей → null; записи вне колоды игнорируются', () => {
  const deck = mkDeck([{ id: 'b_a' }]);
  assert.equal(study.nextDue(deck, {}, T), null);
  assert.equal(study.nextDue(deck, { b_ghost: mkEntry({ due: '2026-12-02' }) }, T), null);
  assert.equal(study.nextDue(mkDeck([]), {}, T), null);
});

test('nextDue: границы месяца/года — сравнение дат корректно', () => {
  const deck = mkDeck([{ id: 'b_a' }, { id: 'b_b' }]);
  const progress = { b_a: mkEntry({ due: '2027-01-02' }), b_b: mkEntry({ due: '2026-12-31' }) };
  assert.deepEqual(study.nextDue(deck, progress, T), { date: '2026-12-31', count: 1 });
});

// ---------- resetLevel / removeCard ----------
test('resetLevel: удаляет записи карточек уровня (встроенных и своих с этой меткой), остальные остаются', () => {
  const deck = S_DECK();
  const progress = {
    b_a: mkEntry(), b_b: mkEntry({ box: 3 }), b_e: mkEntry({ box: 2 }),
    w_own00001: mkEntry({ box: 5 }),      // своё, level A1 — удаляется
    w_own00002: mkEntry({ box: 5 }),      // своё, level B1 — остаётся
    b_ghost: mkEntry({ box: 6 })          // вне колоды — остаётся
  };
  const r = study.resetLevel(deepFreeze(progress), deck, 'A1');
  assert.deepEqual(Object.keys(r).sort(), ['b_e', 'b_ghost', 'w_own00002']);
  assert.deepEqual(r.b_e, progress.b_e);
});

test('resetLevel: уровень без карточек/записей — прогресс равен исходному; вход не мутируется', () => {
  const progress = deepFreeze({ b_a: mkEntry() });
  assert.deepEqual(study.resetLevel(progress, S_DECK(), 'C1'), progress);
  const r = study.resetLevel(progress, S_DECK(), 'A1');
  assert.deepEqual(r, {});
  assert.equal(Object.keys(progress).length, 1);
});

test('removeCard: убирает запись этого id, остальные не трогает, вход не мутируется', () => {
  const progress = deepFreeze({ w_own00001: mkEntry(), b_a: mkEntry({ box: 2 }) });
  const r = study.removeCard(progress, 'w_own00001');
  assert.deepEqual(Object.keys(r), ['b_a']);
  assert.deepEqual(r.b_a, progress.b_a);
  assert.deepEqual(study.removeCard(progress, 'w_absent01'), progress);
});

// ---------- сквозной сценарий ----------
test('сценарий дня: ответы по очереди, лимит новых общий, серия растёт', () => {
  const deck = mkDeck([{ id: 'b_a' }, { id: 'b_b' }, { id: 'b_c' }, { id: 'b_d' }]);
  let progress = {};
  let log = {};
  const queue = () => study.buildQueue(deck, progress, T, OPTS('A1', 2, study.newDoneToday(log, T)));
  for (let i = 0; i < 5; i++) {
    const cur = study.pickCurrent(queue(), [], deck);
    if (!cur) break;
    const a = study.answer(progress, log, cur.card.id, true, T);
    progress = a.progress; log = a.log;
  }
  assert.deepEqual(Object.keys(progress).sort(), ['b_a', 'b_b']);
  assert.deepEqual(log[T], { new: 2, reviews: 0 });
  assert.equal(study.pickCurrent(queue(), [], deck), null);
  assert.deepEqual(study.streak(log, T), { count: 1, doneToday: true });
  assert.deepEqual(study.nextDue(deck, progress, T), { date: '2026-12-02', count: 2 });
  // завтра обе карточки возвращаются повторами, а новые — снова по лимиту
  const next = study.buildQueue(deck, progress, '2026-12-02', OPTS('A1', 2, 0));
  assert.deepEqual(ids(next.due), ['b_a', 'b_b']);
  assert.deepEqual(ids(next.fresh), ['b_c', 'b_d']);
});

test('deepClone-хелпер не влияет на ответы (регрессия на мутацию через общий объект)', () => {
  const progress = { b_a: mkEntry({ box: 2, due: T, lastReviewed: Y }) };
  const snap = deepClone(progress);
  study.answer(progress, {}, 'b_a', true, T);
  assert.deepEqual(progress, snap);
});
