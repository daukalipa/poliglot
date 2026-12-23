'use strict';
// Тесты js/lib/validate.js (DATA-MODEL.md «Санитизация»; решения 7 и «Лимит 50 символов» из этапа 4).
// Контракты:
//   sanitizeState(raw) → {state|null, warnings:[], fatal:string|null}
//   normalizeWordInput(form {en,ru,example,level}) → {ok, errors:{field:'текст'}, value:{en,ru,example,level}}
//     en, ru — trim, обязательны, ≤60/≤120 (слишком длинное — ошибка, не обрезка); example — необязателен, ≤200;
//     level — из LEVELS (иначе ошибка). Дубль проверяет UI через deck.findDuplicate, не эта функция.
//   canAddWord(words) → words.length < LIMITS.maxWords;  isValidId(id, prefix 'b'|'w') → bool
const { test } = require('node:test');
const assert = require('node:assert/strict');
const validate = require('../js/lib/validate.js');
const schema = require('../js/lib/schema.js');
const { deepClone, deepFreeze, loadBackupFixture, emptyState, withDirection, mkWord, mkEntry } = require('./helpers/fixtures.js');

const RU = /[а-яё]/i;
const E = () => emptyState();

// ---------- sanitizeState: общее ----------
test('sanitizeState: фикстура backup-v1 проходит без warnings и без потерь', () => {
  const { state } = loadBackupFixture();
  const r = validate.sanitizeState(deepClone(state));
  assert.equal(r.fatal, null);
  assert.deepEqual(r.warnings, []);
  // фикстура v1 снята до 1.1.0 (без settings.direction): поле достраивается молча
  assert.deepEqual(r.state, withDirection(state, 'en-ru'));
});

test('sanitizeState: пустое состояние проходит без warnings', () => {
  const r = validate.sanitizeState(E());
  assert.equal(r.fatal, null);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.state, E());
});

test('sanitizeState: fatal, если корень не объект', () => {
  for (const v of [null, undefined, [], 'строка', 42, true]) {
    const r = validate.sanitizeState(v);
    assert.equal(r.state, null, String(v));
    assert.equal(typeof r.fatal, 'string', String(v));
    assert.ok(r.fatal.length > 0);
  }
});

test('sanitizeState: fatal, если нет ни одного известного ключа корня', () => {
  for (const v of [{}, { foo: 1 }, { app: 'damu', pills: {} }]) {
    const r = validate.sanitizeState(v);
    assert.equal(r.state, null, JSON.stringify(v));
    assert.ok(r.fatal);
  }
});

test('sanitizeState: одного известного ключа достаточно; отсутствующие секции восстанавливаются пустыми', () => {
  for (const key of ['schemaVersion', 'meta', 'settings', 'progress', 'words', 'log']) {
    const raw = {};
    raw[key] = key === 'schemaVersion' ? 1 : (key === 'words' ? [] : {});
    const r = validate.sanitizeState(raw);
    assert.equal(r.fatal, null, key);
    assert.deepEqual(r.state.progress, {}, key);
    assert.deepEqual(r.state.words, [], key);
    assert.deepEqual(r.state.log, {}, key);
    assert.deepEqual(r.state.settings, { level: 'A1', newPerDay: 10, direction: 'en-ru' }, key);
    assert.equal(r.state.schemaVersion, 1, key);
  }
});

test('sanitizeState: идемпотентность — повторная санитизация без warnings и равна', () => {
  const dirty = deepClone(loadBackupFixture().state);
  dirty.extra = { x: 1 };
  dirty.progress['b_bad box'] = mkEntry();
  dirty.progress.b_apple.box = 9;
  dirty.settings.level = 'Z9';
  dirty.words.push({ id: 'BAD', en: 'x', ru: 'y' });
  const s1 = validate.sanitizeState(dirty);
  assert.ok(s1.warnings.length > 0);
  const s2 = validate.sanitizeState(s1.state);
  assert.deepEqual(s2.warnings, []);
  assert.deepEqual(s2.state, s1.state);
});

test('sanitizeState: не мутирует вход', () => {
  const dirty = deepClone(loadBackupFixture().state);
  dirty.extra = 1;
  dirty.settings.newPerDay = 999;
  dirty.progress['__proto__x'] = {};
  deepFreeze(dirty);
  assert.doesNotThrow(() => validate.sanitizeState(dirty));
});

test('sanitizeState: лишние ключи отбрасываются (корень, секции, записи) с предупреждением о корне', () => {
  const s = deepClone(loadBackupFixture().state);
  s.extra = 1;
  s.meta.extra = 2;
  s.settings.extra = 3;
  s.progress.b_apple.evil = 'x';
  s.words[0].evil = 'x';
  s.log['2026-11-30'].evil = 1;
  const r = validate.sanitizeState(s);
  assert.equal(r.state.extra, undefined);
  assert.equal(r.state.meta.extra, undefined);
  assert.equal(r.state.settings.extra, undefined);
  assert.equal(r.state.progress.b_apple.evil, undefined);
  assert.equal(r.state.words[0].evil, undefined);
  assert.equal(r.state.log['2026-11-30'].evil, undefined);
  assert.ok(r.warnings.length >= 1);
});

// ---------- prototype pollution ----------
test('sanitizeState: __proto__/constructor/prototype в progress не переносятся, Object.prototype чист', () => {
  const raw = JSON.parse('{"schemaVersion":1,"__proto__":{"polluted":1},' +
    '"progress":{"__proto__":{"box":2,"due":"2026-12-01","polluted":2},"constructor":{"box":2,"due":"2026-12-01"},"prototype":{"box":2,"due":"2026-12-01"},' +
    '"b_apple":{"box":2,"due":"2026-12-01","lastReviewed":null,"reps":1,"lapses":0}}}');
  const r = validate.sanitizeState(raw);
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
  assert.deepEqual(Object.keys(r.state.progress), ['b_apple']);
  assert.equal(Object.keys(r.state).includes('__proto__'), false);
  const proto = Object.getPrototypeOf(r.state.progress);
  assert.ok(proto === Object.prototype || proto === null);
  assert.ok(r.warnings.length > 0);
});

