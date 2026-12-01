# Poliglot — чистая логика: функции, алгоритмы, граничные случаи

База для тестов (TDD). Все функции — в `js/lib/*.js` (UMD, без DOM/`localStorage`/`Date.now`). См. также [ARCHITECTURE.md](ARCHITECTURE.md), [DATA-MODEL.md](DATA-MODEL.md).

Обозначения: `today`/`key` — `YYYY-MM-DD`; `entry` — запись прогресса `{box, due, lastReviewed, reps, lapses}`; `deck` — результат `buildDeck`; `Card = {id, en, ru, example, level, custom, order}`. **Все функции `srs` и `study` не мутируют вход; записи прогресса, чьих id нет в колоде, игнорируются.**

## 0. Решения

1. Свои слова подаются как новые сразу, независимо от текущего уровня.
2. «Выучено» = `box >= 4` (`srs.LEARNED_BOX`).
3. Словарь составляется по уровням, формат — [DATA-MODEL.md](DATA-MODEL.md).
4. Список «показать ещё раз» (retry) — только в памяти, теряется при перезапуске.
5. Все уровни открыты сразу.
6. Кнопки «уже знаю» нет (MVP).
7. Нет «стереть всё» и напоминания о бэкапе; откат импорта оставлен.
8. Автопроизношения и британского варианта нет.
9. `dayStartHour` не хранится, константа 0 (локальная полночь).

## 1. Лейтнер (`srs`)

Константы: `INTERVALS = [1, 3, 7, 14, 30, 60]` (дни), `MAX_BOX = 6`, `LEARNED_BOX = 4`.

- `isDue(entry, today) → bool`: `entry` существует, `box >= 1` и `entry.due <= today` (сравнение строк дат). `null`/`undefined` → `false`.
- `isLearned(entry) → bool`: `entry` существует и `entry.box >= LEARNED_BOX`. `null` → `false`.
- `answer(entry|null, known, today) → entry` (новый объект):
  - **Знаю** (`known === true`): `box = min(box + 1, 6)`, для новой (`null`) 0→1; `due = addDays(today, INTERVALS[box - 1])`.
  - **Не знаю**: `box = 1`; `due = addDays(today, 1)`; `lapses + 1` **только если запись уже была** (для `null` `lapses = 0`).
  - Всегда: `reps + 1` (для `null` → 1), `lastReviewed = today`. Интервал считается **от сегодня**, а не от старого `due`. Вход не мутируется.

Таблица (знаю, от сегодня `2026-12-01`):

| Было | Стало box | due |
|---|---|---|
| `null` | 1 | 2026-12-02 |
| 1 | 2 | 2026-12-04 |
| 2 | 3 | 2026-12-08 |
| 3 | 4 | 2026-12-15 |
| 4 | 5 | 2026-12-31 |
| 5 | 6 | 2027-01-30 |
| 6 | 6 | 2027-01-30 |

«Не знаю» для любой коробки → `box 1`, `due 2026-12-02`. Для `box 6`, «не знаю»: `lapses + 1`.

## 2. Идентификаторы и колода (`deck`)

- `normalizeWord(s) → string`: trim, нижний регистр, схлопывание внутренних пробелов (ключ для поиска дублей; используется и в тесте словаря).
- `slugify(en) → string`, `builtinId(entry) → string` — правила в [DATA-MODEL.md §«Правила id»](DATA-MODEL.md). Примеры: `slugify('Give up')` = `give-up`; `slugify("o'clock")` = `oclock`; `builtinId({en:'receive', id:'b_recieve'})` = `b_recieve`; `builtinId({en:'apple'})` = `b_apple`.
- `buildDeck(data, words) → {cards, byId}`: порядок `cards` — свои слова (по `createdAt`, затем `id`), затем встроенные по `LEVELS` (A1…C1) и порядку в файле. `card.order` — индекс в `cards`. `custom: true` у своих. `byId` — `Map` id → Card. Не бросает: отсутствующий в `data` уровень, запись без `en`/`ru`, повторный id **пропускаются** (первый выигрывает). Строится на каждый рендер.
- `findDuplicate(deck, en, exceptId?) → Card|null`: карточка с таким же `normalizeWord(en)`; `exceptId` исключает редактируемое слово.
- `allBuiltinIds(data) → string[]`: все `builtinId` словаря в порядке `LEVELS`/файла (для `dict:lock`).

## 3. Ответ на карточку (`study.answer`)

`study.answer(progress, log, cardId, known, today) → {progress, log, wasNew, ignored}`.

1. Если `progress[cardId]` существует и `progress[cardId].lastReviewed === today` → **ничего не меняется**: возвращаются прежние `progress` и `log`, `ignored: true`, `wasNew: false`.
2. Иначе `progress[cardId] = srs.answer(progress[cardId] ?? null, known, today)`.
3. `wasNew = (записи не было)`. `log[today].new + 1`, если `wasNew`, иначе `log[today].reviews + 1`. Если `log[today]` нет — создаётся `{new:0, reviews:0}` и затем увеличивается.
4. Вход не мутируется (возвращаются новые объекты).

