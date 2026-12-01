'use strict';
// Тесты js/lib/deck.js (LOGIC.md §2, DATA-MODEL.md «Правила id», «Формат словаря»).
// data — объект вида {A1: {level:'A1', words:[{en, ru, example, id?}]}, …}, как Poliglot.data / require('js/data/*.js').
const { test } = require('node:test');
const assert = require('node:assert/strict');
const deck = require('../js/lib/deck.js');
const schema = require('../js/lib/schema.js');
const { deepFreeze, mkWord } = require('./helpers/fixtures.js');

const lvl = (level, words) => ({ level: level, words: words });
const w = (en, ru, example, id) => { const o = { en: en, ru: ru, example: example || 'Example.' }; if (id) o.id = id; return o; };
const DATA = () => ({
  A1: lvl('A1', [w('apple', 'яблоко'), w('Give up', 'сдаваться'), w('water', 'вода')]),
  A2: lvl('A2', [w('receive', 'получать', 'Did you receive it?', 'b_recieve'), w('cat', 'кошка')]),
  B1: lvl('B1', [w('journey', 'путешествие')])
});

// ---------- normalizeWord ----------
test('normalizeWord: trim, нижний регистр, схлопывание пробелов', () => {
  assert.equal(deck.normalizeWord('  Hello   WORLD  '), 'hello world');
  assert.equal(deck.normalizeWord('ПрИвЕт'), 'привет');
  assert.equal(deck.normalizeWord('a\t b'), 'a b');
  assert.equal(deck.normalizeWord('a \n  b'), 'a b');
  assert.equal(deck.normalizeWord(''), '');
  assert.equal(deck.normalizeWord('   '), '');
});

// ---------- slugify / builtinId ----------
test('slugify: примеры из документации', () => {
  assert.equal(deck.slugify('Give up'), 'give-up');
  assert.equal(deck.slugify("o'clock"), 'oclock');
});

test('slugify: нижний регистр, серии не-[a-z0-9] → один дефис, дефисы по краям срезаются', () => {
  assert.equal(deck.slugify('Apple'), 'apple');
  assert.equal(deck.slugify('  hello   world  '), 'hello-world');
  assert.equal(deck.slugify('ice-cream'), 'ice-cream');
  assert.equal(deck.slugify('rock & roll'), 'rock-roll');
  assert.equal(deck.slugify('-wow-'), 'wow');
  assert.equal(deck.slugify('a/b'), 'a-b');
  assert.equal(deck.slugify("don't"), 'dont');
  assert.equal(deck.slugify('catch 22'), 'catch-22');
  assert.equal(deck.slugify('Wi-Fi!'), 'wi-fi');
});

test('slugify: результат подходит под BUILTIN_ID_RE после префикса b_', () => {
  for (const en of ['apple', 'Give up', "o'clock", 'ice-cream', 'catch 22', 'rock & roll']) {
    assert.match('b_' + deck.slugify(en), schema.BUILTIN_ID_RE, en);
  }
});

test('builtinId: entry.id, если задан, иначе b_ + slugify(en)', () => {
  assert.equal(deck.builtinId({ en: 'receive', id: 'b_recieve' }), 'b_recieve');
  assert.equal(deck.builtinId({ en: 'apple' }), 'b_apple');
  assert.equal(deck.builtinId({ en: 'Give up' }), 'b_give-up');
  assert.equal(deck.builtinId({ en: "o'clock" }), 'b_oclock');
});

// ---------- buildDeck ----------
test('buildDeck: возвращает {cards, byId}, byId — Map id → Card', () => {
  const d = deck.buildDeck(DATA(), []);
  assert.ok(Array.isArray(d.cards));
  assert.ok(d.byId instanceof Map);
  assert.equal(d.byId.size, d.cards.length);
  for (const c of d.cards) assert.equal(d.byId.get(c.id), c);
});

