'use strict';
// Тесты js/lib/deck.js (LOGIC.md §2, DATA-MODEL.md «Правила id», «Формат словаря»).
// data — объект вида {A1: {level:'A1', words:[{en, ru, example, id?}]}, …}, (необязательный параметр: с 1.2.0 встроенного словаря нет, колода строится из своих слов).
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

// ---------- 1.2.0: колода без встроенного словаря ----------
test('1.2.0: buildDeck(undefined | null | {} , words) — колода = только свои слова', () => {
  const words = [
    mkWord({ id: 'w_aaaaaaa2', en: 'second', ru: 'второй', createdAt: '2026-11-30T10:00:00.000Z', level: 'C1' }),
    mkWord({ id: 'w_aaaaaaa1', en: 'first', ru: 'первый', createdAt: '2026-11-30T09:00:00.000Z', level: 'A1' })
  ];
  for (const data of [undefined, null, {}]) {
    const d = deck.buildDeck(data, words);
    assert.deepEqual(d.cards.map((c) => c.id), ['w_aaaaaaa1', 'w_aaaaaaa2'], 'порядок: createdAt, затем id');
    assert.ok(d.cards.every((c) => c.custom === true && /^w_/.test(c.id)));
    assert.deepEqual(d.cards.map((c) => c.order), [0, 1]);
    assert.equal(d.byId.size, 2);
    assert.equal(d.cards[1].level, 'C1', 'level слова сохраняется в карточке');
  }
});

test('1.2.0: buildDeck(undefined, []) и buildDeck() — пустая колода без исключений', () => {
  for (const d of [deck.buildDeck(undefined, []), deck.buildDeck(), deck.buildDeck({}, undefined)]) {
    assert.deepEqual(d.cards, []);
    assert.equal(d.byId.size, 0);
  }
});

test('1.2.0: findDuplicate/splitDuplicates работают на колоде только из своих слов', () => {
  const d = deck.buildDeck(undefined, [mkWord({ id: 'w_aaaaaaa1', en: 'Persistence' })]);
  assert.equal(deck.findDuplicate(d, '  persistence ').id, 'w_aaaaaaa1');
  assert.equal(deck.findDuplicate(d, 'water'), null);
});

// ---------- 1.1.0: splitDuplicates ----------
const { mkDeck } = require('./helpers/fixtures.js');
const SPLIT_DECK = () => mkDeck([
  { id: 'b_apple', en: 'apple', ru: 'яблоко', level: 'A1' },
  { id: 'b_give-up', en: 'Give up', ru: 'сдаваться', level: 'A2' },
  { id: 'w_aaaaaaa1', en: 'Persistence', ru: 'настойчивость', level: 'B1', custom: true }
]);
const it = (line, en, ru, extra) => Object.assign({ line: line, en: en, ru: ru, example: '', level: 'A1' }, extra || {});

test('splitDuplicates: дубль со словарём → dups с where {id, en, ru, level, custom:false}', () => {
  const r = deck.splitDuplicates(SPLIT_DECK(), [it(1, 'apple', 'яблочко')]);
  assert.deepEqual(r.fresh, []);
  assert.deepEqual(r.dups, [{ line: 1, en: 'apple', ru: 'яблочко',
    where: { id: 'b_apple', en: 'apple', ru: 'яблоко', level: 'A1', custom: false } }]);
});

test('splitDuplicates: дубль со своим словом → where.custom = true', () => {
  const r = deck.splitDuplicates(SPLIT_DECK(), [it(4, 'persistence', 'упорство')]);
  assert.equal(r.fresh.length, 0);
  assert.equal(r.dups.length, 1);
  assert.deepEqual(r.dups[0].where, { id: 'w_aaaaaaa1', en: 'Persistence', ru: 'настойчивость', level: 'B1', custom: true });
  assert.equal(r.dups[0].line, 4);
  assert.equal(r.dups[0].en, 'persistence', 'en — как во входном элементе');
});

test('splitDuplicates: регистр и лишние пробелы не мешают (как findDuplicate)', () => {
  const r = deck.splitDuplicates(SPLIT_DECK(), [it(1, '  APPLE ', 'a'), it(2, 'give    UP', 'b'), it(3, 'PERSISTENCE', 'c')]);
  assert.deepEqual(r.dups.map((d) => d.where.id), ['b_apple', 'b_give-up', 'w_aaaaaaa1']);
  assert.deepEqual(r.fresh, []);
});

