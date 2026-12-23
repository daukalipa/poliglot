// «Мои слова» — корень вкладки (#/words): карточка ранга (study.rank по числу выученных), кнопки «Добавить слово» /
// «Вставить списком», поиск и список своих слов, приветствие при пустом списке, баннеры установки и обновления.
// Форма добавления (#/words/new) и правки (#/words/edit/:id); «Вставить списком» (#/words/bulk): разбор
// validate.parseWordList → дубли deck.splitDuplicates → превью → одна запись. Уровня в UI нет: новые слова молча
// получают settings.level (поле обязательно в модели). Дубль — подтверждение; удаление — вместе с прогрессом слова.
(function (root) {
  'use strict';
  var D = root.Poliglot = root.Poliglot || {};
  var ui = D.ui = D.ui || {};
  if (!ui.registry) throw new Error('poliglot: ui/registry.js должен грузиться раньше screens/words.js');
  var h = ui.dom.h, icon = ui.dom.icon;
  var C = ui.components;
  var BULK_MAX_LINES = 500;
  var BULK_PREVIEW = 20;
  var BULK_MAX_CHARS = 60000; // maxlength поля: 500 строк по ~120 символов

  // «Вставить списком»: текст живёт в памяти модуля (кнопка «Изменить» и возврат на экран его сохраняют).
  // pre — разбор, сделанный в check(), для ближайшего рендера превью (одноразовый, сверяется с текстом и state)
  var bulk = { text: '', stage: 'edit', pre: null };

  // Уровень для новых слов — из настроек, молча (в модели поле words[].level обязательно)
  function silentLevel(settings) {
    var lv = settings && settings.level;
    return D.schema.LEVELS.indexOf(lv) >= 0 ? lv : D.schema.DEFAULT_SETTINGS.level;
  }

  function findWord(state, id) {
    var list = state.words;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function entryOf(state, id) {
    return Object.prototype.hasOwnProperty.call(state.progress, id) ? state.progress[id] : null;
  }

  function statusText(e, today) {
    if (!e) return 'новое';
    if (e.box >= D.srs.LEARNED_BOX) return 'выучено';
    if (e.due <= today) return 'повтор сегодня';
    return 'повтор ' + C.dayLabel(e.due, today).toLowerCase();
  }

  // ---------- ранг ----------
  // Карточка ранга: печать с сюрикеном, «Ранг: …», сюрикены ступени, счётчики, полоса до следующего ранга
  function rankCard(ctx) {
    var ws = D.study.wordStats(ctx.deck, ctx.state.progress, ctx.today);
    var r = D.study.rank(ws.learned);
    var learning = Math.max(0, ws.started - ws.learned);
    var steps = D.schema.RANK_STEPS.length;
    var nextText = r.next
      ? 'до «' + r.next.name + '» — ' + C.plural(r.toNext, ['слово', 'слова', 'слов'])
      : 'высший ранг';
    var stats = 'выучено ' + ws.learned + ' · в изучении ' + learning + ' · всего ' + ws.total;
    return h('section', { 'class': ['rank-card', !r.next && 'is-top'] },
      h('span', { 'class': 'visually-hidden' }, 'Ранг: ' + r.name + '. ' + stats + '. ' + (r.next ? nextText : 'Высший ранг') + '.'),
      h('div', { 'class': 'rank-top', 'aria-hidden': 'true' },
        h('span', { 'class': 'rank-seal' }, C.shuriken('seal-shuriken')),
        h('span', { 'class': 'rank-body' },
          h('span', { 'class': 'rank-title' }, h('span', { 'class': 'rank-kicker' }, 'Ранг: '), h('b', null, r.name)),
          C.shurikens(r.index + 1, steps),
          h('span', { 'class': 'rank-stats' },
            h('span', null, 'выучено ' + ws.learned), ' · ', h('span', null, 'в изучении ' + learning), ' · ', h('span', null, 'всего ' + ws.total)))),
      h('div', { 'class': 'rank-next', 'aria-hidden': 'true' },
        C.bar(r.progress, { cls: 'rank-bar' }),
        h('span', { 'class': 'rank-next-text' }, nextText)));
  }

  function ctaButtons(ctx, cls) {
    if (ctx.readOnly) return null;
    return h('div', { 'class': ['words-cta', cls] },
      C.linkButton('Добавить слово', '#/words/new', { kind: 'primary', icon: 'plus' }),
      C.linkButton('Вставить списком', '#/words/bulk', { kind: 'secondary', icon: 'file' }));
  }

  function welcome(ctx) {
    return C.empty({
      art: h('span', { 'class': 'empty-art', 'aria-hidden': 'true' }, C.inkStroke('art-stroke'), C.shuriken('art-shuriken')),
      cls: 'empty-welcome',
      title: 'Добро пожаловать, ученик',
      text: 'Здесь живут твои слова — из книги, фильма, урока или переписки. Добавь первое или вставь целый список из заметок: карточки появятся в «Учить» сразу.',
      extra: ctaButtons(ctx, 'is-stacked')
    });
  }

  // ---------- список ----------
  function renderList(ctx) {
    var words = ctx.state.words.slice().sort(function (a, b) {
      return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
    });
    var keys = words.map(function (w) { return D.deck.normalizeWord(w.en + ' ' + w.ru); });
    var list = h('div', { 'class': 'list' });
    var counter = h('p', { 'class': 'group-footer' });
    function wordRow(w) {
      return C.row({
        title: h('span', { lang: 'en' }, w.en),
        subtitle: w.ru + ' · ' + statusText(entryOf(ctx.state, w.id), ctx.today),
        href: D.route.buildHash('words', 'edit', w.id)
      });
    }
    function applyFilter(q) {
      var matches = q ? words.filter(function (w, i) { return keys[i].indexOf(q) >= 0; }) : words;
      ui.dom.mount(list, matches.length ? matches.map(wordRow) : h('div', { 'class': 'row row-empty' }, h('span', { 'class': 'row-sub' }, 'Ничего не найдено')));
      counter.textContent = q ? 'Найдено: ' + matches.length : C.plural(words.length, ['слово', 'слова', 'слов']);
    }
    applyFilter('');
    var search = C.input({
      type: 'search', placeholder: 'Поиск по словам', ariaLabel: 'Поиск по своим словам', enterkeyhint: 'search', autocapitalize: 'none', autocorrect: 'off',
      on: { input: function () { applyFilter(D.deck.normalizeWord(search.value)); } }
    });
    var banners = ctx.app.screenBanners({ install: true });
    return C.page(ctx, {
      title: 'Мои слова',
      actions: [ctx.readOnly || !words.length ? null : C.iconLink('plus', 'Добавить слово', '#/words/new')],
      body: words.length ? [
        banners,
        rankCard(ctx),
        ctaButtons(ctx),
        h('div', { 'class': 'search' }, icon('search'), search),
        h('section', { 'class': 'group' }, list, counter),
        C.note('Новые слова приходят в «Учить» в порядке добавления — не больше «Новых в день» из «Ещё». Выучено — слово дошло до 4-й коробки.', { icon: 'info' })
      ] : [banners, welcome(ctx)],
      cls: 'page-words'
    });
  }

  // ---------- форма ----------
  function renderForm(ctx, word) {
    var isEdit = !!word;
    var L = D.schema.LIMITS;
    var en = C.input({ name: 'en', value: word ? word.en : '', placeholder: 'persistence', maxLength: L.en, autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'next' });
    en.setAttribute('lang', 'en');
    var ex = C.textarea({ name: 'example', value: word ? word.example : '', placeholder: 'Persistence pays off.', maxLength: L.example, rows: 2, autocapitalize: 'sentences' });
    ex.setAttribute('lang', 'en');
    // Уровень не показывается: правка сохраняет прежний, новое слово получает settings.level
    var level = word && D.schema.LEVELS.indexOf(word.level) >= 0 ? word.level : silentLevel(ctx.state.settings);
    var e = word ? entryOf(ctx.state, word.id) : null;
    var f = C.form({ onSubmit: save }, [
      C.group({ title: isEdit ? 'Слово' : 'Новое слово' }, [
        C.field({ label: 'Слово (английский)', name: 'en', control: en }),
        C.field({ label: 'Перевод', name: 'ru', control: C.input({ name: 'ru', value: word ? word.ru : '', placeholder: 'настойчивость', maxLength: L.ru, enterkeyhint: 'next' }) }),
        C.field({ label: 'Пример', name: 'example', hint: 'Необязательно. Показывается на обороте карточки.', control: ex })
      ]),
      isEdit ? C.group({ title: 'Прогресс' }, [
        C.row({ title: 'Статус', detail: statusText(e, ctx.today) }),
        e ? C.row({ title: 'Коробка', detail: e.box + ' из ' + D.srs.MAX_BOX }) : null,
        e ? C.row({ title: 'Ответов / ошибок', detail: e.reps + ' / ' + e.lapses }) : null
      ]) : null,
      C.formActions([
        C.button(isEdit ? 'Сохранить' : 'Добавить', { kind: 'primary', block: true, type: 'submit', disabled: ctx.readOnly }),
        isEdit ? C.button('Удалить слово', { kind: 'danger-plain', block: true, icon: 'trash', disabled: ctx.readOnly, onClick: remove }) : null
      ])
    ]);

    function persist(v) {
      var nowIso = new Date().toISOString();
      var newId = null;
      var ok = ctx.app.write(function (d) {
        if (isEdit) {
          var w = findWord(d, word.id);
          if (!w) throw new Error('Слово не найдено');
          w.en = v.en; w.ru = v.ru; w.example = v.example; w.level = v.level;
        } else {
          if (!D.validate.canAddWord(d.words)) throw new Error('не больше ' + L.maxWords + ' своих слов');
          newId = C.newId('w');
          d.words.push({ id: newId, en: v.en, ru: v.ru, example: v.example, level: v.level, createdAt: nowIso });
        }
      });
      if (!ok) return;
      if (isEdit) {
        C.toast('Сохранено', { tone: 'success' });
        ctx.nav('#/words', { replace: true });
      } else {
        C.toast('Добавлено: ' + v.en, { tone: 'success' });
        // Форма перерисована пустой — сразу к следующему слову
        var next = document.querySelector('#view input[name="en"]');
        if (next) next.focus();
      }
    }
    function save() {
      var input = C.readForm(f);
      input.level = level;
      var res = D.validate.normalizeWordInput(input);
      if (!C.showErrors(f, res.errors)) return;
      var dup = D.deck.findDuplicate(ctx.deck, res.value.en, isEdit ? word.id : undefined);
      if (dup) {
        C.confirm({
          title: 'Такое слово уже есть',
          text: dup.en + ' — ' + dup.ru + '. Всё равно сохранить?',
          confirmLabel: 'Сохранить ещё одно',
          onConfirm: function () { persist(res.value); }
        });
        return;
      }
      persist(res.value);
    }
    function remove() {
      C.confirm({
        title: 'Удалить слово?', text: word.en + ' — ' + word.ru + '. Прогресс по нему тоже удалится.', confirmLabel: 'Удалить', danger: true,
        onConfirm: function () {
          var ok = ctx.app.write(function (d) {
            d.words = d.words.filter(function (w) { return w.id !== word.id; });
            d.progress = D.study.removeCard(d.progress, word.id);
          });
          if (ok) {
            C.toast('Слово удалено');
            ctx.nav('#/words', { replace: true });
          }
        }
      });
    }
    return C.page(ctx, { title: isEdit ? 'Слово' : 'Новое слово', large: false, backLabel: 'Мои слова', body: f, cls: 'page-form' });
  }

  // ---------- вставка списком ----------
  // Разбор текущего текста против текущей колоды (на каждый рендер — данные могли измениться)
  function analyzeBulk(ctx) {
    var pre = bulk.pre;
    bulk.pre = null;
    if (pre && pre.text === bulk.text && pre.state === ctx.state) return pre.a;
    var r = D.validate.parseWordList(bulk.text, { level: silentLevel(ctx.state.settings), maxLines: BULK_MAX_LINES });
    if (r.tooMany) return { tooMany: true };
    var split = D.deck.splitDuplicates(ctx.deck, r.items);
    var free = Math.max(0, D.schema.LIMITS.maxWords - ctx.state.words.length);
    return {
      tooMany: false, errors: r.errors, dups: split.dups, fresh: split.fresh, free: free,
      toAdd: split.fresh.slice(0, free)
    };
  }

  // Запись одним store.update; дубли и ёмкость перепроверяются по данным внутри мутатора
  function persistBulk(ctx, items) {
    var added = 0;
    var ok = ctx.app.write(function (d) {
      var level = silentLevel(d.settings);
      var deckNow = D.deck.buildDeck(null, d.words);
      var fresh = D.deck.splitDuplicates(deckNow, items).fresh;
      var free = Math.max(0, D.schema.LIMITS.maxWords - d.words.length);
      var list = fresh.slice(0, free);
      if (!list.length) throw new Error(free ? 'все слова уже есть' : 'не больше ' + D.schema.LIMITS.maxWords + ' своих слов');
      var used = Object.create(null);
      d.words.forEach(function (w) { used[w.id] = true; });
      var base = Date.now();
      list.forEach(function (it, i) {
        var id;
        do { id = D.ids.makeId('w', base + i, Math.random); } while (used[id] === true);
        used[id] = true;
        // createdAt = база + i мс: в колоде и очереди «Учить» порядок списка сохраняется
        // («Мои слова» показывают от новых к старым — там список окажется в обратном порядке)
        d.words.push({ id: id, en: it.en, ru: it.ru, example: it.example || '', level: level, createdAt: new Date(base + i).toISOString() });
      });
      added = list.length;
    });
    // Запись не прошла (дубли / ёмкость изменились, ошибка хранилища) — тост уже показан, превью пересчитывается
    if (!ok) { ctx.refresh(); return; }
    bulk.text = '';
    bulk.stage = 'edit';
    C.toast('Добавлено ' + C.plural(added, ['слово', 'слова', 'слов']), { tone: 'success' });
    ctx.nav('#/words', { replace: true });
  }

  function renderBulkEdit(ctx) {
    var area = C.textarea({
      name: 'list', value: bulk.text, rows: 10, maxLength: BULK_MAX_CHARS, autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
      ariaLabel: 'Список слов, по одному на строку', cls: 'bulk-text',
      placeholder: 'Вставь список сюда: по слову на строку',
      on: { input: function () { bulk.text = area.value; } }
    });
    var f = C.form({ onSubmit: check, cls: 'bulk-form' }, [
      C.group({ title: 'Список слов' }, [
        h('div', { 'class': 'bulk-help' },
          h('p', null, 'Одна строка — одно слово: ', h('b', null, 'слово — перевод — пример'), '. Пример можно не писать. Подойдут тире, табуляция из таблицы, «=», «:» или «;». Порядок «перевод — слово» тоже поймём.'),
          h('pre', { 'class': 'bulk-sample', lang: 'en' }, 'cat — кошка\n2. give up - сдаваться\npersistence — настойчивость — Persistence pays off.')),
        C.field({ name: 'list', control: area })
      ]),
      h('p', { 'class': 'group-footer bulk-limit' }, 'До ' + BULK_MAX_LINES + ' строк за раз. Пустые строки и строки с «#» пропускаются.'),
      C.formActions([C.button('Проверить', { kind: 'primary', block: true, type: 'submit', icon: 'check', disabled: ctx.readOnly })])
    ]);
    function check() {
      bulk.text = area.value;
      if (!bulk.text.trim()) { C.showErrors(f, { list: 'Вставь хотя бы одну строку' }); return; }
      var a = analyzeBulk(ctx);
      if (a.tooMany) { C.showErrors(f, { list: 'Слишком много строк — максимум ' + BULK_MAX_LINES + ' за раз' }); return; }
      if (!a.fresh.length && !a.dups.length && !a.errors.length) { C.showErrors(f, { list: 'Не нашлось ни одной строки со словом' }); return; }
      bulk.stage = 'preview';
      bulk.pre = { text: bulk.text, state: ctx.state, a: a }; // превью не разбирает текст второй раз
      ctx.refresh();
      root.scrollTo(0, 0);
    }
    return f;
  }

  function renderBulkPreview(ctx) {
    var a = analyzeBulk(ctx);
    if (a.tooMany) { bulk.stage = 'edit'; return renderBulkEdit(ctx); }
    var n = a.toAdd.length;
    var over = a.fresh.length - n;
    var max = D.schema.LIMITS.maxWords;
    function back() { bulk.stage = 'edit'; ctx.refresh(); root.scrollTo(0, 0); }

    var summary = C.group({ title: 'Проверка' }, [
      C.row({ icon: 'plus', tone: 'accent', title: 'Добавится', detail: String(n), cls: 'bulk-sum-add' }),
      a.dups.length
        ? h('details', { 'class': 'bulk-details' },
          h('summary', { 'class': 'row row-tap' },
            C.rowIcon('copy', 'ink'),
            h('span', { 'class': 'row-body' }, h('span', { 'class': 'row-title' }, 'Уже есть, пропущу'), h('span', { 'class': 'row-sub' }, 'Показать, где они')),
            h('span', { 'class': 'row-detail' }, String(a.dups.length)),
            icon('chevron-right', 'row-chevron')),
          h('ul', { 'class': 'bulk-lines' }, a.dups.map(function (d) {
            return h('li', null, h('b', { lang: 'en' }, d.en), ' — уже в «Моих словах»: ' + d.where.en + ' — ' + d.where.ru);
          })))
        : C.row({ icon: 'copy', tone: 'gray', title: 'Уже есть, пропущу', detail: '0' }),
      C.row({ icon: 'alert', tone: a.errors.length ? 'red' : 'gray', title: 'Ошибки', detail: String(a.errors.length) }),
      a.errors.length ? h('ul', { 'class': 'bulk-lines bulk-errors' }, a.errors.map(function (e) {
        return h('li', null, h('b', null, 'Строка ' + e.line + ': '), e.reason, h('span', { 'class': 'bulk-src' }, e.text));
      })) : null
    ]);

    var capacity = null;
    if (a.fresh.length && a.free === 0) {
      capacity = C.banner({ tone: 'danger', title: 'Места нет', text: 'Своих слов уже ' + max + ' — это предел. Удали ненужные, чтобы добавить новые.' });
    } else if (over > 0) {
      capacity = C.banner({ tone: 'warn', title: 'Поместятся не все', text: 'Свободно мест: ' + a.free + ' из ' + max + '. Добавятся первые ' + C.plural(n, ['слово', 'слова', 'слов']) + ', остальные ' + over + ' — нет.' });
    }

    var shown = a.toAdd.slice(0, BULK_PREVIEW);
    var pairs = n ? C.group({ title: n > BULK_PREVIEW ? 'Первые ' + BULK_PREVIEW + ' из ' + n : 'Добавятся' }, shown.map(function (it) {
      return C.row({
        title: h('span', { lang: 'en' }, it.en),
        subtitle: it.ru + (it.example ? ' · ' + it.example : '')
      });
    })) : null;

    var addLabel = n ? 'Добавить ' + C.plural(n, ['слово', 'слова', 'слов']) : 'Нечего добавить';
    return h('div', { 'class': 'bulk-preview' },
      capacity ? h('div', { 'class': 'banners' }, capacity) : null,
      summary,
      pairs,
      C.formActions([
        C.button(addLabel, { kind: 'primary', block: true, icon: n ? 'plus' : null, disabled: !n || ctx.readOnly, onClick: function () { persistBulk(ctx, a.toAdd); } }),
        C.button('Изменить', { kind: 'secondary', block: true, onClick: back })
      ]));
  }

  function renderBulk(ctx) {
    if (ctx.routeChanged) bulk.stage = 'edit'; // заход на экран — всегда с текста
    return C.page(ctx, {
      // Крупный заголовок: длинное название не теснит «Назад» в навбаре на узких iPhone
      title: 'Вставить списком', backLabel: 'Мои слова',
      body: bulk.stage === 'preview' ? renderBulkPreview(ctx) : renderBulkEdit(ctx),
      cls: 'page-form page-bulk'
    });
  }

  function render(ctx) {
    var p = ctx.route.parts;
    if (p[0] === 'bulk') return renderBulk(ctx);
    if (p[0] === 'new') return renderForm(ctx, null);
    if (p[0] === 'edit') {
      var w = p[1] ? findWord(ctx.state, p[1]) : null;
      if (w) return renderForm(ctx, w);
      return C.page(ctx, {
        title: 'Слово', large: false, backLabel: 'Мои слова',
        body: C.empty({ icon: 'alert', title: 'Слово не найдено', text: 'Возможно, оно уже удалено.', action: { label: 'К списку', href: '#/words', kind: 'secondary' } })
      });
    }
    return renderList(ctx);
  }

  ui.registry.register({ id: 'words', title: 'Мои слова', tabTitle: 'Мои слова', icon: 'words', tab: true, order: 10, render: render });
})(typeof globalThis !== 'undefined' ? globalThis : this);
