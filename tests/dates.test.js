'use strict';
// Тесты js/lib/dates.js (LOGIC.md §1). Локальное время строится через new Date(y, m, d, h, mi).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const dates = require('../js/lib/dates.js');
const { localDate } = require('./helpers/fixtures.js');

// ---------- todayKey ----------
test('todayKey: локальные компоненты даты при dayStartHour=0', () => {
  assert.equal(dates.todayKey(localDate(2026, 11, 30, 10, 15)), '2026-11-30');
  assert.equal(dates.todayKey(localDate(2026, 11, 30, 0, 0)), '2026-11-30');
  assert.equal(dates.todayKey(localDate(2026, 11, 30, 23, 59)), '2026-11-30');
});

test('todayKey: dayStartHour=3 — в 02:30 ещё вчера, в 03:00 уже сегодня', () => {
  assert.equal(dates.todayKey(localDate(2026, 11, 30, 2, 30), 3), '2026-11-29');
  assert.equal(dates.todayKey(localDate(2026, 11, 30, 2, 59), 3), '2026-11-29');
  assert.equal(dates.todayKey(localDate(2026, 11, 30, 3, 0), 3), '2026-11-30');
});

test('todayKey: переход через границу месяца и года из-за dayStartHour', () => {
  assert.equal(dates.todayKey(localDate(2026, 12, 1, 1, 0), 3), '2026-11-30');
  assert.equal(dates.todayKey(localDate(2027, 1, 1, 1, 0), 3), '2026-12-31');
  assert.equal(dates.todayKey(localDate(2028, 3, 1, 0, 30), 1), '2028-02-29');
});

test('todayKey: не использует UTC (поздний вечер локально остаётся своим днём)', () => {
  // 23:30 локально — в UTC это уже может быть другой день, но ключ обязан быть локальным
  assert.equal(dates.todayKey(localDate(2026, 6, 15, 23, 30)), '2026-06-15');
  assert.equal(dates.todayKey(localDate(2026, 6, 15, 0, 30)), '2026-06-15');
});

// ---------- isValidDateKey ----------
test('isValidDateKey: валидные ключи, включая 29 февраля високосного года', () => {
  for (const k of ['2026-11-30', '2028-02-29', '2000-02-29', '2026-12-31', '2026-01-01']) {
    assert.equal(dates.isValidDateKey(k), true, k);
  }
});

test('isValidDateKey: невалидные календарные даты и форматы', () => {
  const bad = ['2026-02-29', '2100-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '2026-1-1',
    '2026-11-3', '26-11-30', '2026/11/30', '2026-11-30T00:00', ' 2026-11-30', '', '2026-11-00'];
  for (const k of bad) assert.equal(dates.isValidDateKey(k), false, JSON.stringify(k));
});

test('isValidDateKey: не строки невалидны и не бросают', () => {
  for (const v of [null, undefined, 20261130, {}, [], true, new Date()]) {
    assert.equal(dates.isValidDateKey(v), false);
  }
});

