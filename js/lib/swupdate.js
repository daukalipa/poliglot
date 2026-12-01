// Service worker: чистые решения жизненного цикла обновления (без navigator — состояние передаётся параметрами).
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var P = root.Poliglot = root.Poliglot || {};
    P.swupdate = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Перезагружать ли страницу на событие controllerchange.
  //   hadController   — у страницы уже был контролирующий SW до этого события;
  //   updateRequested — пользователь нажал «Обновить» (отправлен SKIP_WAITING);
  //   reloading       — перезагрузка уже запущена (повторные события игнорируются).
  // Первая установка SW (clients.claim() без прежнего контроллера) — НЕ повод перезагружаться:
  // страница и так загружена с сети той же версии.
  function shouldReloadOnControllerChange(o) {
    o = o || {};
    if (o.reloading) return false;
    if (o.updateRequested) return true;
    return !!o.hadController;
  }

  return { shouldReloadOnControllerChange: shouldReloadOnControllerChange };
});
