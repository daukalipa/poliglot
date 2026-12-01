'use strict';
// Тесты js/lib/srs.js (LOGIC.md §1, Лейтнер). Время — только параметром today.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srs = require('../js/lib/srs.js');
const { deepFreeze, mkEntry } = require('./helpers/fixtures.js');

const T = '2026-12-01';

test('константы: INTERVALS, MAX_BOX, LEARNED_BOX', () => {
  assert.deepEqual(srs.INTERVALS, [1, 3, 7, 14, 30, 60]);
  assert.equal(srs.MAX_BOX, 6);
  assert.equal(srs.LEARNED_BOX, 4);
  assert.equal(srs.INTERVALS.length, srs.MAX_BOX);
});

// ---------- isDue ----------
test('isDue: box≥1 и due ≤ today', () => {
  assert.equal(srs.isDue(mkEntry({ box: 1, due: T }), T), true);
  assert.equal(srs.isDue(mkEntry({ box: 1, due: '2026-11-01' }), T), true);
  assert.equal(srs.isDue(mkEntry({ box: 3, due: '2026-11-30' }), T), true);
  assert.equal(srs.isDue(mkEntry({ box: 1, due: '2026-12-02' }), T), false);
  assert.equal(srs.isDue(mkEntry({ box: 6, due: '2027-01-30' }), T), false);
});

test('isDue: null/undefined → false; box 0 → false', () => {
  assert.equal(srs.isDue(null, T), false);
  assert.equal(srs.isDue(undefined, T), false);
  assert.equal(srs.isDue(mkEntry({ box: 0, due: T }), T), false);
});

test('isDue: сравнение строк дат через границу года', () => {
  assert.equal(srs.isDue(mkEntry({ due: '2026-12-31' }), '2027-01-01'), true);
  assert.equal(srs.isDue(mkEntry({ due: '2027-01-01' }), '2026-12-31'), false);
});

// ---------- isLearned ----------
test('isLearned: box ≥ 4 (LEARNED_BOX); null → false', () => {
  for (const box of [4, 5, 6]) assert.equal(srs.isLearned(mkEntry({ box })), true, 'box ' + box);
  for (const box of [1, 2, 3]) assert.equal(srs.isLearned(mkEntry({ box })), false, 'box ' + box);
  assert.equal(srs.isLearned(null), false);
  assert.equal(srs.isLearned(undefined), false);
});

// ---------- answer: «Знаю» ----------
test('answer(знаю): таблица из LOGIC.md от 2026-12-01', () => {
  const table = [
    [null, 1, '2026-12-02'],
    [1, 2, '2026-12-04'],
    [2, 3, '2026-12-08'],
    [3, 4, '2026-12-15'],
    [4, 5, '2026-12-31'],
    [5, 6, '2027-01-30'],
    [6, 6, '2027-01-30']
  ];
  for (const [was, box, due] of table) {
    const entry = was === null ? null : mkEntry({ box: was, due: T });
    const r = srs.answer(entry, true, T);
    assert.equal(r.box, box, 'было ' + was);
    assert.equal(r.due, due, 'due, было ' + was);
    assert.equal(r.lastReviewed, T);
  }
});

test('answer(знаю): новая → reps 1, lapses 0', () => {
  const r = srs.answer(null, true, T);
  assert.deepEqual(r, { box: 1, due: '2026-12-02', lastReviewed: T, reps: 1, lapses: 0 });
});

test('answer(знаю): reps+1, lapses не растёт', () => {
  const r = srs.answer(mkEntry({ box: 2, reps: 4, lapses: 2 }), true, T);
  assert.equal(r.reps, 5);
  assert.equal(r.lapses, 2);
});

// ---------- answer: «Не знаю» ----------
test('answer(не знаю): для любой коробки → box 1, due завтра', () => {
  for (const box of [1, 2, 3, 4, 5, 6]) {
    const r = srs.answer(mkEntry({ box }), false, T);
    assert.equal(r.box, 1, 'box ' + box);
    assert.equal(r.due, '2026-12-02', 'box ' + box);
    assert.equal(r.lastReviewed, T);
  }
});

test('answer(не знаю): lapses+1 для существующей записи (в т.ч. box 6)', () => {
  const r = srs.answer(deepFreeze(mkEntry({ box: 6, lapses: 1, reps: 9 })), false, T);
  assert.equal(r.lapses, 2);
  assert.equal(r.reps, 10);
  assert.equal(srs.answer(mkEntry({ box: 1, lapses: 0 }), false, T).lapses, 1);
});

test('answer(не знаю): новая (null) → box 1, lapses 0, reps 1', () => {
  assert.deepEqual(srs.answer(null, false, T), { box: 1, due: '2026-12-02', lastReviewed: T, reps: 1, lapses: 0 });
});

// ---------- общее ----------
test('answer: интервал считается от today, а не от старой due', () => {
  assert.equal(srs.answer(mkEntry({ box: 1, due: '2026-10-01' }), true, T).due, '2026-12-04');
  assert.equal(srs.answer(mkEntry({ box: 1, due: '2027-03-01' }), true, T).due, '2026-12-04');
});

test('answer: не мутирует запись, возвращает новый объект', () => {
  const e = deepFreeze(mkEntry({ box: 2 }));
  const r = srs.answer(e, true, T);
  assert.notEqual(r, e);
  assert.equal(e.box, 2);
  assert.equal(e.reps, 1);
});

test('answer: результат содержит ровно поля записи прогресса', () => {
  const r = srs.answer(mkEntry({ box: 2 }), true, T);
  assert.deepEqual(Object.keys(r).sort(), ['box', 'due', 'lapses', 'lastReviewed', 'reps']);
});

test('answer: переход через границу года и високосный день', () => {
  assert.equal(srs.answer(null, true, '2026-12-31').due, '2027-01-01');
  assert.equal(srs.answer(null, true, '2028-02-28').due, '2028-02-29');
  assert.equal(srs.answer(null, false, '2028-02-29').due, '2028-03-01');
});

test('answer: DST-безопасность (сдвиг считается по датам, не по часам)', () => {
  // 2026-03-29 и 2026-10-25 — дни перехода в Europe/Berlin; результат не должен зависеть от TZ
  assert.equal(srs.answer(null, true, '2026-03-28').due, '2026-03-29');
  assert.equal(srs.answer(null, true, '2026-03-29').due, '2026-03-30');
  assert.equal(srs.answer(mkEntry({ box: 1 }), true, '2026-03-26').due, '2026-03-29'); // +3
  assert.equal(srs.answer(mkEntry({ box: 1 }), true, '2026-10-22').due, '2026-10-25'); // +3
  assert.equal(srs.answer(mkEntry({ box: 2 }), true, '2026-10-18').due, '2026-10-25'); // +7
  assert.equal(srs.answer(mkEntry({ box: 3 }), true, '2026-03-15').due, '2026-03-29'); // +14
});

test('answer: цепочка «знаю» по всем коробкам достигает потолка 6 и держится на нём', () => {
  let e = null;
  const boxes = [];
  for (let i = 0; i < 8; i++) { e = srs.answer(e, true, T); boxes.push(e.box); }
  assert.deepEqual(boxes, [1, 2, 3, 4, 5, 6, 6, 6]);
  assert.equal(e.reps, 8);
  assert.equal(e.lapses, 0);
});
