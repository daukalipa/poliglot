'use strict';
// Общие фабрики и фиксированные даты для тестов. Ничего не требует из js/ —
// хелперы не должны зависеть от проверяемой реализации.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const FIXTURE_PATH = path.join(__dirname, '..', 'fixtures', 'backup-v1.json');
const DICT_LOCK_PATH = path.join(__dirname, '..', 'fixtures', 'dict-ids.json');

// Фиксированные «сейчас»/«сегодня» (понедельник).
const TODAY = '2026-11-30';
const NOW_ISO = '2026-11-30T10:15:00.000Z';
const NOW_MS = Date.parse(NOW_ISO);

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];

// Локальное время (в TZ процесса) — month 1..12, чтобы не путать с 0-базой Date.
function localDate(y, month, d, h, mi) {
  return new Date(y, month - 1, d, h || 0, mi || 0, 0, 0);
}

function deepClone(x) { return JSON.parse(JSON.stringify(x)); }

// Рекурсивная заморозка: strict-mode код модулей бросит TypeError при попытке мутации входа.
// Map замораживается как объект (его содержимое изменить всё равно можно — Map в тестах не мутируем).
function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.keys(o).forEach(function (k) { deepFreeze(o[k]); });
  }
  return o;
}

function emptyState(nowIso) {
  nowIso = nowIso || NOW_ISO;
  return {
    schemaVersion: 1,
    meta: { createdAt: nowIso, updatedAt: nowIso, lastExportAt: null },
    settings: { level: 'A1', newPerDay: 10, direction: 'en-ru' },
    progress: {},
    words: [],
    log: {}
  };
}

// Копия состояния с settings.direction (бэкап-фикстура v1 снята до 1.1.0 и поля не содержит;
// после санитизации/импорта ожидается direction = 'en-ru').
function withDirection(state, direction) {
  const c = deepClone(state);
  c.settings.direction = direction || 'en-ru';
  return c;
}

function loadBackupFixture() {
  const text = fs.readFileSync(FIXTURE_PATH, 'utf8');
  const envelope = JSON.parse(text);
  return { text: text, envelope: envelope, state: envelope.state };
}

function loadDictLock() {
  return JSON.parse(fs.readFileSync(DICT_LOCK_PATH, 'utf8'));
}

// Свой слово (words[] в состоянии).
function mkWord(over) {
  return Object.assign({
    id: 'w_aaaaaaa1', en: 'persistence', ru: 'настойчивость', example: 'Persistence pays off.',
    level: 'B1', createdAt: '2026-11-30T09:00:00.000Z'
  }, over || {});
}

// Запись прогресса (progress[id]).
function mkEntry(over) {
  return Object.assign({ box: 1, due: TODAY, lastReviewed: '2026-11-29', reps: 1, lapses: 0 }, over || {});
}

// Колода, собранная вручную (независимо от deck.js): spec — массив частичных карточек.
// Недостающие поля: en = id без префикса, ru = 'перевод', example = '', level = 'A1', custom = (id начинается с w_).
// Порядок cards = порядок spec, order = индекс.
function mkDeck(spec) {
  const cards = (spec || []).map(function (c, i) {
    const id = c.id;
    return {
      id: id,
      en: c.en !== undefined ? c.en : id.replace(/^[bw]_/, ''),
      ru: c.ru !== undefined ? c.ru : 'перевод',
      example: c.example !== undefined ? c.example : '',
      level: c.level || 'A1',
      custom: c.custom !== undefined ? c.custom : /^w_/.test(id),
      order: i
    };
  });
  const byId = new Map();
  cards.forEach(function (c) { byId.set(c.id, c); });
  return { cards: cards, byId: byId };
}

module.exports = {
  ROOT: ROOT, FIXTURE_PATH: FIXTURE_PATH, DICT_LOCK_PATH: DICT_LOCK_PATH,
  TODAY: TODAY, NOW_ISO: NOW_ISO, NOW_MS: NOW_MS, LEVELS: LEVELS,
  localDate: localDate, deepClone: deepClone, deepFreeze: deepFreeze,
  emptyState: emptyState, withDirection: withDirection, loadBackupFixture: loadBackupFixture, loadDictLock: loadDictLock,
  mkWord: mkWord, mkEntry: mkEntry, mkDeck: mkDeck
};
