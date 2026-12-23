# Poliglot — модель данных

Источник правды по структуре данных. Связанные: [ARCHITECTURE.md](ARCHITECTURE.md), [LOGIC.md](LOGIC.md).

## Общие принципы

- Метки дней — строки `YYYY-MM-DD` (локальная календарная дата; `dayStartHour` не хранится, константа 0 = локальная полночь). Моменты — ISO UTC (`2026-12-01T10:15:00.000Z`).
- **Прогресс разреженный**: нет записи в `progress` = карточка новая. Коробка 0 не хранится.
- С 1.2.0 встроенного словаря нет: колода — только свои слова (`words[]`). Записи прогресса по словам бывшего словаря (`b_…`, данные и бэкапы 1.0/1.1) остаются валидными, хранятся как есть, но вне колоды и нигде не учитываются; ничего не чистится.
- Все объекты при санитизации строятся заново из белого списка ключей.

## Ключи localStorage

Префикс `poliglot.` (`schema.STORAGE_KEYS`, `schema.UI_KEYS`):

| Ключ | Содержимое | Назначение |
|---|---|---|
| `poliglot.state` | основное состояние | — |
| `poliglot.backup.daily` | `{day, savedAt, state}` | Ротируется первой записью нового дня (до изменения); день с часом 0. |
| `poliglot.backup.preimport` | `{savedAt, state}` | Снимок перед импортом (и в пустом приложении); источник для «Откатить импорт». Удаляется после успешного отката и при `load`, если старше `PREIMPORT_TTL_DAYS` = 30 дней. |
| `poliglot.backup.premigration` | `{fromVersion, savedAt, raw}` | Исходный текст перед миграцией схемы. Удаляется при `load`, если старше `PREIMPORT_TTL_DAYS` = 30 дней (или без `savedAt`). |
| `poliglot.corrupt` | `{savedAt, raw}` | Повреждённые данные (можно скачать). Удаляется после успешной передачи файла. |
| `poliglot.probe` | произвольно | Проверка доступности `localStorage` (запись/чтение/удаление). |
| `poliglot.ui.hideInstallHint` | флаг | Скрыть баннер «Установи на экран Домой» (`UI_KEYS`). |

Семантика служебных ключей — как в Damu. Если `localStorage` недоступен (`poliglot.probe` не прошла) — адаптер откатывается на память и показывает красный баннер.

## Схема v1 (`poliglot.state`)

```json
{
  "schemaVersion": 1,
  "meta": { "createdAt": "2026-12-01T08:00:00.000Z", "updatedAt": "2026-12-01T10:15:00.000Z", "lastExportAt": null },
  "settings": { "level": "A1", "newPerDay": 10, "direction": "en-ru" },
  "progress": {
    "b_apple":   { "box": 2, "due": "2026-12-04", "lastReviewed": "2026-12-01", "reps": 2, "lapses": 0 },
    "b_give-up": { "box": 1, "due": "2026-12-02", "lastReviewed": "2026-12-01", "reps": 3, "lapses": 1 },
    "w_mi3k2e33k9x2ab01": { "box": 1, "due": "2026-12-02", "lastReviewed": "2026-12-01", "reps": 1, "lapses": 0 }
  },
  "words": [
    { "id": "w_mi3k2e33k9x2ab01", "en": "persistence", "ru": "настойчивость", "example": "Persistence pays off.", "level": "B1", "createdAt": "2026-12-01T09:00:00.000Z" }
  ],
  "log": { "2026-11-30": { "new": 10, "reviews": 0 }, "2026-12-01": { "new": 4, "reviews": 9 } }
}
```

### Поля и семантика