`study.newDoneToday(log, today) → number`: `log[today].new`, иначе 0.

Повторные показы (retry) в `study.answer` **не вызываются** — см. §7.

## 4. Очередь дня (`study.buildQueue`)

`buildQueue(deck, progress, today, {level, newPerDay, newDoneToday}) → {due, fresh}`.

1. **due** — карточки колоды, у которых есть запись с `box >= 1` и `due <= today`, **все уровни**. Сортировка: по `due` (возр.), затем по `box` (возр.), затем по `id` (строковое сравнение).
2. **fresh** — карточки колоды без записи в `progress`, которые **свои** (`custom`, любого уровня) **или** `card.level === level`, в порядке колоды (сначала свои, затем по порядку словаря); берутся первые `max(0, newPerDay − newDoneToday)`.
3. Возвращается `{due, fresh}` (массивы `Card`).

Следствия: общий лимит новых на день; отвеченная карточка выпадает из очереди сама (у неё `due > today` либо появилась запись). Смена уровня посреди дня очередь меняет только по `fresh`.

`study.pickCurrent(queue, retryIds, deck) → {card, kind}|null`:
1. первая из `queue.due` → `kind:'due'`;
2. иначе первая из `queue.fresh` → `kind:'new'`;
3. иначе первый id из `retryIds`, который есть в `deck.byId` → `kind:'retry'`;
4. иначе `null`.

Порядок «сначала повторы, затем новые» фиксирован.

## 5. Счётчики дня (`study.dayCounts`)

`dayCounts(queue, log, today) → {newDone, newLeft, reviewsDone, reviewsLeft}`.

- `newDone = log[today].new` (0, если нет); `reviewsDone = log[today].reviews`.
- `newLeft = queue.fresh.length`; `reviewsLeft = queue.due.length`.
- Заголовок «Сегодня: N новых + M повторов»: `N = newDone + newLeft`, `M = reviewsDone + reviewsLeft` (сделано + осталось). Полоса прогресса: `(newDone + reviewsDone) / (N + M)`; при `N + M = 0` — полная/скрытая (решение реализации, зафиксировать в тесте).

## 6. «Выучено» и статистика уровней (`study.levelStats`)

`levelStats(deck, progress, today) → {A1: {...}, A2: {...}, B1, B2, C1}`, для каждого уровня:

| Поле | Значение |
|---|---|
| `total` | встроенные слова уровня + свои слова с этой меткой `level` |
| `started` | карточки уровня с записью в `progress` |
| `learned` | карточки уровня с `box >= 4` |
| `due` | карточки уровня с `isDue(entry, today)` |
| `fresh` | карточки уровня без записи |
| `exhausted` | `fresh === 0` (новых нет) |
| `mastered` | все карточки уровня выучены (`learned === total`, при `total > 0`) |

Плитка «Уровни»: «выучено `learned` из `total`», двухсегментная полоса (выучено + «в изучении» = `started − learned`), 1–5 сюрикенов (по номеру уровня), метка текущего уровня, печать «освоен» при `mastered`. Ранги: A1 «Ученик», A2 «Ниндзя», B1 «Воин тени», B2 «Мастер клинка», C1 «Сэнсэй» (`schema.RANKS`).

## 7. Retry («показать ещё раз»)

Список — только в памяти модуля `learn.js`, массив id.

`study.updateRetry(retryIds, cardId, known) → string[]` (новый массив): «Знаю» убирает `cardId`; «Не знаю» переносит `cardId` **в конец** (удаляет прежнее вхождение и добавляет в конец, без дублей).

Обработчик ответа в `learn.js`:

1. Если день сменился с момента рендера (`isCurrentDay` ложно) — тост, перерисовка, **без записи**.
2. **Повторный показ** (`kind === 'retry'`): `study.updateRetry`; в `store` ничего не пишется (прогресс и `log` не меняются).
3. Иначе: при «Не знаю» `cardId` добавляется в retry (`updateRetry`), затем **одна** запись в `store` через `study.answer` (в одном `store.update`). Если запись не прошла (`{ok:false}`) — добавление в retry откатывается.

Карточка из retry показывается, пока не получит «Знаю»; «Не знаю» отправляет её в конец. Повторные показы метятся «ещё раз». При смене дня и перезапуске retry очищается.

## 8. Серия (`study.streak`)

`streak(log, today) → {count, doneToday}`.

- День **засчитан**, если `log[day].new + log[day].reviews >= 1`.
- `doneToday` = засчитан ли `today`.
- Отсчёт: старт с `today`, если засчитан, иначе со вчера (`addDays(today, −1)`); шаг назад по одному дню, пока дни засчитаны; `count` — длина цепочки. Невыполненный сегодняшний день серию **не рвёт** до полуночи.
- Примеры: засчитаны вчера и позавчера, сегодня нет → `{count: 2, doneToday: false}`; засчитаны сегодня и вчера → `{2, true}`; не засчитан вчера и сегодня → `{0, false}`; пустой `log` → `{0, false}`.
- Огонь в шапке «Учить» горит при `doneToday`; тусклый, если серия жива (`count > 0`), а сегодня ответов нет.

