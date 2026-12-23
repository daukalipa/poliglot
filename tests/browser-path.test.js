'use strict';
// Браузерный путь: index.html → <script defer src> → vm-контекст БЕЗ module/require (как в браузере, в том числе по file://).
// Проверяет: порядок скриптов (ARCHITECTURE §3), регистрацию globalThis.Poliglot.<module> (1.2.0: без js/data),
// явную ошибку при нарушении порядка зависимостей, паритет node/браузерных экспортов.
// Контракт version.js: Node → module.exports = {APP_VERSION}, браузер → Poliglot.version = {APP_VERSION}.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT } = require('./helpers/fixtures.js');

const LIB = ['dates', 'format', 'ids', 'route', 'schema', 'validate', 'migrations', 'store', 'backup',
  'srs', 'deck', 'study', 'speech', 'swupdate'];
const EXPECTED = ['js/version.js'].concat(LIB.map((m) => 'js/lib/' + m + '.js'));
const UI_HEAD = ['js/ui/dom.js', 'js/ui/components.js', 'js/ui/registry.js', 'js/ui/router.js', 'js/ui/platform.js'];
const SCREENS = ['js/ui/screens/learn.js', 'js/ui/screens/words.js', 'js/ui/screens/more.js'];

const norm = (p) => p.replace(/^\.\//, '');
function scriptSrcs() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const out = [];
  const re = /<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html))) out.push(norm(m[1]));
  return out;
}
function freshContext() { return vm.createContext({}); }
function load(ctx, file) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
}
const LIBS_ONLY = ['js/version.js'].concat(LIB.map((m) => 'js/lib/' + m + '.js'));

test('index.html: порядок version → lib → ui → screens → app (ARCHITECTURE §3), ровно 24 скрипта (1.2.0: без js/data и levels.js)', () => {
  assert.deepEqual(scriptSrcs(), EXPECTED.concat(UI_HEAD, SCREENS, ['js/ui/app.js']));
  assert.equal(scriptSrcs().length, 24);
  assert.equal(scriptSrcs().some((s) => s.startsWith('js/data/') || s.endsWith('levels.js')), false);
});

test('index.html: все lib/version идут раньше ui/*', () => {
  const srcs = scriptSrcs();
  const core = srcs.filter((s) => s === 'js/version.js' || s.startsWith('js/lib/'));
  assert.deepEqual(core, EXPECTED);
  const lastCore = Math.max(...core.map((s) => srcs.indexOf(s)));
  for (const u of srcs.filter((s) => s.startsWith('js/ui/'))) assert.ok(srcs.indexOf(u) > lastCore, u + ' должен грузиться после js/lib');
});

test('index.html: внутри lib порядок зависимостей — validate после schema, store после validate/migrations, deck после schema, study после srs и deck', () => {
  const srcs = scriptSrcs();
  const at = (m) => srcs.indexOf('js/lib/' + m + '.js');
  assert.ok(at('validate') > at('schema') && at('validate') > at('dates'));
  assert.ok(at('migrations') > at('schema'));
  assert.ok(at('store') > at('validate') && at('store') > at('migrations') && at('store') > at('schema') && at('store') > at('dates'));
  assert.ok(at('backup') > at('validate') && at('backup') > at('migrations') && at('backup') > at('schema'));
  assert.ok(at('srs') > at('dates'));
  assert.ok(at('deck') > at('schema'));
  assert.ok(at('study') > at('srs') && at('study') > at('dates'));
});

test('index.html: ui-скрипты в порядке dom → components → registry → router → platform → screens/* → app', () => {
  const ui = scriptSrcs().filter((s) => s.startsWith('js/ui/'));
  assert.deepEqual(ui, UI_HEAD.concat(SCREENS, ['js/ui/app.js']));
  assert.equal(ui[ui.length - 1], 'js/ui/app.js', 'app.js запускается последним');
});

test('браузерная загрузка по порядку: без module/require, после каждого файла появляется Poliglot.<module>', () => {
  const ctx = freshContext();
  assert.equal(typeof ctx.module, 'undefined');
  assert.equal(typeof ctx.require, 'undefined');
  for (const file of EXPECTED) {
    load(ctx, file);
    const name = path.basename(file, '.js');
    assert.ok(ctx.Poliglot, 'после ' + file + ' нет globalThis.Poliglot');
    assert.ok(ctx.Poliglot[name], 'после ' + file + ' нет Poliglot.' + name);
  }
  assert.deepEqual(LIB.filter((m) => !ctx.Poliglot[m]), []);
  assert.equal(ctx.Poliglot.data, undefined, '1.2.0: встроенного словаря (Poliglot.data) нет');
});

