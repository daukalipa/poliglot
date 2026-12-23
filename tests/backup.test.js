'use strict';
// Тесты js/lib/backup.js (DATA-MODEL.md «Конверт бэкапа»).
// Контракт summarizeState: {progress, words, days, level} — число записей прогресса, своих слов,
// дней в log и текущий уровень (settings.level). isBackupDue в Poliglot отсутствует.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const backup = require('../js/lib/backup.js');
const { loadBackupFixture, deepClone, deepFreeze, emptyState, withDirection, mkWord, mkEntry, NOW_ISO } = require('./helpers/fixtures.js');

test('buildBackup: конверт app/kind/schemaVersion/appVersion/exportedAt/state', () => {
  const { state } = loadBackupFixture();
  const env = backup.buildBackup(state, { nowIso: NOW_ISO, appVersion: '1.0.0' });
  assert.equal(env.app, 'poliglot');
  assert.equal(env.kind, 'backup');
  assert.equal(env.schemaVersion, 1);
  assert.equal(env.appVersion, '1.0.0');
  assert.equal(env.exportedAt, NOW_ISO);
  assert.deepEqual(env.state, state);
});

test('buildBackup: совпадает с эталонным конвертом фикстуры', () => {
  const { envelope, state } = loadBackupFixture();
  assert.deepEqual(backup.buildBackup(state, { nowIso: envelope.exportedAt, appVersion: envelope.appVersion }), envelope);
});

test('buildBackup: не мутирует state', () => {
  const { state } = loadBackupFixture();
  assert.doesNotThrow(() => backup.buildBackup(deepFreeze(deepClone(state)), { nowIso: NOW_ISO, appVersion: '1.0.0' }));
});

test('serializeBackup: JSON с отступом 2, стабильный, обратимый', () => {
  const { envelope } = loadBackupFixture();
  const t1 = backup.serializeBackup(envelope);
  const t2 = backup.serializeBackup(deepClone(envelope));
  assert.equal(t1, t2);
  assert.ok(t1.startsWith('{\n  "app": "poliglot"'));
  assert.deepEqual(JSON.parse(t1), envelope);
});

test('backupFileName: poliglot-backup-YYYY-MM-DD.json', () => {
  assert.equal(backup.backupFileName('2026-11-30'), 'poliglot-backup-2026-11-30.json');
  assert.equal(backup.backupFileName('2028-02-29'), 'poliglot-backup-2028-02-29.json');
});

test('utf8Length: байты UTF-8, а не символы', () => {
  assert.equal(backup.utf8Length(''), 0);
  assert.equal(backup.utf8Length('abc'), 3);
  assert.equal(backup.utf8Length('кошка'), 10);
  assert.equal(backup.utf8Length('€'), 3);
  assert.equal(backup.utf8Length('😀'), 4);
});

test('isBackupDue в Poliglot отсутствует (напоминаний о бэкапе нет)', () => {
  assert.equal(backup.isBackupDue, undefined);
});

// ---------- parseBackup ----------
test('parseBackup: эталонный файл → ok, state без потерь, fromVersion=1, warnings пусты', () => {
  const { text, state } = loadBackupFixture();
  const r = backup.parseBackup(text);
  assert.equal(r.ok, true);
  assert.deepEqual(r.state, withDirection(state, 'en-ru'), 'фикстура v1 без direction → direction = en-ru');
  assert.equal(r.fromVersion, 1);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.summary, backup.summarizeState(state));
});

test('parseBackup: round-trip buildBackup → serializeBackup → parseBackup', () => {
  const { state } = loadBackupFixture();
  const text = backup.serializeBackup(backup.buildBackup(state, { nowIso: NOW_ISO, appVersion: '1.0.0' }));
  const r = backup.parseBackup(text);
  assert.equal(r.ok, true);
  assert.deepEqual(r.state, withDirection(state, 'en-ru'));
});

test('parseBackup: BOM в начале файла снимается', () => {
  const { text, state } = loadBackupFixture();
  const r = backup.parseBackup('﻿' + text);
  assert.equal(r.ok, true);
  assert.deepEqual(r.state, withDirection(state, 'en-ru'));
});

