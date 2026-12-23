// Схема состояния: версия, уровни, настройки по умолчанию, лимиты, служебные ключи хранилища, правила id.
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    P.schema = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function deepFreeze(o) {
    Object.keys(o).forEach(function (k) { if (o[k] && typeof o[k] === 'object') deepFreeze(o[k]); });
    return Object.freeze(o);
  }

  var CURRENT_SCHEMA_VERSION = 1;

  var LEVELS = deepFreeze(['A1', 'A2', 'B1', 'B2', 'C1']);

  // 1.1: ранг по уровню (совместимость, UI больше не использует)
  var RANKS = deepFreeze({ A1: 'Ученик', A2: 'Ниндзя', B1: 'Воин тени', B2: 'Мастер клинка', C1: 'Сэнсэй' });

  // 1.2: ранг по числу выученных слов (box >= LEARNED_BOX); пороги по возрастанию
  var RANK_STEPS = deepFreeze([
    { min: 0, name: 'Ученик' },
    { min: 50, name: 'Ниндзя' },
    { min: 150, name: 'Воин тени' },
    { min: 300, name: 'Мастер клинка' },
    { min: 600, name: 'Сэнсэй' }
  ]);

  // Направление карточек: en-ru — лицо английское (по умолчанию), ru-en — лицо русское
  var DIRECTIONS = deepFreeze(['en-ru', 'ru-en']);

  var DEFAULT_SETTINGS = deepFreeze({ level: 'A1', newPerDay: 10, direction: 'en-ru' });

  // Длины строк своих слов и потолки (ключи зафиксированы тестом)
  var LIMITS = deepFreeze({
    en: 60, ru: 120, example: 200,
    maxWords: 2000, maxProgress: 5000, maxLogDays: 3660,
    maxImportBytes: 5e6,
    maxIdLength: 50
  });

  // Числовые диапазоны [min, max] включительно
  var RANGES = deepFreeze({
    newPerDay: [0, 100],
    box: [1, 6]
  });

  var STORAGE_KEYS = deepFreeze({
    state: 'poliglot.state',
    daily: 'poliglot.backup.daily',
    preimport: 'poliglot.backup.preimport',
    premigration: 'poliglot.backup.premigration',
    corrupt: 'poliglot.corrupt',
    probe: 'poliglot.probe'
  });

  // Флаги интерфейса (не данные приложения)
  var UI_KEYS = deepFreeze({
    hideInstallHint: 'poliglot.ui.hideInstallHint'
  });

  // Снимок «до импорта» живёт не дольше 30 дней (удаляется при load)
  var PREIMPORT_TTL_DAYS = 30;

  // id встроенного слова: b_<slug>, весь id (включая «b_») не длиннее LIMITS.maxIdLength
  var BUILTIN_ID_RE = /^b_[a-z0-9]+(?:-[a-z0-9]+)*$/;
  // id своего слова: w_ + base36 (ids.makeId('w', …))
  var CUSTOM_ID_RE = /^w_[a-z0-9]{6,24}$/;

  function isBuiltinId(id) {
    return typeof id === 'string' && id.length <= LIMITS.maxIdLength && BUILTIN_ID_RE.test(id);
  }

  function isCustomId(id) {
    return typeof id === 'string' && CUSTOM_ID_RE.test(id);
  }

  // Ключ прогресса: только валидный id карточки (__proto__, constructor, prototype не проходят)
  function isCardId(id) {
    return isBuiltinId(id) || isCustomId(id);
  }

  function createEmptyState(nowIso) {
    return {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      meta: { createdAt: nowIso, updatedAt: nowIso, lastExportAt: null },
      settings: { level: DEFAULT_SETTINGS.level, newPerDay: DEFAULT_SETTINGS.newPerDay, direction: DEFAULT_SETTINGS.direction },
      progress: {},
      words: [],
      log: {}
    };
  }

  return {
    CURRENT_SCHEMA_VERSION: CURRENT_SCHEMA_VERSION,
    LEVELS: LEVELS,
    RANKS: RANKS,
    RANK_STEPS: RANK_STEPS,
    DIRECTIONS: DIRECTIONS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    LIMITS: LIMITS,
    RANGES: RANGES,
    STORAGE_KEYS: STORAGE_KEYS,
    UI_KEYS: UI_KEYS,
    PREIMPORT_TTL_DAYS: PREIMPORT_TTL_DAYS,
    BUILTIN_ID_RE: BUILTIN_ID_RE,
    CUSTOM_ID_RE: CUSTOM_ID_RE,
    isBuiltinId: isBuiltinId,
    isCustomId: isCustomId,
    isCardId: isCardId,
    createEmptyState: createEmptyState
  };
});
