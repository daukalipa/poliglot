'use strict';
// Тесты js/lib/store.js (ARCHITECTURE.md §8) на фейковом storage. Префикс ключей — poliglot.
// Контракты, зафиксированные тестами сверх доков:
//   * now() возвращает объект Date; день записи = dates.todayKey(now(), 0) (локальная полночь, dayStartHour не хранится);
//   * poliglot.backup.daily = {day: <ключ дня ТЕКУЩЕЙ записи>, savedAt, state: <состояние ДО изменения>};
//     ротация — при первой записи, если daily.day !== сегодня;
//   * replaceAll(state,{reason:'import'}) сам пишет снимок poliglot.backup.preimport = {savedAt, state: <прежнее состояние>};
//   * update/replaceAll/restorePreimport возвращают {ok:true} либо {ok:false, error};
//   * load() с warnings от sanitize → статус 'ok', сырой текст в poliglot.corrupt;
//   * методов purge и wipe нет.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const store = require('../js/lib/store.js');
const schemaLib = require('../js/lib/schema.js');
const { createFakeStorage } = require('./helpers/fake-storage.js');
const { loadBackupFixture, withDirection, deepClone, localDate, emptyState, mkEntry, mkWord } = require('./helpers/fixtures.js');

function setup(initial, opts) {
  const storage = createFakeStorage(initial, opts);
  const clock = { d: localDate(2026, 11, 30, 10, 15) };
  const s = store.createStore({ storage: storage, now: () => clock.d });
  return { s: s, storage: storage, clock: clock };
}
const withState = (state) => ({ 'poliglot.state': JSON.stringify(state) });
// settings.newPerDay = 7, level = A2; фикстура v1 без direction — после load/санитизации появляется 'en-ru', поэтому ожидаем его сразу
const fixtureState = () => withDirection(loadBackupFixture().state, 'en-ru');
const bump = (v) => (d) => { d.settings.newPerDay = v; };

// ---------- API ----------
test('createStore: публичный API, purge и wipe отсутствуют', () => {
  const { s } = setup({});
  for (const m of ['load', 'get', 'update', 'replaceAll', 'restorePreimport', 'hasPreimport', 'readCorrupt', 'discardCorrupt', 'isReadOnly', 'isUnavailable', 'subscribe']) {
    assert.equal(typeof s[m], 'function', m);
  }
  assert.equal(s.purge, undefined);
  assert.equal(s.wipe, undefined);
  assert.equal(s.scrubSnapshot, undefined);
});

// ---------- load ----------
test('load: нет ключа → empty, пустое состояние с createdAt из now()', () => {
  const { s } = setup({});
  const r = s.load();
  assert.equal(r.status, 'empty');
  assert.equal(r.readOnly, false);
  assert.ok(Array.isArray(r.warnings));
  const st = s.get();
  assert.equal(st.schemaVersion, 1);
  assert.equal(st.meta.createdAt, localDate(2026, 11, 30, 10, 15).toISOString());
  assert.deepEqual(st.settings, { level: 'A1', newPerDay: 10, direction: 'en-ru' });
  assert.deepEqual(st.progress, {});
  assert.deepEqual(st.words, []);
  assert.deepEqual(st.log, {});
});

test('load: валидное состояние → ok, get() равно сохранённому', () => {
  const { s } = setup(withState(fixtureState()));
  const r = s.load();
  assert.equal(r.status, 'ok');
  assert.equal(r.readOnly, false);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(s.get(), fixtureState());
});

test('load: битый JSON без daily → corrupt, сырой текст в poliglot.corrupt, рабочее пустое состояние', () => {
  const { s, storage } = setup({ 'poliglot.state': '{not json' });
  const r = s.load();
  assert.equal(r.status, 'corrupt');
  assert.equal(r.readOnly, false);
  const c = storage.json('poliglot.corrupt');
  assert.equal(c.raw, '{not json');
  assert.equal(typeof c.savedAt, 'string');
  assert.equal(s.get().schemaVersion, 1);
  assert.deepEqual(s.get().progress, {});
});

test('load: битый JSON + валидный poliglot.backup.daily → recovered из daily', () => {
  const daily = { day: '2026-11-29', savedAt: '2026-11-29T07:00:00.000Z', state: fixtureState() };
  const { s, storage } = setup({ 'poliglot.state': '{broken', 'poliglot.backup.daily': JSON.stringify(daily) });
  const r = s.load();
  assert.equal(r.status, 'recovered');
  assert.deepEqual(s.get(), fixtureState());
  assert.equal(storage.json('poliglot.corrupt').raw, '{broken');
});