test('parseBackup: слишком большой файл (по умолчанию 5 МБ) → ok:false', () => {
  const { text } = loadBackupFixture();
  const r = backup.parseBackup(text + ' '.repeat(5e6 + 1));
  assert.equal(r.ok, false);
  assert.equal(typeof r.error, 'string');
  assert.ok(r.error.length > 0);
});

test('parseBackup: лимит считается в БАЙТАХ UTF-8 и настраивается maxBytes', () => {
  const { text } = loadBackupFixture();
  const bytes = Buffer.byteLength(text, 'utf8');
  assert.ok(bytes > text.length, 'фикстура содержит кириллицу — байтов больше, чем символов');
  assert.equal(backup.parseBackup(text, { maxBytes: bytes }).ok, true);
  assert.equal(backup.parseBackup(text, { maxBytes: bytes - 1 }).ok, false);
  assert.equal(backup.parseBackup(text, { maxBytes: text.length }).ok, false);
});

test('parseBackup: не JSON → ok:false, не бросает', () => {
  for (const t of ['', 'не json', '{broken', '{"app":"poliglot",']) {
    let r;
    assert.doesNotThrow(() => { r = backup.parseBackup(t); }, t);
    assert.equal(r.ok, false);
    assert.equal(typeof r.error, 'string');
  }
});

test('parseBackup: бэкап Damu отклоняется текстом «Это не резервная копия Poliglot»', () => {
  const { envelope } = loadBackupFixture();
  const damu = Object.assign(deepClone(envelope), { app: 'damu' });
  const r = backup.parseBackup(JSON.stringify(damu));
  assert.equal(r.ok, false);
  assert.ok(r.error.includes('Это не резервная копия Poliglot'), r.error);
});

test('parseBackup: не конверт (app/kind/корень) → ok:false', () => {
  const { envelope } = loadBackupFixture();
  const bad = [
    Object.assign(deepClone(envelope), { app: 'other' }),
    Object.assign(deepClone(envelope), { app: 'damu' }),
    Object.assign(deepClone(envelope), { kind: 'ics' }),
    Object.assign(deepClone(envelope), { app: undefined }),
    deepClone(envelope.state), // голое состояние без конверта
    [], null, 42, 'str'
  ];
  for (const b of bad) assert.equal(backup.parseBackup(JSON.stringify(b)).ok, false, JSON.stringify(b).slice(0, 60));
});

test('parseBackup: schemaVersion не целое / <1 / отсутствует → ok:false', () => {
  const { envelope } = loadBackupFixture();
  for (const v of ['1', 1.5, 0, -1, null]) {
    assert.equal(backup.parseBackup(JSON.stringify(Object.assign(deepClone(envelope), { schemaVersion: v }))).ok, false, String(v));
  }
  const noV = deepClone(envelope);
  delete noV.schemaVersion;
  assert.equal(backup.parseBackup(JSON.stringify(noV)).ok, false);
});

test('parseBackup: версия новее поддерживаемой → ok:false', () => {
  const { envelope } = loadBackupFixture();
  const r = backup.parseBackup(JSON.stringify(Object.assign(deepClone(envelope), { schemaVersion: 99 })));
  assert.equal(r.ok, false);
  assert.equal(typeof r.error, 'string');
});

test('parseBackup: отсутствует state или он не объект → ok:false', () => {
  const { envelope } = loadBackupFixture();
  const noState = deepClone(envelope);
  delete noState.state;
  assert.equal(backup.parseBackup(JSON.stringify(noState)).ok, false);
  assert.equal(backup.parseBackup(JSON.stringify(Object.assign(deepClone(envelope), { state: 'x' }))).ok, false);
  assert.equal(backup.parseBackup(JSON.stringify(Object.assign(deepClone(envelope), { state: [] }))).ok, false);
});

test('parseBackup: __proto__ в конверте, progress и log не загрязняет прототип', () => {
  const { text } = loadBackupFixture();
  const evil = text
    .replace('"app": "poliglot"', '"__proto__": {"polluted": true}, "app": "poliglot"')
    .replace('"progress": {', '"progress": {\n      "__proto__": {"box": 2, "due": "2026-12-01", "polluted2": true},')
    .replace('"log": {', '"log": {\n      "__proto__": {"new": 1, "reviews": 1},');
  const r = backup.parseBackup(evil);
  assert.equal(({}).polluted, undefined);
  assert.equal(({}).polluted2, undefined);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(r.ok, true);
  assert.equal(Object.keys(r.state.progress).includes('__proto__'), false);
  assert.equal(Object.keys(r.state.log).includes('__proto__'), false);
});

