'use strict';
// Тесты js/lib/route.js (ARCHITECTURE.md §5): #/learn, #/more, #/words, #/words/new, #/words/edit/:id.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const route = require('../js/lib/route.js');

const LEARN_ROUTE = { section: 'learn', parts: [], query: {} };

test('SECTIONS = learn, words, more (1.2.0: раздел levels убран)', () => {
  assert.deepEqual(route.SECTIONS, ['learn', 'words', 'more']);
});

test('parseHash: раздел без частей', () => {
  assert.deepEqual(route.parseHash('#/learn'), LEARN_ROUTE);
  assert.deepEqual(route.parseHash('#/more'), { section: 'more', parts: [], query: {} });
  assert.deepEqual(route.parseHash('#/words'), { section: 'words', parts: [], query: {} });
});

test('parseHash: все известные разделы', () => {
  for (const s of ['learn', 'words', 'more']) assert.equal(route.parseHash('#/' + s).section, s);
});

test('parseHash: части маршрута слов', () => {
  assert.deepEqual(route.parseHash('#/words/new'), { section: 'words', parts: ['new'], query: {} });
  assert.deepEqual(route.parseHash('#/words/edit/w_aaaaaaa1'), { section: 'words', parts: ['edit', 'w_aaaaaaa1'], query: {} });
});

test('parseHash: query-параметры', () => {
  assert.deepEqual(route.parseHash('#/words/new?level=B1'), { section: 'words', parts: ['new'], query: { level: 'B1' } });
  assert.deepEqual(route.parseHash('#/words?q=cat&x=1').query, { q: 'cat', x: '1' });
});

test('parseHash: пустой, неизвестный и мусорный хеш → learn', () => {
  for (const h of ['', '#', '#/', '#/unknown', '#/unknown/x/y', 'garbage', '#garbage', '/learn', '#/today', '#/pills', undefined, null, 42]) {
    assert.deepEqual(route.parseHash(h), LEARN_ROUTE, String(h));
  }
});

test('parseHash: хвостовой слэш и повторные слэши не создают пустых частей', () => {
  assert.deepEqual(route.parseHash('#/words/'), { section: 'words', parts: [], query: {} });
  assert.deepEqual(route.parseHash('#/words//edit//w_x').parts, ['edit', 'w_x']);
});

test('parseHash: декодирует percent-encoding частей', () => {
  assert.deepEqual(route.parseHash('#/words/edit/a%20b').parts, ['edit', 'a b']);
  assert.deepEqual(route.parseHash('#/words/edit/%D0%B0').parts, ['edit', 'а']);
});

test('parseHash: битое percent-encoding не бросает', () => {
  assert.doesNotThrow(() => route.parseHash('#/words/edit/%E0%A4%A'));
  assert.doesNotThrow(() => route.parseHash('#/words?q=%E0%A4%A'));
});

test('parseHash: __proto__ в query не загрязняет прототип', () => {
  route.parseHash('#/learn?__proto__=x&constructor=y');
  assert.equal(({}).x, undefined);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
});

test('buildHash: сборка с частями и кодирование', () => {
  assert.equal(route.buildHash('learn'), '#/learn');
  assert.equal(route.buildHash('words'), '#/words');
  assert.equal(route.buildHash('words', 'new'), '#/words/new');
  assert.equal(route.buildHash('words', 'edit', 'w_aaaaaaa1'), '#/words/edit/w_aaaaaaa1');
  assert.equal(route.buildHash('words', 'edit', 'a b'), '#/words/edit/a%20b');
  assert.equal(route.buildHash('words', 'edit', 'а/б'), '#/words/edit/' + encodeURIComponent('а/б'));
});

test('buildHash/parseHash: круговой обход', () => {
  const h = route.buildHash('words', 'edit', 'w_abc 123');
  assert.deepEqual(route.parseHash(h), { section: 'words', parts: ['edit', 'w_abc 123'], query: {} });
});

test('parentRoute: корни вкладок (words, learn, more) → null', () => {
  for (const r of ['#/words', '#/learn', '#/more']) assert.equal(route.parentRoute(r), null, r);
});

test('1.2.0: старая закладка #/levels канонизируется в #/words (parseHash и parentRoute)', () => {
  assert.deepEqual(route.parseHash('#/levels'), { section: 'words', parts: [], query: {} });
  assert.deepEqual(route.parseHash('#/levels/'), { section: 'words', parts: [], query: {} });
  assert.equal(route.parseHash('#/levels?x=1').section, 'words');
  assert.equal(route.parentRoute('#/levels'), null);
});

test('1.2.0: #/levels не раздел — buildHash/SECTIONS его не знают', () => {
  assert.equal(route.SECTIONS.includes('levels'), false);
});

test('parentRoute: #/words/… (new, edit/:id) → #/words', () => {
  assert.equal(route.parentRoute('#/words/new'), '#/words');
  assert.equal(route.parentRoute('#/words/edit/w_aaaaaaa1'), '#/words');
  assert.equal(route.parentRoute('#/words/new?level=B1'), '#/words');
});

// ---------- 1.1.0: #/words/bulk ----------
test('parseHash: #/words/bulk → words, parts [bulk]', () => {
  assert.deepEqual(route.parseHash('#/words/bulk'), { section: 'words', parts: ['bulk'], query: {} });
  assert.deepEqual(route.parseHash('#/words/bulk/'), { section: 'words', parts: ['bulk'], query: {} });
  assert.deepEqual(route.parseHash('#/words/bulk?level=B1'), { section: 'words', parts: ['bulk'], query: { level: 'B1' } });
});

test('buildHash: words/bulk и круговой обход', () => {
  assert.equal(route.buildHash('words', 'bulk'), '#/words/bulk');
  assert.deepEqual(route.parseHash(route.buildHash('words', 'bulk')), { section: 'words', parts: ['bulk'], query: {} });
});

test('parentRoute: #/words/bulk → #/words', () => {
  assert.equal(route.parentRoute('#/words/bulk'), '#/words');
  assert.equal(route.parentRoute('#/words/bulk?x=1'), '#/words');
});
