'use strict';
// Тесты js/lib/schema.js (DATA-MODEL.md «Схема v1», «Лимиты», «Правила id»).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const schema = require('../js/lib/schema.js');
const validate = require('../js/lib/validate.js');
const { NOW_ISO, emptyState, deepClone } = require('./helpers/fixtures.js');

test('CURRENT_SCHEMA_VERSION = 1', () => {
  assert.equal(schema.CURRENT_SCHEMA_VERSION, 1);
});

test('LEVELS и RANKS', () => {
  assert.deepEqual(schema.LEVELS, ['A1', 'A2', 'B1', 'B2', 'C1']);
  assert.deepEqual(schema.RANKS, { A1: 'Ученик', A2: 'Ниндзя', B1: 'Воин тени', B2: 'Мастер клинка', C1: 'Сэнсэй' });
});

test('DEFAULT_SETTINGS соответствует DATA-MODEL.md', () => {
  assert.deepEqual(schema.DEFAULT_SETTINGS, { level: 'A1', newPerDay: 10, direction: 'en-ru' });
});

test('LIMITS: строковые лимиты и потолки', () => {
  const L = schema.LIMITS;
  assert.equal(L.en, 60);
  assert.equal(L.ru, 120);
  assert.equal(L.example, 200);
  assert.equal(L.maxWords, 2000);
  assert.equal(L.maxProgress, 5000);
  assert.equal(L.maxLogDays, 3660);
  assert.equal(L.maxImportBytes, 5e6);
});

test('RANGES: newPerDay 0..100, box 1..6', () => {
  const R = schema.RANGES;
  assert.deepEqual(R.newPerDay, [0, 100]);
  assert.deepEqual(R.box, [1, 6]);
});

test('STORAGE_KEYS и UI_KEYS: все с префиксом poliglot., ни одного damu.', () => {
  const all = Object.values(schema.STORAGE_KEYS).concat(Object.values(schema.UI_KEYS));
  assert.ok(all.length >= 6);
  for (const k of all) assert.match(k, /^poliglot\./, k);
  const st = Object.values(schema.STORAGE_KEYS);
  for (const k of ['poliglot.state', 'poliglot.backup.daily', 'poliglot.backup.preimport', 'poliglot.backup.premigration', 'poliglot.corrupt', 'poliglot.probe']) {
    assert.ok(st.includes(k), 'нет ключа ' + k);
  }
  assert.ok(Object.values(schema.UI_KEYS).includes('poliglot.ui.hideInstallHint'));
});

test('PREIMPORT_TTL_DAYS = 30', () => {
  assert.equal(schema.PREIMPORT_TTL_DAYS, 30);
});

test('BUILTIN_ID_RE и CUSTOM_ID_RE', () => {
  assert.ok(schema.BUILTIN_ID_RE.test('b_apple'));
  assert.ok(schema.BUILTIN_ID_RE.test('b_give-up'));
  assert.ok(schema.BUILTIN_ID_RE.test('b_a1'));
  for (const bad of ['apple', 'b_', 'b_-x', 'b_x-', 'b_a--b', 'b_Apple', 'b_a b', 'b_a_b', 'w_apple1']) {
    assert.equal(schema.BUILTIN_ID_RE.test(bad), false, bad);
  }
  assert.ok(schema.CUSTOM_ID_RE.test('w_aaaaaa'));
  assert.ok(schema.CUSTOM_ID_RE.test('w_' + 'a'.repeat(24)));
  for (const bad of ['w_aaaaa', 'w_' + 'a'.repeat(25), 'b_aaaaaa', 'w_AAAAAA', 'w_aaa-aaa', 'x_aaaaaaa']) {
    assert.equal(schema.CUSTOM_ID_RE.test(bad), false, bad);
  }
});

test('isCardId: валидные встроенные и свои id', () => {
  for (const id of ['b_apple', 'b_give-up', 'w_aaaaaaa1', 'w_mi3k2e33k9x2ab01']) assert.equal(schema.isCardId(id), true, id);
});

test('isCardId: лимит 50 символов — весь id включая «b_»', () => {
  const ok50 = 'b_' + 'a'.repeat(48);
  const bad51 = 'b_' + 'a'.repeat(49);
  assert.equal(ok50.length, 50);
  assert.equal(schema.isCardId(ok50), true);
  assert.equal(schema.isCardId(bad51), false);
});

test('isCardId: __proto__, constructor, prototype и прочий мусор отсекаются', () => {
  for (const id of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', '', 'b_', 'w_', ' b_apple', 'b_apple ']) {
    assert.equal(schema.isCardId(id), false, JSON.stringify(id));
  }
  for (const v of [null, undefined, 5, {}, [], true]) assert.equal(schema.isCardId(v), false, String(v));
});