test('parseBackup: state без schemaVersion с собственным ключом __proto__ — прототип копии не меняется', () => {
  const env = '{"app":"poliglot","kind":"backup","schemaVersion":1,"exportedAt":"2026-11-30T10:00:00.000Z","state":' +
    '{"__proto__":{"schemaVersion":99,"polluted3":true},"meta":{"createdAt":"2026-11-30T10:00:00.000Z"},"progress":{}}}';
  const r = backup.parseBackup(env);
  assert.equal(r.ok, true);
  assert.equal(r.fromVersion, 1);
  assert.equal(({}).polluted3, undefined);
  assert.equal(Object.getPrototypeOf(r.state), Object.prototype);
  assert.equal(r.state.polluted3, undefined);
  assert.equal(r.state.schemaVersion, 1);
});

test('parseBackup: грязные данные чистятся, число отброшенного — в warnings', () => {
  const { envelope } = loadBackupFixture();
  const dirty = deepClone(envelope);
  dirty.state.progress['b_bad-box'] = mkEntry({ box: 9 });
  dirty.state.words.push(mkWord({ id: 'w_bad00001', en: '' }));
  dirty.state.extra = { x: 1 };
  const r = backup.parseBackup(JSON.stringify(dirty));
  assert.equal(r.ok, true);
  assert.ok(r.warnings.length >= 1);
  assert.equal(r.state.progress['b_bad-box'], undefined);
  assert.equal(r.state.words.some((w) => w.id === 'w_bad00001'), false);
  assert.equal(r.state.extra, undefined);
});

test('parseBackup: fatal-структура state (после sanitize) → ok:false, не исключение', () => {
  const { envelope } = loadBackupFixture();
  const r = backup.parseBackup(JSON.stringify(Object.assign(deepClone(envelope), { state: { unknown: 1 } })));
  assert.equal(r.ok, false);
  assert.equal(typeof r.error, 'string');
});

test('parseBackup: мусорные секции state не дают исключения и мусора в state', () => {
  const { envelope } = loadBackupFixture();
  const r = backup.parseBackup(JSON.stringify(Object.assign(deepClone(envelope), { state: { schemaVersion: 1, progress: 'bad', words: 'bad', log: 'bad' } })));
  if (r.ok) { assert.deepEqual(r.state.progress, {}); assert.deepEqual(r.state.words, []); assert.deepEqual(r.state.log, {}); } else { assert.equal(typeof r.error, 'string'); }
});

test('parseBackup: глубокая вложенность (~1e5) в state без schemaVersion → ok:false «повреждён или слишком сложный», не исключение', () => {
  const deep = '['.repeat(1e5) + ']'.repeat(1e5);
  const text = '{"app":"poliglot","kind":"backup","schemaVersion":1,"state":{"x":' + deep + '}}';
  let r;
  assert.doesNotThrow(() => { r = backup.parseBackup(text); });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'Файл повреждён или слишком сложный');
});

test('parseBackup: глубокая вложенность в секциях state со schemaVersion → ok:false, не исключение', () => {
  const deep = '['.repeat(1e5) + ']'.repeat(1e5);
  const text = '{"app":"poliglot","kind":"backup","schemaVersion":1,"state":{"schemaVersion":1,"meta":' + deep +
    ',"progress":{"b_x":' + deep + '},"words":[' + deep + '],"log":{"2026-01-01":' + deep + '}}}';
  let r;
  assert.doesNotThrow(() => { r = backup.parseBackup(text); });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'Файл повреждён или слишком сложный');
});

// ---------- summarizeState ----------
test('summarizeState: счётчики по фикстуре', () => {
  const { state } = loadBackupFixture();
  assert.deepEqual(backup.summarizeState(state), { progress: 5, words: 2, days: 4, level: 'A2' });
});

test('summarizeState: пустое состояние → нули и уровень A1', () => {
  assert.deepEqual(backup.summarizeState(emptyState()), { progress: 0, words: 0, days: 0, level: 'A1' });
});

