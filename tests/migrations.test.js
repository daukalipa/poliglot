'use strict';
// Тесты js/lib/migrations.js (DATA-MODEL.md «Миграции», LOGIC.md §7).
// Контракт: migrate(raw) возвращает {state, from, to}; state — результат применения MIGRATIONS (санитизацию делает вызывающий).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const migrations = require('../js/lib/migrations.js');
const schema = require('../js/lib/schema.js');
const validate = require('../js/lib/validate.js');
const { deepClone, deepFreeze, withDirection, loadBackupFixture } = require('./helpers/fixtures.js');

test('migrate: фикстура v1 → from==to==1, данные не изменились', () => {
  const { state } = loadBackupFixture();
  const r = migrations.migrate(deepClone(state));
  assert.equal(r.from, 1);
  assert.equal(r.to, 1);
  assert.deepEqual(r.state, state);
});

test('migrate + sanitize: фикстура проходит без потерь и warnings', () => {
  const { state } = loadBackupFixture();
  const m = migrations.migrate(deepClone(state));
  const s = validate.sanitizeState(m.state);
  assert.deepEqual(s.warnings, []);
  assert.deepEqual(s.state, withDirection(state, 'en-ru'), 'v1 без direction → en-ru');
});

test('migrate: не мутирует вход', () => {
  const { state } = loadBackupFixture();
  assert.doesNotThrow(() => migrations.migrate(deepFreeze(deepClone(state))));
});

test('migrate: to равен CURRENT_SCHEMA_VERSION', () => {
  const { state } = loadBackupFixture();
  assert.equal(migrations.migrate(deepClone(state)).to, schema.CURRENT_SCHEMA_VERSION);
});

test('migrate: schemaVersion отсутствует / не целое / <1 → throw', () => {
  const { state } = loadBackupFixture();
  const withV = (v) => Object.assign(deepClone(state), { schemaVersion: v });
  const noV = deepClone(state);
  delete noV.schemaVersion;
  assert.throws(() => migrations.migrate(noV));
  for (const v of ['1', 1.5, 0, -1, NaN, null, undefined, true, {}, []]) {
    assert.throws(() => migrations.migrate(withV(v)), undefined, 'schemaVersion=' + JSON.stringify(v));
  }
});

test('migrate: schemaVersion > CURRENT → throw (store превратит в too-new)', () => {
  const { state } = loadBackupFixture();
  assert.throws(() => migrations.migrate(Object.assign(deepClone(state), { schemaVersion: schema.CURRENT_SCHEMA_VERSION + 1 })));
  assert.throws(() => migrations.migrate(Object.assign(deepClone(state), { schemaVersion: 99 })));
});

test('migrate: корень не объект → throw', () => {
  for (const v of [null, undefined, 'x', 5, []]) assert.throws(() => migrations.migrate(v));
});

test('MIGRATIONS: ключи — версии 2..CURRENT, значения — функции (в v1 таблица пуста)', () => {
  assert.equal(typeof migrations.MIGRATIONS, 'object');
  for (const k of Object.keys(migrations.MIGRATIONS)) {
    const n = Number(k);
    assert.ok(Number.isInteger(n) && n >= 2 && n <= schema.CURRENT_SCHEMA_VERSION, 'ключ ' + k);
    assert.equal(typeof migrations.MIGRATIONS[k], 'function');
  }
  if (schema.CURRENT_SCHEMA_VERSION === 1) assert.deepEqual(Object.keys(migrations.MIGRATIONS), []);
});
