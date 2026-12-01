'use strict';
// Тест словаря js/data/{a1,a2,b1,b2,c1}.js (DATA-MODEL.md «Тест словаря», 8 правил).
// Самодостаточен: правила slug/normalize/BUILTIN_ID_RE продублированы здесь из спецификации, чтобы тест
// проходил независимо от js/lib (deck.test.js отдельно проверяет, что deck даёт те же id).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadDictLock } = require('./helpers/fixtures.js');

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];
const FILES = ['a1', 'a2', 'b1', 'b2', 'c1'];
const BUILTIN_ID_RE = /^b_[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_MAX = 50; // весь id, включая «b_»

const slugify = (en) => en.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const normalizeWord = (s) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const computedId = (e) => 'b_' + slugify(e.en);
const idOf = (e) => (e.id !== undefined ? e.id : computedId(e));

const dict = FILES.map((f) => ({ file: f, data: require(path.join('..', 'js', 'data', f + '.js')) }));
const allEntries = () => dict.flatMap((d) => d.data.words.map((e) => ({ level: d.data.level, e: e })));

test('1. ровно пять уровней; level = имя файла; в каждом 150–200 слов', () => {
  assert.equal(dict.length, 5);
  dict.forEach((d, i) => {
    assert.equal(d.data.level, LEVELS[i], d.file + ': level');
    assert.equal(d.data.level, d.file.toUpperCase(), d.file + ': level = имя файла');
    assert.deepEqual(Object.keys(d.data).sort(), ['level', 'words'], d.file + ': ключи файла');
    assert.ok(Array.isArray(d.data.words), d.file);
    assert.ok(d.data.words.length >= 150 && d.data.words.length <= 200, d.file + ': слов ' + d.data.words.length);
  });
});

test('2. в записи только ключи en, ru, example, id; en/ru/example — непустые строки без пробелов по краям, двойных пробелов и переводов строк', () => {
  const bad = [];
  for (const { level, e } of allEntries()) {
    const tag = level + ':' + e.en;
    for (const k of Object.keys(e)) if (!['en', 'ru', 'example', 'id'].includes(k)) bad.push(tag + ' лишний ключ ' + k);
    for (const k of ['en', 'ru', 'example']) {
      const v = e[k];
      if (typeof v !== 'string' || v === '') { bad.push(tag + ' ' + k + ' не непустая строка'); continue; }
      if (v !== v.trim()) bad.push(tag + ' ' + k + ' пробелы по краям');
      if (/ {2}/.test(v)) bad.push(tag + ' ' + k + ' двойной пробел');
      if (/[\r\n]/.test(v)) bad.push(tag + ' ' + k + ' перевод строки');
    }
    if (e.id !== undefined && typeof e.id !== 'string') bad.push(tag + ' id не строка');
  }
  assert.deepEqual(bad, []);
});

test('3. длины: en ≤ 32, ru ≤ 60, example ≤ 120', () => {
  const bad = [];
  for (const { level, e } of allEntries()) {
    if (e.en.length > 32) bad.push(level + ':' + e.en + ' en ' + e.en.length);
    if (e.ru.length > 60) bad.push(level + ':' + e.en + ' ru ' + e.ru.length);
    if (e.example.length > 120) bad.push(level + ':' + e.en + ' example ' + e.example.length);
  }
  assert.deepEqual(bad, []);
});

test('4. формат: en — латиница; ru — с кириллицей; example — латиница без кириллицы, кончается на . ! ?, не равен en', () => {
  const bad = [];
  for (const { level, e } of allEntries()) {
    const tag = level + ':' + e.en;
    if (!/^[A-Za-z][A-Za-z '\-]*$/.test(e.en)) bad.push(tag + ' en формат');
    if (!/[А-Яа-яЁё]/.test(e.ru)) bad.push(tag + ' ru без кириллицы');
    if (!/[A-Za-z]/.test(e.example)) bad.push(tag + ' example без латиницы');
    if (/[А-Яа-яЁё]/.test(e.example)) bad.push(tag + ' example с кириллицей');
    if (!/[.!?]$/.test(e.example)) bad.push(tag + ' example без . ! ?');
    if (e.example === e.en) bad.push(tag + ' example равен en');
  }
  assert.deepEqual(bad, []);
});

test('5. normalizeWord(en) уникален по всему словарю', () => {
  const seen = new Map();
  const dup = [];
  for (const { level, e } of allEntries()) {
    const k = normalizeWord(e.en);
    if (seen.has(k)) dup.push(k + ' (' + seen.get(k) + ' и ' + level + ')');
    else seen.set(k, level);
  }
  assert.deepEqual(dup, []);
});

test('6. все id (вычисленные и закреплённые) уникальны и проходят BUILTIN_ID_RE (≤ 50 символов); закреплённый id отличается от вычисленного', () => {
  const seen = new Set();
  const bad = [];
  for (const { level, e } of allEntries()) {
    const tag = level + ':' + e.en;
    const id = idOf(e);
    if (!BUILTIN_ID_RE.test(id) || id.length > ID_MAX) bad.push(tag + ' невалидный id ' + id);
    if (seen.has(id)) bad.push(tag + ' дубль id ' + id);
    seen.add(id);
    if (e.id !== undefined && e.id === computedId(e)) bad.push(tag + ' закреплённый id совпадает с вычисленным (поле лишнее)');
  }
  assert.deepEqual(bad, []);
});

test('7. список каждого уровня не отсортирован по алфавиту (порядок — от частотных)', () => {
  for (const d of dict) {
    const ens = d.data.words.map((e) => e.en.toLowerCase());
    const sorted = ens.slice().sort();
    assert.notDeepEqual(ens, sorted, d.file + ': список отсортирован по алфавиту');
  }
});

test('8. каждый id из lock-файла есть в словаре или в retired', () => {
  const lock = loadDictLock();
  assert.ok(Array.isArray(lock.ids), 'lock.ids — массив');
  assert.ok(Array.isArray(lock.retired), 'lock.retired — массив');
  const present = new Set(allEntries().map(({ e }) => idOf(e)));
  const retired = new Set(lock.retired);
  const lost = lock.ids.filter((id) => !present.has(id) && !retired.has(id));
  assert.deepEqual(lost, [], 'выпущенные id исчезли из словаря (закрепите id полем id или внесите в retired)');
});

test('lock-файл: формат — массивы строк, валидные id, без дублей', () => {
  const lock = loadDictLock();
  assert.deepEqual(Object.keys(lock).sort(), ['ids', 'retired']);
  for (const list of [lock.ids, lock.retired]) {
    for (const id of list) {
      assert.equal(typeof id, 'string');
      assert.match(id, BUILTIN_ID_RE);
      assert.ok(id.length <= ID_MAX, id);
    }
    assert.equal(new Set(list).size, list.length, 'дубли в lock');
  }
});

test('lock-файл заполнен (dict:lock выполнен): все id словаря присутствуют в ids или retired', () => {
  const lock = loadDictLock();
  const known = new Set(lock.ids.concat(lock.retired));
  const missing = allEntries().map(({ e }) => idOf(e)).filter((id) => !known.has(id));
  assert.deepEqual(missing, [], 'запустите npm run dict:lock');
});
