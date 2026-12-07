// Сборка приложения: store, ctx (с колодой), таб-бар, баннеры, подписки, смена дня, речь, service worker,
// экспорт/импорт. Запускается последним.
(function (root) {
  'use strict';
  var D = root.Poliglot = root.Poliglot || {};
  var ui = D.ui = D.ui || {};
  if (!ui.platform) throw new Error('poliglot: ui/platform.js должен грузиться раньше ui/app.js');
  var h = ui.dom.h, icon = ui.dom.icon;
  var C = ui.components, P = ui.platform, R = ui.registry, router = ui.router;
  var HINT_KEY = D.schema.UI_KEYS.hideInstallHint;
  var FORM_PARTS = ['new', 'edit', 'bulk'];
  var DAY_START_HOUR = 0; // начало дня — локальная полночь (константа, в настройках не хранится)

  var storageInfo = null;
  var store = null;
  var loadInfo = { status: 'empty', readOnly: false, warnings: [] };
  var swWaiting = null;
  var dismissed = {};
  var dayWatch = null;
  var pendingRefresh = false;
  var quotaFailed = false; // последняя запись упала по переполнению — баннер, пока следующая не пройдёт
  var view = null;
  var tabbar = null;

  function now() { return new Date(); }
  function dayStartHour() { return DAY_START_HOUR; }
  function currentToday() { return D.dates.todayKey(now(), DAY_START_HOUR); }

  // ---------- запись ----------
  // write(mutator) → true, если изменение применено (при переполнении — применено в памяти)
  function write(mutator) {
    if (store.isReadOnly()) {
      C.toast(store.isUnavailable() ? 'Хранилище недоступно — правки отключены' : 'Только чтение: данные из более новой версии приложения', { tone: 'warn' });
      return false;
    }
    var r = store.update(mutator);
    if (r.ok) { setQuotaFailed(false); return true; }
    var e = r.error || {};
    if (isQuotaError(e)) {
      C.toast('Память браузера переполнена — изменения сохранены только до закрытия. Сделай экспорт.', { tone: 'danger', duration: 7000 });
      setQuotaFailed(true);
      return true;
    }
    C.toast('Не сохранилось: ' + (e.message || 'неизвестная ошибка'), { tone: 'danger' });
    return false;
  }

  function isQuotaError(e) { return !!e && (e.name === 'QuotaExceededError' || e.code === 22); }

  // Подписчики store уже перерисовали экран до возврата из update — при смене флага нужна ещё одна перерисовка
  function setQuotaFailed(v) {
    if (quotaFailed === v) return;
    quotaFailed = v;
    router.refresh();
  }

  // Ответ на дату экрана: если день сменился — перерисовка и тост
  function isCurrentDay(dateKey) {
    if (dateKey === currentToday()) return true;
    C.toast('Наступил новый день — экран обновлён', { tone: 'info' });
    router.refresh();
    return false;
  }

  function isFormRoute(route) {
    return (route.parts || []).some(function (p) { return FORM_PARTS.indexOf(p) >= 0; });
  }

  // Перерисовка по внешней причине (другая вкладка, смена дня, голоса речи): не ломаем ввод
  function safeRefresh() {
    var route = D.route.parseHash(router.currentHash());
    if (P.isEditing() || isFormRoute(route)) { pendingRefresh = true; return; }
    pendingRefresh = false;
    router.refresh();
  }

  // ---------- экспорт / импорт ----------
  function buildText(nowIso) {
    return D.backup.serializeBackup(D.backup.buildBackup(store.get(), { nowIso: nowIso, appVersion: D.version.APP_VERSION }));
  }

  function markExported(nowIso) {
    write(function (d) { d.meta.lastExportAt = nowIso; });
  }

  function exportBackup() {
    if (store.isReadOnly()) { C.toast('Экспорт отключён в режиме только чтения', { tone: 'warn' }); return Promise.resolve(); }
    var nowIso = now().toISOString();
    var name = D.backup.backupFileName(currentToday());
    var text = buildText(nowIso);
    return P.deliverFile({ name: name, mime: 'application/json', text: text, title: 'Резервная копия Poliglot' }).then(function (res) {
      if (res.method === 'share' || res.method === 'download') {
        markExported(nowIso);
        C.toast(res.method === 'share' ? 'Резервная копия сохранена' : 'Файл резервной копии скачан', {
          tone: 'success',
          action: res.method === 'download' ? { label: 'Не скачался?', onClick: function () { P.showTextFallback({ name: name, text: text }); } } : null
        });
      }
    });
  }

  // Экспорт текстом (ручной запасной путь)
  function exportAsText() {
    if (store.isReadOnly()) { C.toast('Экспорт отключён в режиме только чтения', { tone: 'warn' }); return; }
    var nowIso = now().toISOString();
    P.showTextFallback({ name: D.backup.backupFileName(currentToday()), text: buildText(nowIso) });
    markExported(nowIso);
  }

  // parseBackup не должен ронять обработчик: любое исключение → понятная ошибка
  function safeParse(text) {
    try { return D.backup.parseBackup(text); } catch (e) { return { ok: false, thrown: true, error: 'Файл повреждён или слишком сложный' }; }
  }

  // Превью в отдельном тике (после закрытия шторки): исключение → тост, а не тихий сбой
  function previewLater(res, sourceLabel) {
    setTimeout(function () {
      try { showImportPreview(res, sourceLabel); } catch (e) {
        if (root.console) root.console.error(e);
        C.toast('Не удалось показать импорт: ' + (e && e.message ? e.message : e), { tone: 'danger' });
      }
    }, 220);
  }

  function importBackup() {
    if (store.isReadOnly()) { C.toast('Импорт отключён в режиме только чтения', { tone: 'warn' }); return; }
    P.pickFile('.json,application/json').then(function (file) {
      if (!file) return null;
      if (file.size > D.schema.LIMITS.maxImportBytes) { C.toast('Файл больше 5 МБ — это не резервная копия Poliglot', { tone: 'danger' }); return null; }
      return P.readTextFile(file).then(function (text) {
        var res = safeParse(text);
        if (!res.ok) { importFailed(res.error); return null; }
        showImportPreview(res, 'Файл: ' + file.name);
        return null;
      });
    }).catch(function (e) { C.toast('Не удалось прочитать файл: ' + (e && e.message ? e.message : e), { tone: 'danger' }); });
  }

  function importFailed(msg) {
    C.sheet({
      title: 'Импорт невозможен',
      body: C.note(msg, { icon: 'alert', cls: 'note-danger' }),
      actions: function (close) { return [C.button('Понятно', { kind: 'primary', block: true, onClick: close })]; }
    });
  }

  // Импорт вставкой текста (запасной путь, если файл не выбирается): тот же parseBackup → превью → замена
  function importFromText() {
    if (store.isReadOnly()) { C.toast('Импорт отключён в режиме только чтения', { tone: 'warn' }); return; }
    var ta = C.textarea({ rows: 8, cls: 'mono', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', ariaLabel: 'Текст резервной копии', placeholder: '{"app": "poliglot", "kind": "backup", …}' });
    var err = h('p', { 'class': 'field-error', 'aria-live': 'polite' });
    C.sheet({
      title: 'Импорт из текста',
      body: [
        C.note('Вставь сюда содержимое файла резервной копии Poliglot (весь текст, от «{» до «}»).', { icon: 'info' }),
        h('div', { 'class': 'field' }, ta, err)
      ],
      actions: function (close) {
        return [
          C.button('Проверить', {
            kind: 'primary', block: true, icon: 'search',
            onClick: function () {
              var text = ta.value.trim();
              if (!text) { err.textContent = 'Вставь текст резервной копии'; ta.focus(); return; }
              var res = safeParse(text);
              if (!res.ok) {
                err.textContent = res.error;
                if (res.thrown) C.toast('Импорт невозможен: ' + res.error, { tone: 'danger' });
                return;
              }
              close();
              previewLater(res, 'Источник: вставленный текст');
            }
          }),
          C.button('Отмена', { kind: 'plain', block: true, onClick: close })
        ];
      }
    });
  }

  function showImportPreview(res, sourceLabel) {
    var s = res.summary;
    var cur = D.backup.summarizeState(store.get());
    // Пустая копия поверх непустых данных — явное предупреждение об обнулении
    var wipes = s.progress + s.words + s.days === 0 && cur.progress + cur.words + cur.days > 0;
    var rows = [
      C.row({ icon: 'target', tone: 'accent', title: 'Слов с прогрессом', detail: String(s.progress) }),
      C.row({ icon: 'words', tone: 'ink', title: 'Своих слов', detail: String(s.words) }),
      C.row({ icon: 'history', tone: 'gray', title: 'Дней занятий', detail: String(s.days) }),
      C.row({ icon: 'levels', tone: 'accent', title: 'Уровень', detail: s.level + ' · ' + (D.schema.RANKS[s.level] || '') })
    ];
    C.sheet({
      title: 'Импорт данных',
      body: [
        h('p', { 'class': 'sheet-text' }, sourceLabel),
        C.group({}, rows),
        wipes ? C.note('В копии нет данных — текущий прогресс будет обнулён', { icon: 'alert', cls: 'note-danger' }) : null,
        res.warnings.length ? C.note('Отброшено или исправлено записей: ' + res.warnings.length + '. Остальное будет загружено.', { icon: 'alert', cls: 'note-warn' }) : null,
        C.note('Текущие данные будут полностью заменены (без слияния). Перед заменой сохранится снимок текущих данных: импорт можно откатить в «Ещё» в течение ' + D.schema.PREIMPORT_TTL_DAYS + ' дней.', { icon: 'info' })
      ],
      actions: function (close) {
        return [
          C.button(wipes ? 'Всё равно заменить' : 'Заменить данные', {
            kind: 'danger', block: true, icon: 'upload',
            onClick: function () {
              close();
              var r = store.replaceAll(res.state, { reason: 'import' });
              if (r.ok) { loadInfo = { status: 'ok', readOnly: false, warnings: [] }; setQuotaFailed(false); C.toast('Данные импортированы', { tone: 'success' }); }
              else if (isQuotaError(r.error)) C.toast('Не хватает памяти браузера — импорт не выполнен, текущие данные не изменены', { tone: 'danger', duration: 6000 });
              else C.toast('Импорт не выполнен: ' + (r.error && r.error.message ? r.error.message : 'ошибка'), { tone: 'danger' });
            }
          }),
          C.button('Отмена', { kind: 'plain', block: true, onClick: close })
        ];
      }
    });
  }

  function restorePreimport() {
    C.confirm({
      title: 'Откатить импорт?',
      text: 'Вернутся данные, которые были до последнего импорта. Текущие данные будут заменены, а снимок после отката удалится.',
      confirmLabel: 'Откатить импорт',
      danger: true,
      onConfirm: function () {
        var r = store.restorePreimport();
        if (r.ok) { setQuotaFailed(false); C.toast('Импорт откатан', { tone: 'success' }); }
        else if (isQuotaError(r.error)) C.toast('Не хватает памяти браузера — откат не выполнен, снимок сохранён', { tone: 'danger', duration: 6000 });
        else C.toast('Не удалось откатить: ' + (r.error && r.error.message ? r.error.message : 'ошибка'), { tone: 'danger' });
      }
    });
  }

  // Копия повреждённых данных удаляется только когда файл точно у пользователя:
  //   share с успехом — сразу; download — после явного «Файл сохранён» в шторке
  function discardCorruptCopy(msg) {
    store.discardCorrupt();
    dismissed.load = true;
    C.toast(msg, { tone: 'success' });
    router.refresh();
  }

  function downloadCorrupt() {
    var c = store.readCorrupt();
    if (!c) { C.toast('Повреждённых данных не сохранено'); return Promise.resolve(); }
    var name = 'poliglot-corrupt-' + currentToday() + '.json';
    var text = c.raw;
    return P.deliverFile({ name: name, mime: 'application/json', text: text, title: 'Повреждённые данные Poliglot' }).then(function (res) {
      if (res.method === 'share') { discardCorruptCopy('Файл передан, копия в приложении удалена'); return; }
      if (res.method !== 'download') return;
      C.sheet({
        title: 'Файл сохранился?',
        body: C.note('Проверь «Загрузки» (или приложение «Файлы»): там должен быть «' + name + '». Копия в приложении удалится только после подтверждения.', { icon: 'info' }),
        actions: function (close) {
          return [
            C.button('Файл сохранён', { kind: 'primary', block: true, icon: 'check', onClick: function () { close(); discardCorruptCopy('Копия в приложении удалена'); } }),
            C.button('Не скачался — показать текст', { kind: 'secondary', block: true, icon: 'copy', onClick: function () { close(); setTimeout(function () { P.showTextFallback({ name: name, text: text }); }, 220); } }),
            C.button('Позже', { kind: 'plain', block: true, onClick: close })
          ];
        }
      });
    });
  }

  // ---------- баннеры ----------
  function hintHidden() {
    try { return storageInfo.adapter.getItem(HINT_KEY) === '1'; } catch (e) { return false; }
  }
  function hideHint() {
    try { storageInfo.adapter.setItem(HINT_KEY, '1'); } catch (e) { /* не критично */ }
    router.refresh();
  }
  function dismiss(key) { return function () { dismissed[key] = true; router.refresh(); }; }

  // Критичные — на каждом экране
  function globalBanners() {
    var out = [];
    if (!storageInfo.persistent) {
      out.push(C.banner({
        tone: 'danger', title: 'Прогресс не сохраняется',
        text: 'Хранилище браузера недоступно (приватный режим или запрет). Всё пропадёт после закрытия — сделай экспорт.'
      }));
    }
    if (store.isUnavailable()) {
      out.push(C.banner({
        tone: 'danger', title: 'Хранилище недоступно',
        text: 'Не удалось прочитать сохранённые данные. Чтобы не затереть их, правки отключены. Закрой приложение и открой снова.',
        actions: [{ label: 'Перезагрузить', onClick: function () { root.location.reload(); } }]
      }));
    } else if (store.isReadOnly()) {
      out.push(C.banner({
        tone: 'warn', title: 'Режим только чтения',
        text: 'Данные сохранены более новой версией Poliglot. Обнови приложение — до этого правки и экспорт отключены.',
        actions: P.canUseServiceWorker() ? [{ label: 'Проверить обновление', onClick: checkUpdate }] : null
      }));
    }
    if (quotaFailed) {
      out.push(C.banner({
        tone: 'danger', title: 'Изменения не сохраняются — память заполнена',
        text: 'Последние ответы есть только до закрытия приложения. Сделай экспорт.',
        actions: [{ label: 'Экспорт', kind: 'primary', onClick: exportBackup }]
      }));
    }
    return out.length ? h('div', { 'class': 'banners' }, out) : null;
  }

  function updateBanner() {
    if (!swWaiting) return null;
    return C.banner({
      tone: 'accent', icon: 'refresh', title: 'Доступна новая версия',
      text: 'Обновление займёт секунду, прогресс сохранится.',
      actions: [{ label: 'Обновить', kind: 'primary', onClick: function () { P.applyUpdate(); } }]
    });
  }

  function loadBanner() {
    var st = loadInfo.status;
    if (dismissed.load) return null;
    if (st === 'recovered') {
      return C.banner({
        tone: 'warn', title: 'Данные восстановлены из автокопии',
        text: 'Основные данные были повреждены. Последние ответы могли потеряться. Исходник можно скачать.',
        actions: [{ label: 'Скачать повреждённые', onClick: downloadCorrupt }], onClose: dismiss('load')
      });
    }
    if (st === 'corrupt') {
      return C.banner({
        tone: 'danger', title: 'Данные повреждены',
        text: 'Сохранённые данные не удалось прочитать — начат чистый лист. Скачай повреждённые данные, пока не начал заново.',
        actions: [{ label: 'Скачать повреждённые', onClick: downloadCorrupt }], onClose: dismiss('load')
      });
    }
    if (st === 'migrated') return C.banner({ tone: 'success', icon: 'check', title: 'Данные обновлены до новой версии', onClose: dismiss('load') });
    if (st === 'ok' && loadInfo.warnings && loadInfo.warnings.length) {
      return C.banner({
        tone: 'warn', title: 'Часть данных исправлена',
        text: 'Исправлено или отброшено записей: ' + loadInfo.warnings.length + '. Исходник сохранён.',
        actions: [{ label: 'Скачать исходник', onClick: downloadCorrupt }], onClose: dismiss('load')
      });
    }
    return null;
  }

  function installBanner() {
    if (P.isStandalone() || P.isFileProtocol() || hintHidden()) return null;
    return C.banner({
      tone: 'accent', icon: 'home', title: 'Установи на экран «Домой»',
      text: 'Так он работает офлайн, а прогресс хранится отдельно от Safari — ставь до начала занятий.',
      actions: [{ label: 'Как установить', href: '#/more' }], onClose: hideHint
    });
  }

  // Баннеры экрана: levels — все; learn — без подсказки установки
  function screenBanners(o) {
    var out = [updateBanner(), loadBanner()];
    if (o && o.install) out.push(installBanner());
    out = out.filter(Boolean);
    return out.length ? h('div', { 'class': 'banners' }, out) : null;
  }

  function checkUpdate() {
    P.checkForUpdate().then(function (has) {
      C.toast(has ? 'Найдена новая версия' : 'Установлена последняя версия');
      if (has) router.refresh();
    });
  }

  // ---------- таб-бар ----------
  function buildTabbar() {
    tabbar = document.getElementById('tabbar');
    if (!tabbar) return;
    var defs = R.tabs().map(function (s) { return { id: s.id, title: s.tabTitle || s.title, icon: s.icon }; });
    ui.dom.mount(tabbar, defs.map(function (t) {
      return h('a', {
        'class': 'tab', href: '#/' + t.id, data: { tab: t.id },
        on: {
          click: function () {
            // Повторный тап по активной вкладке — наверх
            if (root.location.hash === '#/' + t.id) root.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }
      }, h('span', { 'class': 'tab-icon' }, icon(t.icon), h('i', { 'class': 'tab-dot', 'aria-hidden': 'true' })), h('span', { 'class': 'tab-label' }, t.title));
    }));
  }

  function paintTabbar(route) {
    if (!tabbar) return;
    var active = R.isTab(route.section) ? route.section : 'more';
    Array.prototype.forEach.call(tabbar.children, function (a) {
      var on = a.dataset.tab === active;
      a.classList.toggle('is-active', on);
      a.classList.toggle('has-dot', a.dataset.tab === 'more' && !!swWaiting);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      a.setAttribute('aria-label', a.dataset.tab === 'more' && swWaiting ? 'Ещё — доступно обновление' : (a.textContent || ''));
    });
  }

  // ---------- рендер ----------
  function labelFor(hash) {
    if (!hash) return null;
    var r = D.route.parseHash(hash);
    var def = R.get(r.section);
    return def ? def.title : 'Назад';
  }

  function errorPage(ctx, e) {
    return C.page(ctx, {
      title: 'Ошибка',
      large: false,
      back: '#/learn',
      backLabel: 'Учить',
      body: [
        C.banner({ tone: 'danger', title: 'Экран не открылся', text: String(e && e.message ? e.message : e) }),
        C.linkButton('На главную', '#/learn', { kind: 'primary', block: true })
      ]
    });
  }

  function render(info) {
    if (info && info.routeChanged) C.closeAllSheets();
    var nowD = now();
    var state = store.get();
    var today = D.dates.todayKey(nowD, DAY_START_HOUR);
    var hash = router.currentHash();
    var route = D.route.parseHash(hash);
    var def = R.get(route.section) || R.get('learn');
    var back = D.route.parentRoute(hash);
    var ctx = {
      state: state,
      deck: D.deck.buildDeck(D.data || {}, state.words),
      today: today,
      now: nowD,
      route: route,
      hash: hash,
      store: store,
      nav: router.nav,
      refresh: router.refresh,
      ui: C,
      app: services,
      readOnly: store.isReadOnly(),
      routeChanged: !!(info && info.routeChanged),
      back: back,
      backLabel: labelFor(back),
      globalBanners: globalBanners()
    };
    var node;
    try { node = def.render(ctx); } catch (e) {
      if (root.console) root.console.error(e);
      node = errorPage(ctx, e);
    }
    ui.dom.mount(view, node);
    paintTabbar(route);
    document.title = def.id === 'learn' ? 'Poliglot' : def.title + ' · Poliglot';
    document.documentElement.classList.toggle('is-scrolled', root.scrollY > 40);
    if (dayWatch) dayWatch.setLast(today);
  }

  var services = {
    write: write,
    isCurrentDay: isCurrentDay,
    currentToday: currentToday,
    exportBackup: exportBackup,
    exportAsText: exportAsText,
    importBackup: importBackup,
    importFromText: importFromText,
    restorePreimport: restorePreimport,
    downloadCorrupt: downloadCorrupt,
    screenBanners: screenBanners,
    checkUpdate: checkUpdate,
    applyUpdate: function () { P.applyUpdate(); },
    loadInfo: function () { return loadInfo; },
    storageInfo: function () { return storageInfo; },
    hasUpdate: function () { return !!swWaiting; },
    installHintHidden: hintHidden,
    showInstallHint: function () {
      try { storageInfo.adapter.removeItem(HINT_KEY); } catch (e) { /* ignore */ }
      router.refresh();
    }
  };

  // ---------- запуск ----------
  // Встроено во фрейм чужого сайта (clickjacking)? Нет доступа к top — тоже фрейм
  function isFramed() {
    try { return root.top !== root.self; } catch (e) { return true; }
  }

  function framedStub() {
    var tb = document.getElementById('tabbar');
    if (tb) tb.hidden = true;
    ui.dom.mount(view, h('div', { 'class': 'fatal' },
      h('h1', null, 'Poliglot открыт внутри другой страницы'),
      h('p', null, 'Из соображений безопасности приложение работает только в отдельной вкладке или с экрана «Домой».')));
  }

  // Первый запуск (данных ещё нет) — начинаем с выбора уровня
  function firstRunRedirect() {
    if (loadInfo.status !== 'empty') return;
    try { root.history.replaceState(root.history.state, '', '#/levels'); } catch (e) { root.location.hash = '#/levels'; }
  }

  function boot() {
    view = document.getElementById('view');
    if (isFramed()) { framedStub(); return; }
    storageInfo = P.createStorage();
    store = D.store.createStore({ storage: storageInfo.adapter, now: function () { return new Date(); } });
    loadInfo = store.load();

    store.subscribe(function () {
      router.refresh();
      if (dayWatch) dayWatch.reschedule();
    });

    // Другая вкладка изменила данные
    root.addEventListener('storage', function (e) {
      if (e.key === null || e.key === D.schema.STORAGE_KEYS.state) {
        loadInfo = store.load();
        safeRefresh();
      }
    });

    dayWatch = P.watchDayChange(dayStartHour, function () { safeRefresh(); }, function () {
      // Возврат в приложение: обновить очередь «Учить» (могли подойти повторы)
      if (D.route.parseHash(router.currentHash()).section === 'learn') safeRefresh();
    });
    document.addEventListener('focusout', function () {
      setTimeout(function () { if (pendingRefresh && !P.isEditing()) safeRefresh(); }, 120);
    });
    root.addEventListener('hashchange', function () { pendingRefresh = false; P.speech.stop(); });

    root.addEventListener('scroll', function () {
      document.documentElement.classList.toggle('is-scrolled', root.scrollY > 40);
    }, { passive: true });

    P.watchViewport();
    P.watchKeyboard();
    P.requestPersist();
    P.registerServiceWorker({ onUpdate: function (reg) { swWaiting = reg; safeRefresh(); } });
    if (P.isStandalone()) document.documentElement.classList.add('is-standalone');

    // Речь: при появлении/пропаже голосов перерисовать «Учить» (кнопка произношения)
    P.speech.init(function () {
      var sec = D.route.parseHash(router.currentHash()).section;
      if (sec === 'learn' || sec === 'more') safeRefresh();
    });

    firstRunRedirect();
    buildTabbar();
    router.start(render);
  }

  ui.app = services;

  try {
    boot();
  } catch (e) {
    if (root.console) root.console.error(e);
    var v = document.getElementById('view');
    if (v) {
      ui.dom.clear(v);
      v.appendChild(h('div', { 'class': 'fatal' },
        h('h1', null, 'Poliglot не запустился'),
        h('p', null, String(e && e.message ? e.message : e))));
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