test('load: битый JSON + невалидный daily → corrupt', () => {
  const daily = { day: '2026-11-29', savedAt: '2026-11-29T07:00:00.000Z', state: 'строка' };
  const { s } = setup({ 'poliglot.state': '{broken', 'poliglot.backup.daily': JSON.stringify(daily) });
  assert.equal(s.load().status, 'corrupt');
});

test('load: schemaVersion=99 → too-new, readOnly, запись заблокирована', () => {
  const raw = JSON.stringify(Object.assign(fixtureState(), { schemaVersion: 99 }));
  const { s, storage } = setup({ 'poliglot.state': raw });
  const r = s.load();
  assert.equal(r.status, 'too-new');
  assert.equal(r.readOnly, true);
  const w0 = storage.writes.length;
  const u = s.update(bump(50));
  assert.equal(u.ok, false);
  assert.ok(u.error);
  assert.equal(s.replaceAll(emptyState(), { reason: 'import' }).ok, false);
  assert.equal(storage.writes.length, w0, 'в storage ничего не должно писаться');
  assert.equal(storage.raw('poliglot.state'), raw);
});

test('load: schemaVersion=0 или отсутствует → путь corrupt', () => {
  for (const raw of ['{"schemaVersion":0,"progress":{}}', '{"progress":{}}', '{"schemaVersion":"1"}']) {
    const { s, storage } = setup({ 'poliglot.state': raw });
    assert.equal(s.load().status, 'corrupt', raw);
    assert.equal(storage.json('poliglot.corrupt').raw, raw);
  }
});

test('load: корень JSON — массив/число/null → corrupt', () => {
  for (const raw of ['[]', '42', 'null', '"x"']) {
    const { s } = setup({ 'poliglot.state': raw });
    assert.equal(s.load().status, 'corrupt', raw);
  }
});

test('load: состояние Damu под ключом poliglot.state (fatal после sanitize) → corrupt', () => {
  const raw = '{"schemaVersion":1,"pills":{"items":[],"log":{}},"wellbeing":{}}';
  const { s } = setup({ 'poliglot.state': raw });
  assert.equal(s.load().status, 'corrupt');
});

test('load: warnings от sanitize → сырой текст в poliglot.corrupt, очищенное сохранено', () => {
  const st = fixtureState();
  st.progress['b_bad-box'] = mkEntry({ box: 9 });
  const raw = JSON.stringify(st);
  const { s, storage } = setup({ 'poliglot.state': raw });
  const r = s.load();
  assert.equal(r.status, 'ok');
  assert.ok(r.warnings.length > 0);
  assert.equal(storage.json('poliglot.corrupt').raw, raw);
  assert.equal(storage.json('poliglot.state').progress['b_bad-box'], undefined);
  assert.deepEqual(s.get().progress, fixtureState().progress);
});

test('load: storage.getItem бросает — не падает, статус unavailable и запись запрещена (реальные данные не затираются)', () => {
  const real = JSON.stringify(fixtureState());
  const { s, storage } = setup(withState(fixtureState()), { mode: 'broken' });
  let r;
  assert.doesNotThrow(() => { r = s.load(); });
  assert.equal(r.status, 'unavailable');
  assert.equal(r.readOnly, true);
  assert.ok(r.warnings[0].includes('Хранилище недоступно'));
  assert.equal(s.get().schemaVersion, 1);
  assert.equal(s.isReadOnly(), true);
  assert.equal(s.isUnavailable(), true);
  storage.setMode('normal');
  const u = s.update(bump(1));
  assert.equal(u.ok, false);
  assert.equal(u.error.code, 'READ_ONLY');
  assert.match(u.error.message, /Хранилище недоступно/);
  assert.equal(s.replaceAll(fixtureState(), { reason: 'import' }).ok, false);
  assert.equal(storage.writes.filter((w) => w.op === 'set').length, 0, 'ни одной записи');
  assert.equal(storage.raw('poliglot.state'), real, 'данные на месте');
  assert.equal(s.load().status, 'ok');
  assert.equal(s.isReadOnly(), false);
  assert.equal(s.isUnavailable(), false);
});

