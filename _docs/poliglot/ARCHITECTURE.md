# Poliglot — архитектура (источник правды)

Источник правды для QA и разработчиков. Связанные: [DATA-MODEL.md](DATA-MODEL.md), [LOGIC.md](LOGIC.md), [README.md](README.md). При расхождении с другими документами прав ARCHITECTURE.md. Образец структуры — документация Damu; Poliglot — отдельный проект, код Damu не меняется.

## 1. Решение в одном абзаце

Два слоя плюс слой данных. **Чистая логика** `js/lib/*.js` — UMD-модули: в браузере регистрируют себя в `window.Poliglot.<module>`, в Node — `module.exports` с зависимостями через `require`; без DOM, `localStorage`, `Date.now` (время и хранилище передаются параметрами). **UI** `js/ui/**` — IIFE в `window.Poliglot.ui.*`. **Словарь** `js/data/{a1,a2,b1,b2,c1}.js` — отдельный слой, в состояние не копируется. В `localStorage` лежит разреженная карта прогресса по id карточки, свои слова, настройки и дневной лог. Сессии в памяти нет: экран «Учить» строит очередь чистой функцией от (колода, прогресс, сегодня, уровень, лимит); отвеченная карточка выпадает из очереди сама. В памяти только список retry («показать ещё раз») и флаг переворота карточки. Подключение — только классические `<script defer src>` в строго заданном порядке (§3). Без ES-модулей, сборки и зависимостей.

## 2. UMD-шаблон

Модуль `js/lib/*.js`:

```js
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./dates.js'));
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    if (!P.dates) throw new Error('poliglot: dates.js должен грузиться раньше srs.js');
    P.srs = factory(P.dates);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (dates) {
  'use strict';
  return { /* публичный API */ };
});
```

Правила: `'use strict'`; зависимости только через параметры factory; в браузерной ветке проверка, что зависимость загружена раньше; модуль без зависимостей — `factory()`; `Date.now()`, `new Date()` без аргумента, `localStorage`, `document`, `window` в `js/lib` запрещены; входные данные не мутируются.

Файл словаря `js/data/<уровень>.js` — другой UMD-шаблон (формат — [DATA-MODEL.md §«Формат словаря»](DATA-MODEL.md)): в Node `module.exports = {level, words}`, в браузере `window.Poliglot.data[level]`, где `level` — `'A1'`…`'C1'`.

## 3. Порядок `<script defer>`

```
js/version.js
js/lib/dates.js → format.js → ids.js → route.js → schema.js → validate.js → migrations.js
      → store.js → backup.js → srs.js → deck.js → study.js → speech.js → swupdate.js
js/data/a1.js → a2.js → b1.js → b2.js → c1.js
js/ui/dom.js → components.js → registry.js → router.js → platform.js
js/ui/screens/levels.js → learn.js → words.js → more.js
js/ui/app.js
```

Тест `browser-path` проверяет порядок в `index.html`, паритет `require('js/data/a1.js')` и `Poliglot.data.A1`, и что модули с зависимостями (validate, srs, deck, study, store, backup) грузятся после своих зависимостей. `index.html` не содержит inline-скриптов, `type="module"` и `on*`-атрибутов.

## 4. Файлы проекта

Пометки: **копия** (байт в байт), **namespace** (Damu→Poliglot, `damu:`→`poliglot:`, `damu.`→`poliglot.`), **адаптация**, **новый**.

