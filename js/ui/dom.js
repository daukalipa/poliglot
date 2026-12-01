// Безопасный построитель DOM: текст только через text node/textContent, атрибуты по белому списку,
// события только через props.on, стили только через CSSOM. Пользовательские данные в href запрещены.
(function (root) {
  'use strict';
  var D = root.Poliglot = root.Poliglot || {};
  var ui = D.ui = D.ui || {};
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var hasOwn = Object.prototype.hasOwnProperty;
  function has(table, key) { return hasOwn.call(table, key); }

  // Атрибуты, которые ставятся через setAttribute
  var ATTRS = {
    id: 1, type: 1, name: 1, placeholder: 1, min: 1, max: 1, step: 1, maxlength: 1, minlength: 1,
    rows: 1, cols: 1, 'for': 1, role: 1, title: 1, tabindex: 1, autocomplete: 1, inputmode: 1,
    enterkeyhint: 1, accept: 1, autocapitalize: 1, autocorrect: 1, spellcheck: 1, pattern: 1,
    lang: 1, dir: 1, download: 1, rel: 1, form: 1, scope: 1, datetime: 1
  };
  // Свойства DOM-элемента
  var PROPS = { value: 1, checked: 1, disabled: 1, selected: 1, required: 1, readOnly: 1, hidden: 1, multiple: 1, open: 1 };
  // Внутренний href: только наши маршруты и id (латиница, цифры, _ - / ? = & . %)
  var SAFE_HREF = /^#\/[a-z0-9_\-\/?=&.%]*$/i;

  function append(el, child) {
    if (child === null || child === undefined || child === false || child === true) return;
    if (Array.isArray(child)) { for (var i = 0; i < child.length; i++) append(el, child[i]); return; }
    if (typeof child === 'string' || typeof child === 'number') { el.appendChild(document.createTextNode(String(child))); return; }
    if (child && typeof child.nodeType === 'number') { el.appendChild(child); return; }
    throw new Error('dom.h: недопустимый потомок');
  }

  function setProp(el, key, val) {
    if (val === undefined || val === null || val === false && !has(PROPS, key)) return;
    if (/^on/i.test(key) && key !== 'on') throw new Error('dom.h: on*-атрибуты запрещены, используйте props.on');
    if (key === 'class' || key === 'className') {
      el.className = Array.isArray(val) ? val.filter(Boolean).join(' ') : String(val);
    } else if (key === 'text') {
      el.textContent = String(val);
    } else if (key === 'on') {
      Object.keys(val).forEach(function (ev) { if (typeof val[ev] === 'function') el.addEventListener(ev, val[ev]); });
    } else if (key === 'style') {
      Object.keys(val).forEach(function (k) {
        if (k.indexOf('--') === 0) el.style.setProperty(k, String(val[k]));
        else el.style[k] = String(val[k]);
      });
    } else if (key === 'data') {
      Object.keys(val).forEach(function (k) { if (val[k] !== undefined && val[k] !== null) el.dataset[k] = String(val[k]); });
    } else if (key === 'href') {
      if (typeof val !== 'string' || !SAFE_HREF.test(val)) throw new Error('dom.h: недопустимый href');
      el.setAttribute('href', val);
    } else if (key === 'htmlFor') {
      el.setAttribute('for', String(val));
    } else if (key === 'ref') {
      if (typeof val === 'function') val(el);
    } else if (has(PROPS, key)) {
      el[key] = val;
    } else if (has(ATTRS, key) || /^aria-[a-z]+$/.test(key)) {
      el.setAttribute(key, String(val));
    } else {
      throw new Error('dom.h: атрибут не в белом списке: ' + key);
    }
  }

  // h('div', {class:'x', on:{click: fn}}, 'текст', child, [дети])
  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) { setProp(el, k, props[k]); });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }

  var SVG_ATTRS = {
    viewBox: 1, d: 1, cx: 1, cy: 1, r: 1, x: 1, y: 1, width: 1, height: 1, rx: 1, ry: 1,
    fill: 1, stroke: 1, 'stroke-width': 1, 'stroke-dasharray': 1, 'stroke-dashoffset': 1,
    'stroke-linecap': 1, 'stroke-linejoin': 1, transform: 1, points: 1, x1: 1, y1: 1, x2: 1, y2: 1,
    'aria-hidden': 1, focusable: 1, 'class': 1, pathLength: 1, role: 1,
    'fill-rule': 1, 'clip-rule': 1, opacity: 1, 'fill-opacity': 1, preserveAspectRatio: 1
  };

  // SVG-элемент; href у <use> — только на символ спрайта
  function svg(tag, attrs) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null) return;
      if (k === 'href') {
        if (!/^#i-[a-z0-9-]+$/.test(v)) throw new Error('dom.svg: недопустимый href');
        el.setAttribute('href', v);
      } else if (k === 'style') {
        Object.keys(v).forEach(function (s) { el.style[s] = String(v[s]); });
      } else if (has(SVG_ATTRS, k)) {
        el.setAttribute(k, String(v));
      } else {
        throw new Error('dom.svg: атрибут не в белом списке: ' + k);
      }
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (Array.isArray(c)) c.forEach(function (x) { if (x) el.appendChild(x); });
      else if (c) el.appendChild(c);
    }
    return el;
  }

  // Иконка из спрайта index.html
  function icon(name, cls) {
    return svg('svg', { 'class': 'icon' + (cls ? ' ' + cls : ''), viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' },
      svg('use', { href: '#i-' + name }));
  }

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  function mount(el, node) { clear(el); append(el, node); }

  ui.dom = { h: h, svg: svg, icon: icon, clear: clear, mount: mount };
})(typeof globalThis !== 'undefined' ? globalThis : this);