test('splitDuplicates: fresh сохраняет порядок и сами элементы; dups — порядок входа', () => {
  const items = [it(1, 'cat', 'кошка'), it(2, 'apple', 'яблоко'), it(3, 'dog', 'собака', { example: 'A dog.', level: 'B2' }),
    it(4, 'give up', 'сдаться'), it(5, 'bird', 'птица')];
  const r = deck.splitDuplicates(SPLIT_DECK(), items);
  assert.deepEqual(r.fresh, [items[0], items[2], items[4]]);
  assert.deepEqual(r.fresh.map((x) => x.line), [1, 3, 5]);
  assert.deepEqual(r.dups.map((x) => x.line), [2, 4]);
  assert.equal(r.fresh[1].example, 'A dog.');
  assert.equal(r.fresh[1].level, 'B2');
});

test('splitDuplicates: пустой список и пустая колода', () => {
  assert.deepEqual(deck.splitDuplicates(SPLIT_DECK(), []), { fresh: [], dups: [] });
  const items = [it(1, 'cat', 'кошка')];
  assert.deepEqual(deck.splitDuplicates(mkDeck([]), items), { fresh: items, dups: [] });
});

test('splitDuplicates: не мутирует вход; работает с настоящей колодой buildDeck', () => {
  const d = deck.buildDeck(DATA(), [mkWord({ id: 'w_aaaaaaa1', en: 'persistence' })]);
  const items = deepFreeze([it(1, 'Apple', 'x'), it(2, 'newword', 'y'), it(3, 'Persistence', 'z')]);
  const r = deck.splitDuplicates(d, items);
  assert.deepEqual(r.fresh.map((x) => x.en), ['newword']);
  assert.deepEqual(r.dups.map((x) => x.where.id), ['b_apple', 'w_aaaaaaa1']);
  assert.equal(r.dups[1].where.custom, true);
  assert.equal(r.dups[0].where.custom, false);
});

test('splitDuplicates: при нескольких совпадениях where — первая карточка колоды (как findDuplicate)', () => {
  const d = mkDeck([
    { id: 'w_aaaaaaa1', en: 'Apple', ru: 'своё яблоко', custom: true },
    { id: 'b_apple', en: 'apple', ru: 'яблоко' },
    { id: 'b_apple-2', en: '  APPLE ', ru: 'яблоко 2' }
  ]);
  const r = deck.splitDuplicates(d, [it(1, 'apple', 'x'), it(2, 'APPLE', 'y')]);
  assert.deepEqual(r.dups.map((x) => x.where.id), ['w_aaaaaaa1', 'w_aaaaaaa1']);
  assert.equal(deck.findDuplicate(d, 'apple').id, 'w_aaaaaaa1');
});

test('splitDuplicates: пустой en и null-элемент — не дубли (как findDuplicate)', () => {
  const d = mkDeck([{ id: 'b_x', en: '   ', ru: 'пусто' }, { id: 'b_apple', en: 'apple', ru: 'яблоко' }]);
  const items = [it(1, '', 'a'), null, it(3, '  ', 'b')];
  const r = deck.splitDuplicates(d, items);
  assert.deepEqual(r.fresh, items);
  assert.deepEqual(r.dups, []);
});

test('splitDuplicates: колода 20 000 карточек × 500 строк — быстро (индекс строится один раз)', () => {
  const spec = [];
  for (let i = 0; i < 20000; i++) spec.push({ id: 'b_w' + i, en: 'Word ' + i, ru: 'слово' });
  const d = mkDeck(spec);
  const items = [];
  for (let i = 0; i < 500; i++) items.push(it(i + 1, i % 2 ? 'word  ' + (i * 7) : 'fresh ' + i, 'x'));
  const t0 = performance.now();
  const r = deck.splitDuplicates(d, items);
  const ms = performance.now() - t0;
  assert.equal(r.dups.length, 250);
  assert.equal(r.fresh.length, 250);
  assert.equal(r.dups[0].where.id, 'b_w7');
  assert.ok(ms < 500, 'splitDuplicates занял ' + ms + ' мс');
});
