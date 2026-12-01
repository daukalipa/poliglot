// Переиспользуемые компоненты интерфейса: страница, списки, кнопки, шторки, тосты, баннеры, поля форм,
// мотивы оформления (сюрикены, тушевой мазок, печать-ханко, спиннер).
(function (root) {
  'use strict';
  var D = root.Poliglot = root.Poliglot || {};
  var ui = D.ui = D.ui || {};
  if (!ui.dom) throw new Error('poliglot: ui/dom.js должен грузиться раньше ui/components.js');
  var h = ui.dom.h, svg = ui.dom.svg, icon = ui.dom.icon;

  // ---------- мелкие хелперы ----------
  function plural(n, forms) { return n + ' ' + D.format.pluralRu(n, forms); }

  function newId(prefix) { return D.ids.makeId(prefix, Date.now(), Math.random); }

  // «Сегодня», «Вчера» или «пн, 23 ноября»
  var WD_SHORT = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
  function dayLabel(key, today) {
    var diff = D.dates.diffDays(key, today);
    if (diff === 0) return 'Сегодня';
    if (diff === 1) return 'Вчера';
    if (diff === -1) return 'Завтра';
    return WD_SHORT[D.dates.weekdayIso(key) - 1] + ', ' + D.format.formatDateRu(key, { todayKey: today });
  }

  // ---------- кнопки ----------
  function button(label, o) {
    o = o || {};
    return h('button', {
      type: o.type || 'button',
      'class': ['btn', 'btn-' + (o.kind || 'secondary'), o.small && 'btn-sm', o.block && 'btn-block', o.cls],
      disabled: !!o.disabled,
      'aria-label': o.ariaLabel,
      data: o.data,
      on: o.onClick ? { click: o.onClick } : null
    }, o.icon ? icon(o.icon) : null, label ? h('span', null, label) : null);
  }

  function linkButton(label, href, o) {
    o = o || {};
    return h('a', { href: href, 'class': ['btn', 'btn-' + (o.kind || 'secondary'), o.small && 'btn-sm', o.block && 'btn-block', o.cls] },
      o.icon ? icon(o.icon) : null, h('span', null, label));
  }

  function iconButton(name, label, onClick, o) {
    o = o || {};
    return h('button', { type: 'button', 'class': ['icon-btn', o.cls], 'aria-label': label, title: label, disabled: !!o.disabled, on: { click: onClick } }, icon(name));
  }

  function iconLink(name, label, href, o) {
    o = o || {};
    return h('a', { href: href, 'class': ['icon-btn', o.cls], 'aria-label': label, title: label }, icon(name));
  }

  // ---------- страница ----------
  // page(ctx, {title, subtitle, large, actions, left, back, backLabel, body, cls})
  // left — свой узел в левой части навбара вместо кнопки «Назад»
  function page(ctx, o) {
    var large = o.large !== false;
    var back = o.back !== undefined ? o.back : ctx.back;
    var backLabel = o.backLabel || ctx.backLabel || 'Назад';
    var left = o.left || (back ? h('a', { 'class': 'nav-back', href: back, 'aria-label': 'Назад: ' + backLabel }, icon('chevron-left'), h('span', null, backLabel)) : null);
    var header = h('header', { 'class': 'navbar' },
      h('div', { 'class': 'navbar-side navbar-left' }, left),
      h(large ? 'div' : 'h1', { 'class': 'navbar-title', 'aria-hidden': large ? 'true' : null }, o.title),
      h('div', { 'class': 'navbar-side navbar-right' }, o.actions || null));
    var content = h('div', { 'class': 'page-content' },
      large ? h('div', { 'class': 'large-title' },
        h('h1', null, o.title),
        inkStroke('title-stroke'),
        o.subtitle ? h('p', { 'class': 'large-sub' }, o.subtitle) : null) : null,
      ctx.globalBanners || null,
      o.body);
    return h('div', { 'class': ['page', large ? 'page-large' : 'page-compact', o.cls] }, header, content);
  }

  // ---------- списки ----------
  // group({title, footer, action:{label, href|onClick}, cls}, rows)
  function group(o, children) {
    o = o || {};
    var action = null;
    if (o.action) {
      action = o.action.href
        ? h('a', { 'class': 'group-action', href: o.action.href }, o.action.label)
        : h('button', { type: 'button', 'class': 'group-action', on: { click: o.action.onClick } }, o.action.label);
    }
    return h('section', { 'class': ['group', o.cls] },
      (o.title || action) ? h('div', { 'class': 'group-head' }, o.title ? h('h2', { 'class': 'group-title' }, o.title) : h('span'), action) : null,
      h('div', { 'class': ['list', o.listCls] }, children),
      o.footer ? h('p', { 'class': 'group-footer' }, o.footer) : null);
  }

  function rowIcon(name, tone) {
    return h('span', { 'class': ['row-icon', 'tone-' + (tone || 'accent')] }, icon(name));
  }

  // row({title, subtitle, detail, icon, tone, href, onClick, chevron, leading, trailing, cls, danger, subCls})
  function row(o) {
    var tag = o.href ? 'a' : (o.onClick ? 'button' : 'div');
    var interactive = tag !== 'div';
    var props = {
      'class': ['row', interactive && 'row-tap', o.danger && 'row-danger', o.cls],
      href: o.href, 'aria-label': o.ariaLabel, data: o.data,
      on: o.onClick ? { click: o.onClick } : null
    };
    if (tag === 'button') props.type = 'button';
    var showChevron = o.chevron === true || (o.chevron !== false && !!o.href);
    return h(tag, props,
      o.leading || (o.icon ? rowIcon(o.icon, o.tone) : null),
      h('span', { 'class': 'row-body' },
        h('span', { 'class': 'row-title' }, o.title),
        o.subtitle ? h('span', { 'class': ['row-sub', o.subCls] }, o.subtitle) : null),
      (o.detail !== undefined && o.detail !== null && o.detail !== '') ? h('span', { 'class': ['row-detail', o.detailCls] }, o.detail) : null,
      o.trailing || null,
      showChevron ? icon('chevron-right', 'row-chevron') : null);
  }

  function bar(ratio, o) {
    o = o || {};
    var r = typeof ratio === 'number' && isFinite(ratio) ? Math.max(0, ratio) : 0;
    var fill = h('span', { 'class': 'bar-fill' });
    fill.style.width = Math.min(100, Math.round(r * 100)) + '%';
    return h('span', { 'class': ['bar', r >= 1 && 'is-done', o.cls], role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.min(100, Math.round(r * 100))) }, fill);
  }


  // ---------- мотивы оформления ----------
  // Тушевой мазок кистью (декор под заголовками и за кодом уровня)
  var STROKE_D = 'M3 24C9 12 31 7 62 8c25 1 43-2 54 4 4 3 3 8-2 10-12 5-8 8-20 11-22 4-52 2-72 1C11 33 1 31 3 24Z' +
    'M118 15c4 1 6 3 4 5M2 30c-2 2 0 4 3 4';
  function inkStroke(cls) {
    return svg('svg', { 'class': 'ink ' + (cls || ''), viewBox: '0 0 124 40', preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' },
      svg('path', { d: STROKE_D }));
  }

  // Сюрикен из спрайта
  function shuriken(cls) { return icon('shuriken', 'icon-fill' + (cls ? ' ' + cls : '')); }

  // n из max сюрикенов — индикатор сложности уровня
  function shurikens(n, max) {
    var m = max || 5;
    var out = [];
    for (var i = 1; i <= m; i++) out.push(shuriken(i <= n ? 'is-on' : 'is-off'));
    return h('span', { 'class': 'shurikens', role: 'img', 'aria-label': 'Сложность ' + n + ' из ' + m }, out);
  }

  // Красная печать-ханко
  function hanko(text) { return h('span', { 'class': 'hanko', 'aria-label': text }, h('span', { 'aria-hidden': 'true' }, text)); }

  // ---------- пустое состояние ----------
  // empty({icon, art, title, text, action:{label, href|onClick, icon, kind}, extra})
  function empty(o) {
    var act = null;
    if (o.action) {
      act = o.action.href
        ? linkButton(o.action.label, o.action.href, { kind: o.action.kind || 'primary', icon: o.action.icon })
        : button(o.action.label, { kind: o.action.kind || 'primary', icon: o.action.icon, onClick: o.action.onClick });
    }
    return h('div', { 'class': ['empty', o.cls] },
      o.art || h('span', { 'class': 'empty-icon' }, icon(o.icon || 'info')),
      h('h3', { 'class': 'empty-title' }, o.title),
      o.text ? h('p', { 'class': 'empty-text' }, o.text) : null,
      o.extra || null,
      act);
  }

  // ---------- баннер ----------
  // banner({tone:'info'|'warn'|'danger'|'success', icon, title, text, actions:[{label, onClick|href, kind}], onClose})
  function banner(o) {
    var tone = o.tone || 'info';
    var acts = (o.actions || []).map(function (a) {
      return a.href ? linkButton(a.label, a.href, { kind: a.kind || 'tinted', small: true })
        : button(a.label, { kind: a.kind || 'tinted', small: true, onClick: a.onClick, icon: a.icon });
    });
    return h('div', { 'class': ['banner', 'banner-' + tone], role: tone === 'danger' ? 'alert' : 'status' },
      h('span', { 'class': 'banner-icon' }, icon(o.icon || (tone === 'danger' || tone === 'warn' ? 'alert' : 'info'))),
      h('div', { 'class': 'banner-body' },
        o.title ? h('strong', { 'class': 'banner-title' }, o.title) : null,
        o.text ? h('p', { 'class': 'banner-text' }, o.text) : null,
        acts.length ? h('div', { 'class': 'banner-actions' }, acts) : null),
      o.onClose ? iconButton('x', 'Скрыть', o.onClose, { cls: 'banner-close' }) : null);
  }

  // ---------- тосты ----------
  // toast(text, {tone, action:{label, onClick}, duration})
  function toast(text, o) {
    o = o || {};
    var box = document.getElementById('toasts');
    if (!box) return;
    while (box.children.length >= 3) box.removeChild(box.firstChild);
    var el = h('div', { 'class': ['toast', 'toast-' + (o.tone || 'info')] },
      h('span', { 'class': 'toast-text' }, text),
      o.action ? h('button', {
        type: 'button', 'class': 'toast-action',
        on: { click: function () { hide(); o.action.onClick(); } }
      }, o.action.label) : null);
    var timer = null;
    function hide() {
      if (timer) clearTimeout(timer);
      el.classList.add('is-leaving');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 220);
    }
    box.appendChild(el);
    timer = setTimeout(hide, o.duration || (o.action ? 5000 : 2600));
    return { hide: hide };
  }

  // ---------- шторка снизу (<dialog>) ----------
  var openSheets = [];
  // Закрыть все шторки сразу (при смене маршрута)
  function closeAllSheets() {
    openSheets.slice().forEach(function (dlg) { if (dlg.open) dlg.close(); else if (dlg.parentNode) dlg.parentNode.removeChild(dlg); });
  }

  // sheet({title, body: node|array|fn(close), actions: array|fn(close), onClose, cls}) → {close, el}
  function sheet(o) {
    var dlg = h('dialog', { 'class': ['sheet', o.cls], 'aria-label': o.title || 'Окно' });
    var closing = false;
    function close() {
      if (closing) return;
      closing = true;
      dlg.classList.add('is-closing');
      setTimeout(function () { if (dlg.open) dlg.close(); else cleanup(); }, 180);
    }
    function cleanup() {
      var i = openSheets.indexOf(dlg);
      if (i >= 0) openSheets.splice(i, 1);
      if (dlg.parentNode) dlg.parentNode.removeChild(dlg);
      if (!openSheets.length) document.documentElement.classList.remove('sheet-open');
      if (o.onClose) o.onClose();
    }
    dlg.addEventListener('close', cleanup);
    dlg.addEventListener('cancel', function (e) { e.preventDefault(); close(); });
    // Тап по фону (вне содержимого) закрывает
    dlg.addEventListener('click', function (e) { if (e.target === dlg) close(); });
    // Поле в фокусе прокручивается в видимую часть (над клавиатурой)
    dlg.addEventListener('focusin', function (e) {
      var t = e.target;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) {
        setTimeout(function () { try { t.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (x) { /* старые движки */ } }, 300);
      }
    });
    var body = typeof o.body === 'function' ? o.body(close) : o.body;
    var actions = typeof o.actions === 'function' ? o.actions(close) : o.actions;
    dlg.appendChild(h('div', { 'class': 'sheet-inner' },
      h('div', { 'class': 'sheet-grabber', 'aria-hidden': 'true' }),
      h('div', { 'class': 'sheet-head' },
        h('h2', { 'class': 'sheet-title' }, o.title || ''),
        iconButton('x', 'Закрыть', close, { cls: 'sheet-close' })),
      h('div', { 'class': 'sheet-body' }, body),
      actions && actions.length ? h('div', { 'class': 'sheet-actions' }, actions) : null));
    document.body.appendChild(dlg);
    openSheets.push(dlg);
    document.documentElement.classList.add('sheet-open');
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.open = true;
    return { close: close, el: dlg };
  }

  // confirm({title, text, confirmLabel, cancelLabel, danger, onConfirm})
  function confirm(o) {
    return sheet({
      title: o.title,
      cls: 'sheet-confirm',
      body: o.text ? (typeof o.text === 'string' ? h('p', { 'class': 'sheet-text' }, o.text) : o.text) : null,
      actions: function (close) {
        return [
          button(o.confirmLabel || 'Подтвердить', {
            kind: o.danger ? 'danger' : 'primary', block: true,
            onClick: function () { close(); o.onConfirm(); }
          }),
          button(o.cancelLabel || 'Отмена', { kind: 'plain', block: true, onClick: close })
        ];
      }
    });
  }

  // ---------- поля форм ----------
  var fieldSeq = 0;
  function nextId() { fieldSeq++; return 'f' + fieldSeq; }

  // input({name, value, type, placeholder, maxLength, inputmode, autocapitalize, enterkeyhint, min, max, step, id, disabled})
  function input(o) {
    return h('input', {
      'class': ['input', o.cls], id: o.id, name: o.name, type: o.type || 'text',
      value: o.value === undefined || o.value === null ? '' : String(o.value),
      placeholder: o.placeholder, maxlength: o.maxLength, inputmode: o.inputmode,
      autocapitalize: o.autocapitalize, autocorrect: o.autocorrect, spellcheck: o.spellcheck,
      enterkeyhint: o.enterkeyhint, autocomplete: o.autocomplete || 'off',
      min: o.min, max: o.max, step: o.step, disabled: !!o.disabled, readOnly: !!o.readOnly,
      'aria-label': o.ariaLabel, on: o.on
    });
  }

  function textarea(o) {
    var el = h('textarea', {
      'class': ['input', 'textarea', o.cls], id: o.id, name: o.name, rows: o.rows || 3,
      placeholder: o.placeholder, maxlength: o.maxLength, autocapitalize: o.autocapitalize,
      autocorrect: o.autocorrect, spellcheck: o.spellcheck, disabled: !!o.disabled, readOnly: !!o.readOnly,
      'aria-label': o.ariaLabel, on: o.on
    });
    el.value = o.value || '';
    return el;
  }

  // select({name, value, options:[{value,label}], onChange(value), id, disabled})
  function select(o) {
    var el = h('select', {
      'class': ['select', o.cls], id: o.id, name: o.name, disabled: !!o.disabled, 'aria-label': o.ariaLabel,
      on: o.onChange ? { change: function () { o.onChange(el.value); } } : null
    }, o.options.map(function (op) {
      return h('option', { value: String(op.value), selected: String(op.value) === String(o.value) }, op.label);
    }));
    el.value = String(o.value);
    return el;
  }

  // field({label, name, control, hint}) — строка формы в сгруппированном списке
  function field(o) {
    var id = o.control && o.control.id ? o.control.id : null;
    if (o.control && !id && /^(INPUT|TEXTAREA|SELECT)$/.test(o.control.tagName)) { id = nextId(); o.control.id = id; }
    return h('div', { 'class': ['field', o.cls], data: o.name ? { field: o.name } : null },
      o.label ? h('label', { 'class': 'field-label', htmlFor: id || undefined }, o.label) : null,
      o.control,
      o.hint ? h('p', { 'class': 'field-hint' }, o.hint) : null,
      h('p', { 'class': 'field-error', data: { err: o.name || '' }, 'aria-live': 'polite' }));
  }

  // Строка «подпись слева — элемент справа» (как в Настройках iOS)
  function inlineField(o) {
    var id = o.control && o.control.id ? o.control.id : null;
    if (o.control && !id && /^(INPUT|SELECT)$/.test(o.control.tagName)) { id = nextId(); o.control.id = id; }
    return h('div', { 'class': ['row', 'row-field', o.cls] },
      o.icon ? rowIcon(o.icon, o.tone) : null,
      h('span', { 'class': 'row-body' },
        h('label', { 'class': 'row-title', htmlFor: id || undefined }, o.label),
        o.subtitle ? h('span', { 'class': 'row-sub' }, o.subtitle) : null),
      o.control);
  }

  // Показ ошибок {field: msg}; true — ошибок нет
  function showErrors(form, errors) {
    var first = null;
    var errs = errors || {};
    Array.prototype.forEach.call(form.querySelectorAll('[data-err]'), function (p) {
      var name = p.dataset.err;
      var msg = name && errs[name] ? errs[name] : '';
      p.textContent = msg;
      var f = p.closest('.field');
      if (f) f.classList.toggle('has-error', !!msg);
      if (msg && !first) first = f;
    });
    if (first) {
      var ctl = first.querySelector('input, textarea, select, button');
      try { first.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* старые движки */ }
      if (ctl && ctl.tagName !== 'BUTTON') ctl.focus({ preventScroll: true });
    }
    return !first;
  }

  // Значения именованных полей формы
  function readForm(form) {
    var out = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name) return;
      if (el.type === 'checkbox') out[el.name] = el.checked;
      else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
      else out[el.name] = el.value;
    });
    return out;
  }

  // form({onSubmit(form), cls}, children) — Enter/кнопка «Готово» вызывает onSubmit
  function form(o, children) {
    var f = h('form', {
      'class': ['form', o.cls], novalidate: undefined, autocomplete: 'off',
      on: { submit: function (e) { e.preventDefault(); o.onSubmit(f); } }
    }, children);
    f.noValidate = true;
    return f;
  }

  function note(text, o) {
    o = o || {};
    return h('p', { 'class': ['note', o.cls] }, o.icon ? icon(o.icon) : null, h('span', null, text));
  }

  // Ряд кнопок формы внизу
  function formActions(children) { return h('div', { 'class': 'form-actions' }, children); }

  ui.components = {
    plural: plural,
    newId: newId,
    dayLabel: dayLabel,
    button: button,
    linkButton: linkButton,
    iconButton: iconButton,
    iconLink: iconLink,
    page: page,
    group: group,
    row: row,
    rowIcon: rowIcon,
    bar: bar,
    inkStroke: inkStroke,
    shuriken: shuriken,
    shurikens: shurikens,
    hanko: hanko,
    empty: empty,
    banner: banner,
    toast: toast,
    sheet: sheet,
    closeAllSheets: closeAllSheets,
    confirm: confirm,
    input: input,
    textarea: textarea,
    select: select,
    field: field,
    inlineField: inlineField,
    showErrors: showErrors,
    readForm: readForm,
    form: form,
    note: note,
    formActions: formActions
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