test('sanitizeState: __proto__/constructor/prototype в words[], log, settings, meta не загрязняют прототип', () => {
  const raw = JSON.parse('{"schemaVersion":1,' +
    '"meta":{"__proto__":{"polluted":3},"createdAt":"2026-11-01T08:00:00.000Z"},' +
    '"settings":{"__proto__":{"polluted":4},"level":"A1","newPerDay":10,"constructor":{"x":1}},' +
    '"words":[{"__proto__":{"polluted":5},"id":"w_aaaaaaa1","en":"cat","ru":"кошка","level":"A1","createdAt":"2026-11-01T08:00:00.000Z","prototype":1},' +
    '{"id":"__proto__","en":"x","ru":"y"},{"id":"constructor","en":"x","ru":"y"},{"id":"prototype","en":"x","ru":"y"}],' +
    '"log":{"__proto__":{"new":1,"reviews":1},"constructor":{"new":1,"reviews":1},"prototype":{"new":1,"reviews":1},"2026-11-30":{"new":1,"reviews":0,"__proto__":{"polluted":6}}}}');
  const r = validate.sanitizeState(raw);
  for (const k of ['polluted']) assert.equal(({})[k], undefined);
  assert.equal(Object.prototype.polluted, undefined);
  assert.deepEqual(r.state.words.map((w) => w.id), ['w_aaaaaaa1']);
  assert.deepEqual(Object.keys(r.state.log), ['2026-11-30']);
  assert.deepEqual(r.state.log['2026-11-30'], { new: 1, reviews: 0 });
  assert.equal(r.state.words[0].polluted, undefined);
  assert.equal(r.state.settings.polluted, undefined);
  assert.equal(r.state.meta.polluted, undefined);
  assert.equal(Object.getPrototypeOf(r.state.words[0]) === Object.prototype, true);
});