| Путь | Тип | Примечание |
|---|---|---|
| `schemaVersion` | целое ≥1 | `CURRENT_SCHEMA_VERSION = 1`. |
| `meta.createdAt` / `updatedAt` | ISO | `updatedAt` обновляется при каждом `store.update`. |
| `meta.lastExportAt` | ISO \| null | Поле сохраняется «как в Damu»; напоминания о бэкапе нет. |
| `settings.level` | один из `LEVELS` | `'A1'|'A2'|'B1'|'B2'|'C1'`; по умолчанию `'A1'`. С 1.2.0 остаётся только ради совместимости: UI его не показывает и не меняет; новые слова молча получают это значение в `words[].level`. |
| `settings.newPerDay` | целое 0..100 | Лимит новых карточек в день; по умолчанию 10. Меню в UI: 0, 5, 10, 15, 20, 30, 50. |
| `settings.direction` | один из `DIRECTIONS` | С 1.1.0. `'en-ru'` — на лице английское слово (по умолчанию), `'ru-en'` — на лице перевод. Поле необязательное: в данных и бэкапах до 1.1.0 его нет → `'en-ru'`, `schemaVersion` остаётся 1. Прогресс общий для обоих направлений (один id — одна запись). |
| `progress` | `{cardId: entry}` | Ключ — id своего (`w_…`) слова; старые ключи встроенных слов (`b_…`) допустимы и сохраняются, но вне колоды. |
| `progress[id].box` | целое 1..6 | Коробка Лейтнера. |
| `progress[id].due` | dateKey | Когда карточка в очереди повторов. |
| `progress[id].lastReviewed` | dateKey \| null | День последнего первого ответа. |
| `progress[id].reps` | целое ≥0 | Счётчик ответов. |
| `progress[id].lapses` | целое ≥0 | Счётчик «Не знаю» по уже существовавшей записи. |
| `words[]` | массив своих слов | `{id, en, ru, example, level, createdAt}`; `example` необязателен (пустая строка). `level` обязателен в модели, но в UI не виден (с 1.2.0). |
| `log` | `{dateKey: {new, reviews}}` | `new` — первые ответы по новым карточкам; `reviews` — первые ответы по карточкам с `due`. Повторные показы (retry) не считаются. Нет записи = день без ответов. |

`DIRECTIONS = ['en-ru', 'ru-en']` (заморожен). `RANK_STEPS` (1.2.0, глубоко заморожен) — ранги по числу выученных слов: `[{min:0,name:'Ученик'},{min:50,name:'Ниндзя'},{min:150,name:'Воин тени'},{min:300,name:'Мастер клинка'},{min:600,name:'Сэнсэй'}]`; ранг в состоянии не хранится, считается на лету ([LOGIC.md §6](LOGIC.md)). `RANKS` (ранг по уровню, 1.1) оставлен для совместимости, UI его не использует. `DEFAULT_SETTINGS = {level:'A1', newPerDay:10, direction:'en-ru'}`. `createEmptyState(nowIso)` → `{schemaVersion:1, meta:{createdAt:nowIso, updatedAt:nowIso, lastExportAt:null}, settings:{...DEFAULT_SETTINGS}, progress:{}, words:[], log:{}}`; проходит `sanitizeState` без warnings.

## Лимиты

`schema.LIMITS` и `schema.RANGES`:

| Поле | Лимит |
|---|---|
| `en` (своё слово) | 60 символов |
| `ru` | 120 |
| `example` | 200 |
| `maxWords` (своих слов) | 2000 |
| `maxProgress` (записей прогресса) | 5000 |
| `maxLogDays` | 3660 |
| `maxImportBytes` | 5e6 (5 МБ) |
| `newPerDay` | 0..100 |
| `box` | 1..6 |

`BUILTIN_ID_RE = /^b_[a-z0-9]+(?:-[a-z0-9]+)*$/` (длина id до 50 символов), `CUSTOM_ID_RE = /^w_[a-z0-9]{6,24}$/`. `PREIMPORT_TTL_DAYS = 30`.

## Правила id

