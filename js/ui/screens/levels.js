// «Уровни»: пять широких плиток A1–C1 (ранг, сюрикены сложности, «выучено X из N», двухсегментная полоса,
// метка текущего, печать «освоен»). Тап — выбрать уровень и перейти к «Учить». Здесь же баннеры установки и обновления.
(function (root) {
  'use strict';
  var D = root.Poliglot = root.Poliglot || {};
  var ui = D.ui = D.ui || {};
  if (!ui.registry) throw new Error('poliglot: ui/registry.js должен грузиться раньше screens/levels.js');
  var h = ui.dom.h;
  var C = ui.components;

  function pct(n, total) { return total > 0 ? Math.min(100, Math.round(n / total * 1000) / 10) : 0; }

  // Двухсегментная полоса: выучено + в изучении
  function splitBar(learned, learning, total) {
    var a = h('span', { 'class': 'split-learned' });
    var b = h('span', { 'class': 'split-learning' });
    a.style.width = pct(learned, total) + '%';
    b.style.width = pct(learning, total) + '%';
    return h('span', {
      'class': 'split-bar', role: 'img',
      'aria-label': 'Выучено ' + learned + ', в изучении ' + learning + ' из ' + total
    }, a, b);
  }

  // Запись и при выборе текущего уровня: на первом запуске это первое сохранение (дальше старт с «Учить»)
  function choose(ctx, level) {
    if (!ctx.readOnly && !ctx.app.write(function (d) { d.settings.level = level; })) return;
    ctx.nav('#/learn');
  }

  function tile(ctx, level, idx, st) {
    var current = ctx.state.settings.level === level;
    var learning = Math.max(0, st.started - st.learned);
    var detail = st.total
      ? 'выучено ' + st.learned + ' из ' + st.total + (learning ? ' · в изучении ' + learning : '')
      : 'слов пока нет';
    return h('button', {
      type: 'button',
      'class': ['level-tile', current && 'is-current', st.mastered && 'is-mastered'],
      'aria-label': level + ', ' + D.schema.RANKS[level] + ', ' + detail + (current ? ', текущий уровень' : '') + (st.mastered ? ', освоен' : ''),
      'aria-pressed': current ? 'true' : 'false',
      on: { click: function () { choose(ctx, level); } }
    },
      h('span', { 'class': 'level-code', 'aria-hidden': 'true' }, C.inkStroke('code-stroke'), h('b', null, level)),
      h('span', { 'class': 'level-body' },
        h('span', { 'class': 'level-head' },
          h('span', { 'class': 'level-rank' }, D.schema.RANKS[level]),
          current ? h('span', { 'class': 'level-badge' }, 'текущий') : null),
        C.shurikens(idx + 1, 5),
        h('span', { 'class': 'level-detail' }, detail),
        splitBar(st.learned, learning, st.total)),
      st.mastered ? C.hanko('освоен') : null);
  }

  function render(ctx) {
    var stats = D.study.levelStats(ctx.deck, ctx.state.progress, ctx.today);
    var tiles = D.schema.LEVELS.map(function (level, i) { return tile(ctx, level, i, stats[level]); });
    return C.page(ctx, {
      title: 'Уровни',
      subtitle: 'Выбери ступень пути — все открыты сразу',
      body: [
        ctx.app.screenBanners({ install: true }),
        h('div', { 'class': 'level-list' }, tiles),
        h('p', { 'class': 'level-legend' },
          h('span', { 'class': 'legend-dot is-learned' }), 'выучено',
          h('span', { 'class': 'legend-dot is-learning' }), 'в изучении')
      ],
      cls: 'page-levels'
    });
  }

  ui.registry.register({ id: 'levels', title: 'Уровни', icon: 'levels', tab: true, order: 10, render: render });
})(typeof globalThis !== 'undefined' ? globalThis : this);