// ---------- meta ----------
test('sanitizeState: meta — невалидные createdAt/updatedAt подставляются, lastExportAt ISO или null', () => {
  const s = E();
  s.meta = { createdAt: 'вчера', updatedAt: 5, lastExportAt: 'тоже мусор' };
  const r = validate.sanitizeState(s);
  assert.equal(r.fatal, null);
  assert.match(r.state.meta.createdAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.match(r.state.meta.updatedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.equal(r.state.meta.lastExportAt, null);
  const ok = E();
  ok.meta.lastExportAt = '2026-11-20T09:00:00.000Z';
  assert.equal(validate.sanitizeState(ok).state.meta.lastExportAt, '2026-11-20T09:00:00.000Z');
});

// ---------- settings ----------
test('sanitizeState: settings.newPerDay — округление и зажим 0..100, граничные значения допустимы', () => {
  const run = (v) => { const s = E(); s.settings.newPerDay = v; return validate.sanitizeState(s); };
  assert.equal(run(7.6).state.settings.newPerDay, 8);
  assert.equal(run(7.4).state.settings.newPerDay, 7);
  assert.equal(run(-5).state.settings.newPerDay, 0);
  assert.equal(run(1000).state.settings.newPerDay, 100);
  for (const v of [0, 100, 10]) {
    const r = run(v);
    assert.equal(r.state.settings.newPerDay, v);
    assert.deepEqual(r.warnings, [], String(v));
  }
});

test('sanitizeState: settings.newPerDay не число → 10', () => {
  for (const v of ['много', null, undefined, NaN, {}, [], true]) {
    const s = E();
    s.settings.newPerDay = v;
    assert.equal(validate.sanitizeState(s).state.settings.newPerDay, 10, String(v));
  }
});

test('sanitizeState: settings.level не из LEVELS → A1 с предупреждением; допустимые уровни без warnings', () => {
  for (const bad of ['A3', 'a1', '', null, 5, 'C2']) {
    const s = E();
    s.settings.level = bad;
    const r = validate.sanitizeState(s);
    assert.equal(r.state.settings.level, 'A1', String(bad));
    assert.ok(r.warnings.length > 0, String(bad));
  }
  for (const lv of schema.LEVELS) {
    const s = E();
    s.settings.level = lv;
    const r = validate.sanitizeState(s);
    assert.equal(r.state.settings.level, lv);
    assert.deepEqual(r.warnings, []);
  }
});

// ---------- progress ----------
test('sanitizeState: progress — запись нормализуется, лишние ключи вырезаются', () => {
  const s = E();
  s.progress.b_apple = { box: 3, due: '2026-12-08', lastReviewed: '2026-11-30', reps: 4, lapses: 1, evil: 'x' };
  const r = validate.sanitizeState(s);
  assert.deepEqual(r.state.progress.b_apple, { box: 3, due: '2026-12-08', lastReviewed: '2026-11-30', reps: 4, lapses: 1 });
});

test('sanitizeState: progress — box вне 1..6 / нецелый / не число → запись отбрасывается', () => {
  for (const box of [0, 7, -1, 1.5, '2', null, undefined, NaN]) {
    const s = E();
    s.progress.b_apple = { box: box, due: '2026-12-01', lastReviewed: null, reps: 0, lapses: 0 };
    s.progress.b_pear = mkEntry();
    const r = validate.sanitizeState(s);
    assert.deepEqual(Object.keys(r.state.progress), ['b_pear'], 'box=' + String(box));
    assert.ok(r.warnings.length > 0, 'box=' + String(box));
  }
});

test('sanitizeState: progress — box 1 и 6 допустимы', () => {
  const s = E();
  s.progress.b_a = mkEntry({ box: 1 });
  s.progress.b_b = mkEntry({ box: 6 });
  const r = validate.sanitizeState(s);
  assert.deepEqual(Object.keys(r.state.progress).sort(), ['b_a', 'b_b']);
  assert.deepEqual(r.warnings, []);
});

test('sanitizeState: progress — невалидная due → запись отбрасывается', () => {
  for (const due of ['2026-02-30', '2026-1-1', 'завтра', '', null, undefined, 20261201]) {
    const s = E();
    s.progress.b_apple = mkEntry({ due: due });
    assert.deepEqual(Object.keys(validate.sanitizeState(s).state.progress), [], 'due=' + String(due));
  }
});

test('sanitizeState: progress — lastReviewed невалидный → null; reps/lapses невалидные → 0', () => {
  const s = E();
  s.progress.b_apple = { box: 2, due: '2026-12-01', lastReviewed: '30.11.2026', reps: -3, lapses: 'много' };
  s.progress.b_pear = { box: 2, due: '2026-12-01', lastReviewed: null, reps: 2.5, lapses: NaN };
  const r = validate.sanitizeState(s);
  assert.deepEqual(r.state.progress.b_apple, { box: 2, due: '2026-12-01', lastReviewed: null, reps: 0, lapses: 0 });
  assert.equal(r.state.progress.b_pear.reps, 0);
  assert.equal(r.state.progress.b_pear.lapses, 0);
});

test('sanitizeState: progress — запись не объект → отбрасывается', () => {
  const s = E();
  s.progress = { b_a: null, b_b: 5, b_c: 'x', b_d: [], b_e: mkEntry() };
  assert.deepEqual(Object.keys(validate.sanitizeState(s).state.progress), ['b_e']);
});

test('sanitizeState: progress — невалидный ключ-id отбрасывается, лимит 50 символов включая «b_»', () => {
  const s = E();
  s.progress['BAD ID'] = mkEntry();
  s.progress['x_apple'] = mkEntry();
  s.progress['b_' + 'a'.repeat(49)] = mkEntry(); // 51 символ
  s.progress['b_' + 'a'.repeat(48)] = mkEntry(); // 50 символов
  s.progress['w_aaaaaaa1'] = mkEntry();
  const r = validate.sanitizeState(s);
  assert.deepEqual(Object.keys(r.state.progress).sort(), ['b_' + 'a'.repeat(48), 'w_aaaaaaa1'].sort());
  assert.ok(r.warnings.length > 0);
});

test('sanitizeState: progress со словарём не сверяется — неизвестный id встроенного слова сохраняется', () => {
  const s = E();
  s.progress['b_slovo-kotorogo-net-v-slovare'] = mkEntry();
  const r = validate.sanitizeState(s);
  assert.deepEqual(Object.keys(r.state.progress), ['b_slovo-kotorogo-net-v-slovare']);
  assert.deepEqual(r.warnings, []);
});

test('sanitizeState: progress сверх maxProgress — отброс лишнего с предупреждением', () => {
  const s = E();
  const total = schema.LIMITS.maxProgress + 5;
  for (let i = 0; i < total; i++) s.progress['b_k' + i] = mkEntry();
  const r = validate.sanitizeState(s);
  assert.equal(Object.keys(r.state.progress).length, schema.LIMITS.maxProgress);
  assert.ok(r.warnings.length > 0);
});

test('sanitizeState: progress ровно maxProgress — без warnings', () => {
  const s = E();
  for (let i = 0; i < schema.LIMITS.maxProgress; i++) s.progress['b_k' + i] = mkEntry();
  const r = validate.sanitizeState(s);
  assert.equal(Object.keys(r.state.progress).length, schema.LIMITS.maxProgress);
  assert.deepEqual(r.warnings, []);
});

// ---------- words ----------
test('sanitizeState: words — валидное слово сохраняется как есть', () => {
  const s = E();
  s.words = [mkWord()];
  const r = validate.sanitizeState(s);
  assert.deepEqual(r.state.words, [mkWord()]);
  assert.deepEqual(r.warnings, []);
});

test('sanitizeState: words — id не w_… (в т.ч. b_…, плохой формат) → слово отбрасывается', () => {
  const s = E();
  s.words = [mkWord({ id: 'b_apple' }), mkWord({ id: 'w_abc' }), mkWord({ id: 'W_AAAAAAA1' }), mkWord({ id: 'w_' + 'a'.repeat(25) }),
    mkWord({ id: undefined }), mkWord({ id: 'w_good0001' })];
  const r = validate.sanitizeState(s);
  assert.deepEqual(r.state.words.map((w) => w.id), ['w_good0001']);
  assert.ok(r.warnings.length > 0);
});

test('sanitizeState: words — en и ru обязательны и непусты после trim, иначе слово отбрасывается', () => {
  const s = E();
  s.words = [mkWord({ id: 'w_noen0001', en: '   ' }), mkWord({ id: 'w_noru0001', ru: '' }), mkWord({ id: 'w_enint001', en: 5 }),
    mkWord({ id: 'w_good0001', en: '  cat  ', ru: ' кошка ' })];
  const r = validate.sanitizeState(s);
  assert.deepEqual(r.state.words.map((w) => w.id), ['w_good0001']);
  assert.equal(r.state.words[0].en, 'cat');
  assert.equal(r.state.words[0].ru, 'кошка');
});

test('sanitizeState: words — строки обрезаются по лимитам (60/120/200); example необязателен', () => {
  const s = E();
  s.words = [mkWord({ en: 'e'.repeat(100), ru: 'р'.repeat(200), example: 'x'.repeat(300) })];
  const L = schema.LIMITS;
  const w = validate.sanitizeState(s).state.words[0];
  assert.equal(w.en.length, L.en);
  assert.equal(w.ru.length, L.ru);
  assert.equal(w.example.length, L.example);
  const t = E();
  const noEx = mkWord();
  delete noEx.example;
  t.words = [noEx];
  const r = validate.sanitizeState(t);
  assert.equal(r.state.words.length, 1);
  assert.equal(r.state.words[0].example, '');
});

test('sanitizeState: words — level не из LEVELS → settings.level', () => {
  const s = E();
  s.settings.level = 'B2';
  s.words = [mkWord({ id: 'w_aaaaaaa1', level: 'Z9' }), mkWord({ id: 'w_aaaaaaa2', level: undefined }), mkWord({ id: 'w_aaaaaaa3', level: 'C1' })];
  const r = validate.sanitizeState(s);
  assert.deepEqual(r.state.words.map((w) => w.level), ['B2', 'B2', 'C1']);
});

test('sanitizeState: words — createdAt не ISO → meta.createdAt', () => {
  const s = E();
  s.meta.createdAt = '2026-11-01T08:00:00.000Z';
  s.words = [mkWord({ createdAt: 'вчера' }), mkWord({ id: 'w_aaaaaaa2', createdAt: undefined })];
  const r = validate.sanitizeState(s);
  assert.equal(r.state.words[0].createdAt, '2026-11-01T08:00:00.000Z');
  assert.equal(r.state.words[1].createdAt, '2026-11-01T08:00:00.000Z');
});

test('sanitizeState: words — дубли id: остаётся первый', () => {
  const s = E();
  s.words = [mkWord({ id: 'w_dupe0001', en: 'first' }), mkWord({ id: 'w_dupe0001', en: 'second' })];
  const r = validate.sanitizeState(s);
  assert.equal(r.state.words.length, 1);
  assert.equal(r.state.words[0].en, 'first');
  assert.ok(r.warnings.length > 0);
});

test('sanitizeState: words — не массив → пустой список; элементы не объекты отбрасываются', () => {
  const s = E();
  s.words = 'x';
  assert.deepEqual(validate.sanitizeState(s).state.words, []);
  const t = E();
  t.words = [null, 5, 'x', [], mkWord()];
  assert.equal(validate.sanitizeState(t).state.words.length, 1);
});

test('sanitizeState: words сверх maxWords — остаются первые, предупреждение', () => {
  const s = E();
  const total = schema.LIMITS.maxWords + 3;
  s.words = [];
  for (let i = 0; i < total; i++) s.words.push(mkWord({ id: 'w_a' + String(i).padStart(6, '0'), en: 'word' + i }));
  const r = validate.sanitizeState(s);
  assert.equal(r.state.words.length, schema.LIMITS.maxWords);
  assert.equal(r.state.words[0].id, 'w_a000000');
  assert.ok(r.warnings.length > 0);
});

// ---------- log ----------
test('sanitizeState: log — невалидные ключи-даты отбрасываются с warnings', () => {
  const s = E();
  s.log = { '2026-02-30': { new: 1, reviews: 0 }, abc: { new: 1, reviews: 0 }, '2026-1-1': { new: 1, reviews: 0 }, '2026-11-30': { new: 2, reviews: 1 } };
  const r = validate.sanitizeState(s);
  assert.deepEqual(r.state.log, { '2026-11-30': { new: 2, reviews: 1 } });
  assert.ok(r.warnings.length >= 1);
});

test('sanitizeState: log — значения: целые ≥0, иначе 0; дни с двумя нулями не хранятся', () => {
  const s = E();
  s.log = {
    '2026-11-28': { new: -1, reviews: 3 },
    '2026-11-29': { new: 1.5, reviews: 'x' },
    '2026-11-30': { new: 0, reviews: 0 },
    '2026-12-01': { new: 4, reviews: 0 },
    '2026-12-02': 'мусор',
    '2026-12-03': null
  };
  const r = validate.sanitizeState(s);
  assert.deepEqual(r.state.log, { '2026-11-28': { new: 0, reviews: 3 }, '2026-12-01': { new: 4, reviews: 0 } });
});

test('sanitizeState: log сверх maxLogDays — остаются самые поздние', () => {
  const s = E();
  const total = schema.LIMITS.maxLogDays + 4;
  const start = Date.UTC(2010, 0, 1);
  const keys = [];
  for (let i = 0; i < total; i++) keys.push(new Date(start + i * 86400000).toISOString().slice(0, 10));
  for (const k of keys) s.log[k] = { new: 1, reviews: 0 };
  const r = validate.sanitizeState(s);
  const kept = Object.keys(r.state.log).sort();
  assert.equal(kept.length, schema.LIMITS.maxLogDays);
  assert.equal(kept[kept.length - 1], keys[keys.length - 1]);
  assert.equal(kept[0], keys[4]);
  assert.ok(r.warnings.length > 0);
});

// ---------- normalizeWordInput ----------
test('normalizeWordInput: валидная форма → ok, trim, example по умолчанию пустой', () => {
  const r = validate.normalizeWordInput({ en: '  persistence ', ru: ' настойчивость ', example: '  Persistence pays off. ', level: 'B1' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, {});
  assert.deepEqual(r.value, { en: 'persistence', ru: 'настойчивость', example: 'Persistence pays off.', level: 'B1' });
  const r2 = validate.normalizeWordInput({ en: 'cat', ru: 'кошка', level: 'A1' });
  assert.equal(r2.ok, true);
  assert.equal(r2.value.example, '');
});

test('normalizeWordInput: en и ru обязательны (пустые и из пробелов — ошибка), сообщения на русском', () => {
  for (const v of ['', '   ', undefined, null]) {
    const r = validate.normalizeWordInput({ en: v, ru: 'кошка', level: 'A1' });
    assert.equal(r.ok, false, 'en=' + String(v));
    assert.ok(r.errors.en, 'en=' + String(v));
    assert.match(r.errors.en, RU);
    assert.equal(r.errors.ru, undefined);
    const q = validate.normalizeWordInput({ en: 'cat', ru: v, level: 'A1' });
    assert.equal(q.ok, false, 'ru=' + String(v));
    assert.match(q.errors.ru, RU);
    assert.equal(q.errors.en, undefined);
  }
});

test('normalizeWordInput: лимиты en ≤60, ru ≤120, example ≤200 (ровно лимит — можно, больше — ошибка)', () => {
  const base = { en: 'cat', ru: 'кошка', example: '', level: 'A1' };
  const withF = (f, n) => validate.normalizeWordInput(Object.assign({}, base, { [f]: 'x'.repeat(n) }));
  assert.equal(withF('en', 60).ok, true);
  assert.ok(withF('en', 61).errors.en);
  assert.equal(withF('ru', 120).ok, true);
  assert.ok(withF('ru', 121).errors.ru);
  assert.equal(withF('example', 200).ok, true);
  assert.ok(withF('example', 201).errors.example);
  assert.equal(withF('en', 61).ok, false);
});

test('normalizeWordInput: пробелы по краям не считаются в длину', () => {
  const r = validate.normalizeWordInput({ en: ' ' + 'x'.repeat(60) + ' ', ru: 'кошка', level: 'A1' });
  assert.equal(r.ok, true);
  assert.equal(r.value.en.length, 60);
});

test('normalizeWordInput: level из LEVELS, иначе ошибка', () => {
  for (const lv of schema.LEVELS) assert.equal(validate.normalizeWordInput({ en: 'a', ru: 'б', level: lv }).ok, true, lv);
  for (const lv of ['A3', 'a1', '', undefined, null, 5]) {
    const r = validate.normalizeWordInput({ en: 'a', ru: 'б', level: lv });
    assert.equal(r.ok, false, String(lv));
    assert.ok(r.errors.level, String(lv));
    assert.match(r.errors.level, RU);
  }
});

test('normalizeWordInput: несколько ошибок сразу — по полям', () => {
  const r = validate.normalizeWordInput({ en: '', ru: '', example: 'x'.repeat(300), level: 'Q' });
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys(r.errors).sort(), ['en', 'example', 'level', 'ru']);
});

test('normalizeWordInput: дубли не проверяет (это делает UI через deck.findDuplicate)', () => {
  const r = validate.normalizeWordInput({ en: 'Cat', ru: 'кошка', level: 'A1' }, [mkWord({ en: 'cat' })]);
  assert.equal(r.ok, true);
});

test('normalizeWordInput: не мутирует форму; результат всегда {ok, errors, value}', () => {
  const form = deepFreeze({ en: ' a ', ru: ' б ', example: ' x ', level: 'A1' });
  assert.doesNotThrow(() => validate.normalizeWordInput(form));
  for (const f of [{}, { en: 'a', ru: 'б', level: 'A1' }, null, undefined]) {
    const r = validate.normalizeWordInput(f);
    assert.equal(typeof r.ok, 'boolean');
    assert.equal(typeof r.errors, 'object');
    assert.ok('value' in r);
  }
});

// ---------- canAddWord / isValidId ----------
test('canAddWord: words.length < maxWords', () => {
  const mk = (n) => new Array(n).fill(null);
  assert.equal(validate.canAddWord([]), true);
  assert.equal(validate.canAddWord(mk(schema.LIMITS.maxWords - 1)), true);
  assert.equal(validate.canAddWord(mk(schema.LIMITS.maxWords)), false);
  assert.equal(validate.canAddWord(mk(schema.LIMITS.maxWords + 1)), false);
});

test('isValidId: префикс b — встроенные, w — свои', () => {
  assert.equal(validate.isValidId('b_apple', 'b'), true);
  assert.equal(validate.isValidId('b_give-up', 'b'), true);
  assert.equal(validate.isValidId('w_aaaaaaa1', 'w'), true);
  assert.equal(validate.isValidId('b_apple', 'w'), false);
  assert.equal(validate.isValidId('w_aaaaaaa1', 'b'), false);
  assert.equal(validate.isValidId('w_abc', 'w'), false);
  assert.equal(validate.isValidId('b_' + 'a'.repeat(49), 'b'), false);
  for (const bad of ['__proto__', 'constructor', 'prototype', '', null, undefined, 5, {}]) {
    assert.equal(validate.isValidId(bad, 'b'), false, String(bad));
    assert.equal(validate.isValidId(bad, 'w'), false, String(bad));
  }
});

// ---------- 1.1.0: settings.direction ----------
test('sanitizeState: settings.direction — допустимые значения сохраняются без warnings', () => {
  for (const dir of schema.DIRECTIONS) {
    const s = E(); s.settings.direction = dir;
    const r = validate.sanitizeState(s);
    assert.equal(r.state.settings.direction, dir);
    assert.deepEqual(r.warnings, [], dir);
  }
});

test('sanitizeState: settings.direction отсутствует → en-ru без warnings (старые данные и бэкапы)', () => {
  const s = E(); delete s.settings.direction;
  const r = validate.sanitizeState(s);
  assert.equal(r.fatal, null);
  assert.equal(r.state.settings.direction, 'en-ru');
  assert.deepEqual(r.warnings, []);
});

test('sanitizeState: settings.direction невалидно → en-ru с предупреждением', () => {
  for (const bad of ['ru_en', 'RU-EN', 'en-ru ', '', 'de-ru', 42, true, {}, []]) {
    const s = E(); s.settings.direction = bad;
    const r = validate.sanitizeState(s);
    assert.equal(r.state.settings.direction, 'en-ru', JSON.stringify(bad));
    assert.ok(r.warnings.length >= 1, 'нет warning для ' + JSON.stringify(bad));
  }
});

test('sanitizeState: невалидный direction не затрагивает level и newPerDay', () => {
  const s = E(); s.settings.direction = 'zz'; s.settings.level = 'B2'; s.settings.newPerDay = 25;
  const r = validate.sanitizeState(s);
  assert.deepEqual(r.state.settings, { level: 'B2', newPerDay: 25, direction: 'en-ru' });
});

test('sanitizeState: секция settings отсутствует целиком → в том числе direction = en-ru', () => {
  const s = E(); delete s.settings;
  assert.equal(validate.sanitizeState(s).state.settings.direction, 'en-ru');
});

test('sanitizeState: бэкап-фикстура v1 (без direction) → en-ru, остальные настройки целы', () => {
  const { state } = loadBackupFixture();
  assert.equal('direction' in state.settings, false, 'фикстура должна оставаться v1 без direction');
  const r = validate.sanitizeState(deepClone(state));
  assert.equal(r.state.settings.direction, 'en-ru');
  assert.equal(r.state.settings.newPerDay, state.settings.newPerDay);
  assert.equal(r.state.settings.level, state.settings.level);
  assert.deepEqual(r.warnings, []);
});

test('sanitizeState: direction идемпотентен (ru-en переживает повторную санитизацию)', () => {
  const s = E(); s.settings.direction = 'ru-en';
  const a = validate.sanitizeState(s);
  const b = validate.sanitizeState(deepClone(a.state));
  assert.deepEqual(b.state, a.state);
  assert.deepEqual(b.warnings, []);
  assert.equal(b.state.settings.direction, 'ru-en');
});

// ---------- 1.1.0: parseWordList ----------
const deck11 = require('../js/lib/deck.js');
const PWL = (text, opts) => validate.parseWordList(text, opts);
const pair = (r, i) => { const x = r.items[i || 0]; return [x.en, x.ru, x.example]; };

test('parseWordList: форма результата {items, errors, tooMany}; пустой ввод — всё пусто', () => {
  for (const t of ['', '   ', '\n\n', '# только комментарий', '\r\n\r\n']) {
    assert.deepEqual(PWL(t), { items: [], errors: [], tooMany: false }, JSON.stringify(t));
  }
});

test('parseWordList: элемент {line, en, ru, example, level}; example по умолчанию пустой, level по умолчанию A1', () => {
  const r = PWL('cat — кошка');
  assert.deepEqual(r.items, [{ line: 1, en: 'cat', ru: 'кошка', example: '', level: 'A1' }]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.tooMany, false);
});

test('parseWordList: level берётся из opts', () => {
  for (const level of schema.LEVELS) {
    const r = PWL('cat — кошка\ndog — собака', { level });
    assert.deepEqual(r.items.map((x) => x.level), [level, level]);
  }
});

test('parseWordList: каждый разделитель по отдельности', () => {
  const cases = {
    'tab': 'cat\tкошка', 'длинное тире с пробелами': 'cat — кошка', 'среднее тире с пробелами': 'cat – кошка',
    'длинное тире без пробелов': 'cat—кошка', 'среднее тире без пробелов': 'cat–кошка',
    'дефис с пробелами': 'cat - кошка', 'равно': 'cat = кошка', 'равно без пробелов': 'cat=кошка',
    'двоеточие': 'cat: кошка', 'двоеточие без пробела': 'cat:кошка', 'точка с запятой': 'cat; кошка', 'точка с запятой без пробела': 'cat;кошка'
  };
  for (const [name, line] of Object.entries(cases)) {
    const r = PWL(line);
    assert.deepEqual(r.errors, [], name);
    assert.deepEqual(pair(r), ['cat', 'кошка', ''], name);
  }
});

test('parseWordList: части trim-ятся', () => {
  const r = PWL('   cat   \t   кошка   \t   The cat sleeps.   ');
  assert.deepEqual(pair(r), ['cat', 'кошка', 'The cat sleeps.']);
});

test('parseWordList: приоритет разделителей tab > тире > « - » > = > : > ;', () => {
  const order = [
    ['well-known\tизвестный — очень', ['well-known', 'известный — очень']],       // tab побеждает тире
    ['cat — кошка - животное', ['cat', 'кошка - животное']],                      // тире побеждает « - »
    ['cat – кошка = животное', ['cat', 'кошка = животное']],                      // среднее тире побеждает =
    ['cat - кошка = животное', ['cat', 'кошка = животное']],                      // « - » побеждает =
    ['cat = кошка: животное', ['cat', 'кошка: животное']],                        // = побеждает :
    ['cat: кошка; животное', ['cat', 'кошка; животное']],                         // : побеждает ;
    ['cat\tкошка: животное = зверь', ['cat', 'кошка: животное = зверь']]          // tab побеждает всё
  ];
  for (const [line, [en, ru]] of order) {
    const r = PWL(line);
    assert.deepEqual(r.errors, [], line);
    assert.deepEqual(pair(r).slice(0, 2), [en, ru], line);
    assert.equal(r.items[0].example, '', line);
  }
});

test('parseWordList: дефис без пробелов — часть слова (well-known, ice-cream)', () => {
  assert.deepEqual(pair(PWL('well-known — известный')), ['well-known', 'известный', '']);
  assert.deepEqual(pair(PWL('well-known - известный')), ['well-known', 'известный', '']);
  assert.deepEqual(pair(PWL('ice-cream: мороженое')), ['ice-cream', 'мороженое', '']);
  assert.deepEqual(pair(PWL('well-known\tизвестный')), ['well-known', 'известный', '']);
  assert.deepEqual(pair(PWL('mother-in-law = свекровь')), ['mother-in-law', 'свекровь', '']);
});

test('parseWordList: строка только с дефисом без пробелов — нет разделителя → ошибка «Нет перевода»', () => {
  const r = PWL('well-known');
  assert.deepEqual(r.items, []);
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0].reason, /Нет перевода/);
});