test('createEmptyState: структура пустого состояния', () => {
  assert.deepEqual(schema.createEmptyState(NOW_ISO), emptyState(NOW_ISO));
  assert.deepEqual(schema.createEmptyState(NOW_ISO), {
    schemaVersion: 1,
    meta: { createdAt: NOW_ISO, updatedAt: NOW_ISO, lastExportAt: null },
    settings: { level: 'A1', newPerDay: 10, direction: 'en-ru' },
    progress: {}, words: [], log: {}
  });
});

test('createEmptyState: meta из nowIso, lastExportAt = null', () => {
  const s = schema.createEmptyState('2026-01-02T03:04:05.000Z');
  assert.equal(s.meta.createdAt, '2026-01-02T03:04:05.000Z');
  assert.equal(s.meta.updatedAt, '2026-01-02T03:04:05.000Z');
  assert.equal(s.meta.lastExportAt, null);
});

test('createEmptyState: независимые копии (нет общих ссылок с DEFAULT_SETTINGS и между вызовами)', () => {
  const a = schema.createEmptyState(NOW_ISO);
  const b = schema.createEmptyState(NOW_ISO);
  assert.notEqual(a.settings, schema.DEFAULT_SETTINGS);
  a.settings.newPerDay = 50;
  a.progress.b_x = {};
  a.words.push({});
  a.log['2026-11-30'] = { new: 1, reviews: 0 };
  assert.equal(b.settings.newPerDay, 10);
  assert.deepEqual(b.progress, {});
  assert.deepEqual(b.words, []);
  assert.deepEqual(b.log, {});
  assert.equal(schema.DEFAULT_SETTINGS.newPerDay, 10);
});

test('createEmptyState: проходит sanitizeState без warnings и без потерь', () => {
  const s = schema.createEmptyState(NOW_ISO);
  const r = validate.sanitizeState(deepClone(s));
  assert.equal(r.fatal, null);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.state, s);
});

// ---------- 1.1.0: направление карточек ----------
test('DIRECTIONS = [en-ru, ru-en], заморожен', () => {
  assert.deepEqual(schema.DIRECTIONS, ['en-ru', 'ru-en']);
  assert.ok(Object.isFrozen(schema.DIRECTIONS));
});

test('DEFAULT_SETTINGS.direction = en-ru и входит в DIRECTIONS', () => {
  assert.equal(schema.DEFAULT_SETTINGS.direction, 'en-ru');
  assert.ok(schema.DIRECTIONS.includes(schema.DEFAULT_SETTINGS.direction));
});

test('createEmptyState: settings.direction = en-ru; schemaVersion остаётся 1', () => {
  const s = schema.createEmptyState(NOW_ISO);
  assert.equal(s.settings.direction, 'en-ru');
  assert.equal(s.schemaVersion, 1);
  assert.deepEqual(Object.keys(s.settings).sort(), ['direction', 'level', 'newPerDay']);
});

test('createEmptyState: direction независим между вызовами и от DEFAULT_SETTINGS', () => {
  const a = schema.createEmptyState(NOW_ISO);
  const b = schema.createEmptyState(NOW_ISO);
  a.settings.direction = 'ru-en';
  assert.equal(b.settings.direction, 'en-ru');
  assert.equal(schema.DEFAULT_SETTINGS.direction, 'en-ru');
});

// ---------- 1.2.0: RANK_STEPS ----------
test('RANK_STEPS: пять рангов по числу выученных слов (0/50/150/300/600), по возрастанию', () => {
  assert.deepEqual(schema.RANK_STEPS, [
    { min: 0, name: 'Ученик' }, { min: 50, name: 'Ниндзя' }, { min: 150, name: 'Воин тени' },
    { min: 300, name: 'Мастер клинка' }, { min: 600, name: 'Сэнсэй' }
  ]);
  for (let i = 1; i < schema.RANK_STEPS.length; i++) assert.ok(schema.RANK_STEPS[i].min > schema.RANK_STEPS[i - 1].min);
});

test('RANK_STEPS: заморожен глубоко (deepFreeze)', () => {
  assert.equal(Object.isFrozen(schema.RANK_STEPS), true);
  for (const r of schema.RANK_STEPS) assert.equal(Object.isFrozen(r), true);
  assert.throws(() => { 'use strict'; schema.RANK_STEPS.push({ min: 1, name: 'x' }); }, TypeError);
  assert.throws(() => { 'use strict'; schema.RANK_STEPS[0].name = 'x'; }, TypeError);
});

test('1.2.0: LEVELS, BUILTIN_ID_RE и settings.level остаются в модели (совместимость)', () => {
  assert.deepEqual(schema.LEVELS, ['A1', 'A2', 'B1', 'B2', 'C1']);
  assert.ok(schema.BUILTIN_ID_RE instanceof RegExp);
  assert.equal(schema.createEmptyState('2026-11-30T10:15:00.000Z').settings.level, 'A1');
});