// ---------- addDays / diffDays ----------
test('addDays: переходы месяца, года и високосного февраля', () => {
  assert.equal(dates.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(dates.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(dates.addDays('2028-03-01', -1), '2028-02-29');
  assert.equal(dates.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(dates.addDays('2028-02-29', 1), '2028-03-01');
  assert.equal(dates.addDays('2026-01-01', -1), '2025-12-31');
  assert.equal(dates.addDays('2026-11-30', 0), '2026-11-30');
  assert.equal(dates.addDays('2026-01-01', 365), '2027-01-01');
  assert.equal(dates.addDays('2028-01-01', 366), '2029-01-01');
});

test('addDays/diffDays: DST-безопасны в любом TZ (только UTC-арифметика)', () => {
  assert.equal(dates.addDays('2026-03-28', 1), '2026-03-29');
  assert.equal(dates.addDays('2026-03-29', 1), '2026-03-30');
  assert.equal(dates.addDays('2026-10-24', 1), '2026-10-25');
  assert.equal(dates.addDays('2026-10-25', 1), '2026-10-26');
  assert.equal(dates.diffDays('2026-03-28', '2026-03-30'), 2);
  assert.equal(dates.diffDays('2026-10-24', '2026-10-26'), 2);
  assert.equal(dates.diffDays('2026-03-29', '2026-10-25'), 210);
});

test('diffDays: знак, ноль, года', () => {
  assert.equal(dates.diffDays('2026-11-30', '2026-11-30'), 0);
  assert.equal(dates.diffDays('2026-11-30', '2026-12-01'), 1);
  assert.equal(dates.diffDays('2026-12-01', '2026-11-30'), -1);
  assert.equal(dates.diffDays('2026-12-31', '2027-01-01'), 1);
  assert.equal(dates.diffDays('2026-01-01', '2027-01-01'), 365);
  assert.equal(dates.diffDays('2028-01-01', '2029-01-01'), 366);
  assert.ok(Number.isInteger(dates.diffDays('2026-03-28', '2026-03-30')));
});

// ---------- weekdayIso / startOfWeek ----------
test('weekdayIso: Пн=1 … Вс=7', () => {
  assert.equal(dates.weekdayIso('2026-11-30'), 1);
  assert.equal(dates.weekdayIso('2026-12-01'), 2);
  assert.equal(dates.weekdayIso('2026-12-02'), 3);
  assert.equal(dates.weekdayIso('2026-12-03'), 4);
  assert.equal(dates.weekdayIso('2026-12-04'), 5);
  assert.equal(dates.weekdayIso('2026-12-05'), 6);
  assert.equal(dates.weekdayIso('2026-12-06'), 7);
  assert.equal(dates.weekdayIso('2028-02-29'), 2);
});

test('startOfWeek: понедельник — он сам, воскресенье — понедельник 6 дней назад', () => {
  assert.equal(dates.startOfWeek('2026-11-30'), '2026-11-30');
  assert.equal(dates.startOfWeek('2026-12-06'), '2026-11-30');
  assert.equal(dates.startOfWeek('2026-12-03'), '2026-11-30');
});

test('startOfWeek: неделя на стыке месяца и года', () => {
  assert.equal(dates.startOfWeek('2027-01-01'), '2026-12-28'); // пятница
  assert.equal(dates.startOfWeek('2026-03-01'), '2026-02-23'); // воскресенье
});

// ---------- rangeDays ----------
test('rangeDays: включительно, один день, через месяц и год', () => {
  assert.deepEqual(dates.rangeDays('2026-11-28', '2026-11-30'), ['2026-11-28', '2026-11-29', '2026-11-30']);
  assert.deepEqual(dates.rangeDays('2026-11-30', '2026-11-30'), ['2026-11-30']);
  assert.deepEqual(dates.rangeDays('2026-12-30', '2027-01-02'), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(dates.rangeDays('2028-02-28', '2028-03-01'), ['2028-02-28', '2028-02-29', '2028-03-01']);
});

test('rangeDays: to < from — пустой массив', () => {
  assert.deepEqual(dates.rangeDays('2026-11-30', '2026-11-29'), []);
});

// ---------- время суток ----------
test('isValidTime: границы HH:MM', () => {
  for (const t of ['00:00', '09:05', '12:30', '23:59']) assert.equal(dates.isValidTime(t), true, t);
  for (const t of ['24:00', '9:00', '09:60', '23:60', '', 'ab:cd', '12:5', '12-30', '1230', ' 12:30', null, undefined, 930]) {
    assert.equal(dates.isValidTime(t), false, String(t));
  }
});

test('timeToMinutes: минуты от полуночи', () => {
  assert.equal(dates.timeToMinutes('00:00'), 0);
  assert.equal(dates.timeToMinutes('09:30'), 570);
  assert.equal(dates.timeToMinutes('23:59'), 1439);
});

test('minutesOfDay: локальные минуты от полуночи', () => {
  assert.equal(dates.minutesOfDay(localDate(2026, 11, 30, 0, 0)), 0);
  assert.equal(dates.minutesOfDay(localDate(2026, 11, 30, 13, 45)), 825);
  assert.equal(dates.minutesOfDay(localDate(2026, 11, 30, 23, 59)), 1439);
});

// ---------- msUntilNextDay ----------
const H = 3600000;

test('msUntilNextDay: обычный день (без DST) — 24 ч от полуночи, 1 ч от 23:00', () => {
  assert.equal(dates.msUntilNextDay(localDate(2026, 11, 30, 0, 0)), 24 * H);
  assert.equal(dates.msUntilNextDay(localDate(2026, 11, 30, 23, 0)), 1 * H);
  assert.equal(dates.msUntilNextDay(localDate(2026, 11, 30, 23, 59)), 60000);
});

test('msUntilNextDay: dayStartHour=3 — граница в 03:00 локального времени', () => {
  assert.equal(dates.msUntilNextDay(localDate(2026, 11, 30, 2, 30), 3), 30 * 60000);
  assert.equal(dates.msUntilNextDay(localDate(2026, 11, 30, 3, 0), 3), 24 * H);
  assert.equal(dates.msUntilNextDay(localDate(2026, 11, 30, 23, 0), 3), 4 * H);
});

test('msUntilNextDay: DST весна Europe/Berlin 2026-03-29 — 23 часа', (t) => {
  if (process.env.TZ !== 'Europe/Berlin') {
    t.skip('нужен TZ=Europe/Berlin (запуск: npm run test:tz)');
    return;
  }
  assert.equal(dates.msUntilNextDay(new Date(2026, 2, 29, 0, 0)), 23 * H);
});

test('msUntilNextDay: DST осень Europe/Berlin 2026-10-25 — 25 часов', (t) => {
  if (process.env.TZ !== 'Europe/Berlin') {
    t.skip('нужен TZ=Europe/Berlin (запуск: npm run test:tz)');
    return;
  }
  assert.equal(dates.msUntilNextDay(new Date(2026, 9, 25, 0, 0)), 25 * H);
});

test('todayKey: в день перехода на летнее время Berlin ключи корректны', (t) => {
  if (process.env.TZ !== 'Europe/Berlin') {
    t.skip('нужен TZ=Europe/Berlin (запуск: npm run test:tz)');
    return;
  }
  assert.equal(dates.todayKey(new Date(2026, 2, 29, 12, 0)), '2026-03-29');
  assert.equal(dates.todayKey(new Date(2026, 2, 29, 23, 59)), '2026-03-29');
  assert.equal(dates.todayKey(new Date(2026, 2, 30, 0, 0)), '2026-03-30');
  assert.equal(dates.todayKey(new Date(2026, 9, 25, 12, 0)), '2026-10-25');
});

test('dates: функции не мутируют входной Date', () => {
  const d = localDate(2026, 11, 30, 10, 15);
  const before = d.getTime();
  dates.todayKey(d, 3); dates.minutesOfDay(d); dates.msUntilNextDay(d, 3);
  assert.equal(d.getTime(), before);
});

// ---------- minutesOfAppDay ----------
test('minutesOfAppDay: dayStartHour=0 — совпадает с minutesOfDay', () => {
  assert.equal(dates.minutesOfAppDay(localDate(2026, 11, 30, 0, 0), 0), 0);
  assert.equal(dates.minutesOfAppDay(localDate(2026, 11, 30, 13, 45), 0), 825);
  assert.equal(dates.minutesOfAppDay(localDate(2026, 11, 30, 23, 59)), 1439);
});

test('minutesOfAppDay: dayStartHour=3 — до 03:00 к минутам добавляются сутки (день приложения ещё вчерашний)', () => {
  assert.equal(dates.minutesOfAppDay(localDate(2026, 11, 30, 1, 30), 3), 1530);
  assert.equal(dates.minutesOfAppDay(localDate(2026, 11, 30, 0, 0), 3), 1440);
  assert.equal(dates.minutesOfAppDay(localDate(2026, 11, 30, 2, 59), 3), 1619);
  assert.equal(dates.minutesOfAppDay(localDate(2026, 11, 30, 3, 0), 3), 180);
  assert.equal(dates.minutesOfAppDay(localDate(2026, 11, 30, 21, 0), 3), 1260);
});

test('minutesOfAppDay: некорректный dayStartHour трактуется как 0', () => {
  assert.equal(dates.minutesOfAppDay(localDate(2026, 11, 30, 1, 30), undefined), 90);
  assert.equal(dates.minutesOfAppDay(localDate(2026, 11, 30, 1, 30), -2), 90);
  assert.equal(dates.minutesOfAppDay(localDate(2026, 11, 30, 1, 30), 'x'), 90);
});