test('parseWordList: три части → example; лишние разделители остаются в example', () => {
  assert.deepEqual(pair(PWL('cat — кошка — The cat sleeps.')), ['cat', 'кошка', 'The cat sleeps.']);
  assert.deepEqual(pair(PWL('cat\tкошка\tThe cat sleeps.')), ['cat', 'кошка', 'The cat sleeps.']);
  assert.deepEqual(pair(PWL('cat = кошка = The cat sleeps.')), ['cat', 'кошка', 'The cat sleeps.']);
  assert.deepEqual(pair(PWL('cat; кошка; The cat sleeps.')), ['cat', 'кошка', 'The cat sleeps.']);
  assert.deepEqual(pair(PWL('cat — кошка — The cat — a pet — sleeps.')), ['cat', 'кошка', 'The cat — a pet — sleeps.']);
  assert.deepEqual(pair(PWL('cat: кошка: A: B')), ['cat', 'кошка', 'A: B']);
});

test('parseWordList: два разделителя другого (низшего) типа не режут строку', () => {
  // приоритетный тип — тире (одно вхождение); « = » внутри перевода остаётся его частью
  assert.deepEqual(pair(PWL('x — игрек = зет')), ['x', 'игрек = зет', '']);
});

test('parseWordList: маркеры списка снимаются', () => {
  const lines = ['1. cat — кошка', '2) dog — собака', '- fish — рыба', '• bird — птица', '* ant — муравей', '· bee — пчела',
    '  3. cow — корова', '12) pig — свинья', '  - owl — сова'];
  const r = PWL(lines.join('\n'));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.items.map((x) => x.en), ['cat', 'dog', 'fish', 'bird', 'ant', 'bee', 'cow', 'pig', 'owl']);
  assert.deepEqual(r.items.map((x) => x.line), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('parseWordList: дефис-маркер только с пробелом после; «-cat» — не маркер', () => {
  assert.equal(pair(PWL('-cat — кошка'))[0], '-cat');
  assert.equal(pair(PWL('- cat — кошка'))[0], 'cat');
});

test('parseWordList: маркер снимается один раз и только в начале строки', () => {
  assert.equal(pair(PWL('1. 2) cat — кошка'))[0], '2) cat');
  assert.deepEqual(pair(PWL('cat — 1. кошка')), ['cat', '1. кошка', '']);
});

test('parseWordList: пустые строки и строки с «#» пропускаются молча, номера строк считаются по исходному тексту', () => {
  const text = '# мой список\n\ncat — кошка\n   \n# другой комментарий\ndog — собака\n';
  const r = PWL(text);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.items.map((x) => [x.line, x.en]), [[3, 'cat'], [6, 'dog']]);
});

test('parseWordList: переводы строк CRLF, LF, CR и смешанные', () => {
  for (const nl of ['\r\n', '\n', '\r']) {
    const r = PWL(['cat — кошка', 'dog — собака', 'fish — рыба'].join(nl));
    assert.deepEqual(r.items.map((x) => [x.line, x.en]), [[1, 'cat'], [2, 'dog'], [3, 'fish']], JSON.stringify(nl));
    assert.deepEqual(r.errors, []);
  }
  const mixed = PWL('cat — кошка\r\ndog — собака\rfish — рыба\nbird — птица');
  assert.deepEqual(mixed.items.map((x) => x.line), [1, 2, 3, 4]);
  assert.equal(mixed.items.every((x) => !/[\r\n]/.test(x.en + x.ru + x.example)), true);
});

test('parseWordList: автоперестановка — первая часть кириллица, вторая латиница → en/ru меняются местами', () => {
  assert.deepEqual(pair(PWL('кошка — cat')), ['cat', 'кошка', '']);
  assert.deepEqual(pair(PWL('кошка = cat')), ['cat', 'кошка', '']);
  assert.deepEqual(pair(PWL('кошка\tcat\tThe cat sleeps.')), ['cat', 'кошка', 'The cat sleeps.']);
  assert.deepEqual(pair(PWL('Ёжик: hedgehog')), ['hedgehog', 'Ёжик', '']);
});

test('parseWordList: без перестановки, если условие не выполнено', () => {
  assert.deepEqual(pair(PWL('cat — кошка')), ['cat', 'кошка', '']);          // уже правильный порядок
  assert.deepEqual(pair(PWL('cat — dog')), ['cat', 'dog', '']);              // обе латиница
  assert.deepEqual(pair(PWL('кошка — собака')), ['кошка', 'собака', '']);    // обе кириллица
  assert.deepEqual(pair(PWL('роутер Wi-Fi — router')), ['роутер Wi-Fi', 'router', '']);   // в первой части и кириллица, и латиница
  assert.deepEqual(pair(PWL('кошка — cat кот')), ['кошка', 'cat кот', '']);  // во второй и латиница, и кириллица
  assert.deepEqual(pair(PWL('123 — 456')), ['123', '456', '']);              // ни букв, ни перестановки
});

test('parseWordList: после автоперестановки пара проходит те же правила, что форма (лимиты)', () => {
  const longEn = 'x'.repeat(61);
  const r = PWL('кошка — ' + longEn);
  assert.deepEqual(r.items, []);
  assert.equal(r.errors.length, 1);
});

test('parseWordList: нет перевода — одна часть, без разделителя', () => {
  const r = PWL('hello\nworld');
  assert.deepEqual(r.items, []);
  assert.deepEqual(r.errors.map((e) => e.line), [1, 2]);
  assert.deepEqual(r.errors.map((e) => e.text), ['hello', 'world']);
  for (const e of r.errors) assert.match(e.reason, /Нет перевода/);
});

test('parseWordList: текст ошибки подсказывает формат «слово — перевод»', () => {
  const r = PWL('hello');
  assert.match(r.errors[0].reason, /слово — перевод/);
});

test('parseWordList: пустая часть (en или ru) → ошибка с текстом из normalizeWordInput', () => {
  for (const line of ['cat — ', ' — кошка', 'cat\t', '\tкошка']) {
    const r = PWL(line);
    assert.deepEqual(r.items, [], JSON.stringify(line));
    assert.equal(r.errors.length, 1, JSON.stringify(line));
    assert.equal(typeof r.errors[0].reason, 'string');
    assert.ok(r.errors[0].reason.length > 0);
    assert.equal(r.errors[0].line, 1);
  }
});

test('parseWordList: reason — первый текст ошибки normalizeWordInput', () => {
  const tooLong = 'x'.repeat(61);
  const r = PWL(tooLong + ' — слово');
  const expected = Object.values(validate.normalizeWordInput({ en: tooLong, ru: 'слово', example: '', level: 'A1' }).errors)[0];
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].reason, expected);
  assert.equal(r.errors[0].line, 1);
});

