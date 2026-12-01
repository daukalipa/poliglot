// Реестр экранов: register({id, title, icon, tab, order, render(ctx)}). «Ещё» — обычная вкладка.
(function (root) {
  'use strict';
  var D = root.Poliglot = root.Poliglot || {};
  var ui = D.ui = D.ui || {};
  if (!ui.components) throw new Error('poliglot: ui/components.js должен грузиться раньше ui/registry.js');

  var items = [];

  function byOrder(a, b) { return (a.order || 0) - (b.order || 0); }

  function register(def) {
    if (!def || typeof def.id !== 'string' || typeof def.render !== 'function') throw new Error('registry: нужен id и render');
    if (get(def.id)) throw new Error('registry: экран уже зарегистрирован: ' + def.id);
    items.push(def);
    items.sort(byOrder);
  }

  function get(id) {
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
    return null;
  }

  // Вкладки таб-бара по order
  function tabs() { return items.filter(function (s) { return s.tab; }); }

  function isTab(id) { return tabs().some(function (s) { return s.id === id; }); }

  ui.registry = { register: register, get: get, tabs: tabs, isTab: isTab };
})(typeof globalThis !== 'undefined' ? globalThis : this);
