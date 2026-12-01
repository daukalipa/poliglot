// Платформа: адаптер localStorage (с откатом в память), смена дня, доставка файлов, service worker,
// режим standalone, клавиатура/visualViewport, постоянное хранилище, адаптер речи (произношение).
(function (root) {
  'use strict';
  var D = root.Poliglot = root.Poliglot || {};
  var ui = D.ui = D.ui || {};
  if (!ui.router) throw new Error('poliglot: ui/router.js должен грузиться раньше ui/platform.js');
  if (!D.swupdate) throw new Error('poliglot: lib/swupdate.js должен грузиться раньше ui/platform.js');
  var h = ui.dom.h;
  var C = ui.components;

  // ---------- хранилище ----------
  // → {adapter:{getItem,setItem,removeItem}, persistent:bool, error}
  function createStorage() {
    var probeKey = D.schema.STORAGE_KEYS.probe;
    try {
      var ls = root.localStorage;
      var mark = String(Date.now());
      ls.setItem(probeKey, mark);
      if (ls.getItem(probeKey) !== mark) throw new Error('Проверка чтения не прошла');
      ls.removeItem(probeKey);
      return {
        persistent: true,
        adapter: {
          getItem: function (k) { return ls.getItem(k); },
          setItem: function (k, v) { ls.setItem(k, v); }, // QuotaExceededError пробрасывается в store
          removeItem: function (k) { ls.removeItem(k); }
        }
      };
    } catch (e) {
      var mem = {};
      return {
        persistent: false,
        error: e && e.message ? e.message : String(e),
        adapter: {
          getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
          setItem: function (k, v) { mem[k] = String(v); },
          removeItem: function (k) { delete mem[k]; }
        }
      };
    }
  }

  // ---------- смена дня ----------
  // watchDayChange(getDayStartHour, onChange(newKey, oldKey), onWake()) — visibilitychange/focus/pageshow + таймер.
  // В Poliglot начало дня — константа 0 (локальная полночь), getDayStartHour всегда возвращает 0
  function watchDayChange(getDayStartHour, onChange, onWake) {
    var timer = null;
    var last = D.dates.todayKey(new Date(), getDayStartHour());
    function check(fromWake) {
      var key = D.dates.todayKey(new Date(), getDayStartHour());
      if (key !== last) { var old = last; last = key; onChange(key, old); }
      else if (fromWake && onWake) onWake();
      schedule();
    }
    function schedule() {
      if (timer) clearTimeout(timer);
      var ms = D.dates.msUntilNextDay(new Date(), getDayStartHour()) + 500;
      timer = setTimeout(function () { check(false); }, Math.min(ms, 2147483000));
    }
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') check(true); });
    root.addEventListener('focus', function () { check(true); });
    root.addEventListener('pageshow', function () { check(true); });
    schedule();
    return { check: check, reschedule: schedule, setLast: function (k) { last = k; } };
  }

  // ---------- окружение ----------
  function isStandalone() {
    return root.navigator.standalone === true ||
      (typeof root.matchMedia === 'function' && root.matchMedia('(display-mode: standalone)').matches);
  }

  function isTouch() { return (root.navigator.maxTouchPoints || 0) > 0; }

  function isFileProtocol() { return root.location.protocol === 'file:'; }

  function requestPersist() {
    try {
      if (root.navigator.storage && typeof root.navigator.storage.persist === 'function') {
        return root.navigator.storage.persist().catch(function () { return false; });
      }
    } catch (e) { /* нет API */ }
    return Promise.resolve(false);
  }

  // Высота видимой области (iOS-клавиатура) → CSS-переменные --vvh и --kb
  function watchViewport() {
    var vv = root.visualViewport;
    var rootEl = document.documentElement;
    function apply() {
      var hgt = vv ? vv.height : root.innerHeight;
      rootEl.style.setProperty('--vvh', Math.round(hgt) + 'px');
      rootEl.style.setProperty('--kb', Math.max(0, Math.round(root.innerHeight - hgt - (vv ? vv.offsetTop : 0))) + 'px');
    }
    if (vv) { vv.addEventListener('resize', apply); vv.addEventListener('scroll', apply); }
    root.addEventListener('resize', apply);
    apply();
  }

  // Пока поле ввода в фокусе — прячем таб-бар (иначе на iOS он прыгает над клавиатурой)
  function watchKeyboard() {
    var rootEl = document.documentElement;
    function isField(el) {
      return el && (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' ||
        (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|file|range)$/.test(el.type)));
    }
    document.addEventListener('focusin', function (e) { if (isField(e.target)) rootEl.classList.add('kb-open'); });
    document.addEventListener('focusout', function () {
      setTimeout(function () { if (!isField(document.activeElement)) rootEl.classList.remove('kb-open'); }, 50);
    });
  }

  function isEditing() {
    var el = document.activeElement;
    return !!(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') && el.type !== 'checkbox');
  }

  // ---------- файлы ----------
  function copyText(text) {
    if (root.navigator.clipboard && root.isSecureContext) {
      return root.navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
    }
    return Promise.resolve(false);
  }

  // Шторка с текстом файла для копирования (последний запасной путь)
  function showTextFallback(o) {
    var ta = C.textarea({ value: o.text, rows: 8, readOnly: true, cls: 'mono', ariaLabel: 'Содержимое файла' });
    C.sheet({
      title: o.name,
      body: [
        C.note('Выдели текст и скопируй его, затем сохрани в файл «' + o.name + '» (например, в Заметки или Файлы).', { icon: 'info' }),
        ta
      ],
      actions: function (close) {
        return [
          C.button('Скопировать', {
            kind: 'primary', block: true, icon: 'copy',
            onClick: function () {
              copyText(o.text).then(function (ok) {
                if (!ok) { ta.focus(); ta.select(); }
                C.toast(ok ? 'Скопировано' : 'Выделено — нажми «Скопировать» в меню');
              });
            }
          }),
          C.button('Закрыть', { kind: 'plain', block: true, onClick: close })
        ];
      }
    });
    return Promise.resolve({ method: 'text' });
  }

  function download(name, mime, text) {
    var blob = new Blob([text], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; // blob: URL создан нами, не пользовательские данные
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 60000);
  }

  // deliverFile({name, mime, text, title}) → Promise<{method:'share'|'download'|'text'|'cancelled'}>
  // Цепочка: navigator.share({files}) на touch → <a download> → текст для копирования
  function deliverFile(o) {
    var mime = o.mime || 'application/octet-stream';
    var file = null;
    try { file = new File([o.text], o.name, { type: mime }); } catch (e) { file = null; }
    var nav = root.navigator;
    if (file && isTouch() && typeof nav.share === 'function' && typeof nav.canShare === 'function') {
      var canShare = false;
      try { canShare = nav.canShare({ files: [file] }); } catch (e) { canShare = false; }
      if (canShare) {
        return nav.share({ files: [file], title: o.title || o.name }).then(function () {
          return { method: 'share' };
        }, function (err) {
          if (err && err.name === 'AbortError') return { method: 'cancelled' };
          return tryDownload(o, mime);
        });
      }
    }
    return tryDownload(o, mime);
  }

  function tryDownload(o, mime) {
    try {
      if (typeof Blob !== 'function' || !URL.createObjectURL) throw new Error('нет Blob');
      download(o.name, mime, o.text);
      return Promise.resolve({ method: 'download' });
    } catch (e) {
      return showTextFallback(o);
    }
  }

  // Чтение выбранного файла как текста
  function readTextFile(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.addEventListener('load', function () { resolve(String(r.result || '')); });
      r.addEventListener('error', function () { reject(r.error || new Error('Не удалось прочитать файл')); });
      r.readAsText(file, 'utf-8');
    });
  }

  // Выбор файла через скрытый <input type=file> → Promise<File|null>.
  // Есть событие cancel ('oncancel' in input) — отмена только по нему, эвристика фокуса не включается.
  // Нет cancel (старый iOS): после возврата фокуса и паузы PICK_CANCEL_MS слушатели фокуса снимаются, но промис
  // НЕ резолвится null — поздний change всё равно доставит файл. Висящий выбор закрывается (null) следующим pickFile.
  // Скрытый input удаляется при любом завершении, слушатели снимаются.
  var PICK_CANCEL_MS = 1500;
  var pendingPick = null; // finish() незавершённого выбора без cancel
  function pickFile(accept) {
    if (pendingPick) pendingPick(null);
    return new Promise(function (resolve) {
      var inp = h('input', { type: 'file', accept: accept, 'class': 'visually-hidden', 'aria-hidden': 'true', tabindex: '-1' });
      var hasCancel = 'oncancel' in inp;
      var done = false;
      var timer = null;
      function unwatch() {
        if (timer) { clearTimeout(timer); timer = null; }
        root.removeEventListener('focus', onReturn);
        document.removeEventListener('visibilitychange', onVisible);
      }
      function finish(file) {
        if (done) return;
        done = true;
        unwatch();
        if (pendingPick === finish) pendingPick = null;
        if (inp.parentNode) inp.parentNode.removeChild(inp);
        resolve(file || null);
      }
      function picked() { return inp.files && inp.files.length ? inp.files[0] : null; }
      // Окно снова активно: даём браузеру время доставить change (iOS присылает его позже focus).
      // Файл уже выбран — завершаем; иначе только перестаём следить за фокусом, change ждём дальше
      function onReturn() {
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () {
          timer = null;
          var f = picked();
          if (f) finish(f); else unwatch();
        }, PICK_CANCEL_MS);
      }
      function onVisible() { if (document.visibilityState === 'visible') onReturn(); }
      inp.addEventListener('change', function () { finish(picked()); });
      if (hasCancel) inp.addEventListener('cancel', function () { finish(null); });
      else pendingPick = finish;
      document.body.appendChild(inp);
      inp.click();
      if (hasCancel) return;
      // Слушатели — после открытия диалога, чтобы не поймать фокус от самого нажатия
      setTimeout(function () {
        if (done) return;
        root.addEventListener('focus', onReturn);
        document.addEventListener('visibilitychange', onVisible);
      }, 0);
    });
  }


  // ---------- речь (произношение) ----------
  // speech.init(onChange(status)), speech.available() → bool ('ready' или 'loading'), speech.status() → 'none'|'loading'|'ready',
  // speech.recheck(), speech.speak(text), speech.stop().
  // Правила iOS: speak — синхронно в обработчике тапа; utterance.lang = 'en-US', голос явно не выбирается
  // (часть голосов молчит при явном выборе); cancel() — только если speaking || pending;
  // ссылка на текущий utterance хранится здесь, иначе его соберёт GC и речь оборвётся.
  var speech = (function () {
    var synth = null;
    var current = null; // текущий SpeechSynthesisUtterance
    var status = 'none';
    var onChange = null;
    var inited = false;

    function voices() {
      try { return synth ? Array.prototype.slice.call(synth.getVoices() || []) : []; } catch (e) { return []; }
    }

    function recheck() {
      if (!synth) return status;
      var next = D.speech.support(true, voices());
      if (next !== status) {
        status = next;
        if (onChange) onChange(status);
      }
      return status;
    }

    function init(cb) {
      onChange = cb || null;
      if (inited) return status;
      inited = true;
      var has = !!(root.speechSynthesis && typeof root.SpeechSynthesisUtterance === 'function');
      if (!has) { status = D.speech.support(false, []); return status; }
      synth = root.speechSynthesis;
      status = D.speech.support(true, voices());
      if (typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', recheck);
      // Голоса на iOS приходят асинхронно — перепроверка по таймерам (и при рендере «Учить»)
      [250, 1000, 3000].forEach(function (ms) { setTimeout(recheck, ms); });
      // Уход в фон — замолчать
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') stop(); });
      root.addEventListener('pagehide', stop);
      return status;
    }

    function available() { return D.speech.isUsable(status); }

    function stop() {
      if (!synth) return;
      try { if (synth.speaking || synth.pending) synth.cancel(); } catch (e) { /* ignore */ }
      current = null;
    }

    function speak(text) {
      if (!synth || !text) return false;
      stop();
      var u = new root.SpeechSynthesisUtterance(String(text));
      u.lang = D.speech.LANG;
      u.rate = 0.9;
      function done() { if (current === u) current = null; }
      u.addEventListener('end', done);
      u.addEventListener('error', done);
      current = u;
      try { synth.speak(u); } catch (e) { current = null; return false; }
      return true;
    }

    return { init: init, available: available, status: function () { return status; }, recheck: recheck, speak: speak, stop: stop };
  })();

  // ---------- service worker ----------
  var swReg = null;
  var lastUpdateCheck = 0;
  var UPDATE_EVERY_MS = 3600000;
  var updateRequested = false; // «Обновить» нажато — SKIP_WAITING отправлен

  // Регистрация только при isSecureContext && протокол http(s); на file:// SW не используется
  function canUseServiceWorker() {
    return !!(root.isSecureContext && /^https?:$/.test(root.location.protocol) && 'serviceWorker' in root.navigator);
  }

  // registerServiceWorker({onUpdate(reg)}) — onUpdate, когда новая версия ждёт (waiting)
  function registerServiceWorker(o) {
    if (!canUseServiceWorker()) return;
    var sw = root.navigator.serviceWorker;
    var reloading = false;
    // Контроллер до подписки: при первой установке его нет, и clients.claim() даёт controllerchange,
    // на который перезагружаться не нужно (иначе лишний reload через 1–3 с после первого открытия)
    var hadController = !!sw.controller;
    sw.addEventListener('controllerchange', function () {
      var reload = D.swupdate.shouldReloadOnControllerChange({ hadController: hadController, updateRequested: updateRequested, reloading: reloading });
      hadController = true;
      if (!reload) return;
      reloading = true;
      root.location.reload();
    });
    sw.register('./sw.js').then(function (reg) {
      swReg = reg;
      lastUpdateCheck = Date.now();
      function notify() { if (reg.waiting && sw.controller && o.onUpdate) o.onUpdate(reg); }
      notify();
      reg.addEventListener('updatefound', function () {
        var nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', function () { if (nw.state === 'installed') notify(); });
      });
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible' && Date.now() - lastUpdateCheck > UPDATE_EVERY_MS) {
          lastUpdateCheck = Date.now();
          reg.update().catch(function () { /* офлайн */ });
        }
      });
    }).catch(function () { /* без SW приложение работает как обычная страница */ });
  }

  // Кнопка «Обновить» в баннере
  function applyUpdate() {
    if (swReg && swReg.waiting) {
      updateRequested = true;
      swReg.waiting.postMessage('SKIP_WAITING');
    } else root.location.reload();
  }

  function checkForUpdate() {
    if (!swReg) return Promise.resolve(false);
    lastUpdateCheck = Date.now();
    return swReg.update().then(function () { return !!swReg.waiting; }, function () { return false; });
  }

  ui.platform = {
    createStorage: createStorage,
    watchDayChange: watchDayChange,
    isStandalone: isStandalone,
    isTouch: isTouch,
    isFileProtocol: isFileProtocol,
    requestPersist: requestPersist,
    watchViewport: watchViewport,
    watchKeyboard: watchKeyboard,
    isEditing: isEditing,
    copyText: copyText,
    deliverFile: deliverFile,
    showTextFallback: showTextFallback,
    readTextFile: readTextFile,
    pickFile: pickFile,
    canUseServiceWorker: canUseServiceWorker,
    registerServiceWorker: registerServiceWorker,
    applyUpdate: applyUpdate,
    checkForUpdate: checkForUpdate,
    speech: speech
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