test('parseWordList: слишком длинные ru и example тоже ошибки; ровно лимит — можно', () => {
  const ru121 = 'я'.repeat(121), ex201 = 'e'.repeat(201);
  assert.equal(PWL('cat — ' + ru121).errors.length, 1);
  assert.equal(PWL('cat — кошка — ' + ex201).errors.length, 1);
  const ok = PWL('x'.repeat(60) + ' — ' + 'я'.repeat(120) + ' — ' + 'e'.repeat(200));
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.items.length, 1);
});

test('parseWordList: error.text — исходная строка, обрезанная до 80 символов', () => {
  const short = PWL('hello');
  assert.equal(short.errors[0].text, 'hello');
  const line = 'x'.repeat(100) + ' — слово';
  const r = PWL(line);
  assert.equal(r.errors[0].text, line.slice(0, 80));
  assert.equal(r.errors[0].text.length, 80);
  const marked = PWL('7. hello');
  assert.equal(marked.errors[0].text, '7. hello', 'text — исходная строка, с маркером');
});

test('parseWordList: ошибки и валидные строки вперемешку — порядок и номера строк', () => {
  const r = PWL(['cat — кошка', 'hello', '', 'dog = собака', 'x'.repeat(61) + ' — слово', '# c', 'fish; рыба'].join('\n'));
  assert.deepEqual(r.items.map((x) => [x.line, x.en]), [[1, 'cat'], [4, 'dog'], [7, 'fish']]);
  assert.deepEqual(r.errors.map((e) => e.line), [2, 5]);
  assert.equal(r.tooMany, false);
});

