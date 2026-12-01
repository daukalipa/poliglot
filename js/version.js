// Версия приложения. Поднимать вместе с CACHE_VERSION в sw.js.
(function (root, factory) {
  'use strict';
  var v = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = v;
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    P.version = v;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  return { APP_VERSION: '1.0.0' };
});