| Путь | Что | Пометка |
|---|---|---|
| `index.html` | Мета, CSP как в Damu, спрайт SVG-иконок (сюрикен, динамик, огонь, свиток и т. п.), `<script defer>` в порядке §3 | адаптация |
| `manifest.webmanifest` | `name`/`short_name` «Poliglot», `id`/`start_url`/`scope` = `"./"`, `display: standalone`, цвета под палитру | адаптация |
| `sw.js` | Префикс `poliglot-`, свой `ASSETS` (§10) | адаптация |
| `package.json` | Скрипты `test`, `test:tz`, `icons`, `serve`, `dict:lock` | адаптация |
| `.gitignore` | `poliglot-*.json`, `.DS_Store`, `node_modules/` | новый |
| `.nojekyll` | — | копия |
| `README.md` | Описание и установка | новый |
| `css/app.css` | Структурные блоки Damu + новая тема, плитки, карточка-свиток | адаптация |
| `icons/{apple-touch-icon,icon-192,icon-512,icon-maskable-512}.png`, `icons/icon.svg` | Генерируются `tools/make-icons.js` | новый |
| `js/version.js` | `APP_VERSION = '1.1.0'` | namespace |
| `js/lib/dates.js`, `format.js`, `ids.js`, `migrations.js` (пустая таблица v1), `swupdate.js` | — | namespace |
| `js/lib/route.js` | Секции `levels`, `learn`, `words`, `more`; дефолт `learn` | адаптация |
| `js/lib/schema.js` | Константы и пустое состояние | новый (по образцу) |
| `js/lib/validate.js` | `sanitizeState`, `normalizeWordInput`, `parseWordList` (1.1.0), `canAddWord`, `isValidId` | новый (по образцу) |
| `js/lib/store.js` | Без `purge`, `scrubSnapshot`, `wipe`; день ротации автокопии с часом 0 | адаптация |
| `js/lib/backup.js` | Конверт `app:'poliglot'`, сводка, имя файла; без `isBackupDue` | адаптация |
| `js/lib/srs.js` | Ядро Лейтнера; без массового ввода | адаптация |
| `js/lib/deck.js`, `study.js`, `speech.js` | Колода, очередь дня, речь | новый |
| `js/data/{a1,a2,b1,b2,c1}.js` | Словарь по 150–200 слов на уровень | новый |
| `js/ui/dom.js` | Безопасный `h()` | namespace |
| `js/ui/components.js` | Оставлено только реально нужное (убраны check, ring, segmented, dots, chip, toggle, stat и метки Damu) | адаптация |
| `js/ui/registry.js` | `register`, `get`, `tabs`, `isTab`; «Ещё» — обычная вкладка | адаптация |
| `js/ui/router.js` | Дефолт `#/learn` | адаптация |
| `js/ui/platform.js` | Без `forgetOffline`, `removeDamuKeys`; добавлен адаптер речи | адаптация |
| `js/ui/screens/{levels,learn,words,more}.js` | Экраны | новый |
| `js/ui/app.js` | Без today-баннеров, wipe, ics; добавлены `ctx.deck`, речь, редирект первого запуска | адаптация |
| `tools/make-icons.js` | `encodePng` без изменений; новая геометрия и цвета | адаптация |
| `tools/serve.js` | `DAMU_BASE` → `POLIGLOT_BASE` | копия + переименование переменной |
| `tools/dict-lock.js` | Дописывает новые id в lock-файл | новый |
| `tests/helpers/fake-storage.js` | — | копия |
| `tests/helpers/fixtures.js` | `emptyState`, `mkWord`, `mkEntry`, `mkDeck` | адаптация |
| `tests/fixtures/backup-v1.json`, `tests/fixtures/dict-ids.json` | Фикстуры | новый |
| `tests/*.test.js` | См. §15 | — |
| `_docs/poliglot/{README,ARCHITECTURE,DATA-MODEL,LOGIC}.md` | Документация | новый |

Убрано из Damu: pills, workouts, rest, habits, skills, ics, today, массовый ввод, purge, wipe, напоминание о бэкапе. Оставлено: откат импорта и скачивание повреждённых данных.

## 5. Роутинг (hash)

```
#/levels
#/learn
#/more
#/words  #/words/new  #/words/edit/:id  #/words/bulk
```

- `route.SECTIONS = ['levels','learn','words','more']`. Пустой, неизвестный или мусорный хеш → `{section:'learn', parts:[], query:{}}`, адрес переписывается на `#/learn` через `history.replaceState` (без новой записи истории).
- `parseHash(hash) → {section, parts, query}`; `buildHash(section, ...parts)` → `'#/section/part1/part2'`, части кодируются `encodeURIComponent`.
- `parentRoute`: `#/levels`, `#/learn`, `#/more` → `null` (корни); `#/words` → `#/more`; `#/words/…` (new, edit/:id, bulk) → `#/words`.
- Вкладки таб-бара: **Уровни, Учить, Ещё**. Для маршрутов `words` подсвечивается «Ещё».
- Стартовый маршрут — `#/learn`; если `store.load().status === 'empty'` (первый запуск) — редирект на `#/levels`.