test('load: повторный load подхватывает изменения другой вкладки', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  const other = fixtureState();
  other.settings.newPerDay = 50;
  storage.setItem('poliglot.state', JSON.stringify(other));
  s.load();
  assert.equal(s.get().settings.newPerDay, 50);
});

test('load: чужие ключи (damu.*) не читаются и не трогаются', () => {
  const { s, storage } = setup(Object.assign(withState(fixtureState()), { 'damu.state': '{"x":1}', 'damu.backup.daily': '{"y":2}' }));
  s.load();
  s.update(bump(20));
  assert.equal(storage.raw('damu.state'), '{"x":1}');
  assert.equal(storage.raw('damu.backup.daily'), '{"y":2}');
  assert.equal(storage.writes.filter((w) => /^damu\./.test(w.key)).length, 0);
});

test('load: старая схема → premigration + migrated (нельзя проверить при CURRENT=1)', { skip: 'CURRENT_SCHEMA_VERSION=1: нет старых версий. Включить при появлении схемы v2 (фикстура backup-v1.json)' }, () => {});

// ---------- update ----------
test('update: возвращает {ok:true}, меняет состояние и пишет в storage', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  const r = s.update(bump(20));
  assert.equal(r.ok, true);
  assert.equal(s.get().settings.newPerDay, 20);
  assert.equal(storage.json('poliglot.state').settings.newPerDay, 20);
});

test('update: не мутирует прежний get()-снимок (клонирование)', () => {
  const { s } = setup(withState(fixtureState()));
  s.load();
  const before = s.get();
  const snapshot = deepClone(before);
  s.update((d) => { d.settings.newPerDay = 1; d.words.length = 0; d.progress = {}; });
  assert.deepEqual(before, snapshot);
  assert.notEqual(s.get(), before);
});

test('update: удаление слова и его прогресса — одной записью', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  const w0 = storage.writes.filter((w) => w.key === 'poliglot.state').length;
  const r = s.update((d) => {
    d.words = d.words.filter((w) => w.id !== 'w_aaaaaaa1');
    delete d.progress.w_aaaaaaa1;
  });
  assert.equal(r.ok, true);
  assert.equal(s.get().words.some((w) => w.id === 'w_aaaaaaa1'), false);
  assert.equal(s.get().progress.w_aaaaaaa1, undefined);
  assert.equal(storage.writes.filter((w) => w.key === 'poliglot.state').length - w0, 1);
});

test('update: обновляет meta.updatedAt временем now()', () => {
  const { s, clock } = setup(withState(fixtureState()));
  s.load();
  clock.d = localDate(2026, 11, 30, 12, 0);
  s.update(bump(20));
  assert.equal(s.get().meta.updatedAt, localDate(2026, 11, 30, 12, 0).toISOString());
  assert.equal(s.get().meta.createdAt, fixtureState().meta.createdAt);
});

test('update: meta.lastExportAt можно обновить обычным update (после экспорта)', () => {
  const { s, clock } = setup(withState(fixtureState()));
  s.load();
  const iso = clock.d.toISOString();
  s.update((d) => { d.meta.lastExportAt = iso; });
  assert.equal(s.get().meta.lastExportAt, iso);
});

test('update: первая запись нового дня ротирует poliglot.backup.daily состоянием ДО изменения', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  assert.equal(storage.has('poliglot.backup.daily'), false);
  s.update(bump(20));
  const daily = storage.json('poliglot.backup.daily');
  assert.equal(daily.day, '2026-11-30');
  assert.equal(typeof daily.savedAt, 'string');
  assert.deepEqual(daily.state, fixtureState());
});

test('update: повторная запись в тот же день daily не перезаписывает', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  s.update(bump(20));
  const first = storage.raw('poliglot.backup.daily');
  s.update(bump(15));
  assert.equal(storage.raw('poliglot.backup.daily'), first);
});

test('update: следующий день — новая ротация, daily содержит итог предыдущего дня', () => {
  const { s, storage, clock } = setup(withState(fixtureState()));
  s.load();
  s.update(bump(20));
  clock.d = localDate(2026, 12, 1, 10, 0);
  s.update(bump(30));
  const daily = storage.json('poliglot.backup.daily');
  assert.equal(daily.day, '2026-12-01');
  assert.equal(daily.state.settings.newPerDay, 20);
});

