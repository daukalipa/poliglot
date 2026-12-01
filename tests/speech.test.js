'use strict';
// Тесты js/lib/speech.js (LOGIC.md §11): LANG, isEnglish, support. Чистая логика, без speechSynthesis.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const speech = require('../js/lib/speech.js');

test('LANG = en-US', () => {
  assert.equal(speech.LANG, 'en-US');
});

test('isEnglish: en, en-US, en_GB, en-gb — английские', () => {
  for (const l of ['en', 'en-US', 'en_GB', 'en-gb', 'EN', 'En-AU', 'en_IN']) assert.equal(speech.isEnglish(l), true, l);
});

test('isEnglish: ru-RU, enx, пустая строка, не строки — нет', () => {
  for (const l of ['ru-RU', 'enx', 'eng', 'de-DE', 'xen', ' en', 'en ', '', 'fr-en']) assert.equal(speech.isEnglish(l), false, JSON.stringify(l));
  for (const v of [null, undefined, 5, {}, [], true]) assert.equal(speech.isEnglish(v), false, String(v));
});

test('support: нет API → none (голоса не важны)', () => {
  assert.equal(speech.support(false, []), 'none');
  assert.equal(speech.support(false, [{ lang: 'en-US' }]), 'none');
  assert.equal(speech.support(undefined, [{ lang: 'en-US' }]), 'none');
  assert.equal(speech.support(null, undefined), 'none');
});

test('support: API есть, голосов нет (или не массив) → loading', () => {
  assert.equal(speech.support(true, []), 'loading');
  assert.equal(speech.support(true, undefined), 'loading');
  assert.equal(speech.support(true, null), 'loading');
  assert.equal(speech.support(true, 'x'), 'loading');
});

test('support: есть английский голос → ready', () => {
  assert.equal(speech.support(true, [{ lang: 'en-US' }]), 'ready');
  assert.equal(speech.support(true, [{ lang: 'ru-RU' }, { lang: 'en_GB' }]), 'ready');
  assert.equal(speech.support(true, [{ lang: 'de-DE' }, { lang: 'en' }, { lang: 'fr-FR' }]), 'ready');
});

test('support: голоса есть, английских нет → none', () => {
  assert.equal(speech.support(true, [{ lang: 'ru-RU' }, { lang: 'de-DE' }]), 'none');
  assert.equal(speech.support(true, [{ lang: 'enx' }]), 'none');
  assert.equal(speech.support(true, [{}]), 'none');
});

test('support: не мутирует список голосов', () => {
  const voices = Object.freeze([Object.freeze({ lang: 'en-US' })]);
  assert.doesNotThrow(() => speech.support(true, voices));
});

test('isUsable: кнопка произношения при ready и loading, скрыта только при none (LOGIC.md §11)', () => {
  assert.equal(speech.isUsable('ready'), true);
  assert.equal(speech.isUsable('loading'), true);
  assert.equal(speech.isUsable('none'), false);
  for (const v of [undefined, null, '', 'READY', 1]) assert.equal(speech.isUsable(v), false, String(v));
});