## 6. Реестр экранов (`js/ui/registry.js`)

`register(def)`, `get(section)`, `tabs()`, `isTab(section)`. Экран — `render(ctx) → Node`. «Ещё» — обычная вкладка. Экраны не знают друг о друге, только через `ctx.nav`.

`ctx = {state, deck, today, route, store, nav, ui}`. `ctx.deck = deck.buildDeck(Poliglot.data, state.words)` строится **на каждый рендер**.

## 7. Поток данных

```
тап (data-action) → обработчик → store.update(draft => ...)
  → клон состояния, мутация, meta.updatedAt, JSON → localStorage 'poliglot.state'
    (первая запись нового дня сначала ротирует 'poliglot.backup.daily')
  → emit('change') → полная перерисовка экрана с восстановлением scroll
```

- Исключение — **переворот карточки**: локальный CSS-класс, без `ctx.refresh()`. Id перевёрнутой карточки хранится в переменной модуля `learn.js`, поэтому перерисовка по другим причинам не сбрасывает лицо/оборот неверно.
- Store получает `{getItem, setItem, removeItem}` и `now()` параметрами. Адаптер `localStorage` — в `platform.js`: проверка через `poliglot.probe`; при отказе — откат на память и красный баннер.
- Событие `storage` (другая вкладка) → `store.load()` → перерисовка.

### Полночь и смена дня

`platform.watchDayChange()` (как в Damu): `visibilitychange` / `focus` / `pageshow` + `setTimeout(msUntilNextDay() + 500)`. `dayStartHour` не хранится, это константа 0 (локальная полночь). При смене дня список retry очищается, экран перерисовывается; ответ, нажатый на устаревшем экране (`isCurrentDay` ложно), не пишется — тост и перерисовка. Подробности — [LOGIC.md §10](LOGIC.md).

## 8. Store и алгоритм load

`createStore({storage, now}) → {load(), get(), update(mutator), replaceAll(state, {reason}), restorePreimport(), hasPreimport(), readCorrupt(), discardCorrupt(), isReadOnly(), isUnavailable(), subscribe(fn) → unsubscribe}`. Методов `purge` и `wipe` нет.

`load() → {status, readOnly, warnings}`, `status ∈ 'ok' | 'empty' | 'migrated' | 'recovered' | 'corrupt' | 'too-new' | 'unavailable'`. Семантика служебных ключей и алгоритм — как в Damu (с префиксом `poliglot.`):

0. Снимки `poliglot.backup.preimport` и `poliglot.backup.premigration` старше `PREIMPORT_TTL_DAYS` (30 дней) или без `savedAt` удаляются.
0a. `getItem('poliglot.state')` бросил исключение → `'unavailable'`, `readOnly: true` (в памяти пустое состояние, запись запрещена).
1. Нет ключа → `'empty'` (создаётся пустое состояние).
2. parse/fatal-ошибка → сырой текст в `poliglot.corrupt`; попытка восстановить из `poliglot.backup.daily` → `'recovered'`; иначе пустое состояние → `'corrupt'`.
3. `schemaVersion > CURRENT` → `'too-new'`, `readOnly: true`.
4. `schemaVersion < CURRENT` → `poliglot.backup.premigration` → `migrate` → `sanitizeState` → save → `'migrated'`.
5. Если `sanitizeState` дал `warnings` → исходный текст в `poliglot.corrupt`, очищенное сохраняется.
6. Иначе `'ok'`.

Запись: `try/catch` на `QuotaExceededError` → тост, изменения `update` остаются в памяти, `update` возвращает `{ok:false, error}`; `replaceAll` и `restorePreimport` атомарны — при ошибке записи состояние в памяти прежнее, подписчики не уведомляются, снимок до импорта, созданный этой операцией, удаляется (прежний возвращается); `readOnly` блокирует любую запись. Откат: `restorePreimport()` после успешной записи удаляет `poliglot.backup.preimport`; `replaceAll(state, {reason:'import'})` пишет снимок и в «пустом» приложении. `discardCorrupt()` — после успешной передачи файла. Ротация автокопии: день считается с часом 0.