test('parseWordList: повтор внутри списка — остаётся первый, повтор → ошибка «Повтор в списке (строка N)»', () => {
  const r = PWL('cat — кошка\ndog — собака\nCAT   — кот\ncat — котик');
  assert.deepEqual(r.items.map((x) => [x.line, x.en, x.ru]), [[1, 'cat', 'кошка'], [2, 'dog', 'собака']]);
  assert.deepEqual(r.errors.map((e) => e.line), [3, 4]);
  for (const e of r.errors) assert.match(e.reason, /Повтор в списке \(строка \d+\)/);
});

test('parseWordList: повтор считается по normalizeWord(en): регистр и пробелы', () => {
  const r = PWL('Give up — сдаваться\n  give    UP\\t сдаться');
  assert.equal(r.items.length, 1);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].line, 2);
  assert.equal(deck11.normalizeWord('  give    UP'), 'give up');
});

test('parseWordList: повтор после автоперестановки тоже ловится', () => {
  const r = PWL('cat — кошка\nкот — cat');
  assert.equal(r.items.length, 1);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].line, 2);
});

test('parseWordList: ровно maxLines (500) строк — можно; 501 → tooMany, items и errors пусты', () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => 'w' + i.toString(36) + ' — слово' + i).join('\n');
  const ok = PWL(mk(500));
  assert.equal(ok.tooMany, false);
  assert.equal(ok.items.length, 500);
  assert.deepEqual(ok.errors, []);
  const many = PWL(mk(501));
  assert.equal(many.tooMany, true);
  assert.deepEqual(many.items, []);
  assert.deepEqual(many.errors, []);
});

