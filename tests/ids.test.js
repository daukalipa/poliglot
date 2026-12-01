'use strict';
// Тесты js/lib/ids.js (LOGIC.md §3).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const ids = require('../js/lib/ids.js');

const RE = /^[a-z]_[a-z0-9]{6,24}$/;

test('makeId: формат prefix_[a-z0-9]{6,24} для всех префиксов', () => {
  for (const p of ['p', 'd', 'w', 'h', 'c', 's']) {
    const id = ids.makeId(p, 1700000000000, () => 0.5);
    assert.match(id, RE);
    assert.ok(id.startsWith(p + '_'));
  }
});

test('makeId: детерминирован при одинаковых аргументах', () => {
  assert.equal(ids.makeId('p', 1700000000000, () => 0.25), ids.makeId('p', 1700000000000, () => 0.25));
});

test('makeId: разные rnd при том же nowMs дают разные id', () => {
  const a = ids.makeId('p', 1700000000000, () => 0.1);
  const b = ids.makeId('p', 1700000000000, () => 0.9);
  assert.notEqual(a, b);
});

test('makeId: разные nowMs дают разные id', () => {
  assert.notEqual(ids.makeId('h', 1700000000000, () => 0.5), ids.makeId('h', 1700000000001, () => 0.5));
});

test('makeId: крайние значения не ломают формат (nowMs=0/rnd=0 и большие значения)', () => {
  assert.match(ids.makeId('c', 0, () => 0), RE);
  assert.match(ids.makeId('c', 8.64e15, () => 0.9999999999999999), RE);
  assert.match(ids.makeId('s', 1, () => 1e-12), RE);
});

test('makeId: 200 id при реальном Math.random без коллизий в одну миллисекунду', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(ids.makeId('w', 1700000000000, Math.random));
  assert.equal(seen.size, 200);
});
