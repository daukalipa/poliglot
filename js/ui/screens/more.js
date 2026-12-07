// «Ещё»: свои слова, новых слов в день, направление карточек, резервные копии (экспорт/импорт файлом и текстом, откат импорта),
// сброс прогресса уровня, произношение (подсказка про беззвучный режим), установка, версия и обновление.
(function (root) {
  'use strict';
  var D = root.Poliglot = root.Poliglot || {};
  var ui = D.ui = D.ui || {};
  if (!ui.registry) throw new Error('poliglot: ui/registry.js должен грузиться раньше screens/more.js');
  var h = ui.dom.h;
  var C = ui.components;
  var NEW_PER_DAY = [0, 5, 10, 15, 20, 30, 50];

  function newPerDayOptions(current) {
    var r = D.schema.RANGES.newPerDay;
    var list = NEW_PER_DAY.slice();
    if (list.indexOf(current) < 0 && current >= r[0] && current <= r[1]) list.push(current);
    list.sort(function (a, b) { return a - b; });
    return list.map(function (v) { return { value: v, label: v === 0 ? 'Только повторы' : String(v) }; });
  }

  function corruptSubtitle(c, today) {
    var t = Date.parse(c.savedAt);
    var when = isNaN(t) ? '' : 'Сохранены ' + D.format.formatDateRu(D.dates.localKey(new Date(t)), { todayKey: today }) + '. ';
    return when + 'Копия удалится из приложения, когда файл будет сохранён';
  }

  // Сброс прогресса уровня: выбор уровня → подтверждение
  function resetLevel(ctx) {
    var stats = D.study.levelStats(ctx.deck, ctx.state.progress, ctx.today);
    C.sheet({
      title: 'Сбросить прогресс уровня',
      body: [
        h('p', { 'class': 'sheet-text' }, 'Слова выбранного уровня (и свои слова с этой меткой) снова станут новыми. Серия и журнал дней не меняются.'),
        C.group({}, D.schema.LEVELS.map(function (l) {
          var st = stats[l];
          return C.row({
            title: l + ' · ' + D.schema.RANKS[l],
            subtitle: st.started ? 'начато ' + st.started + ', выучено ' + st.learned : 'прогресса нет',
            cls: st.started ? null : 'is-muted',
            onClick: st.started ? function () { confirmReset(ctx, l, st); } : null,
            chevron: !!st.started
          });
        }))
      ],
      actions: function (close) { return [C.button('Отмена', { kind: 'plain', block: true, onClick: close })]; }
    });
  }

  function confirmReset(ctx, level, st) {
    C.closeAllSheets();
    setTimeout(function () {
      C.confirm({
        title: 'Сбросить ' + level + '?',
        text: 'Прогресс по ' + C.plural(st.started, ['слову', 'словам', 'словам']) + ' уровня ' + level + ' будет удалён. Отменить нельзя (кроме импорта из резервной копии).',
        confirmLabel: 'Сбросить прогресс', danger: true,
        onConfirm: function () {
          if (ctx.app.write(function (d) { d.progress = D.study.resetLevel(d.progress, ctx.deck, level); })) {
            C.toast('Прогресс ' + level + ' сброшен', { tone: 'success' });
          }
        }
      });
    }, 220);
  }

  function speechRow() {
    var st = ui.platform.speech.status();
    var detail = st === 'ready' ? 'доступно' : st === 'loading' ? 'загружается' : 'недоступно';
    return C.row({ icon: 'speaker', tone: st === 'ready' ? 'accent' : 'gray', title: 'Произношение', detail: detail });
  }

  function render(ctx) {
    var s = ctx.state.settings;
    var P = ui.platform;
    var app = ctx.app;
    var lastExport = ctx.state.meta.lastExportAt;
    var hasPre = ctx.store.hasPreimport();
    var corrupt = ctx.store.readCorrupt();
    var storageOk = app.storageInfo().persistent;
    var standalone = P.isStandalone();
    var swOn = P.canUseServiceWorker() && !!(root.navigator.serviceWorker && root.navigator.serviceWorker.controller);
    var ro = ctx.readOnly;
    function act(fn) { return ro ? null : fn; }

    var installSteps = [
      'Открой адрес приложения в Safari.',
      'Нажми «Поделиться» (квадрат со стрелкой вверх).',
      'Прокрути список вниз и выбери «На экран „Домой“» → «Добавить». Если пункта нет — внизу «Редактировать действия» и добавь его.',
      'Занимайся в установленном приложении: у Safari и у иконки разные хранилища, прогресс переносится только экспортом и импортом.'
    ];

    var body = [
      app.hasUpdate() ? C.banner({
        tone: 'accent', icon: 'refresh', title: 'Доступна новая версия',
        text: 'Обновление займёт секунду, прогресс сохранится.',
        actions: [{ label: 'Обновить', kind: 'primary', onClick: app.applyUpdate }]
      }) : null,
      C.group({ title: 'Слова' }, [
        C.row({ icon: 'words', tone: 'ink', title: 'Мои слова', detail: String(ctx.state.words.length), href: '#/words' }),
        C.row({ icon: 'levels', tone: 'accent', title: 'Уровень', detail: s.level + ' · ' + D.schema.RANKS[s.level], href: '#/levels' })
      ]),
      C.group({ title: 'Обучение', footer: 'Общий лимит новых слов на день, на всех уровнях. Повторы приходят всегда. Направление — какой язык на лицевой стороне карточки; прогресс общий.' }, [
        C.inlineField({
          icon: 'target', tone: 'accent', label: 'Новых в день',
          control: C.select({
            value: s.newPerDay, options: newPerDayOptions(s.newPerDay), disabled: ro, ariaLabel: 'Новых слов в день',
            onChange: function (v) {
              var n = parseInt(v, 10);
              if (!isFinite(n)) return;
              if (app.write(function (d) { d.settings.newPerDay = n; })) C.toast('Сохранено', { duration: 1200 });
            }
          })
        }),
        C.inlineField({
          icon: 'scroll', tone: 'ink', label: 'Направление карточек',
          control: C.select({
            value: s.direction === 'ru-en' ? 'ru-en' : 'en-ru', disabled: ro, ariaLabel: 'Направление карточек',
            options: [{ value: 'en-ru', label: 'EN → RU' }, { value: 'ru-en', label: 'RU → EN' }],
            onChange: function (v) {
              if (D.schema.DIRECTIONS.indexOf(v) < 0) return;
              if (app.write(function (d) { d.settings.direction = v; })) C.toast('Сохранено', { duration: 1200 });
            }
          })
        }),
        C.row({ icon: 'refresh', tone: 'red', title: 'Сбросить прогресс уровня', subtitle: 'С подтверждением', onClick: act(function () { resetLevel(ctx); }), chevron: !ro, cls: ro ? 'is-muted' : null })
      ]),
      C.group({ title: 'Произношение' }, [
        speechRow(),
        h('div', { 'class': 'row row-note' }, C.note('Если кнопка с динамиком молчит — выключи беззвучный режим (переключатель на боку iPhone) и прибавь громкость. Голос английский (США), он входит в iOS.', { icon: 'bell-off' }))
      ]),
      C.group({ title: 'Резервные копии', footer: 'Импорт заменяет все данные целиком. Файлы копий храни в «Файлах» или iCloud.' }, [
        C.row({ icon: 'history', tone: 'gray', title: 'Последний экспорт', detail: lastExport ? D.format.formatDateRu(D.dates.localKey(new Date(lastExport)), { todayKey: ctx.today }) : 'не было' }),
        C.row({ icon: 'download', tone: 'accent', title: 'Экспорт в файл', subtitle: D.backup.backupFileName(ctx.today), onClick: act(app.exportBackup), chevron: !ro, cls: ro ? 'is-muted' : null }),
        C.row({ icon: 'copy', tone: 'accent', title: 'Экспорт текстом', subtitle: 'Если файл не сохраняется', onClick: act(app.exportAsText), chevron: !ro, cls: ro ? 'is-muted' : null }),
        C.row({ icon: 'upload', tone: 'ink', title: 'Импорт из файла', subtitle: 'Замена всех данных, до 5 МБ', onClick: act(app.importBackup), chevron: !ro, cls: ro ? 'is-muted' : null }),
        C.row({ icon: 'file', tone: 'ink', title: 'Импорт из текста', subtitle: 'Вставить содержимое файла копии', onClick: act(app.importFromText), chevron: !ro, cls: ro ? 'is-muted' : null }),
        hasPre ? C.row({ icon: 'history', tone: 'red', title: 'Откатить импорт', subtitle: 'Вернуть данные до последнего импорта (снимок хранится ' + D.schema.PREIMPORT_TTL_DAYS + ' дней)', onClick: act(app.restorePreimport), chevron: !ro, cls: ro ? 'is-muted' : null }) : null,
        corrupt ? C.row({ icon: 'alert', tone: 'red', title: 'Скачать повреждённые данные', subtitle: corruptSubtitle(corrupt, ctx.today), onClick: app.downloadCorrupt, chevron: true }) : null
      ]),
      C.group({ title: 'Установка на iPhone' }, [
        C.row({ icon: 'home', tone: standalone ? 'accent' : 'gray', title: standalone ? 'Установлено на экран «Домой»' : 'Открыто во вкладке браузера', subtitle: standalone ? 'Работает офлайн как приложение' : 'Лучше установить — так данные надёжнее' }),
        standalone ? null : h('ol', { 'class': 'steps' }, installSteps.map(function (t) { return h('li', null, t); })),
        !standalone && !P.isFileProtocol() && app.installHintHidden() ? C.row({ icon: 'info', tone: 'gray', title: 'Показать подсказку на «Уровнях»', onClick: app.showInstallHint, chevron: true }) : null
      ]),
      C.group({ title: 'О приложении' }, [
        C.row({ leading: h('span', { 'class': 'row-icon tone-accent' }, C.shuriken()), title: 'Poliglot', detail: 'версия ' + D.version.APP_VERSION }),
        C.row({ icon: storageOk ? 'check' : 'alert', tone: storageOk ? 'accent' : 'red', title: 'Хранилище', detail: storageOk ? 'на устройстве' : 'только в памяти' }),
        C.row({ icon: 'refresh', tone: 'gray', title: 'Офлайн-режим', detail: swOn ? 'включён' : (P.canUseServiceWorker() ? 'после перезапуска' : 'недоступен здесь') }),
        P.canUseServiceWorker() ? (app.hasUpdate()
          ? C.row({ icon: 'download', tone: 'accent', title: 'Обновить до новой версии', onClick: app.applyUpdate, chevron: true, cls: 'row-accent' })
          : C.row({ icon: 'download', tone: 'gray', title: 'Проверить обновление', onClick: app.checkUpdate, chevron: true })) : null
      ]),
      h('p', { 'class': 'app-footer' }, 'Poliglot ' + D.version.APP_VERSION + ' · данные только на этом устройстве')
    ];

    return C.page(ctx, { title: 'Ещё', body: body, cls: 'page-more' });
  }

  ui.registry.register({ id: 'more', title: 'Ещё', icon: 'more', tab: true, order: 30, render: render });
})(typeof globalThis !== 'undefined' ? globalThis : this);