## 9. Данные и словарь

Подробности — [DATA-MODEL.md](DATA-MODEL.md). Здесь важное для архитектуры:

- Словарь **не копируется** в состояние и не входит в бэкап; прогресс связан со словарём только по id карточки.
- Слово удалено из словаря → прогресс остаётся, но игнорируется (колода его не содержит); ничего не чистится.
- id встроенного слова — `b_<slug(en)>`; при правке написания `en` старый id закрепляется полем `id` в записи словаря. Lock-файл `tests/fixtures/dict-ids.json` не даёт «потерять» выпущенный id.

## 10. Service worker (`sw.js`)

Копия `damu/sw.js` с правками:

```js
var CACHE_VERSION = 'poliglot-1.1.0';   // тест сверяет с APP_VERSION
var ASSETS = [ /* 38 путей без './' */ ];
```

- **install**: `cache.addAll` запросами `{cache:'reload'}`; **без** автоматического `skipWaiting`.
- **activate**: удаляются **только** кэши с префиксом `poliglot-`, кроме текущего; `clients.claim()`. Чужие (`damu-1.0.0` и др.) не трогаются — тест активации включает `damu-1.0.0` и проверяет, что он остался.
- **fetch**: только `GET` same-origin; навигация → кэшированный `index.html`; остальное — из `caches.open(CACHE_VERSION)` с `ignoreSearch:true` → сеть. Глобальный `caches.match` не используется (на общем origin отдал бы ответ из кэша другого проекта).
- Регистрация: только при `isSecureContext` и протоколе `http(s)`.
- `'./'` в `ASSETS` **намеренно нет**: навигация на `./` и так отдаётся из кэша как `index.html`.

`ASSETS` (38): `index.html`, `manifest.webmanifest`, `css/app.css`; 5 файлов иконок (4 PNG + `icons/icon.svg`); `js/version.js`; 14 файлов `js/lib`; 5 файлов `js/data`; 6 файлов `js/ui`; 4 файла `js/ui/screens`. Не кэшируются `tests/`, `tools/`, `package.json`, `README.md`, `_docs/`. Тест сверяет `ASSETS` с диском и `<script>`.

### Обновление

Новый SW ждёт (waiting) → баннер «Доступна новая версия» на «Уровнях» (и точка на вкладке «Ещё») → по нажатию `postMessage('SKIP_WAITING')` → `controllerchange` → **один** `reload`. Решение о перезагрузке — чистая функция `Poliglot.swupdate.shouldReloadOnControllerChange({hadController, updateRequested, reloading})` (как в Damu): первая установка SW перезагрузку не вызывает. Проверка обновления — при `visibilitychange` (не чаще раза в час) и кнопкой «Ещё» → «Проверить обновление».

### Процедура релиза

Публикация: GitHub Pages под аккаунтом `daukalipa`, пути в manifest/SW относительные — приложение работает в подкаталоге Pages.

1. Внести правки.
2. **Обязательно** поднять версию: `APP_VERSION` в `js/version.js` и `CACHE_VERSION = 'poliglot-<ver>'` в `sw.js` (тест проверяет равенство). Без этого cache-first SW продолжит отдавать старые файлы — обновление до установленного приложения **не дойдёт**.
3. Новые файлы приложения добавить в `ASSETS` (`sw.js`), новые скрипты — ещё и в `index.html` в порядке §3; тест сверяет `ASSETS` с диском и `<script>`. `'./'` в `ASSETS` не добавлять.
4. **Если менялся словарь** (`js/data/*.js`) — `npm run dict:lock` (дописывает новые id в `tests/fixtures/dict-ids.json`, ничего не удаляет). Намеренно убранное слово — вручную в `retired`.
5. `npm test && npm run test:tz` — 0 fail. По желанию локально в подкаталоге: `POLIGLOT_BASE=/poliglot/ node tools/serve.js` → `http://localhost:8080/poliglot/`.
6. `git commit` + `git push`.
7. Через 1–2 минуты открыть приложение на iPhone → баннер «Доступна новая версия» → «Обновить». Нет баннера — свернуть и снова открыть либо «Ещё → Проверить обновление».

### Manifest