test('parseWordList: пустые строки и комментарии в лимит строк не входят; строки с ошибками входят', () => {
  const valid = Array.from({ length: 500 }, (_, i) => 'w' + i.toString(36) + ' — слово' + i);
  const padded = valid.concat(['', '   ', '# комментарий', '']).join('\n');
  const a = PWL(padded);
  assert.equal(a.tooMany, false);
  assert.equal(a.items.length, 500);
  const b = PWL(valid.concat(['hello']).join('\n'));   // 501-я учитываемая строка — с ошибкой
  assert.equal(b.tooMany, true);
  assert.deepEqual(b.items, []);
  assert.deepEqual(b.errors, []);
});

test('parseWordList: opts.maxLines настраивает порог', () => {
  const text = 'a — а\nb — б\nc — в';
  assert.equal(PWL(text, { maxLines: 3 }).tooMany, false);
  assert.equal(PWL(text, { maxLines: 3 }).items.length, 3);
  const r = PWL(text, { maxLines: 2 });
  assert.equal(r.tooMany, true);
  assert.deepEqual(r.items, []);
});

test('parseWordList: не зависит от глобального состояния и повторяем (чистая функция)', () => {
  const text = '1. cat — кошка\nкот — cat\nhello';
  assert.deepEqual(PWL(text, { level: 'B1' }), PWL(text, { level: 'B1' }));
});

