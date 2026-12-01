// «Мои слова»: список своих слов с поиском (#/words), форма добавления (#/words/new) и правки (#/words/edit/:id).
// Дубль по всей колоде (deck.findDuplicate) — подтверждение; удаление — с подтверждением, вместе с прогрессом слова.
(function (root) {
  'use strict';
  var D = root.Poliglot = root.Poliglot || {};
  var ui = D.ui = D.ui || {};
  if (!ui.registry) throw new Error('poliglot: ui/registry.js должен грузиться раньше screens/words.js');
  var h = ui.dom.h, icon = ui.dom.icon;
  var C = ui.components;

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
        detail: w.level, detailCls: 'badge',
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
    return C.page(ctx, {
      title: 'Мои слова',
      backLabel: 'Ещё',
      actions: [ctx.readOnly ? null : C.iconLink('plus', 'Добавить слово', '#/words/new')],
      body: words.length ? [
        h('div', { 'class': 'search' }, icon('search'), search),
        h('section', { 'class': 'group' }, list, counter),
        C.note('Свои слова идут первыми среди новых — в любой день и на любом уровне.', { icon: 'info' })
      ] : C.empty({
        art: h('span', { 'class': 'empty-art', 'aria-hidden': 'true' }, C.inkStroke('art-stroke'), icon('words')),
        title: 'Своих слов пока нет',
        text: 'Добавь слово, которое встретил в книге или фильме, — оно появится среди новых карточек уже сегодня.',
        action: ctx.readOnly ? null : { label: 'Добавить слово', href: '#/words/new', icon: 'plus' }
      }),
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
    var levelSel = C.select({
      name: 'level', value: word ? word.level : ctx.state.settings.level, ariaLabel: 'Уровень',
      options: D.schema.LEVELS.map(function (l) { return { value: l, label: l + ' · ' + D.schema.RANKS[l] }; })
    });
    var e = word ? entryOf(ctx.state, word.id) : null;
    var f = C.form({ onSubmit: save }, [
      C.group({ title: isEdit ? 'Слово' : 'Новое слово' }, [
        C.field({ label: 'Слово (английский)', name: 'en', control: en }),
        C.field({ label: 'Перевод', name: 'ru', control: C.input({ name: 'ru', value: word ? word.ru : '', placeholder: 'настойчивость', maxLength: L.ru, enterkeyhint: 'next' }) }),
        C.field({ label: 'Пример', name: 'example', hint: 'Необязательно. Показывается на обороте карточки.', control: ex }),
        C.field({ label: 'Уровень', name: 'level', control: levelSel, cls: 'field-select' })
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
        // Форма перерисована пустой — сразу к следующему слову (уровень запоминается)
        var lv = document.querySelector('#view select[name="level"]');
        if (lv) lv.value = v.level;
        var next = document.querySelector('#view input[name="en"]');
        if (next) next.focus();
      }
    }
    function save() {
      var res = D.validate.normalizeWordInput(C.readForm(f));
      if (!C.showErrors(f, res.errors)) return;
      var dup = D.deck.findDuplicate(ctx.deck, res.value.en, isEdit ? word.id : undefined);
      if (dup) {
        C.confirm({
          title: 'Такое слово уже есть',
          text: dup.en + ' — ' + dup.ru + (dup.custom ? ' (своё слово, ' : ' (словарь, ') + dup.level + '). Всё равно сохранить?',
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

  function render(ctx) {
    var p = ctx.route.parts;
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

  ui.registry.register({ id: 'words', title: 'Мои слова', icon: 'words', tab: false, order: 40, render: render });
})(typeof globalThis !== 'undefined' ? globalThis : this);