- **Встроенные (до 1.2.0)**: `b_<slug(en)>`; с 1.2.0 новых `b_`-id не появляется, правило нужно только чтобы старые записи прогресса проходили санитизацию без предупреждений. Уровень в id не входил (слово можно перенести между уровнями без потери прогресса). `slugify(en)`: нижний регистр, апострофы удаляются, любая серия символов вне `[a-z0-9]` → `-`, дефисы по краям срезаются. `'Give up'` → `give-up`, `"o'clock"` → `oclock`. `builtinId(entry)` = `entry.id`, если задано, иначе `'b_' + slugify(entry.en)`.
- **Свои слова**: `w_` + base36 (`ids.makeId('w', nowMs, rnd)`), результат `/^[a-z]_[a-z0-9]{6,24}$/` и обязан проходить `CUSTOM_ID_RE`.
- `schema.isCardId(id)` — строка, проходящая `BUILTIN_ID_RE` (с лимитом 50) или `CUSTOM_ID_RE`; отсекает `__proto__`, `constructor`, `prototype`.
- `validate.isValidId(id, prefix)` — проверка id по префиксу (`'b'` / `'w'`).

## Санитизация (`validate.sanitizeState`)

`sanitizeState(raw) → {state, warnings, fatal}`. Корень не объект (в т. ч. `null`, массив) **или** нет ни одного из ключей `schemaVersion`, `meta`, `settings`, `progress`, `words`, `log` **или** из известных ключей есть только `schemaVersion`, а остальные ключи корня чужие (например, состояние другого приложения) → `fatal` (строка), `state = null`. Один `schemaVersion` без чужих ключей — не fatal (пустое состояние). Лишние ключи корня отбрасываются с предупреждением. Идемпотентность: `sanitize(sanitize(x).state)` без warnings и равно.

- **meta** — как в Damu (`createdAt`/`updatedAt` ISO, иначе подставляются; `lastExportAt` ISO или `null`).
- **settings.newPerDay**: не число → 10; округление, зажим в 0..100. **settings.level** не из `LEVELS` → `'A1'` с предупреждением.
- **settings.direction**: нет поля (данные и бэкапы до 1.1.0) → `'en-ru'` **без** предупреждения; есть, но не строка из `DIRECTIONS` (`'RU-EN'`, `'en-ru '`, `42`, `{}`…) → `'en-ru'` с предупреждением. Импорт из-за этого не отклоняется.
- **progress**: ключ проходит `schema.isCardId` (иначе отброс; `__proto__`/`constructor`/`prototype` не переносятся, `Object.prototype` не загрязняется). Значение — объект с целым `box` 1..6 и валидной `due`, иначе запись отбрасывается. `lastReviewed` — валидная дата или `null`; `reps`, `lapses` — целые ≥0, иначе 0. Сверх `maxProgress` — отброс с предупреждением. **С колодой не сверяется** (записи `b_…` и удалённых своих слов остаются).
- **words[]**: id проходит `CUSTOM_ID_RE` (префикс `w`); `en` и `ru` обязательны и непусты после trim (иначе отброс), обрезка по лимитам (60/120); `example` необязателен, обрезка до 200; `level` не из `LEVELS` → `settings.level`; `createdAt` ISO, иначе `meta.createdAt`. Дубли id — остаётся первый. Потолок `maxWords`.
- **log**: ключи — валидные даты; значения `{new, reviews}` — целые ≥0 (иначе 0); дни, где оба 0, не хранятся; сверх `maxLogDays` остаются самые поздние.
- Числа приводятся к диапазону или запись отбрасывается (число отброшенного попадает в warnings и превью импорта).

`validate.normalizeWordInput(form) → {ok, errors:{field:msg}, value:{en, ru, example, level}}`: `en`, `ru` — trim, обязательны, ≤60 / ≤120; `example` — trim, ≤200, необязателен; `level` — из `LEVELS` (иначе ошибка; с 1.2.0 UI сам подставляет `settings.level`, а при правке — прежний `level` слова); сообщения на русском. `validate.canAddWord(words)` — `words.length < LIMITS.maxWords`. Дубль по колоде проверяет UI через `deck.findDuplicate` (подтверждение «Такое слово уже есть»), не `normalizeWordInput`.