test('Poliglot.version.APP_VERSION — семвер, совпадает с Node-веткой', () => {
  const ctx = freshContext();
  load(ctx, 'js/version.js');
  const v = ctx.Poliglot.version.APP_VERSION;
  assert.match(v, /^\d+\.\d+\.\d+$/);
  assert.equal(require('../js/version.js').APP_VERSION, v);
});

test('UMD-паритет lib: набор ключей экспорта в Node и в браузере совпадает', () => {
  const ctx = freshContext();
  for (const file of EXPECTED) load(ctx, file);
  for (const m of LIB) {
    const nodeKeys = Object.keys(require('../js/lib/' + m + '.js')).sort();
    const browserKeys = Object.keys(ctx.Poliglot[m]).sort();
    assert.deepEqual(browserKeys, nodeKeys, m);
    assert.ok(nodeKeys.length > 0, m + ' экспортирует пустой объект');
  }
});

test('нарушение порядка: модули с зависимостями при загрузке «в пустоту» бросают явную ошибку «…раньше…»', () => {
  for (const m of ['validate', 'migrations', 'srs', 'deck', 'study', 'store', 'backup']) {
    const ctx = freshContext();
    assert.throws(() => load(ctx, 'js/lib/' + m + '.js'), /раньше/, m);
  }
});

test('нарушение порядка: store без validate/migrations (dates и schema загружены) → ошибка', () => {
  const ctx = freshContext();
  for (const f of ['js/version.js', 'js/lib/dates.js', 'js/lib/format.js', 'js/lib/ids.js', 'js/lib/route.js', 'js/lib/schema.js']) load(ctx, f);
  assert.throws(() => load(ctx, 'js/lib/store.js'), /раньше/);
});

test('нарушение порядка: study без srs/deck, backup без validate → ошибка «раньше»', () => {
  const a = freshContext();
  for (const f of ['js/version.js', 'js/lib/dates.js', 'js/lib/schema.js']) load(a, f);
  assert.throws(() => load(a, 'js/lib/study.js'), /раньше/);
  const b = freshContext();
  for (const f of ['js/version.js', 'js/lib/dates.js', 'js/lib/schema.js', 'js/lib/migrations.js']) load(b, f);
  assert.throws(() => load(b, 'js/lib/backup.js'), /раньше/);
});

test('модули без зависимостей (version, dates, format, ids, speech, swupdate) загружаются в пустой контекст', () => {
  for (const f of ['js/version.js', 'js/lib/dates.js', 'js/lib/format.js', 'js/lib/ids.js', 'js/lib/speech.js', 'js/lib/swupdate.js']) {
    const ctx = freshContext();
    assert.doesNotThrow(() => load(ctx, f), f);
  }
});

test('работа в браузерной ветке: dates, format, schema, srs, deck, study, speech вызываются', () => {
  const ctx = freshContext();
  for (const file of EXPECTED) load(ctx, file);
  const P = ctx.Poliglot;
  assert.equal(P.dates.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(P.format.pluralRu(21, ['день', 'дня', 'дней']), 'день');
  const st = P.schema.createEmptyState('2026-11-30T10:15:00.000Z');
  assert.equal(st.schemaVersion, 1);
  assert.equal(P.srs.answer(null, true, '2026-12-01').due, '2026-12-02');
  const words = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => ({ id: 'w_' + n, en: 'word' + n, ru: 'слово' + n, example: '', level: 'B2', createdAt: '2026-11-30T10:15:00.000Z' }));
  const deck = P.deck.buildDeck(undefined, words);
  assert.equal(deck.cards.length, 12, 'колода = только свои слова');
  const q = P.study.buildQueue(deck, {}, '2026-12-01', { newPerDay: 10, newDoneToday: 0 });
  assert.equal(q.fresh.length, 10);
  assert.equal(P.study.rank(50).name, 'Ниндзя');
  assert.equal(P.schema.RANK_STEPS.length, 5);
  assert.equal(q.due.length, 0);
  assert.equal(P.speech.support(true, [{ lang: 'en-US' }]), 'ready');
  const r = P.validate.sanitizeState(JSON.parse(JSON.stringify(st)));
  assert.equal(r.fatal, null);
});

test('lib-файлы (без UI) загружаются целиком и без module/require', () => {
  const ctx = freshContext();
  for (const file of LIBS_ONLY) assert.doesNotThrow(() => load(ctx, file), file);
  assert.equal(typeof ctx.module, 'undefined');
});