`study.nextDue(deck, progress, today) → {date, count}|null`: среди карточек колоды с записью и `due > today` — ближайшая `due` и число карточек на эту дату; `null`, если таковых нет. Используется в состоянии «На сегодня всё».

## 9. Состояния экрана «Учить»

Предусловие: в колоде нет встроенных слов → ошибка «Словарь не загружен».

Приоритет:
1. **Есть текущая карточка** (`pickCurrent !== null`) → показывается карточка.
2. **У текущего уровня не осталось новых** (`levelStats[level].exhausted`) → «Уровень пройден» + кнопка на следующий уровень (у C1 вместо неё — добавить свои слова).
3. Иначе → «На сегодня всё»: счётчик, серия, дата ближайшего повтора (`nextDue`).

Карточка-свиток:
- Лицо: слово (размер шрифта — класс по длине), метка «новое / повтор / ещё раз» (`new` / `due` / `retry`), кнопка произношения (если речь доступна).
- До переворота одна кнопка «Показать перевод»; после — «Не знаю» и «Знаю». Оборот: перевод и пример.
- Переворот — локальный класс, без `ctx.refresh()`; id перевёрнутой карточки — в переменной модуля. Новая текущая карточка показывается лицом.
- Карточка — `div role="button"`; кнопка произношения внутри со `stopPropagation`.

## 10. Лимит, смена дня и уровня, сброс

- **Лимит новых**: общий на день, `fresh` ограничен `newPerDay − log[today].new` (минимум 0). `newPerDay = 0` → новые не подаются, остаются повторы.
- **Смена дня** — локальная полночь, `platform.watchDayChange()`. Ответ на устаревшем экране не пишется; retry очищается; очередь пересобирается с новым `today`.
- **Смена уровня посреди дня**: одна запись `settings.level`; повторы и остаток лимита не меняются (лимит общий).
- **Сброс прогресса уровня**: `study.resetLevel(progress, deck, level) → progress` удаляет записи карточек уровня (встроенных и своих слов с этой меткой `level`), записи других уровней и записи вне колоды остаются; `log` и серия **не трогаются**. В UI — с подтверждением.
- **Удаление своего слова**: `study.removeCard(progress, cardId) → progress` (без записи этого id); в одном мутаторе `store.update` из `words` убирается слово и из `progress` — его запись. Лог не меняется.
- **Свои слова**: добавление — `validate.normalizeWordInput` + `canAddWord`; дубль (`deck.findDuplicate`) — подтверждение «Такое слово уже есть»; `level` по умолчанию текущий; новое слово сразу попадает в `fresh` (свои — первыми).
- **Слово удалено из словаря**: прогресс остаётся в `progress`, но игнорируется (нет в колоде); `sanitizeState` его не отбрасывает.

## 11. Речь (`speech`)

- `LANG = 'en-US'`; `utterance.lang = LANG`, `voice` не выставляется.
- `isEnglish(lang) → bool`: `/^en([-_]|$)/i.test(lang)`; не строка → `false`. `'en-US'`, `'en_GB'`, `'en'` → true; `'ru-RU'`, `'enx'`, `''` → false.
- `support(hasApi, voices) → 'none'|'loading'|'ready'`:
  - `hasApi` ложно → `'none'`;
  - `voices` пуст (или не массив) → `'loading'`;
  - есть голос с `isEnglish(voice.lang)` → `'ready'`;
  - иначе (голоса есть, английских нет) → `'none'`.
- `isUsable(status) → bool`: `'ready'` или `'loading'` → true; `'none'` и прочее → false. Кнопка 🔊 видна при `'ready'` **и** `'loading'` (на части устройств голоса так и не приходят, а `speak` с `lang = 'en-US'` всё равно звучит), скрыта только при `'none'`. Кнопка лежит в `.scene` поверх лица карточки (не внутри `div role="button"`), при перевороте скрыта.
- Адаптер (platform.js) — правила в [ARCHITECTURE.md §12](ARCHITECTURE.md): синхронный `speak` из обработчика тапа, `cancel()` только при `speaking || pending`, ссылка на utterance в переменной модуля, `stop()` при уходе в фон, перепроверка голосов по `voiceschanged` / 250 мс / 1 с / 3 с / при рендере «Учить».

## 12. Остальные модули (кратко)

- `dates`, `format`, `ids`, `swupdate` — как в Damu, только имена: `todayKey(now, 0)`, `isValidDateKey`, `addDays`, `diffDays`, `msUntilNextDay` (в DST-день `TZ=Europe/Berlin` 2026-03-29 — 23 ч, 2026-10-25 — 25 ч; тесты гонять и с `test:tz`), `pluralRu`, `formatDateRu`, `makeId`, `shouldReloadOnControllerChange`.
- `route`: `parseHash`, `buildHash`, `parentRoute`, `SECTIONS` — [ARCHITECTURE.md §5](ARCHITECTURE.md). Мусорный/пустой хеш → `learn`.
- `validate`, `backup`, `store`, `migrations` — [DATA-MODEL.md](DATA-MODEL.md), [ARCHITECTURE.md §8](ARCHITECTURE.md).