test('update: если daily уже на сегодняшний день — не трогается', () => {
  const daily = { day: '2026-11-30', savedAt: '2026-11-30T05:00:00.000Z', state: emptyState() };
  const { s, storage } = setup(Object.assign(withState(fixtureState()), { 'poliglot.backup.daily': JSON.stringify(daily) }));
  s.load();
  s.update(bump(20));
  assert.deepEqual(storage.json('poliglot.backup.daily'), daily);
});

test('update: день ротации считается с часом 0 — запись в 00:30 уже относится к новому дню (а не к вчерашнему)', () => {
  const { s, storage, clock } = setup(withState(fixtureState()));
  s.load();
  clock.d = localDate(2026, 12, 1, 0, 30);
  s.update(bump(20));
  assert.equal(storage.json('poliglot.backup.daily').day, '2026-12-01');
});

test('update: запись в 23:59 относится к текущему дню', () => {
  const { s, storage, clock } = setup(withState(fixtureState()));
  s.load();
  clock.d = localDate(2026, 11, 30, 23, 59);
  s.update(bump(20));
  assert.equal(storage.json('poliglot.backup.daily').day, '2026-11-30');
});

test('update: QuotaExceededError → {ok:false, error}, изменения остаются в памяти, в storage старое', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  storage.setMode('quota');
  const r = s.update(bump(20));
  assert.equal(r.ok, false);
  assert.equal(r.error.name, 'QuotaExceededError');
  assert.equal(s.get().settings.newPerDay, 20, 'состояние в памяти не потеряно');
  assert.equal(storage.json('poliglot.state').settings.newPerDay, 7, 'в storage осталось прежнее');
});

test('update: после Quota следующая успешная запись сохраняет и прежние, и новые изменения', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  storage.setMode('quota');
  s.update(bump(20));
  storage.setMode('normal');
  const r = s.update((d) => { d.settings.level = 'B1'; });
  assert.equal(r.ok, true);
  const saved = storage.json('poliglot.state');
  assert.equal(saved.settings.newPerDay, 20);
  assert.equal(saved.settings.level, 'B1');
});

// ---------- subscribe ----------
test('subscribe: вызывается на каждое изменение, unsubscribe отключает', () => {
  const { s } = setup(withState(fixtureState()));
  s.load();
  let n = 0;
  const off = s.subscribe(() => { n++; });
  assert.equal(typeof off, 'function');
  s.update(bump(20));
  s.update(bump(15));
  assert.equal(n, 2);
  off();
  s.update(bump(10));
  assert.equal(n, 2);
});

test('subscribe: несколько подписчиков независимы; replaceAll тоже уведомляет', () => {
  const { s } = setup(withState(fixtureState()));
  s.load();
  let a = 0, b = 0;
  const offA = s.subscribe(() => { a++; });
  s.subscribe(() => { b++; });
  s.replaceAll(emptyState(), { reason: 'import' });
  offA();
  s.update(bump(20));
  assert.equal(a, 1);
  assert.equal(b, 2);
});

// ---------- replaceAll / restorePreimport ----------
test('replaceAll: заменяет состояние целиком и сохраняет', () => {
  const { s, storage } = setup(withState(emptyState()));
  s.load();
  const incoming = fixtureState();
  const r = s.replaceAll(incoming, { reason: 'import' });
  assert.equal(r.ok, true);
  assert.deepEqual(s.get(), incoming);
  assert.deepEqual(storage.json('poliglot.state'), incoming);
});

test('replaceAll(reason:import): пишет снимок poliglot.backup.preimport с прежним состоянием', () => {
  const prev = fixtureState();
  const { s, storage } = setup(withState(prev));
  s.load();
  s.replaceAll(emptyState(), { reason: 'import' });
  const snap = storage.json('poliglot.backup.preimport');
  assert.equal(typeof snap.savedAt, 'string');
  assert.deepEqual(snap.state, prev);
});

test('restorePreimport: восстанавливает состояние из poliglot.backup.preimport', () => {
  const prev = fixtureState();
  const { s, storage } = setup(withState(prev));
  s.load();
  s.replaceAll(emptyState(), { reason: 'import' });
  assert.deepEqual(s.get().words, []);
  const r = s.restorePreimport();
  assert.equal(r.ok, true);
  assert.deepEqual(s.get(), prev);
  assert.deepEqual(storage.json('poliglot.state'), prev);
});