`name`, `short_name: "Poliglot"`, `id`/`start_url`/`scope`: `"./"`, `display: standalone`, `orientation: portrait`, `background_color`/`theme_color` под палитру, иконки 192, 512 и maskable-512. Все пути относительные. Язык и `lang` — как в Damu (`ru`).

### tools/serve.js

Копия серверa Damu: статический сервер на `node:http` для проверки SW на `localhost`; `POLIGLOT_BASE=/poliglot/` — отдача из подкаталога (вне префикса 404, `/poliglot` → 301 на `/poliglot/`); по умолчанию `/`. Слушает только `127.0.0.1`, проверяет `Host`, защита от симлинков наружу корня — как в Damu.

## 11. Общий origin с другими Pages-сайтами

`daukalipa.github.io` общий с Damu и другими проектами аккаунта. Следствия (риск принят):

- Все ключи `localStorage` — с префиксом `poliglot.` (`poliglot.state`, `poliglot.backup.*`, `poliglot.corrupt`, `poliglot.probe`, `poliglot.ui.hideInstallHint`); кэши SW — `poliglot-<версия>`; удаляются только они.
- `localStorage` во вкладке Safari общий с другими проектами, квота ~5 МБ на origin, Safari чистит данные сайта через 7 дней. Установленное приложение — отдельное хранилище → баннер «Установи на экран Домой» на «Уровнях».
- Cache Storage общий на origin → префикс `poliglot-` обязателен; регистрация SW и scope — только `./`.

## 12. Речь (произношение)

- Чистая логика — `js/lib/speech.js`: `LANG = 'en-US'`, `isEnglish(lang)`, `support(hasApi, voices)` (см. [LOGIC.md §11](LOGIC.md)).
- Адаптер — в `js/ui/platform.js`: `speech.init(onChange)`, `speech.available()`, `speech.speak(text)`, `speech.stop()`.
  - `speak` вызывается **синхронно в обработчике тапа** (иначе iOS не воспроизведёт); `utterance.lang = 'en-US'`, `voice` **не выставляется**;
  - `speechSynthesis.cancel()` — только если `speaking || pending`;
  - ссылка на текущий `SpeechSynthesisUtterance` хранится в переменной модуля (иначе его соберёт GC);
  - при уходе приложения в фон — `stop()`;
  - голоса перепроверяются по событию `voiceschanged`, таймерам 250 мс / 1 с / 3 с и при рендере «Учить».
- Кнопка 🔊 в UI — SVG-иконка из спрайта, не эмодзи; видимость — `speech.isUsable(status)` (`'ready'` или `'loading'`).
- Кнопка динамика — не внутри карточки (`div role="button"`), а соседний элемент в `.scene` (`position: absolute` поверх лица), скрыта при `.is-flipped`; тап по ней не переворачивает карточку (`stopPropagation` оставлен как защита). Видна при статусе `'ready'` или `'loading'`.
- Автопроизношения при показе карточки нет.

## 13. Безопасность

- `Poliglot.ui.dom.h(tag, props, ...children)`: строки — text node; атрибуты по белому списку; `on*`-атрибуты запрещены; события через `props.on`; пользовательские данные в `href` никогда.
- Запрещены (проверяет тест по исходникам `js/**`): `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`.
- Стили — только классы/CSSOM; без inline `style=""` в разметке.
- CSP (`<meta>` в `index.html`, как в Damu):

```
default-src 'self' file:; script-src 'self' file:; style-src 'self' file:;
img-src 'self' file: data: blob:; connect-src 'none'; object-src 'none';
base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'self';
manifest-src 'self' file:
```

- Импорт — санитизация по белому списку (защита от `__proto__`), лимит 5 МБ, потолки `maxWords`, `maxProgress`, `maxLogDays`.
- Только системные шрифты (офлайн + CSP).
- Защита от встраивания во фрейм (`window.top !== window.self`) — как в Damu (`boot()` первым делом).

## 14. iOS-вёрстка и стиль