test('parseWordList: элементы годятся для normalizeWordInput (все валидные пары проходят форму)', () => {
  const r = PWL('cat — кошка — The cat sleeps.\nкот — cat2\nwell-known: известный', { level: 'B2' });
  assert.deepEqual(r.errors, []);
  for (const it of r.items) {
    const f = validate.normalizeWordInput({ en: it.en, ru: it.ru, example: it.example, level: it.level });
    assert.equal(f.ok, true);
    assert.deepEqual(f.value, { en: it.en, ru: it.ru, example: it.example, level: it.level });
  }
});

// ---------- 1.1.0: защита от слишком длинных строк ----------
const MAX_LINE = schema.LIMITS.en + schema.LIMITS.ru + schema.LIMITS.example + 20;

test('parseWordList: строка из 40 000 пробелов — быстро и в errors «Слишком длинная строка»', () => {
  const t0 = performance.now();
  const r = PWL('cat — кошка\n' + ' '.repeat(40000) + '\ndog — собака');
  const ms = performance.now() - t0;
  assert.ok(ms < 200, 'разбор занял ' + ms + ' мс');
  assert.deepEqual(r.items.map((x) => x.en), ['cat', 'dog']);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].line, 2);
  assert.equal(r.errors[0].reason, 'Слишком длинная строка');
  assert.ok(r.errors[0].text.length <= 80);
});

test('parseWordList: «a + 40 000 пробелов + b» (риск квадратичного перебора регулярок) — быстро и ошибка', () => {
  const t0 = performance.now();
  const r = PWL('a' + ' '.repeat(40000) + 'b');
  const ms = performance.now() - t0;
  assert.ok(ms < 200, 'разбор занял ' + ms + ' мс');
  assert.deepEqual(r.items, []);
  assert.deepEqual(r.errors.map((e) => e.reason), ['Слишком длинная строка']);
});

test('parseWordList: граница длины строки — ровно MAX разбирается, MAX+1 — «Слишком длинная строка»', () => {
  const pad = (n) => 'cat — кошка — ' + 'x'.repeat(n - 'cat — кошка — '.length);
  const ok = PWL(pad(MAX_LINE));
  assert.ok(ok.errors.every((e) => e.reason !== 'Слишком длинная строка'), 'строка ровно MAX — не «слишком длинная»');
  const bad = PWL(pad(MAX_LINE + 1));
  assert.deepEqual(bad.errors.map((e) => e.reason), ['Слишком длинная строка']);
  assert.deepEqual(bad.items, []);
});