test('buildDeck: встроенные по LEVELS (A1…C1) и порядку в файле; поля карточки', () => {
  const data = DATA();
  // порядок ключей в data намеренно «перемешан» — порядок колоды определяется LEVELS
  const shuffled = { B1: data.B1, A1: data.A1, A2: data.A2 };
  const d = deck.buildDeck(shuffled, []);
  assert.deepEqual(d.cards.map((c) => c.id), ['b_apple', 'b_give-up', 'b_water', 'b_recieve', 'b_cat', 'b_journey']);
  const c = d.cards[1];
  assert.deepEqual(c, { id: 'b_give-up', en: 'Give up', ru: 'сдаваться', example: 'Example.', level: 'A1', custom: false, order: 1 });
});

test('buildDeck: card.order — индекс в cards', () => {
  const d = deck.buildDeck(DATA(), [mkWord()]);
  d.cards.forEach((c, i) => assert.equal(c.order, i));
});

test('buildDeck: закреплённый id используется вместо вычисленного', () => {
  const d = deck.buildDeck(DATA(), []);
  assert.ok(d.byId.has('b_recieve'));
  assert.equal(d.byId.has('b_receive'), false);
  assert.equal(d.byId.get('b_recieve').en, 'receive');
});

test('buildDeck: свои слова — первыми, по createdAt, затем id; custom:true, level из слова', () => {
  const words = [
    mkWord({ id: 'w_ccccccc3', en: 'c', createdAt: '2026-11-30T09:00:00.000Z', level: 'C1' }),
    mkWord({ id: 'w_bbbbbbb2', en: 'b', createdAt: '2026-11-29T09:00:00.000Z', level: 'A2' }),
    mkWord({ id: 'w_aaaaaaa1', en: 'a', createdAt: '2026-11-29T09:00:00.000Z', level: 'B1' })
  ];
  const d = deck.buildDeck(DATA(), words);
  assert.deepEqual(d.cards.slice(0, 3).map((c) => c.id), ['w_aaaaaaa1', 'w_bbbbbbb2', 'w_ccccccc3']);
  assert.deepEqual(d.cards.slice(0, 3).map((c) => c.custom), [true, true, true]);
  assert.deepEqual(d.cards.slice(0, 3).map((c) => c.level), ['B1', 'A2', 'C1']);
  assert.equal(d.cards[3].id, 'b_apple');
  assert.equal(d.cards[3].custom, false);
  assert.equal(d.cards[0].ru, 'настойчивость');
});

test('buildDeck: свои слова — все поля карточки', () => {
  const d = deck.buildDeck({}, [mkWord()]);
  assert.deepEqual(d.cards[0], { id: 'w_aaaaaaa1', en: 'persistence', ru: 'настойчивость', example: 'Persistence pays off.', level: 'B1', custom: true, order: 0 });
});

test('buildDeck: не бросает — отсутствующий уровень, пустые data/words', () => {
  assert.doesNotThrow(() => deck.buildDeck({}, []));
  assert.deepEqual(deck.buildDeck({}, []).cards, []);
  assert.doesNotThrow(() => deck.buildDeck({ A1: lvl('A1', [w('apple', 'яблоко')]) }, []));
  assert.equal(deck.buildDeck({ A1: lvl('A1', [w('apple', 'яблоко')]) }, []).cards.length, 1);
});

test('buildDeck: запись без en или ru пропускается', () => {
  const data = { A1: lvl('A1', [w('apple', 'яблоко'), { en: 'noru', ru: '', example: 'x.' }, { en: '', ru: 'нет', example: 'x.' },
    { ru: 'нет en', example: 'x.' }, { en: 'noru2', example: 'x.' }, w('water', 'вода')]) };
  const d = deck.buildDeck(data, []);
  assert.deepEqual(d.cards.map((c) => c.id), ['b_apple', 'b_water']);
});

test('buildDeck: повторный id пропускается, выигрывает первый', () => {
  const data = {
    A1: lvl('A1', [w('apple', 'яблоко'), w('Apple', 'другое яблоко')]),
    A2: lvl('A2', [w('apple', 'ещё яблоко')])
  };
  const d = deck.buildDeck(data, []);
  assert.equal(d.cards.length, 1);
  assert.equal(d.cards[0].ru, 'яблоко');
  assert.equal(d.cards[0].level, 'A1');
});

