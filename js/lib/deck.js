// Колода: свои слова (+ необязательный словарь data в формате 1.1; с 1.2.0 приложение его не передаёт) → карточки.
// Card = {id, en, ru, example, level, custom, order}. Строится на каждый рендер, вход не мутируется.
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./schema.js'));
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    if (!P.schema) throw new Error('poliglot: schema.js должен грузиться раньше deck.js');
    P.deck = factory(P.schema);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (schema) {
  'use strict';

  var hasOwn = Object.prototype.hasOwnProperty;

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function nonEmpty(v) { return typeof v === 'string' && v.trim() !== ''; }

  // Ключ для поиска дублей: trim, нижний регистр, схлопывание внутренних пробелов
  function normalizeWord(s) {
    return String(s === undefined || s === null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
  }

  // Нижний регистр, ASCII-апостроф удаляется, серия символов вне [a-z0-9] → '-', дефисы по краям срезаются
  function slugify(en) {
    return String(en === undefined || en === null ? '' : en)
      .toLowerCase()
      .replace(/'/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  // Закреплённый id (поле id записи словаря) или вычисленный b_<slug(en)>
  function builtinId(entry) {
    if (entry && typeof entry.id === 'string' && entry.id !== '') return entry.id;
    return 'b_' + slugify(entry && entry.en);
  }

  function levelWords(data, level) {
    var d = isObj(data) && hasOwn.call(data, level) ? data[level] : null;
    return d && Array.isArray(d.words) ? d.words : [];
  }

  function cmpWords(a, b) {
    var ca = String(a.createdAt || ''), cb = String(b.createdAt || '');
    if (ca !== cb) return ca < cb ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }

  // buildDeck(data, words) → {cards, byId}: свои слова (createdAt, id), затем встроенные по LEVELS и порядку файла.
  // Не бросает: отсутствующий уровень, запись без en/ru и повторный id пропускаются (первый выигрывает).
  function buildDeck(data, words) {
    var cards = [];
    var byId = new Map();

    function push(card) {
      if (byId.has(card.id)) return;
      card.order = cards.length;
      cards.push(card);
      byId.set(card.id, card);
    }

    var own = [];
    var seenOwn = Object.create(null);
    (Array.isArray(words) ? words : []).forEach(function (w) {
      if (!isObj(w) || typeof w.id !== 'string' || w.id === '') return;
      if (!nonEmpty(w.en) || !nonEmpty(w.ru)) return;
      if (seenOwn[w.id] === true) return;
      seenOwn[w.id] = true;
      own.push(w);
    });
    own.slice().sort(cmpWords).forEach(function (w) {
      push({
        id: w.id, en: w.en, ru: w.ru,
        example: typeof w.example === 'string' ? w.example : '',
        level: w.level, custom: true, order: 0
      });
    });

    schema.LEVELS.forEach(function (level) {
      levelWords(data, level).forEach(function (e) {
        if (!isObj(e) || !nonEmpty(e.en) || !nonEmpty(e.ru)) return;
        push({
          id: builtinId(e), en: e.en, ru: e.ru,
          example: typeof e.example === 'string' ? e.example : '',
          level: level, custom: false, order: 0
        });
      });
    });

    return { cards: cards, byId: byId };
  }

  // Карточка с тем же normalizeWord(en); exceptId исключает редактируемое слово
  function findDuplicate(deck, en, exceptId) {
    var key = normalizeWord(en);
    if (!key || !deck || !Array.isArray(deck.cards)) return null;
    for (var i = 0; i < deck.cards.length; i++) {
      var c = deck.cards[i];
      if (exceptId !== undefined && c.id === exceptId) continue;
      if (normalizeWord(c.en) === key) return c;
    }
    return null;
  }

  // splitDuplicates(deck, items) → {fresh, dups}: dups — уже есть в колоде (where — найденная карточка),
  // fresh — остальные элементы как есть, порядок входа сохраняется.
  // Индекс normalizeWord(en) → первая карточка колоды строится один раз (та же семантика, что findDuplicate).
  function splitDuplicates(deck, items) {
    var fresh = [], dups = [];
    var index = new Map();
    (deck && Array.isArray(deck.cards) ? deck.cards : []).forEach(function (c) {
      var k = c ? normalizeWord(c.en) : '';
      if (k && !index.has(k)) index.set(k, c);
    });
    (Array.isArray(items) ? items : []).forEach(function (it) {
      var key = it ? normalizeWord(it.en) : '';
      var c = key ? index.get(key) : undefined;
      if (!c) { fresh.push(it); return; }
      dups.push({
        line: it.line, en: it.en, ru: it.ru,
        where: { id: c.id, en: c.en, ru: c.ru, level: c.level, custom: c.custom === true }
      });
    });
    return { fresh: fresh, dups: dups };
  }

  // Все id словаря data в порядке LEVELS / файла (совместимость с 1.1)
  function allBuiltinIds(data) {
    var out = [];
    schema.LEVELS.forEach(function (level) {
      levelWords(data, level).forEach(function (e) {
        if (isObj(e)) out.push(builtinId(e));
      });
    });
    return out;
  }

  return {
    normalizeWord: normalizeWord,
    slugify: slugify,
    builtinId: builtinId,
    buildDeck: buildDeck,
    findDuplicate: findDuplicate,
    splitDuplicates: splitDuplicates,
    allBuiltinIds: allBuiltinIds
  };
});