test('restorePreimport: снимок заранее лежит в storage', () => {
  const snapState = fixtureState();
  const init = Object.assign(withState(emptyState()), {
    'poliglot.backup.preimport': JSON.stringify({ savedAt: '2026-11-30T09:00:00.000Z', state: snapState })
  });
  const { s } = setup(init);
  s.load();
  assert.equal(s.hasPreimport(), true);
  assert.equal(s.restorePreimport().ok, true);
  assert.deepEqual(s.get(), snapState);
});

test('restorePreimport: нет снимка → {ok:false}, состояние не меняется', () => {
  const { s } = setup(withState(fixtureState()));
  s.load();
  assert.equal(s.hasPreimport(), false);
  const r = s.restorePreimport();
  assert.equal(r.ok, false);
  assert.deepEqual(s.get(), fixtureState());
});

test('restorePreimport: readOnly блокирует', () => {
  const init = Object.assign(withState(Object.assign(fixtureState(), { schemaVersion: 99 })), {
    'poliglot.backup.preimport': JSON.stringify({ savedAt: '2026-11-30T09:00:00.000Z', state: fixtureState() })
  });
  const { s, storage } = setup(init);
  s.load();
  const w0 = storage.writes.length;
  assert.equal(s.restorePreimport().ok, false);
  assert.equal(storage.writes.length, w0);
});

test('replaceAll(import) в пустое приложение: снимок пустого состояния пишется, откат доступен', () => {
  const { s, storage } = setup({});
  assert.equal(s.load().status, 'empty');
  assert.equal(s.hasPreimport(), false);
  assert.equal(s.replaceAll(fixtureState(), { reason: 'import' }).ok, true);
  assert.equal(s.hasPreimport(), true);
  assert.deepEqual(storage.json('poliglot.backup.preimport').state.progress, {});
  assert.equal(s.restorePreimport().ok, true);
  assert.deepEqual(s.get().progress, {});
});

test('restorePreimport: после успешного отката снимок удаляется; подписчик видит hasPreimport()=false', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  s.replaceAll(emptyState(), { reason: 'import' });
  let seen = null;
  s.subscribe(() => { seen = s.hasPreimport(); });
  assert.equal(s.restorePreimport().ok, true);
  assert.equal(storage.has('poliglot.backup.preimport'), false);
  assert.equal(seen, false);
});

test('restorePreimport: при ошибке записи (quota) снимок сохраняется', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  s.replaceAll(emptyState(), { reason: 'import' });
  storage.setMode('quota');
  assert.equal(s.restorePreimport().ok, false);
  storage.setMode('normal');
  assert.equal(storage.has('poliglot.backup.preimport'), true);
});

// ---------- 9.1: атомарность replaceAll / restorePreimport ----------
test('replaceAll(import): Quota при записи состояния → state прежний, подписчики не уведомлены, свежий снимок удалён', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  const before = deepClone(s.get());
  let seen = 0;
  s.subscribe(() => { seen++; });
  storage.setFailKeys(['poliglot.state']);
  const r = s.replaceAll(emptyState(), { reason: 'import' });
  assert.equal(r.ok, false);
  assert.equal(r.error.name, 'QuotaExceededError');
  assert.deepEqual(s.get(), before, 'в памяти осталось прежнее состояние');
  assert.equal(seen, 0, 'emit не вызывался');
  assert.equal(storage.has('poliglot.backup.preimport'), false, 'снимок, созданный этой операцией, удалён');
  assert.equal(s.hasPreimport(), false);
  assert.equal(storage.json('poliglot.state').settings.newPerDay, 7, 'в storage прежнее');
  storage.setFailKeys([]);
  assert.equal(s.update(bump(20)).ok, true, 'после сбоя обычная запись работает от прежнего состояния');
  assert.equal(storage.json('poliglot.state').settings.level, 'A2');
});

test('replaceAll(import): Quota при записи состояния → прежний снимок до импорта возвращается на место', () => {
  const oldSnap = JSON.stringify({ savedAt: '2026-11-29T09:00:00.000Z', state: emptyState() });
  const { s, storage } = setup(Object.assign(withState(fixtureState()), { 'poliglot.backup.preimport': oldSnap }));
  s.load();
  storage.setFailKeys(['poliglot.state']);
  assert.equal(s.replaceAll(emptyState(), { reason: 'import' }).ok, false);
  assert.equal(storage.raw('poliglot.backup.preimport'), oldSnap);
});