test('buildDeck: повторный id среди своих слов — первый выигрывает', () => {
  const words = [mkWord({ id: 'w_dupe0001', en: 'first', createdAt: '2026-11-01T00:00:00.000Z' }), mkWord({ id: 'w_dupe0001', en: 'second', createdAt: '2026-11-02T00:00:00.000Z' })];
  const d = deck.buildDeck({}, words);
  assert.equal(d.cards.length, 1);
  assert.equal(d.cards[0].en, 'first');
});

test('buildDeck: не мутирует data и words', () => {
  const data = deepFreeze(DATA());
  const words = deepFreeze([mkWord()]);
  assert.doesNotThrow(() => deck.buildDeck(data, words));
});

test('buildDeck: детерминирован — два вызова дают равные колоды', () => {
  const a = deck.buildDeck(DATA(), [mkWord()]);
  const b = deck.buildDeck(DATA(), [mkWord()]);
  assert.deepEqual(a.cards, b.cards);
});

// ---------- findDuplicate ----------
test('findDuplicate: поиск по normalizeWord(en) среди встроенных и своих, иначе null', () => {
  const d = deck.buildDeck(DATA(), [mkWord({ id: 'w_aaaaaaa1', en: 'Persistence' })]);
  assert.equal(deck.findDuplicate(d, '  persistence ').id, 'w_aaaaaaa1');
  assert.equal(deck.findDuplicate(d, 'GIVE   UP').id, 'b_give-up');
  assert.equal(deck.findDuplicate(d, 'apple').id, 'b_apple');
  assert.equal(deck.findDuplicate(d, 'unknown'), null);
  assert.equal(deck.findDuplicate(deck.buildDeck({}, []), 'x'), null);
});

test('findDuplicate: exceptId исключает редактируемое слово', () => {
  const d = deck.buildDeck(DATA(), [mkWord({ id: 'w_aaaaaaa1', en: 'persistence' })]);
  assert.equal(deck.findDuplicate(d, 'persistence', 'w_aaaaaaa1'), null);
  assert.equal(deck.findDuplicate(d, 'apple', 'w_aaaaaaa1').id, 'b_apple');
  assert.equal(deck.findDuplicate(d, 'apple', 'b_apple'), null);
});

test('findDuplicate: возвращает карточку колоды (та же ссылка)', () => {
  const d = deck.buildDeck(DATA(), []);
  assert.equal(deck.findDuplicate(d, 'water'), d.byId.get('b_water'));
});

// ---------- allBuiltinIds ----------
test('allBuiltinIds: порядок LEVELS/файла, закреплённые id учитываются, отсутствующие уровни пропускаются', () => {
  const data = DATA();
  assert.deepEqual(deck.allBuiltinIds({ B1: data.B1, A2: data.A2, A1: data.A1 }),
    ['b_apple', 'b_give-up', 'b_water', 'b_recieve', 'b_cat', 'b_journey']);
  assert.deepEqual(deck.allBuiltinIds({}), []);
});

// ---------- реальный словарь ----------
test('buildDeck на реальном словаре: ни одна запись не потеряна, id уникальны, уровни по порядку', () => {
  const data = {};
  let total = 0;
  for (const l of ['a1', 'a2', 'b1', 'b2', 'c1']) {
    const d = require('../js/data/' + l + '.js');
    data[d.level] = d;
    total += d.words.length;
  }
  const d = deck.buildDeck(data, []);
  assert.equal(d.cards.length, total, 'каждая запись словаря даёт карточку');
  assert.equal(d.byId.size, total);
  assert.deepEqual(deck.allBuiltinIds(data), d.cards.map((c) => c.id));
  const levelOrder = d.cards.map((c) => schema.LEVELS.indexOf(c.level));
  assert.deepEqual(levelOrder.slice().sort((a, b) => a - b), levelOrder, 'карточки идут по уровням A1→C1');
  for (const c of d.cards) assert.match(c.id, schema.BUILTIN_ID_RE);
});
