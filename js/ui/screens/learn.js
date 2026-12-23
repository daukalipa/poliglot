// «Учить»: шапка (чип ранга → «Мои слова», направление EN→RU / RU→EN, огонь серии, счётчик дня с полосой),
// карточка-свиток с 3D-переворотом, «Показать перевод» → «Не знаю» / «Знаю», свайпы (Pointer Events),
// клавиши ← / →, произношение; пустые состояния: «На сегодня всё», «Пока нет слов», «Все слова в изучении».
// Колода — только свои слова. Очередь строится чистой функцией study.buildQueue на каждый рендер;
// в памяти только retry («ещё раз») и id перевёрнутой карточки.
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
  var flippedDir = null; // направление, в котором её перевернули: сменилось (чип, «Ещё») — карточка снова лицом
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

  function reducedMotion() {
    return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  // Пробел / Enter переворачивают карточку (если фокус не на кнопке или поле);
  // на обороте ← = «Не знаю», → = «Знаю» (кроме фокуса в полях ввода)
  function bindKeys() {
    if (keysBound) return;
    keysBound = true;
    document.addEventListener('keydown', function (e) {
      if (!live || !live.flip || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      var arrow = !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight');
      if (!arrow && e.key !== ' ' && e.key !== 'Enter' && e.key !== 'Spacebar') return;
      if (document.documentElement.classList.contains('sheet-open')) return;
      var t = e.target;
      if (t && (arrow ? /^(INPUT|TEXTAREA|SELECT)$/ : /^(BUTTON|A|INPUT|TEXTAREA|SELECT)$/).test(t.tagName)) return;
      if (t && t.isContentEditable) return;
      if (!document.body.contains(live.el)) { live = null; return; }
      if (arrow) {
        if (!live.isFlipped() || !live.answer) return;
        e.preventDefault();
        live.answer(e.key === 'ArrowRight');
        return;
      }
      e.preventDefault();
      live.flip();
    });
  }

  // ---------- свайпы ----------
  // Pointer Events на обёртке .swipe (снаружи 3D-элемента .scroll-card). touch-action: pan-y — вертикальную
  // прокрутку делает браузер (он пришлёт pointercancel), горизонтальный жест — наш.
  // o: {isFlipped(), canAnswer(), onFlip(), onAnswer(known)}
  var SWIPE_START = 10;      // px до начала жеста (и до распознавания вертикальной прокрутки)
  var SWIPE_MIN = 80;        // px — минимальный порог срабатывания
  var SWIPE_RATIO = 0.25;    // доля ширины карточки — порог, если он больше SWIPE_MIN
  var FLICK_SPEED = 0.5;     // px/мс — быстрый взмах срабатывает раньше порога…
  var FLICK_MIN = 40;        // …но не короче этого
  var FLY_MS = 200;
  var RETURN_MS = 180;
  var CLICK_GUARD_MS = 450;  // синтетический click после жеста не должен переворачивать карточку

  function bindSwipe(wrap, stamps, o) {
    var g = null;            // текущий жест: {id, x0, y0, t0, dx, active, flipped, threshold}
    var busy = false;        // карточка улетает — новые жесты не начинаются
    var noClickUntil = 0;

    function setStamps(dx, threshold) {
      var k = threshold ? Math.min(1, Math.abs(dx) / threshold) : 0;
      stamps.know.style.opacity = dx > 0 ? String(k) : '0';
      stamps.unknown.style.opacity = dx < 0 ? String(k) : '0';
    }

    function paint(dx, flipped) {
      if (!flipped) { wrap.style.transform = 'translateX(' + Math.round(dx * 0.3) + 'px)'; return; }
      var rot = reducedMotion() ? '' : ' rotate(' + (dx / 18).toFixed(2) + 'deg)';
      wrap.style.transform = 'translateX(' + Math.round(dx) + 'px)' + rot;
    }

    // Пружинный возврат на место
    function settle() {
      wrap.classList.remove('is-dragging');
      if (!wrap.style.transform) { setStamps(0, 0); return; }
      wrap.classList.add('is-returning');
      wrap.style.transform = '';
      setStamps(0, 0);
      setTimeout(function () { wrap.classList.remove('is-returning'); }, RETURN_MS + 40);
    }

    function fly(known) {
      if (reducedMotion()) { settle(); o.onAnswer(known); return; }
      busy = true;
      wrap.classList.remove('is-dragging');
      wrap.classList.add('is-flying');
      var w = root.innerWidth || 400;
      wrap.style.transform = 'translateX(' + (known ? w : -w) + 'px) rotate(' + (known ? 22 : -22) + 'deg)';
      setTimeout(function () {
        busy = false;
        o.onAnswer(known);
        // Экран не перерисовался (ответ не принят: lock, смена дня, ошибка записи) — карточка возвращается
        if (wrap.isConnected) { wrap.classList.remove('is-flying'); settle(); }
      }, FLY_MS);
    }

    function end(e, cancelled) {
      if (!g || e.pointerId !== g.id) return;
      var cur = g;
      g = null;
      if (!cur.active) return;
      noClickUntil = Date.now() + CLICK_GUARD_MS;
      try { if (wrap.hasPointerCapture && wrap.hasPointerCapture(e.pointerId)) wrap.releasePointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      var adx = Math.abs(cur.dx);
      var dt = Math.max(1, Date.now() - cur.t0);
      var fired = !cancelled && (adx >= cur.threshold || (adx >= FLICK_MIN && adx / dt >= FLICK_SPEED));
      if (!fired || locked()) { settle(); return; }
      if (!cur.flipped) { settle(); o.onFlip(); return; }
      if (!o.canAnswer()) { settle(); return; }
      fly(cur.dx > 0);
    }

    wrap.addEventListener('pointerdown', function (e) {
      if (busy || !e.isPrimary) return;
      // Новый основной указатель — прежний жест потерян (pointerup не пришёл): вернуть карточку
      if (g) { var stale = g.active; g = null; if (stale) settle(); }
      if (locked()) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest('.speak-btn')) return;
      var width = wrap.getBoundingClientRect().width || 300;
      g = {
        id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: Date.now(), dx: 0, active: false,
        flipped: o.isFlipped(), threshold: Math.max(SWIPE_MIN, width * SWIPE_RATIO)
      };
    });

    // Жест потерян без pointerup (кнопку мыши отпустили за окном, захват снят браузером): вернуть карточку
    function drop() {
      var a = g && g.active;
      g = null;
      if (a) { noClickUntil = Date.now() + CLICK_GUARD_MS; settle(); }
    }

    wrap.addEventListener('pointermove', function (e) {
      if (!g || e.pointerId !== g.id) return;
      if (e.buttons === 0 && (e.pointerType === 'mouse' || !g.active)) { drop(); return; }
      var dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      if (!g.active) {
        // Вертикальное движение раньше горизонтального — это прокрутка страницы, жест отменяется
        if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > SWIPE_START) { g = null; return; }
        if (Math.abs(dx) <= SWIPE_START) return;
        if (locked()) { g = null; return; }
        g.active = true;
        wrap.classList.remove('is-returning'); // пружина прошлого возврата не должна тормозить новый жест
        wrap.classList.add('is-dragging');
        try { wrap.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      }
      g.dx = dx;
      if (e.cancelable) e.preventDefault();
      paint(dx, g.flipped);
      setStamps(g.flipped ? dx : 0, g.threshold);
    });

    wrap.addEventListener('pointerup', function (e) { end(e, false); });
    wrap.addEventListener('pointercancel', function (e) { end(e, true); });
    // После pointerup жест уже сброшен (g = null) — тут сработает только потеря захвата посреди жеста.
    // Событие всплывает: на таче неявный захват у дочернего элемента теряется, когда setPointerCapture
    // переносит его на wrap, — такие всплывшие события не считаются
    wrap.addEventListener('lostpointercapture', function (e) { if (e.target === wrap && g && e.pointerId === g.id) drop(); });
    // click после жеста (мышь / часть браузеров на тач) гасится на фазе захвата — до обработчика карточки
    wrap.addEventListener('click', function (e) {
      if (busy || Date.now() < noClickUntil) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  }

  // ---------- шапка ----------
  function directionOf(state) {
    return state.settings.direction === 'ru-en' ? 'ru-en' : 'en-ru';
  }

  // Чип-переключатель направления: текст показывает текущее, тап — переключает
  function directionChip(ctx) {
    var dir = directionOf(ctx.state);
    var ruEn = dir === 'ru-en';
    return h('button', {
      type: 'button', 'class': 'dir-chip', disabled: ctx.readOnly,
      // Подпись начинается с видимого текста чипа (голосовое управление: «нажми EN → RU»)
      'aria-label': ruEn ? 'RU → EN: с русского на английский. Переключить' : 'EN → RU: с английского на русский. Переключить',
      title: 'Направление карточек',
      on: {
        click: function () {
          var next = ruEn ? 'en-ru' : 'ru-en';
          flippedId = null; flippedDir = null; // текущая карточка — снова лицом
          if (ctx.app.write(function (d) { d.settings.direction = next; })) {
            var chip = document.querySelector('#view .dir-chip');
            focusQuiet(chip);
          }
        }
      }
    }, h('span', null, ruEn ? 'RU' : 'EN'), h('i', { 'aria-hidden': 'true' }, '→'), h('span', null, ruEn ? 'EN' : 'RU'));
  }

  // Чип ранга: сюрикен + имя ранга, ведёт в «Мои слова» (там карточка ранга целиком)
  function rankChip(ws) {
    var r = D.study.rank(ws.learned);
    return h('a', {
      'class': 'rank-chip', href: '#/words',
      'aria-label': 'Ранг: ' + r.name + ', выучено ' + ws.learned + '. Мои слова'
    }, h('b', { 'aria-hidden': 'true' }, C.shuriken()), h('span', null, r.name));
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
        // Пробел / Enter — только нажатие динамика (не переворот); стрелки уходят в общий обработчик ответа
        keydown: function (e) { if (e.key === ' ' || e.key === 'Enter' || e.key === 'Spacebar') e.stopPropagation(); }
      }
    }, icon('speaker'));
  }

  // Подпись карточки для VoiceOver: лицо — слово лицевой стороны, оборот — пара и пример
  function cardLabel(card, dir, flipped) {
    var face = dir === 'ru-en' ? card.ru : card.en;
    var other = dir === 'ru-en' ? card.en : card.ru;
    return flipped ? face + ' — ' + other + (card.example ? '. ' + card.example : '') : face + '. Показать перевод';
  }

  // en-ru: лицо — английское слово, оборот — перевод и пример.
  // ru-en: лицо — перевод (классы длины ru-*), оборот — английское слово крупно, пример и динамик (он в .scene).
  function scrollCard(cur, flipped, onFlip, dir) {
    var card = cur.card;
    var ruEn = dir === 'ru-en';
    var front = h('div', { 'class': 'face face-front' },
      h('span', { 'class': ['card-tag', 'tag-' + cur.kind] }, KIND_LABEL[cur.kind] || ''),
      ruEn
        ? h('span', { 'class': ['card-word', 'card-word-ru', lenClass(card.ru, 'ru')] }, card.ru)
        : h('span', { 'class': ['card-word', lenClass(card.en, 'len')], lang: 'en' }, card.en),
      h('span', { 'class': 'card-hint' }, 'нажми, чтобы перевернуть'));
    var back = h('div', { 'class': 'face face-back' },
      card.custom ? h('span', { 'class': 'card-own' }, 'своё слово') : null,
      ruEn
        ? h('span', { 'class': 'card-en-small card-ru-small' }, card.ru)
        : h('span', { 'class': 'card-en-small', lang: 'en' }, card.en),
      ruEn
        ? h('span', { 'class': ['card-word', 'card-en-big', lenClass(card.en, 'len')], lang: 'en' }, card.en)
        : h('span', { 'class': ['card-ru', lenClass(card.ru, 'ru')] }, card.ru),
      card.example ? h('span', { 'class': 'card-example', lang: 'en' }, card.example) : null,
      h('span', { 'class': 'card-hint card-hint-swipe', 'aria-hidden': 'true' }, '← не знаю · знаю →'));
    var el = h('div', {
      'class': ['scroll-card', flipped && 'is-flipped'],
      role: 'button', tabindex: '0',
      'aria-pressed': flipped ? 'true' : 'false',
      'aria-label': cardLabel(card, dir, flipped),
      on: { click: onFlip }
    }, front, back);
    return el;
  }

  // Штампы «ЗНАЮ» / «НЕ ЗНАЮ» поверх карточки во время свайпа (opacity — только у самой надписи)
  function swipeStamps() {
    return {
      know: h('span', { 'class': 'stamp stamp-know', 'aria-hidden': 'true' }, 'ЗНАЮ'),
      unknown: h('span', { 'class': 'stamp stamp-unknown', 'aria-hidden': 'true' }, 'НЕ ЗНАЮ')
    };
  }

  // ---------- ответ ----------
  function answer(ctx, cur, known, day) {
    if (locked()) return;
    lock();
    var ae = document.activeElement;
    var refocus = !!(ae && ae.closest && ae.closest('.card-actions, .card-enter'));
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

  // Своих слов нет совсем
  function noWords(ctx) {
    return C.empty({
      art: art('shuriken'),
      cls: 'empty-nowords',
      title: 'Пока нет слов',
      text: 'Учить можно только свои слова. Добавь первое — или вставь список из заметок, и карточки появятся здесь сразу.',
      extra: ctx.readOnly ? null : h('div', { 'class': 'words-cta is-stacked' },
        C.linkButton('Добавить слово', '#/words/new', { kind: 'primary', icon: 'plus' }),
        C.linkButton('Вставить списком', '#/words/bulk', { kind: 'secondary', icon: 'file' }))
    });
  }

  // Новых слов не осталось, повторов на сегодня нет: дата ближайшего повтора и «Добавить ещё слова»
  function allInStudy(ctx, counts, ws) {
    var nd = D.study.nextDue(ctx.deck, ctx.state.progress, ctx.today);
    var parts = [ws.total === 1
      ? 'Единственное слово уже в работе — новых нет.'
      : 'Все ' + C.plural(ws.total, ['слово', 'слова', 'слов']) + ' уже в работе — новых нет.'];
    var answered = counts.newDone + counts.reviewsDone;
    if (answered) parts.push('Сегодня отвечено: ' + C.plural(answered, ['карточка', 'карточки', 'карточек']) + '.');
    parts.push(nd
      ? 'Ближайший повтор: ' + C.dayLabel(nd.date, ctx.today).toLowerCase() + ' · ' + C.plural(nd.count, ['слово', 'слова', 'слов']) + '.'
      : 'Повторов пока не запланировано.');
    return C.empty({
      art: art('shuriken'),
      cls: 'empty-allstudy',
      title: 'Все слова в изучении',
      text: parts.join(' '),
      action: ctx.readOnly ? null : { label: 'Добавить ещё слова', href: '#/words/new', icon: 'plus' }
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
    var day = ctx.today;
    var queue = D.study.buildQueue(ctx.deck, state.progress, day, {
      newPerDay: state.settings.newPerDay, newDoneToday: D.study.newDoneToday(state.log, day)
    });
    var counts = D.study.dayCounts(queue, state.log, day);
    var st = D.study.streak(state.log, day);
    var ws = D.study.wordStats(ctx.deck, state.progress, day);
    var hasWords = ws.total > 0;
    var cur = hasWords ? D.study.pickCurrent(queue, retryIds, ctx.deck) : null;
    var dir = directionOf(state);
    if (!cur || cur.card.id !== flippedId || flippedDir !== dir) { flippedId = null; flippedDir = null; }

    var body = [ctx.app.screenBanners({ install: false })];
    if (!hasWords) {
      body.push(noWords(ctx));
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
        cardEl.setAttribute('aria-label', cardLabel(cur.card, dir, now));
        flippedId = now ? cur.card.id : null;
        flippedDir = now ? dir : null;
        paintActions(now);
        // Перевёрнута — фокус на «Знаю» (клавиатура / VoiceOver); обратно — на карточку, если фокус потерян
        if (now && knowBtn && !knowBtn.disabled) focusQuiet(knowBtn);
        else if (!now && (!document.activeElement || !document.activeElement.isConnected || document.activeElement === document.body)) focusQuiet(cardEl);
      };
      cardEl = scrollCard(cur, flipped, flip, dir);
      paintActions(flipped);
      var isFlipped = function () { return cardEl.classList.contains('is-flipped'); };
      var answerCur = function (known) { if (!ctx.readOnly) answer(ctx, cur, known, day); };
      live = { el: cardEl, flip: flip, isFlipped: isFlipped, answer: answerCur };
      body.push(dayHeader(counts));
      var isNext = lastShownId !== null && lastShownId !== cur.card.id;
      lastShownId = cur.card.id;
      // Динамик — сосед карточки в .scene (не внутри div role="button"): en-ru — поверх лица (на обороте скрыт),
      // ru-en — поверх оборота (на лице скрыт, чтобы не подсказывать слово)
      var speak = speakButton(cur.card);
      var stamps = swipeStamps();
      // .swipe — обёртка для жестов и сдвига/наклона; 3D-переворот остаётся внутри .scene
      var wrap = h('div', { 'class': 'swipe' },
        h('div', { 'class': ['scene', speak && 'has-speak', 'dir-' + dir] }, cardEl, speak),
        stamps.know, stamps.unknown);
      bindSwipe(wrap, stamps, {
        isFlipped: isFlipped,
        canAnswer: function () { return !ctx.readOnly; },
        onFlip: flip,
        onAnswer: answerCur
      });
      body.push(h('div', { 'class': ['card-enter', isNext && 'is-next'], data: { card: cur.card.id } }, wrap));
      body.push(actions);
    } else if (ws.fresh === 0) {
      body.push(dayHeader(counts));
      body.push(allInStudy(ctx, counts, ws));
    } else {
      body.push(dayHeader(counts));
      body.push(doneToday(ctx, counts, st));
    }

    return C.page(ctx, {
      title: 'Учить',
      large: false,
      left: rankChip(ws),
      actions: [hasWords ? directionChip(ctx) : null, streakBadge(st)],
      body: body,
      cls: 'page-learn'
    });
  }

  ui.registry.register({ id: 'learn', title: 'Учить', icon: 'scroll', tab: true, order: 20, render: render });
})(typeof globalThis !== 'undefined' ? globalThis : this);