`validate.parseWordList(text, {level, maxLines}) → {items, errors, tooMany}` — разбор текста «Вставить списком»; UI передаёт `level = settings.level` (алгоритм — [LOGIC.md §13](LOGIC.md)). Каждая пара проходит `normalizeWordInput`, поэтому лимиты те же, что у формы. Запись — одним `store.update`, `id` — `ids.makeId('w', base + i, …)`, `createdAt` = базовое время + `i` мс (в колоде и очереди порядок списка сохраняется; в «Моих словах» список показан от новых к старым), `example` — `''`, если его нет. Строка длиннее `LIMITS.en + LIMITS.ru + LIMITS.example + 20` — ошибка «Слишком длинная строка».

## Миграции

- `migrations.migrate(raw) → {state, from, to}`; `MIGRATIONS = {2: …}` применяются последовательно. В v1 таблица пуста: `migrate(v1)` → `from == to == 1`.
- `schemaVersion` отсутствует, не целое или `< 1` → throw. `> CURRENT` → throw (store превращает в `too-new`, режим только чтения).
- Перед миграцией store пишет `poliglot.backup.premigration`; после — всегда `sanitizeState`.
- Фикстура `tests/fixtures/backup-v1.json` проходит `migrate` + `sanitize` без потерь; на ней проверяются все будущие миграции.

## Конверт бэкапа

Файл `poliglot-backup-YYYY-MM-DD.json` (`backupFileName(todayKey)`):

```json
{
  "app": "poliglot",
  "kind": "backup",
  "schemaVersion": 1,
  "appVersion": "1.0.0",
  "exportedAt": "2026-12-01T10:15:00.000Z",
  "state": { "...": "полный poliglot.state" }
}
```

`buildBackup(state, {appVersion, nowIso})` → конверт; `serializeBackup(env)` → строка JSON.

`parseBackup(text, {maxBytes = 5e6}?)`:

1. Размер (`utf8Length`) ≤ 5e6; убрать BOM; `JSON.parse`.
2. Проверить конверт: `app === 'poliglot'`, `kind === 'backup'`, целый `schemaVersion`. Бэкап Damu (`app:'damu'`) отклоняется текстом **«Это не резервная копия Poliglot»**.
3. `migrate` → `sanitizeState` по белому списку.
4. Вернуть `{ok:true, state, summary, warnings, fromVersion}` или `{ok:false, error}`. `summary = summarizeState(state) → {progress, words, days, level}` (число записей прогресса, своих слов, дней в `log`, `settings.level`; с 1.2.0 превью импорта уровень не показывает). Бэкапы 1.0/1.1 с прогрессом по `b_…` импортируются с `warnings = []`.
5. UI: превью (сводка и число отброшенного) → подтверждение → снимок `poliglot.backup.preimport` → `store.replaceAll(state, {reason:'import'})`. «Откатить импорт» → `store.restorePreimport()` (30 дней или до отката). Источник текста — файл или «Импорт из текста»; оба идут через `parseBackup`.

Только **замена** всего состояния, без слияния. Напоминания о бэкапе (`isBackupDue`) нет.

## Колода (`deck.buildDeck`)

`deck.buildDeck(data, words)` → `{cards, byId}`. С 1.2.0 приложение передаёт `data = null` — колода состоит только из своих слов (по `createdAt`, затем `id`); `undefined`, `null` и `{}` дают то же самое. Параметр `data` (формат словаря 1.1: `{A1: {level, words}, …}`) оставлен для совместимости и тестов, встроенные карточки из него идут после своих. Не бросает: запись без `en`/`ru` и повторный id пропускаются. `Card = {id, en, ru, example, level, custom, order}`.

Встроенный словарь (`js/data/*.js`), его lock-файл `tests/fixtures/dict-ids.json`, `tools/dict-lock.js` и `tests/dictionary.test.js` удалены в 1.2.0. `deck.builtinId`, `deck.allBuiltinIds`, `deck.slugify` и `schema.BUILTIN_ID_RE` оставлены для совместимости.