- `<meta viewport … viewport-fit=cover>`; `color-scheme: light dark`; `apple-mobile-web-app-capable`; `apple-mobile-web-app-title="Poliglot"`; `apple-mobile-web-app-status-bar-style=default` (проверить в тёмной теме на устройстве).
- Sticky-шапка с `env(safe-area-inset-top)`; fixed таб-бар с `env(safe-area-inset-bottom)`; высота `100dvh`; шрифт инпутов ≥16px; `touch-action: manipulation`; тач-зоны ≥44px.
- **Карточка-свиток**: `div role="button"`; 3D-переворот: `-webkit-backface-visibility` на гранях; у предков 3D-сцены нет `overflow:hidden`, `filter`, `opacity<1`; `prefers-reduced-motion` — без поворота. Размер шрифта слова — класс по длине.
- **Свайпы (1.1.0)**: структура `.card-enter > .swipe > .scene > (.scroll-card, .speak-btn)` + штампы в `.swipe`. Pointer Events (`pointerdown/move/up/cancel`, без touch*/mouse*) и сдвиг/наклон — на обёртке `.swipe`, снаружи 3D-элемента; `touch-action: pan-y` (не `none`) — вертикальная прокрутка не блокируется. `opacity` меняется только у штампов. Алгоритм — [LOGIC.md §9](LOGIC.md).
- Текст на оранжевой кнопке — чёрный (контраст). Иконки динамика и огня — SVG из спрайта.
- Стиль — **оригинальный** аниме-ниндзя. Можно: сюрикен, свиток, тушь, печать (ханко). **Нельзя**: персонажи, повязки с пластиной, спираль и лист, красные облака на чёрном, глаза с узором, «忍» на пластине, термины франшизы Naruto.

## 15. Иконки

`tools/make-icons.js` на `node:zlib` (PNG: сигнатура + IHDR + IDAT + IEND, CRC через `zlib.crc32`; `encodePng` без изменений относительно Damu). Рисунок: чёрный четырёхконечный сюрикен (8 вершин, повёрнут ~20°, круглое отверстие) на диагональном градиенте `#F97316 → #EA580C`. Размеры как в Damu: `apple-touch-icon.png` 180×180 непрозрачная без скруглений, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (масштаб рисунка 0.8), исходник `icons/icon.svg`.

## 16. Тестирование

`node:test`, без зависимостей. Скрипты: `"test": "node --test \"tests/*.test.js\""`, `"test:tz": "TZ=Europe/Berlin node --test \"tests/*.test.js\""` (glob, т. к. Node 24 не принимает директорию).

- Перенос как есть (только имена): `dates`, `format`, `ids`, `migrations` (новая фикстура), `swupdate`, `serve`.
- `icons.test.js` — как есть; последний тест — оранжевый градиент и доля чёрных пикселей.
- `architecture.test.js` — адаптация: список модулей, `.Poliglot`, префикс `poliglot-`, мета, манифест, UMD-проверка `js/data`, `damu-1.0.0` в тесте activate.
- `browser-path.test.js` — адаптация: порядок скриптов с `js/data`; паритет `require` и `Poliglot.data.A1`; модули с зависимостями.
- `route`, `schema`, `backup` — адаптация. `store.test.js` — без purge/wipe. `validate.test.js` — под [DATA-MODEL.md](DATA-MODEL.md), prototype pollution сохранить. `srs.test.js` — интервалы, `answer`, `isDue`.
- Новые: `deck.test.js`, `study.test.js`, `speech.test.js`, `dictionary.test.js` (8 проверок словаря — [DATA-MODEL.md](DATA-MODEL.md)).
- Не переносятся: pills, workouts, rest, habits, skills, ics, today.

## 17. Известные риски

- Речь на iOS: голоса асинхронны; часть голосов молчит при явном выборе; первый `speak` — только из жеста; беззвучный режим глушит звук. **Не проверено на устройстве.**
- Общий origin: `localStorage` вкладки общий с Damu, квота ~5 МБ, 7-дневная очистка Safari; установленное приложение — отдельное хранилище.
- Cache Storage общий на origin — префикс `poliglot-`, тест activate с `damu-1.0.0`.
- Словарь ~900 слов: качество перевода и соответствие CEFR тестами не проверяются.
- `status-bar-style default` — проверить на устройстве в тёмной теме.
- Ожидающий SW на iOS может «зависнуть» — баннер + `update()`.
- Смена часового пояса в поездке может сдвинуть день.
