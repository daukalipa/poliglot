'use strict';
// Тесты js/lib/swupdate.js: решение о перезагрузке на controllerchange (первая установка SW — без reload).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const sw = require('../js/lib/swupdate.js');

const decide = (o) => sw.shouldReloadOnControllerChange(o);

test('shouldReloadOnControllerChange: первая установка (контроллера не было, обновление не запрошено) — без перезагрузки', () => {
  assert.equal(decide({ hadController: false, updateRequested: false, reloading: false }), false);
  assert.equal(decide({}), false);
  assert.equal(decide(), false);
});

test('shouldReloadOnControllerChange: нажато «Обновить» (SKIP_WAITING) — перезагрузка', () => {
  assert.equal(decide({ hadController: true, updateRequested: true, reloading: false }), true);
  assert.equal(decide({ hadController: false, updateRequested: true, reloading: false }), true);
});

test('shouldReloadOnControllerChange: смена уже существовавшего контроллера (обновили в другой вкладке) — перезагрузка', () => {
  assert.equal(decide({ hadController: true, updateRequested: false, reloading: false }), true);
});

test('shouldReloadOnControllerChange: перезагрузка уже идёт — повторные события игнорируются', () => {
  assert.equal(decide({ hadController: true, updateRequested: true, reloading: true }), false);
  assert.equal(decide({ hadController: true, updateRequested: false, reloading: true }), false);
});

test('shouldReloadOnControllerChange: последовательность «первая установка → позже обновление» в одной вкладке', () => {
  // Как в platform.js: после каждого события hadController = true
  let hadController = false;
  const fire = (updateRequested) => { const r = decide({ hadController, updateRequested, reloading: false }); hadController = true; return r; };
  assert.equal(fire(false), false, 'clients.claim() при первой установке');
  assert.equal(fire(true), true, 'потом пользователь нажал «Обновить»');
});

test('platform.js использует swupdate и запоминает контроллер ДО подписки на controllerchange', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'js', 'ui', 'platform.js'), 'utf8');
  const had = src.indexOf('var hadController = !!sw.controller');
  const sub = src.indexOf("addEventListener('controllerchange'");
  assert.ok(had > 0 && sub > had, 'hadController вычисляется до addEventListener');
  assert.match(src, /D\.swupdate\.shouldReloadOnControllerChange\(/);
  assert.match(src, /updateRequested = true;\s*swReg\.waiting\.postMessage\('SKIP_WAITING'\)/);
});
