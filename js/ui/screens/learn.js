// «Учить»: шапка (уровень и ранг, огонь серии, счётчик дня с полосой), карточка-свиток с 3D-переворотом,
// «Показать перевод» → «Не знаю» / «Знаю», произношение; пустые состояния. Очередь строится чистой функцией
// study.buildQueue на каждый рендер; в памяти только retry («ещё раз») и id перевёрнутой карточки.
(function (root) {
  'use strict';
  var D = root.Poliglot = root.Poliglot || {};
  var ui = D.ui = D.ui || {};
  if (!ui.registry) throw new Error('poliglot: ui/registry.js должен грузиться раньше screens/learn.js');
  var h = ui.dom.h, icon = ui.dom.icon;
  var C = ui.components;
  var P = ui.platform;

  var KIND_LABEL = { 'new': 'новое', due: 'повтор', retry: 'ещё раз' };

  var retryIds = [];     // «показать ещё раз» — только в памяти, очищается при смене дня
  var retryDay = null;
  var flippedId = null;  // id перевёрнутой карточки (переворот — локальный класс, без ctx.refresh())
  var live = null;       // текущая карточка на экране: {el, flip()}
  var lastShownId = null; // для анимации появления следующей карточки
  var keysBound = false;
  var storeBound = false;
  var refreshFn = null;
  // Защита от двойного тапа: после ответа (и переворота) кнопки на том же месте сменились —
  // второй тап в течение LOCK_MS не должен раскрыть/ответить следующую карточку
  var LOCK_MS = 400;
  var lockUntil = 0;
  function locked() { return Date.now() < lockUntil; }
  function lock() { lockUntil = Date.now() + LOCK_MS; }

  function focusQuiet(el) {
    if (!el || !el.isConnected) return;
    try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  // Импорт / откат импорта заменяют состояние целиком: retry и переворот относятся к старым данным
  function bindStore(store) {
    if (storeBound || !store || typeof store.subscribe !== 'function') return;
    storeBound = true;
    store.subscribe(function (state, info) {
      if (!info || info.type !== 'replace') return;
      var stale = retryIds.length > 0 || flippedId !== null;
      retryIds = [];
      flippedId = null;
      lastShownId = null;
      // Подписчик app уже перерисовал экран со старым retry — если «Учить» на экране, ещё раз
      if (stale && live && live.el && live.el.isConnected && refreshFn) refreshFn();
    });
  }

  // Размер шрифта слова — класс по длине
  function lenClass(text, base) {
    var n = String(text || '').length;
    return base + (n <= 8 ? '-s' : n <= 14 ? '-m' : n <= 22 ? '-l' : '-xl');
  }

  function nextLevel(level) {
    var L = D.schema.LEVELS;
    var i = L.indexOf(level);
    return i >= 0 && i < L.length - 1 ? L[i + 1] : null;
  }

  // Пробел / Enter переворачивают карточку (если фокус не на кнопке или поле)
  function bindKeys() {
    if (keysBound) return;
    keysBound = true;
    document.addEventListener('keydown', function (e) {
      if (!live || !live.flip || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'Spacebar') return;
      if (document.documentElement.classList.contains('sheet-open')) return;
      var t = e.target;
      if (t && /^(BUTTON|A|INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (!document.body.contains(live.el)) { live = null; return; }
      e.preventDefault();
      live.flip();
    });
  }

  // ---------- шапка ----------
  function levelChip(ctx) {
    var lv = ctx.state.settings.level;
    return h('a', { 'class': 'level-chip', href: '#/levels', 'aria-label': 'Уровень ' + lv + ', ' + D.schema.RANKS[lv] + '. Сменить уровень' },
      h('b', null, lv), h('span', null, D.schema.RANKS[lv]));
  }

  function streakBadge(st) {
    var cls = st.doneToday ? 'is-lit' : (st.count > 0 ? 'is-dim' : 'is-off');
    var label = st.count
      ? 'Серия: ' + C.plural(st.count, ['день', 'дня', 'дней']) + (st.doneToday ? ', сегодня засчитан' : ', позанимайся сегодня, чтобы не прервать')
      : 'Серии пока нет';
    return h('span', { 'class': ['streak', cls], role: 'img', 'aria-label': label }, icon('flame', 'icon-flame'), h('b', null, String(st.count)));
  }

  function dayHeader(counts) {
    var N = counts.newDone + counts.newLeft;
    var M = counts.reviewsDone + counts.reviewsLeft;
    var total = N + M;
    var done = counts.newDone + counts.reviewsDone;
    return h('div', { 'class': 'day-head' },
      h('div', { 'class': 'day-line' },
        h('span', { 'class': 'day-title' }, 'Сегодня: ',
          h('b', null, C.plural(N, ['новое', 'новых', 'новых'])), ' + ',
          h('b', null, C.plural(M, ['повтор', 'повтора', 'повторов']))),
        total ? h('span', { 'class': 'day-count' }, done + '/' + total) : null),
      // При N + M = 0 полоса скрыта (решение реализации)
      total ? C.bar(done / total, { cls: 'day-bar' }) : null);
  }

  // ---------- карточка ----------
  function speakButton(card) {
    if (!P.speech.available()) return null;
    return h('button', {
      type: 'button', 'class': 'speak-btn', 'aria-label': 'Произнести: ' + card.en, title: 'Произношение',
      on: {
        click: function (e) {
          e.stopPropagation(); // кнопка вне карточки; защита, чтобы тап по динамику никогда не переворачивал её
          var btn = e.currentTarget;
          btn.classList.remove('is-playing');
          void btn.offsetWidth;
          btn.classList.add('is-playing');
          P.speech.speak(card.en); // синхронно в обработчике тапа — иначе iOS не воспроизведёт
        },
        keydown: function (e) { e.stopPropagation(); }
      }
    }, icon('speaker'));
  }

  function scrollCard(cur, flipped, onFlip) {
    var card = cur.card;
    var front = h('div', { 'class': 'face face-front' },
      h('span', { 'class': ['card-tag', 'tag-' + cur.kind] }, KIND_LABEL[cur.kind] || ''),
      h('span', { 'class': ['card-word', lenClass(card.en, 'len')], lang: 'en' }, card.en),
      h('span', { 'class': 'card-hint' }, 'нажми, чтобы перевернуть'));
    var back = h('div', { 'class': 'face face-back' },
      h('span', { 'class': 'card-en-small', lang: 'en' }, card.en),
      h('span', { 'class': ['card-ru', lenClass(card.ru, 'ru')] }, card.ru),
      card.example ? h('span', { 'class': 'card-example', lang: 'en' }, card.example) : null,
      card.custom ? h('span', { 'class': 'card-own' }, 'своё слово') : null);
    var el = h('div', {
      'class': ['scroll-card', flipped && 'is-flipped'],
      role: 'button', tabindex: '0',
      'aria-pressed': flipped ? 'true' : 'false',
      'aria-label': flipped ? card.en + ' — ' + card.ru + (card.example ? '. ' + card.example : '') : card.en + '. Показать перевод',
      on: { click: onFlip }
    }, front, back);
    return el;
  }

  // ---------- ответ ----------
  function answer(ctx, cur, known, day) {
    if (locked()) return;
    lock();
    var ae = document.activeElement;
    var refocus = !!(ae && ae.closest && ae.closest('.card-actions'));
    applyAnswer(ctx, cur, known, day);
    // Экран уже перерисован синхронно (подписка store / ctx.refresh): фокус — на новую карточку
    if (refocus) focusQuiet(live && live.el ? live.el : document.getElementById('view'));
  }

  function applyAnswer(ctx, cur, known, day) {
    if (!ctx.app.isCurrentDay(day)) return; // день сменился — экран перерисован, ответ не пишется
    var id = cur.card.id;
    flippedId = null;
    if (cur.kind === 'retry') {
      // Повторный показ: только список retry, в store ничего не пишется
      retryIds = D.study.updateRetry(retryIds, id, known);
      ctx.refresh();
      return;
    }
    var before = retryIds;
    if (!known) retryIds = D.study.updateRetry(retryIds, id, false);
    var check = D.study.answer(ctx.state.progress, ctx.state.log, id, known, day);
    if (check.ignored) { ctx.refresh(); return; }
    var ok = ctx.app.write(function (d) {
      var r = D.study.answer(d.progress, d.log, id, known, day);
      if (r.ignored) return;
      d.progress = r.progress;
      d.log = r.log;
    });
    if (!ok) { retryIds = before; ctx.refresh(); }
  }

  // ---------- пустые состояния ----------
  function art(kind) {
    return h('span', { 'class': ['empty-art', 'art-kind-' + kind], 'aria-hidden': 'true' },
      C.inkStroke('art-stroke'), kind === 'flame' ? icon('flame', 'icon-flame') : C.shuriken('art-shuriken'));
  }

  function doneToday(ctx, counts, st) {
    var nd = D.study.nextDue(ctx.deck, ctx.state.progress, ctx.today);
    var parts = [];
    var answered = counts.newDone + counts.reviewsDone;
    parts.push(answered ? 'Сегодня отвечено: ' + C.plural(answered, ['карточка', 'карточки', 'карточек']) + '.' : 'Сегодня карточек нет.');
    if (nd) parts.push('Следующий повтор: ' + C.dayLabel(nd.date, ctx.today).toLowerCase() + ' · ' + C.plural(nd.count, ['слово', 'слова', 'слов']) + '.');
    var limitOff = ctx.state.settings.newPerDay === 0;
    return C.empty({
      art: art('flame'),
      cls: 'empty-done',
      title: 'На сегодня всё',
      text: parts.join(' '),
      extra: h('div', { 'class': 'done-stats' },
        h('span', null, h('b', null, String(st.count)), D.format.pluralRu(st.count, ['день', 'дня', 'дней']) + ' подряд'),
        h('span', null, h('b', null, String(counts.newDone)), 'новых'),
        h('span', null, h('b', null, String(counts.reviewsDone)), 'повторов')),
      action: limitOff ? { label: 'Включить новые слова', href: '#/more', kind: 'secondary' } : null
    });
  }

  function levelDone(ctx) {
    var lv = ctx.state.settings.level;
    var next = nextLevel(lv);
    return C.empty({
      art: art('shuriken'),
      cls: 'empty-level',
      title: 'Уровень ' + lv + ' пройден',
      text: next
        ? 'Новые слова уровня закончились. Повторы придут сами — а пока можно открыть следующую ступень: ' + next + ' · ' + D.schema.RANKS[next] + '.'
        : 'Все слова последней ступени уже в работе. Повторы придут сами — добавь свои слова, чтобы учить дальше.',
      action: next
        ? { label: 'Перейти на ' + next, icon: 'chevron-right', onClick: function () {
          if (ctx.app.write(function (d) { d.settings.level = next; })) C.toast('Уровень ' + next + ' · ' + D.schema.RANKS[next], { tone: 'success' });
        } }
        : { label: 'Добавить свои слова', href: '#/words/new', icon: 'plus' }
    });
  }

  function noDictionary() {
    return C.empty({
      icon: 'alert', cls: 'empty-error',
      title: 'Словарь не загружен',
      text: 'Файлы словаря не загрузились. Открой приложение при интернете или перезапусти его.',
      action: { label: 'Перезагрузить', icon: 'refresh', onClick: function () { root.location.reload(); } }
    });
  }

  // ---------- экран ----------
  function render(ctx) {
    bindKeys();
    bindStore(ctx.store);
    refreshFn = ctx.refresh;
    live = null;
    if (retryDay !== ctx.today) { retryIds = []; retryDay = ctx.today; flippedId = null; }
    // Голоса речи могли появиться — перепроверка после рендера (перерисует, если статус сменился)
    setTimeout(P.speech.recheck, 0);

    var state = ctx.state;
    var level = state.settings.level;
    var day = ctx.today;
    var queue = D.study.buildQueue(ctx.deck, state.progress, day, {
      level: level, newPerDay: state.settings.newPerDay, newDoneToday: D.study.newDoneToday(state.log, day)
    });
    var counts = D.study.dayCounts(queue, state.log, day);
    var st = D.study.streak(state.log, day);
    var hasBuiltin = ctx.deck.cards.some(function (c) { return !c.custom; });
    var cur = hasBuiltin ? D.study.pickCurrent(queue, retryIds, ctx.deck) : null;
    if (!cur || cur.card.id !== flippedId) flippedId = null;

    var body = [ctx.app.screenBanners({ install: false })];
    if (!hasBuiltin) {
      body.push(noDictionary());
    } else if (cur) {
      var flipped = flippedId === cur.card.id;
      var actions = h('div', { 'class': 'card-actions' });
      var cardEl = null;
      var knowBtn = null;
      var paintActions = function (isFlipped) {
        knowBtn = isFlipped
          ? C.button('Знаю', { kind: 'primary', icon: 'check', cls: 'answer-btn', disabled: ctx.readOnly, onClick: function () { answer(ctx, cur, true, day); } })
          : null;
        ui.dom.mount(actions, isFlipped
          ? [
            C.button('Не знаю', { kind: 'ink', icon: 'x', cls: 'answer-btn', disabled: ctx.readOnly, onClick: function () { answer(ctx, cur, false, day); } }),
            knowBtn
          ]
          : [C.button('Показать перевод', { kind: 'primary', block: true, cls: 'reveal-btn', onClick: flip })]);
      };
      var flip = function () {
        if (locked()) return;
        lock();
        var now = !cardEl.classList.contains('is-flipped');
        cardEl.classList.toggle('is-flipped', now);
        cardEl.setAttribute('aria-pressed', now ? 'true' : 'false');
        cardEl.setAttribute('aria-label', now
          ? cur.card.en + ' — ' + cur.card.ru + (cur.card.example ? '. ' + cur.card.example : '')
          : cur.card.en + '. Показать перевод');
        flippedId = now ? cur.card.id : null;
        paintActions(now);
        // Перевёрнута — фокус на «Знаю» (клавиатура / VoiceOver); обратно — на карточку, если фокус потерян
        if (now && knowBtn && !knowBtn.disabled) focusQuiet(knowBtn);
        else if (!now && (!document.activeElement || !document.activeElement.isConnected || document.activeElement === document.body)) focusQuiet(cardEl);
      };
      cardEl = scrollCard(cur, flipped, flip);
      paintActions(flipped);
      live = { el: cardEl, flip: flip };
      body.push(dayHeader(counts));
      var isNext = lastShownId !== null && lastShownId !== cur.card.id;
      lastShownId = cur.card.id;
      // Динамик — сосед карточки в .scene (не внутри div role="button"): поверх лица, при перевороте скрыт
      var speak = speakButton(cur.card);
      body.push(h('div', { 'class': ['card-enter', isNext && 'is-next'], data: { card: cur.card.id } },
        h('div', { 'class': ['scene', speak && 'has-speak'] }, cardEl, speak)));
      body.push(actions);
    } else if (D.study.levelStats(ctx.deck, state.progress, day)[level].exhausted) {
      body.push(dayHeader(counts));
      body.push(levelDone(ctx));
    } else {
      body.push(dayHeader(counts));
      body.push(doneToday(ctx, counts, st));
    }

    return C.page(ctx, {
      title: 'Учить',
      large: false,
      left: levelChip(ctx),
      actions: [streakBadge(st)],
      body: body,
      cls: 'page-learn'
    });
  }

  ui.registry.register({ id: 'learn', title: 'Учить', icon: 'scroll', tab: true, order: 20, render: render });
})(typeof globalThis !== 'undefined' ? globalThis : this);