test('summarizeState: level берётся из settings.level', () => {
  const s = emptyState();
  s.settings.level = 'C1';
  assert.equal(backup.summarizeState(s).level, 'C1');
});

// ---------- 1.1.0: settings.direction в бэкапах ----------
test('parseBackup: старый бэкап (1.0.0) без settings.direction импортируется, direction = en-ru, без warnings', () => {
  const { text, envelope } = loadBackupFixture();
  assert.equal(envelope.appVersion, '1.0.0');
  assert.equal('direction' in envelope.state.settings, false);
  const r = backup.parseBackup(text);
  assert.equal(r.ok, true);
  assert.equal(r.state.settings.direction, 'en-ru');
  assert.deepEqual(r.warnings, []);
  assert.equal(r.state.settings.level, envelope.state.settings.level);
  assert.equal(r.state.settings.newPerDay, envelope.state.settings.newPerDay);
});

test('parseBackup: round-trip сохраняет direction = ru-en (appVersion 1.1.0)', () => {
  const { state } = loadBackupFixture();
  const st = withDirection(state, 'ru-en');
  const env = backup.buildBackup(st, { nowIso: NOW_ISO, appVersion: '1.1.0' });
  assert.equal(env.appVersion, '1.1.0');
  assert.equal(env.state.settings.direction, 'ru-en');
  const r = backup.parseBackup(backup.serializeBackup(env));
  assert.equal(r.ok, true);
  assert.equal(r.state.settings.direction, 'ru-en');
  assert.deepEqual(r.state, st);
  assert.deepEqual(r.warnings, []);
});

test('parseBackup: невалидный direction в бэкапе → en-ru с предупреждением, импорт не отклоняется', () => {
  const { envelope } = loadBackupFixture();
  const e = deepClone(envelope);
  e.state.settings.direction = 'sideways';
  const r = backup.parseBackup(JSON.stringify(e));
  assert.equal(r.ok, true);
  assert.equal(r.state.settings.direction, 'en-ru');
  assert.ok(r.warnings.length >= 1);
});

test('summarizeState: direction не ломает сводку', () => {
  const s = emptyState();
  s.settings.direction = 'ru-en';
  assert.deepEqual(backup.summarizeState(s), { progress: 0, words: 0, days: 0, level: 'A1' });
});

// ---------- 1.2.0: встроенного словаря нет, старые бэкапы импортируются без новых предупреждений ----------
test('1.2.0: бэкап-фикстура v1 с прогрессом b_* импортируется: ok, warnings = [], b_*-ключи сохранены как есть', () => {
  const { text, state } = loadBackupFixture();
  const bKeys = Object.keys(state.progress).filter((k) => /^b_/.test(k));
  assert.ok(bKeys.length >= 3, 'фикстура содержит прогресс по встроенным словам');
  const r = backup.parseBackup(text);
  assert.equal(r.ok, true);
  assert.deepEqual(r.warnings, [], 'никаких предупреждений о «неизвестных» b_*-словах');
  for (const k of bKeys) assert.deepEqual(r.state.progress[k], state.progress[k], k);
  assert.equal(r.state.words.length, state.words.length);
  assert.equal(r.state.settings.level, state.settings.level, 'settings.level остаётся в модели');
});

test('1.2.0: бэкап с appVersion 1.2.0 — round-trip без warnings, b_*-прогресс не теряется', () => {
  const { state } = loadBackupFixture();
  const st = withDirection(state, 'en-ru');
  const env = backup.buildBackup(st, { nowIso: NOW_ISO, appVersion: '1.2.0' });
  assert.equal(env.appVersion, '1.2.0');
  const r = backup.parseBackup(backup.serializeBackup(env));
  assert.equal(r.ok, true);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.state, st);
});

test('1.2.0: sanitizeState не помечает b_*-ключи прогресса как мусор (без встроенного словаря)', () => {
  const validate = require('../js/lib/validate.js');
  const { state } = loadBackupFixture();
  const r = validate.sanitizeState(deepClone(withDirection(state, 'en-ru')));
  assert.equal(r.fatal, null);
  assert.deepEqual(r.warnings, []);
  assert.ok(Object.keys(r.state.progress).includes('b_apple'));
});
