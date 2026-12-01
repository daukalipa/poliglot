// Произношение: чистая логика выбора состояния кнопки. Адаптер speechSynthesis — в js/ui/platform.js.
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    P.speech = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // utterance.lang = LANG; голос (voice) явно не выставляется — часть голосов iOS молчит при явном выборе
  var LANG = 'en-US';
  var EN_RE = /^en([-_]|$)/i;

  function isEnglish(lang) {
    return typeof lang === 'string' && EN_RE.test(lang);
  }

  // support(hasApi, voices) → 'none' | 'loading' | 'ready'
  function support(hasApi, voices) {
    if (!hasApi) return 'none';
    if (!Array.isArray(voices) || voices.length === 0) return 'loading';
    for (var i = 0; i < voices.length; i++) {
      if (voices[i] && isEnglish(voices[i].lang)) return 'ready';
    }
    return 'none';
  }

  // Кнопка произношения видна при 'ready' и 'loading' (на части устройств голоса так и не «приходят»,
  // а speak с lang = en-US всё равно работает); скрыта только при 'none'
  function isUsable(status) { return status === 'ready' || status === 'loading'; }

  return { LANG: LANG, isEnglish: isEnglish, support: support, isUsable: isUsable };
});