test('replaceAll: Quota (весь storage) → {ok:false}, state и storage прежние, без emit', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  const before = deepClone(s.get());
  let seen = 0;
  s.subscribe(() => { seen++; });
  storage.setMode('quota');
  for (const reason of ['import', 'replace']) {
    const r = s.replaceAll(emptyState(), { reason: reason });
    assert.equal(r.ok, false, reason);
    assert.equal(r.error.name, 'QuotaExceededError', reason);
    assert.deepEqual(s.get(), before, reason);
  }
  assert.equal(seen, 0);
  storage.setMode('normal');
  assert.equal(storage.has('poliglot.backup.preimport'), false);
});

test('restorePreimport: Quota → state остаётся импортированным, без emit, снимок на месте', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  assert.equal(s.replaceAll(emptyState(), { reason: 'import' }).ok, true);
  const imported = deepClone(s.get());
  let seen = 0;
  s.subscribe(() => { seen++; });
  storage.setFailKeys(['poliglot.state']);
  const r = s.restorePreimport();
  assert.equal(r.ok, false);
  assert.equal(r.error.name, 'QuotaExceededError');
  assert.deepEqual(s.get(), imported);
  assert.equal(seen, 0);
  assert.equal(s.hasPreimport(), true);
});

test('update: Quota по-прежнему оставляет изменения в памяти и уведомляет подписчиков', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  let seen = 0;
  s.subscribe(() => { seen++; });
  storage.setFailKeys(['poliglot.state']);
  assert.equal(s.update(bump(20)).ok, false);
  assert.equal(s.get().settings.newPerDay, 20);
  assert.equal(seen, 1);
});

test('load: снимок до миграции старше 30 дней удаляется, свежий — остаётся, без savedAt — удаляется', () => {
  const mk = (savedAt) => Object.assign(withState(fixtureState()), {
    'poliglot.backup.premigration': JSON.stringify(savedAt ? { fromVersion: 0, savedAt: savedAt, raw: '{}' } : { fromVersion: 0, raw: '{}' })
  });
  const a = setup(mk('2026-10-30T09:00:00.000Z'));
  a.s.load();
  assert.equal(a.storage.has('poliglot.backup.premigration'), false);
  const b = setup(mk('2026-11-01T09:00:00.000Z'));
  b.s.load();
  assert.equal(b.storage.has('poliglot.backup.premigration'), true);
  const c = setup(mk(null));
  c.s.load();
  assert.equal(c.storage.has('poliglot.backup.premigration'), false);
});

test('load: снимок до импорта старше 30 дней удаляется, свежий — остаётся', () => {
  assert.equal(schemaLib.PREIMPORT_TTL_DAYS, 30);
  const old = Object.assign(withState(fixtureState()), {
    'poliglot.backup.preimport': JSON.stringify({ savedAt: '2026-10-30T09:00:00.000Z', state: fixtureState() })
  });
  const a = setup(old);
  a.s.load();
  assert.equal(a.storage.has('poliglot.backup.preimport'), false);
  const fresh = Object.assign(withState(fixtureState()), {
    'poliglot.backup.preimport': JSON.stringify({ savedAt: '2026-11-01T09:00:00.000Z', state: fixtureState() })
  });
  const b = setup(fresh);
  b.s.load();
  assert.equal(b.storage.has('poliglot.backup.preimport'), true);
  const broken = Object.assign(withState(fixtureState()), { 'poliglot.backup.preimport': '{"state":{}}' });
  const c = setup(broken);
  c.s.load();
  assert.equal(c.storage.has('poliglot.backup.preimport'), false, 'без savedAt — удаляется');
});

test('load: без снимка до импорта лишних записей/удалений нет', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  assert.deepEqual(storage.writes, []);
});

test('discardCorrupt: удаляет poliglot.corrupt', () => {
  const { s, storage } = setup({ 'poliglot.state': '{not json' });
  s.load();
  assert.ok(s.readCorrupt());
  assert.equal(s.discardCorrupt(), true);
  assert.equal(storage.has('poliglot.corrupt'), false);
  assert.equal(s.readCorrupt(), null);
});

test('все записи store идут только в ключи STORAGE_KEYS poliglot.*', () => {
  const { s, storage } = setup(withState(fixtureState()));
  s.load();
  s.update(bump(20));
  s.replaceAll(emptyState(), { reason: 'import' });
  s.restorePreimport();
  const allowed = new Set(Object.values(schemaLib.STORAGE_KEYS));
  for (const w of storage.writes) assert.ok(allowed.has(w.key), 'запись в посторонний ключ ' + w.key);
});
