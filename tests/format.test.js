'use strict';
// Тесты js/lib/format.js (LOGIC.md §2 + раздел «Уточнения после этапа 3»).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const format = require('../js/lib/format.js');

const DAYS = ['день', 'дня', 'дней'];

test('pluralRu: обязательные кейсы 0/1/2/5/11/21/22/111', () => {
  const cases = [[0, 'дней'], [1, 'день'], [2, 'дня'], [5, 'дней'], [11, 'дней'], [21, 'день'], [22, 'дня'], [111, 'дней']];
  for (const [n, word] of cases) assert.equal(format.pluralRu(n, DAYS), word, 'n=' + n);
});

test('pluralRu: 11–14 всегда many, включая 111–114 и 211', () => {
  for (const n of [11, 12, 13, 14, 111, 112, 113, 114, 211, 1011]) assert.equal(format.pluralRu(n, DAYS), 'дней', 'n=' + n);
});

test('pluralRu: 3–4, 23–24, 101–104 и 20/100', () => {
  assert.equal(format.pluralRu(3, DAYS), 'дня');
  assert.equal(format.pluralRu(4, DAYS), 'дня');
  assert.equal(format.pluralRu(23, DAYS), 'дня');
  assert.equal(format.pluralRu(24, DAYS), 'дня');
  assert.equal(format.pluralRu(101, DAYS), 'день');
  assert.equal(format.pluralRu(102, DAYS), 'дня');
  assert.equal(format.pluralRu(20, DAYS), 'дней');
  assert.equal(format.pluralRu(100, DAYS), 'дней');
  assert.equal(format.pluralRu(15, DAYS), 'дней');
  assert.equal(format.pluralRu(19, DAYS), 'дней');
});

test('pluralRu: правило по |n| для отрицательных', () => {
  assert.equal(format.pluralRu(-1, DAYS), 'день');
  assert.equal(format.pluralRu(-2, DAYS), 'дня');
  assert.equal(format.pluralRu(-11, DAYS), 'дней');
});

test('formatDateRu: день и месяц в родительном падеже, без ведущего нуля', () => {
  assert.equal(format.formatDateRu('2026-11-30'), '30 ноября');
  assert.equal(format.formatDateRu('2026-03-01'), '1 марта');
  assert.equal(format.formatDateRu('2026-12-09'), '9 декабря');
});

test('formatDateRu: все 12 месяцев', () => {
  const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  months.forEach((m, i) => {
    const key = '2026-' + String(i + 1).padStart(2, '0') + '-15';
    assert.equal(format.formatDateRu(key), '15 ' + m);
  });
});

test('formatDateRu: weekday — «понедельник, 30 ноября», все дни недели строчными', () => {
  assert.equal(format.formatDateRu('2026-11-30', { weekday: true }), 'понедельник, 30 ноября');
  const names = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];
  const keys = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
  keys.forEach((k, i) => assert.ok(format.formatDateRu(k, { weekday: true }).startsWith(names[i] + ', '), k));
});

test('formatDateRu: год добавляется, если передан todayKey и год отличается', () => {
  assert.equal(format.formatDateRu('2025-11-30', { todayKey: '2026-11-30' }), '30 ноября 2025');
  assert.equal(format.formatDateRu('2027-01-05', { todayKey: '2026-12-31' }), '5 января 2027');
});

test('formatDateRu: тот же год с todayKey — без года; без todayKey и year — без года', () => {
  assert.equal(format.formatDateRu('2026-11-30', { todayKey: '2026-12-31' }), '30 ноября');
  assert.equal(format.formatDateRu('2025-11-30'), '30 ноября');
});

test('formatDateRu: year:true добавляет год всегда; сочетается с weekday', () => {
  assert.equal(format.formatDateRu('2026-11-30', { year: true }), '30 ноября 2026');
  assert.equal(format.formatDateRu('2026-11-30', { weekday: true, year: true }), 'понедельник, 30 ноября 2026');
  assert.equal(format.formatDateRu('2025-11-30', { weekday: true, todayKey: '2026-11-30' }), 'воскресенье, 30 ноября 2025');
});

test('formatMinutes: уточнённый формат', () => {
  assert.equal(format.formatMinutes(0), '0 мин');
  assert.equal(format.formatMinutes(1), '1 мин');
  assert.equal(format.formatMinutes(25), '25 мин');
  assert.equal(format.formatMinutes(45), '45 мин');
  assert.equal(format.formatMinutes(59), '59 мин');
  assert.equal(format.formatMinutes(60), '1 ч');
  assert.equal(format.formatMinutes(65), '1 ч 5 мин');
  assert.equal(format.formatMinutes(120), '2 ч');
  assert.equal(format.formatMinutes(125), '2 ч 5 мин');
  assert.equal(format.formatMinutes(1440), '24 ч');
});
