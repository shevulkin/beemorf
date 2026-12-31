/*
 * BeeMorf: застосунок в одній сторінці. Маршрути в хеші адреси (#/...), тож
 * сервер не потребує правил переписування для сторінок, і той самий код працює
 * і в /beemorf/ локально, і в корені beemorf.medoizhka.com.
 *
 * Два режими інтерфейсу (налаштовується в профілі):
 *   простий - для користувача: фото → точки → результат із поясненням; лише основні поля;
 *   повний  - для селекціонера: усі поля методики, вимірювання тіла, ДНК, висновок, подання в базу.
 */
(function () {
  'use strict';
  var $view = document.getElementById('view');
  var $nav = document.getElementById('nav');
  var S = { me: null, google: false, limits: {}, forms: null, notice: null, installEvt: null, editor: null };

  // ───────────────────────────────────────────── утиліти ───
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /* Мова інтерфейсу: українська або англійська. Вибір з перемикача (localStorage), інакше за мовою браузера.
     Числа форматуються за мовою (кома або крапка). L('укр', 'eng') повертає рядок поточною мовою. */
  // Багатомовність відкладено (Євген, 21.12.2026): поки лише українська. Англійські рядки в L() лишаються заготовкою.
  var LANG = 'uk';
  document.documentElement.lang = LANG;
  function L(uk, en) { return LANG === 'en' ? en : uk; }
  function setLang(l) { try { localStorage.setItem('bm-lang', l); } catch (e) {} location.reload(); }
  function fmt(v, n) {
    if (v == null || v === '') return '–';
    var x = Number(v);
    if (isNaN(x)) return esc(v);
    return x.toLocaleString(LANG === 'en' ? 'en-GB' : 'uk-UA', { useGrouping: false, minimumFractionDigits: n || 0, maximumFractionDigits: n == null ? 3 : n });
  }
  var SW_PENDING = false, DIRTY = false, PICKING = 0;
  function toast(msg, err) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.className = ''; }, err ? 5000 : 2500);
  }
  function fail(e) {
    if (e && e.status === 403 && e.code === 'tier') { if (S.tier) S.tier.requested = !!(e.data && e.data.requested); proPop(e.data && e.data.feature); return; }
    if (e && e.status === 401) { S.me = null; nav(); location.hash = '#/login'; if (e.message) toast(e.message, true); return; }
    toast(e && e.message ? e.message : 'Помилка', true);
  }
  function set(html) { $view.innerHTML = html; helpI($view); document.body.classList.toggle('pg-login', !!$view.querySelector('.btn-login')); document.body.classList.toggle('pg-center', !!$view.querySelector('.hero-top, .gate-hero')); window.scrollTo(0, 0); }
  /* 1.49.0 (Євген: «текст заховати, поки не натиснув почитати»): підказки під полями форм і підзаголовок під h1
     згортаються в «i» біля підпису; натискання показує той самий текст. Підказки з посиланнями чи кнопками лишаються як є. */
  function helpI(root) {
    var mk = function (host, t, ttl) { var b = document.createElement('button'); b.type = 'button'; b.className = 'hd-i'; b.setAttribute('data-hdi', 'note');
      b.setAttribute('data-ttl', ttl); b.setAttribute('data-t', t); b.setAttribute('aria-label', 'Пояснення'); b.textContent = 'i'; host.appendChild(document.createTextNode(' ')); host.appendChild(b); };
    root.querySelectorAll('.field > .help, .field > .help.small').forEach(function (h) {
      if (h.hidden || h.id || h.querySelector('a,button,input,select,b,strong') || !h.textContent.trim()) return;
      var f = h.parentNode, lb = f.querySelector('label'); if (!lb) return;
      mk(lb, h.textContent.trim(), (lb.textContent || 'Пояснення').trim().slice(0, 60)); h.hidden = true; });
    var h1 = root.querySelector('h1'), p = h1 && h1.nextElementSibling;
    if (p && p.tagName === 'P' && /\bmuted\b/.test(p.className) && !p.querySelector('a,button,input,b') && p.textContent.length < 300) { mk(h1, p.textContent.trim(), h1.textContent.trim()); p.hidden = true; }
  }
  function qs(sel, root) { return (root || $view).querySelector(sel); }
  /* Дати: у базі UTC, показуємо в часі пристрою; формат за мовою сайту. */
  function utcDate(s) { return s ? new Date(String(s).replace(' ', 'T') + (/Z$|[+-]\d\d:?\d\d$/.test(s) ? '' : 'Z')) : null; }
  function fmtDay(s) { var d = /^\d{4}-\d{2}-\d{2}$/.test(s || '') ? new Date(s + 'T12:00:00') : utcDate(s); return d && !isNaN(d) ? d.toLocaleDateString(LANG === 'en' ? 'en-GB' : 'uk-UA') : ''; }
  function fmtWhen(s) { var d = s instanceof Date ? s : utcDate(s); return d && !isNaN(d) ? d.toLocaleString(LANG === 'en' ? 'en-GB' : 'uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; }
  /* Поля, які сервер пише функцією now() (київський час без позначки поясу: вхід, запити на доступ, журнал адмінки),
     показуємо як є, без перерахунку з UTC. */
  function kyivWhen(s) { var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s || ''); return m ? m[3] + '.' + m[2] + '.' + m[1] + ', ' + m[4] + ':' + m[5] : ''; }
  function localDay() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || $view).querySelectorAll(sel)); }
  function on(sel, ev, fn, root) { qsa(sel, root).forEach(function (el) { el.addEventListener(ev, fn); }); }
  function formData(form) {
    var o = {};
    qsa('[name]', form).forEach(function (el) {
      if (el.type === 'checkbox') o[el.name] = el.checked ? 1 : 0; else o[el.name] = el.value;
    });
    return o;
  }
  function download(name, mime, data) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function confirmDlg(text) { return Promise.resolve(window.confirm(text)); }
  // 1.45.2 (Євген, 30.12): повний режим лише для лабораторії (і прихованої ролі «Селекціонер»); Користувачу - завжди простий.
  var full = function () { return S.me && isPro() && (FAKE_UI || S.me.ui_mode) === 'full'; };
  var specialist = function () { return !!(S.me && ['scientist', 'expert', 'admin'].indexOf(role()) >= 0); };   // 1.44.0: лабораторія й адміністратор
  /* 1.44.0 (Євген, 29.12): кубітальний індекс - одна шкала, коефіцієнт a/b. Відсотки (за Алпатовим) - лише з особистою
     галочкою в «Налаштуваннях», у дужках: «2,58 (38,7 %)». Офіційні бланки за наказом 234 - у відсотках, як у наказі. */
  var pctOn = function () { try { return localStorage.getItem('bm-pct' + (S.me ? '-' + S.me.id : '')) === '1'; } catch (e) { return false; } };
  var pctTxt = function (alp, d) { return pctOn() && alp != null && isFinite(alp) ? ' (' + fmt(alp, d == null ? 1 : d) + ' %)' : ''; };
  // ?bmtest&bmrole=amateur - лише вигляд інтерфейсу для перевірки (сервер права перевіряє сам).
  var FAKE_UI = /[?&]bmtest\b/.test(location.search) && (location.search.match(/[?&]bmui=(\w+)/) || [])[1];
  var FAKE_ROLE = /[?&]bmtest\b/.test(location.search) && (location.search.match(/[?&]bmrole=(\w+)/) || [])[1];
  var role = function () { return S.me ? (FAKE_ROLE || S.me.role) : null; };
  /* 1.50.0 (Євген: «Pro напишемо просто»; заявку подають, підтверджує адміністратор): закрите в базовій версії видно з позначкою Pro,
     натискання відкриває вікно з тим, що дає Pro, і заявкою (телефон і навіщо - необовʼязково). Перевіряє сервер (Tier.php). */
  function locked(f) { return !!(S.me && S.tier && S.tier.locked.indexOf(f) >= 0); }
  function proTag() { return ' <span class="pro-tag">Pro</span>'; }
  function proBtn(label, f) { return '<button type="button" class="btn" data-pro="' + (f || '') + '">' + label + proTag() + '</button>'; }
  function proPop(f) {
    var t = S.tier || { names: {}, locked: [] }, names = t.locked.map(function (k) { return t.names[k]; }).filter(Boolean);
    var h = '<p>' + (f && t.names[f] ? '<b>' + esc(t.names[f]) + '</b> - у версії Pro.' : 'У версії Pro є більше.') + ' Pro відкриває адміністратор після заявки.</p>' +
      (names.length ? '<ul class="pro-list">' + names.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' : '');
    if (!t.requested && t.rejected) h += '<div class="callout">Попередню заявку відхилено ' + esc(String(t.rejected).slice(0, 10)) + '. Можна подати ще раз.</div>';
    if (t.requested) h += '<div class="callout info"><b>Заявку надіслано.</b> Адміністратор відповість, щойно розгляне. Повторно подавати не треба.</div>';
    else h += '<form id="pro-f"><div class="field"><label>Телефон (необовʼязково)</label><input name="phone" maxlength="40" inputmode="tel" autocomplete="tel"></div>' +
      '<div class="field"><label>Навіщо Pro (необовʼязково)</label><textarea name="why" maxlength="400" rows="2"></textarea></div>' +
      '<div class="btns"><button class="btn primary" type="submit">Подати заявку</button></div></form>';
    alertBox('Pro', h);
    var fm = qs('#pro-f'); if (!fm) return;
    fm.addEventListener('submit', function (e) { e.preventDefault(); var v = formData(fm), b = fm.querySelector('button'); b.disabled = true;
      var note = [v.phone ? 'Телефон: ' + v.phone : '', v.why || ''].filter(Boolean).join('. ');
      BMApi.post('/access/request', { note: note }).then(function () { if (S.tier) S.tier.requested = true; fm.outerHTML = '<div class="callout info"><b>Заявку надіслано.</b> Адміністратор відповість, щойно розгляне.</div>'; })
        .catch(function (er) { b.disabled = false; fail(er); }); });
  }
  var isPro = function () { return ['pro', 'scientist', 'expert', 'admin'].indexOf(role()) >= 0; };
  var isExpert = function () { return ['expert', 'admin'].indexOf(role()) >= 0; };
  var isStaff = function () { return ['scientist', 'expert', 'admin'].indexOf(role()) >= 0; };
  var isAdmin = function () { return role() === 'admin'; };
  var STATUS = { draft: ['чернетка', ''], submitted: ['на рецензії', 'warn'], approved: ['затверджено', 'ok'], rejected: ['повернуто', 'bad'] };
  var WSTATUS = { 'new': ['не розпізнано', ''], marked: ['розпізнано', 'ok'], checked: ['перевірено керівником', 'ok'] };
  function badge(map, k) { var v = map[k] || [k, '']; return '<span class="badge ' + v[1] + '">' + esc(v[0]) + '</span>'; }

  // ───────────────────────────────────────────── маршрути ───
  var routes = [
    [/^\/?$/, home],
    [/^\/quick$/, quick],
    [/^\/proboscis$/, needUser(proboscisPage)],
    [/^\/login$/, login],
    [/^\/help$/, help],
    [/^\/signed-in$/, function () { set('<div class="card"><h1>Вхід виконано</h1><p>Закрийте цю вкладку й поверніться на попередню: збереження продовжиться саме, фото й точки там на місці.</p><p><a href="#/cabinet">Або відкрити кабінет тут</a></p></div>'); try { window.close(); } catch (e) {} }],
    [/^\/terms$/, termsPage],
    [/^\/criteria$/, criteria],
    [/^\/cabinet$/, needUser(cabinet)],
    [/^\/settings$/, needUser(settingsPage)],
    [/^\/apiary\/(-?\d+)$/, needUser(apiary)],
    [/^\/colony\/(-?\d+)$/, needUser(colony)],
    [/^\/sample\/(-?\d+)(?:\/(\w+))?$/, needUser(sample)],
    [/^\/outbox$/, needUser(outboxPage)],
    [/^\/wing\/(\d+)$/, needUser(wingPage)],
    [/^\/print\/(\d+)$/, needUser(printPage)],
    [/^\/blank$/, blankForm],
    [/^\/review$/, needUser(review)],
    [/^\/orders$/, needUser(orders)],
    [/^\/orders\/new$/, needUser(labNew)],
    [/^\/orders\/archive$/, needUser(archivePage)],
    [/^\/labels\/(\d+)$/, needUser(labelsPage)],
    [/^\/orders\/(\d+)\/doc$/, needUser(labDocPage)],
    [/^\/r\/([A-Za-z0-9_-]{43})$/, resultPage],
    [/^\/order\/(\d+)$/, needUser(orderPage)],
    [/^\/form\/(\w+)$/, needUser(formBlank)],
    [/^\/docs(?:\/(\w+))?$/, needUser(docs)],
    [/^\/profile$/, needUser(profile)],
    [/^\/logout$/, logout],
    [/^\/admin(?:\/(\w+))?$/, needUser(admin)]
  ];
  /* Вхід одним натисканням: кнопка веде одразу на вибір облікового запису Google (prompt=select_account),
     без проміжної сторінки «Вхід». Сторінка «Вхід» лишається для помилок і коли Google ще не налаштовано. */
  function loginHref() { return S.google ? BMApi.base + 'auth/google' : '#/login'; }
  function gBtn(txt, cls) { return '<a class="btn ' + (cls || 'primary') + ' big g-btn" href="' + loginHref() + '">' + (S.google ? '<span class="g-ic">' + googleIcon() + '</span>' : '') + esc(txt || 'Увійти через Google') + '</a>'; }
  /* Для гостя під час закритого тесту: що таке BeeMorf і що він уміє (лише те, що справді вміє), приклад крила з точками,
     і кнопка входу видна одразу без прокручування. */
  // Горизонтальний логотип для головної, сторінки гостя й друку (світла й темна тема)
  function heroLogo() {
    var b = BMApi.base + 'assets/brand/';
    // підпис логотипа мовою сторінки: «Морфометрія бджоли» або «Honey bee morphometrics»
    var en = (document.documentElement.lang || 'uk').slice(0, 2) === 'en', sx = en ? '-en' : '';
    return '<img class="hero-logo lg-l" src="' + b + 'logo' + sx + '.svg" alt="' + (en ? 'BeeMorf: honey bee morphometrics' : 'BeeMorf: морфометрія бджоли') + '" width="400" height="207">' +
      '<img class="hero-logo lg-d" src="' + b + 'logo-dark' + sx + '.svg" alt="" width="400" height="207">';
  }
  // 1.50.0 (Євген: «зробимо вже як бойовий… написи «закрите тестування» не подобаються»): гостеві замість бежевого рядка - одна кнопка входу.
  function loginBtn() { return '<a class="btn primary big btn-login" href="' + loginHref() + '">' + (S.google ? googleIcon() + ' ' : '') + 'Увійти через Google</a>'; }
  function gatePitch() {
    // 1.25.1: логотип уже в шапці, вхід один («Увійти» в меню), тому тут лише заголовок, одне речення й рядок про тест.
    return '<section class="hero hero-top gate-hero"><h1>Морфометрія бджоли за фото крила</h1>' +
      '<div class="btns hero-act">' + loginBtn() + '</div></section>' +
      // 1.49.5 (Євген): гостеві - заголовок, рядок про вхід і чотири піктограми; ні крила, ні «Почитати».
      icoFlow();
  }
  function gateDemo() {
    var c = qs('#gate-demo'), D = window.BMWing && BMWing.DEMO;
    if (!c || !D) return;
    var it = { id: 0, file: D.file, src: BMApi.base + 'assets/demo/AT-0001-031-003678-R.png', st: 'ok', landmarks: D.landmarks.slice(), w: D.width, h: D.height, demo: true };
    try { it.r = BMWing.compute(it.landmarks); } catch (e) {}
    figure(c, it, 560);
  }
  /* Екран закритого тесту: гість - про сайт і вхід; увійшов - попросити доступ; запит надіслано - чекати. */
  function accessGate() {
    var u = S.me;
    if (!u) { set(gatePitch()); gateDemo(); return; }
    var h = '<h1>Доступ до BeeMorf</h1><div class="card">' +
      '<p>Доступ відкриває адміністратор. Напишіть коротко про себе, і ми відповімо.</p>';
    if (u.access === 'rejected') h += '<div class="callout">Попередній запит на доступ відхилено' + (u.access_rejected_at ? ' ' + esc(u.access_rejected_at.slice(0, 16)) : '') +
      '. Якщо щось змінилось, напишіть коротко про себе й попросіть ще раз.</div>' + accForm('Попросити доступ ще раз');
    else if (u.access_requested_at && u.access_note == null) h += '<div class="callout info"><b>Запит отримано</b> ' + esc(u.access_requested_at.slice(0, 16)) +
      '. Щоб адміністраторові було легше вирішити, напишіть коротко про себе.</div>' + accForm('Надіслати');
    else if (u.access_requested_at) h += '<div class="callout info"><b>Запит надіслано</b> ' + esc(u.access_requested_at.slice(0, 16)) +
      '. Доступ відкриється, щойно адміністратор його схвалить. Зайдіть сюди пізніше.</div>';
    else h += accForm('Попросити доступ');
    if (u) h += '<p class="small muted">Ви увійшли як ' + esc(u.email) + '. <a href="#/logout">Вийти</a></p>';
    set(h + '</div><p class="muted small"><a href="' + PUB('') + '">На головну</a> · <a href="' + PUB('help') + '">Довідка</a></p>');
    var f = qs('#acc-f');
    if (f) f.addEventListener('submit', function (e) {
      e.preventDefault();
      BMApi.post('/access/request', formData(f)).then(function () { return loadMe(); }).then(function () { toast('Запит надіслано'); accessGate(); }).catch(fail);
    });
  }
  function accForm(btn) {
    return '<form id="acc-f" class="form"><div class="field"><label>Коротко про себе <span class="unit">необовʼязково</span></label>' +
      '<textarea name="note" maxlength="500" rows="3" placeholder="Наприклад: пасічник, 40 сімей, Полтавська область; або: кафедра бджільництва"></textarea></div>' +
      '<div class="btns"><button class="btn primary big">' + esc(btn) + '</button></div></form>';
  }
  function needUser(fn) {
    return function () {
      var args = arguments;
      if (!S.me) { location.hash = '#/login'; return; }
      return fn.apply(null, args);
    };
  }
  /* Публічні сторінки мають справжні адреси (/quick, /help, /criteria) для пошуковиків;
     особисті розділи живуть за # і не індексуються. Список публічних адрес - app/Core/Seo.php. */
  var PUBLIC = ['', 'quick', 'help', 'criteria', 'terms'];
  var TITLES = { '': 'BeeMorf: морфологія медоносної бджоли і визначення раси онлайн', quick: 'Морфометрія крила за фото | BeeMorf',
    help: 'Довідка | BeeMorf', criteria: 'Параметри і джерела норм | BeeMorf', terms: 'Умови користування | BeeMorf' };
  function PUB(p) { return BMApi.base + p; }
  function go(p) { history.pushState(null, '', PUB(p)); route(); }
  function curPath() {
    if (/^#\//.test(location.hash)) return location.hash.replace(/^#/, '');
    var p = location.pathname.slice(BMApi.base.length - (BMApi.base.charAt(BMApi.base.length - 1) === '/' ? 1 : 0));
    return (p.replace(/\/+$/, '') || '/') + location.search;
  }
  // Клік по публічній адресі або по #-посиланню, коли ми на публічній адресі: без перезавантаження сторінки.
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest('a[href]'); if (!a || a.target || a.hasAttribute('download')) return;
    var href = a.getAttribute('href');
    if (href.charAt(0) === '#' && href.charAt(1) === '/') {
      if (location.pathname !== BMApi.base && location.pathname + '/' !== BMApi.base) { e.preventDefault(); history.pushState(null, '', BMApi.base + href); route(); }
      return;
    }
    if (a.origin !== location.origin || a.pathname.indexOf(BMApi.base.replace(/\/$/, '')) !== 0) return;
    var rel = a.pathname.slice(BMApi.base.length).replace(/\/$/, '');
    if (PUBLIC.indexOf(rel) < 0) return;
    e.preventDefault(); history.pushState(null, '', PUB(rel)); route(); window.scrollTo(0, 0);
  });
  // 1.48.0: «Назад» при відкритому вікні лише закриває вікно, сторінку не перебудовуємо (інакше зникало й вікно під ним).
  window.addEventListener('popstate', function () { if (OP_DLG || OP_BACK) { OP_BACK = 0; return; } route(); });
  function route() {
    // Нова версія сайту чекала, поки користувач закінчить: перехід на іншу сторінку - зручний момент оновитись.
    if (SW_PENDING && !(Q.items.length || S.editor)) { location.reload(); return; }
    DIRTY = false;
    if (S.editor) { S.editor.destroy(); S.editor = null; }
    var h = curPath();
    var pub = h.split('?')[0].replace(/^\//, '');
    document.title = TITLES[pub] || (PUBLIC.indexOf(pub) < 0 ? 'BeeMorf' : document.title);
    var path = h.split('?')[0];
    var query = {};
    (h.split('?')[1] || '').split('&').forEach(function (kv) { if (kv) { var p = kv.split('='); query[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); } });
    S.query = query;
    nav(path);
    // Закритий тест: без схвалення відкриті головна, довідка, критерії, вхід і вихід. Дані однаково захищає сервер.
    var sect = path.replace(/^\//, '').split('/')[0];
    if (S.closed && !S.access && ['', 'login', 'logout', 'help', 'criteria', 'terms', 'r'].indexOf(sect) < 0 && !(sect === 'quick' && S.guestSingle)) { accessGate(); $view.focus({ preventScroll: true }); return; }
    for (var i = 0; i < routes.length; i++) {
      var m = path.match(routes[i][0]);
      if (m) { routes[i][1].apply(null, m.slice(1)); $view.focus({ preventScroll: true }); return; }
    }
    set('<h1>Сторінку не знайдено</h1><p><a href="' + PUB('') + '">На головну</a></p>');
  }

  function nav(path) {
    path = path || location.hash.replace(/^#/, '').split('?')[0];
    /* 1.26.0: на виду 4–5 головних пунктів, решта в «Ще» (на телефоні підписи більше не обрізаються). */
    var items = [[PUB('quick'), L('Крило', 'Wing')]], more = [];
    if (S.me) {
      items.push(['#/proboscis', locked('traits') ? '<span>Хоботок<span class="pro-tag">Pro</span></span>' : 'Хоботок']);
      items.push(['#/cabinet', 'Кабінет']);
      if (isStaff()) (window.innerWidth < 700 ? more : items).push(['#/orders', 'Замовлення']);   // на телефоні 5 пунктів, щоб підписи не обрізались
      if (isStaff()) more.push(['#/docs', 'Документи']);   // 1.45.1: бланки наказу 234 - для лабораторії, пасічникові зайве
      if (isExpert()) more.push(['#/review', 'Рецензії']);
      if (isAdmin()) more.push([S.accPending ? '#/admin/overview' : '#/admin', '<span class="nav-b">Адміністрування' +
        (S.accPending ? '<b class="nav-cnt" title="Запити на доступ">' + S.accPending + '</b>' : '') + '</span>']);
      more.push(['#/settings', 'Налаштування']);
      if (isStaff() || OUTN || OUTREJ || OUTWAIT) more.push(['#/outbox', 'Чекає надсилання']);   // пасічникові - лише коли щось справді чекає
      more.push([PUB('help'), 'Довідка']);
      if (!standalone()) more.push(['#install', 'Встановити застосунок']);   // 1.50.0 (Євген): не карткою посеред головної, а пунктом меню
      more.push(['#/logout', 'Вийти']);
    } else {
      items.push([PUB('help'), L('Довідка', 'Help')]);
      items.push([loginHref(), (S.google ? '<span class="nav-login"><span class="g-ic">' + googleIcon() + '</span>' : '<span class="nav-login">') + L('Увійти', 'Sign in') + '</span>']);
    }
    var on = function (h) { return h.charAt(0) === '#' ? ('#' + path).indexOf(h) === 0 : h === PUB(path.replace(/^\//, '')); };
    var a = function (it) { return '<a href="' + it[0] + '"' + (on(it[0]) ? ' class="on"' : '') + '>' + (it[1].charAt(0) === '<' ? it[1] : esc(it[1])) + '</a>'; };
    var moreOn = more.some(function (it) { return on(it[0]); });
    $nav.innerHTML = items.map(a).join('') +
      (more.length ? '<span class="nav-more-w"><button type="button" class="nav-more' + (moreOn ? ' on' : '') + '" aria-expanded="false" aria-haspopup="true">Ще' +
        (S.accPending ? '<b class="nav-cnt">' + S.accPending + '</b>' : '') + '</button></span>' : '') +
      (S.me ? '<a href="#/profile"' + (on('#/profile') ? ' class="on"' : '') + '>' + (S.me.picture ? '<img class="avatar" src="' + esc(S.me.picture) + '" alt="Профіль" referrerpolicy="no-referrer">' : 'Профіль') + '</a>' : '');
    // Список «Ще» живе поза меню: меню прокручується вбік, а на телефоні має розмиття, і те й те обрізало б список.
    var pop = document.getElementById('nav-pop'); if (pop) pop.remove();
    var mb = $nav.querySelector('.nav-more');
    if (mb) {
      pop = document.createElement('nav'); pop.id = 'nav-pop'; pop.className = 'nav-pop'; pop.hidden = true; pop.setAttribute('aria-label', 'Ще');
      pop.innerHTML = more.map(a).join(''); document.body.appendChild(pop);
      var shut = function () { pop.hidden = true; mb.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', out, true); };
      var out = function (e) { var t = e.target; if (!t.closest || !(t.closest('.nav-more-w') || t.closest('#nav-pop')) || t.closest('#nav-pop a')) setTimeout(shut, 0); };
      mb.addEventListener('click', function () { if (!pop.hidden) return shut(); pop.hidden = false; mb.setAttribute('aria-expanded', 'true');
        // Меню прокручується вбік (overflow), тож список ставимо поверх сторінки біля кнопки.
        if (window.innerWidth > 700) { var rc = mb.getBoundingClientRect(); pop.style.top = (rc.bottom + 6) + 'px'; pop.style.right = Math.max(8, window.innerWidth - rc.right) + 'px'; } document.addEventListener('click', out, true); });
      $nav.addEventListener('keydown', function (e) { if (e.key === 'Escape') shut(); });
    }
  }

  // ───────────────────────────────────────────── сторінки ───
  function home() {
    /* Головна дія видна одразу без прокручування: заголовок, одне речення, кнопка. Опис методики нижче.
       Закритий тест: гість не може завантажити фото, тому головна кнопка для нього - «Увійти через Google». */
    /* 1.25.1: логотип є в шапці, тож тут його не повторюємо. Вхід один - «Увійти» в меню (угорі, на телефоні внизу);
       гостеві під час закритого тесту головна дія саме вхід, і рядок під описом каже про це. */
    var gate = S.closed && !S.access, one = gate && S.guestSingle, act = '', sub = '', note = '', UAc = country() === 'UA';
    if (!gate) act = '<a class="btn primary big" href="' + PUB('quick') + '">Завантажити фото крил</a>';
    else if (one) { act = '<a class="btn primary big" href="' + PUB('quick') + '">Перевірити одне крило</a>';
      sub = S.me ? '' : loginBtn(); }
    else if (!S.me) act = loginBtn();
    else act = '<a class="btn primary big" href="#/quick">Попросити доступ</a>';
    if (S.me && !gate) sub = '<a class="btn big" href="#/cabinet">Мій кабінет</a>';
    // 1.49.5 (Євген: «Почитати взагалі не про що… не має цього бути»): опис прибрано з головної; 19 точок, фото, результат і методика - у «Довідці» та «Параметрах і джерелах».
    // 1.49.0 (Євген, 31.12: «на сайті мають бути тільки дії… текст заховати, поки не натиснув почитати»; «краще по картинках»):
    // на виду дія, короткий рядок про навчання й чотири піктограми; усі пояснення - у «Почитати».
    set(
      '<section class="hero hero-top"><h1>Морфологія медоносної бджоли</h1>' +
      (note ? '<p class="hero-note">' + note + '</p>' : '') + (!S.me ? termsLine() : '') +
      (act || sub ? '<div class="btns hero-act">' + act + sub + '</div>' : '') + '</section>' +
      '<p class="small hm-train" id="hm-train" hidden></p>' +
      icoFlow() +
      ''
    );
    bindInstall(); trainLine();
    var hw = qs(".hm-wing"); if (hw && window.BMPoints && BMPoints.mini) try { BMPoints.mini(hw); } catch (e) {}
  }

  /* 1.48.0 (Євген, 30.12): «На чому навчений BeeMorf» - один рядок на головній, таблиця за расами й джерела за «і».
     Числа з сервера, а той рахує їх із файлу еталона на сайті: нова версія еталона - нові числа. Повний перелік джерел
     (DOI, посилання, ліцензії) приходить лише адміністраторові; CC BY (Nawrocka) - автор, ліцензія й посилання видно всім, як вимагає ліцензія. */
  var TRAIN = null;
  function zKr(n) { return n % 10 === 1 && n % 100 !== 11 ? 'країни' : 'країн'; }   // «з 51 країни», «з 13 країн»
  function nInt(v) { return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0'); }
  function trainLine() {
    var el = qs('#hm-train'); if (!el) return;
    var draw = function (d) { if (!d || !d.ref || !qs('#hm-train')) return; el.hidden = false;
      var A = d.all || { wings: d.points.wings + d.ref.wings, countries: d.points.countries }, nr = d.ref.races.length;
      // 1.48.4 (Євген: «коротко, лаконічно і зрозуміло»): два речення; числа, таблиці й версія - під ⓘ.
      el.innerHTML = 'Ми навчили BeeMorf на ' + nInt(A.wings) + ' ' + plural(A.wings, 'крилі', 'крилах', 'крилах') + ' бджіл із ' + A.countries + ' ' + zKr(A.countries) + '. ' +
        'Він сам вимірює ваше крило й порівнює його з ' + nr + ' расами світу. ' +
        '<button type="button" class="hd-i" data-train="1" aria-label="Звідки ці крила: подробиці й джерела">i</button>'; };
    if (TRAIN) return draw(TRAIN);
    BMApi.get('/training').then(function (d) { TRAIN = d; draw(d); }).catch(function () {});
  }
  function trainPop() {
    var d = TRAIN; if (!d) return;
    var dt = d.date ? d.date.split('-').reverse().join('.') : '';
    var rows = d.ref.races.map(function (r) { return '<tr><td>' + esc(SSP_UK[r.id] || r.id) + ' <span class="muted">A. m. ' + esc(r.id) + '</span></td><td>' + esc(r.lin) + '</td><td class="num">' + nInt(r.wings) + '</td></tr>'; }).join('');
    var ua = d.ua.map(function (r) { return '<tr><td>' + esc(r.name) + '</td><td>' + (r.id === 'polis' ? 'M' : 'C') + '?</td><td class="num muted">зразки ще збираємо</td></tr>'; }).join('');
    var src = d.sources.map(function (s) { return esc(s.short) + (s.license && !d.full ? ' (<a href="' + esc(s.url) + '" target="_blank" rel="noopener">дані</a>, ' + esc(s.license) + (s.changed ? ', змінено' : '') + ')' : ''); }).join('; ');
    var full = !d.full ? '' : '<h3>Повний перелік (лише адміністратор)</h3><table class="tbl small"><tbody>' + d.sources.map(function (s) {
        return '<tr><th>' + esc(s.short) + '</th><td>' + esc(s.title) + (s.url ? '<br><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.doi || s.url) + '</a>' : '') + '<br>' + esc(s.license) + '<br><span class="muted">' + esc(s.use) + '</span></td></tr>'; }).join('') +
      '</tbody></table><p><a class="btn sm" href="' + esc(BMApi.url('/admin/training.csv')) + '">Вивантажити перелік (CSV)</a></p>';
    var setRows = function (L, colon) { return L.map(function (x) { return '<tr><td>' + esc(x.name) + (x.colonies ? ' <span class="muted">' + nInt(x.colonies) + ' ' + (x.unit ? plural(x.colonies, 'зразок', 'зразки', 'зразків') : plural(x.colonies, 'сімʼя', 'сімʼї', 'сімей')) + '</span>' : '') + '</td><td class="num">' + nInt(x.wings) + '</td></tr>'; }).join(''); };
    var sum = function (L) { return L.reduce(function (a, x) { return a + x.wings; }, 0); };
    var P = d.points, rs = d.ref.sets || [], A = d.all, ov = A ? P.wings + d.ref.wings - A.wings : 0;
    var ctab = function (L, ttl) { return '<div><details class="small"><summary>' + ttl + '</summary><div class="tbl-wrap"><table class="tbl small tr-tbl"><thead><tr><th>Країна</th><th class="num">Крил</th></tr></thead><tbody>' + setRows(L) + '<tr><th>Разом</th><th class="num">' + nInt(sum(L)) + '</th></tr></tbody></table></div></details></div>'; };
    alertBox('Звідки ці крила',
      // 1.48.5: текст погоджено з Євгеном.
      '<p><b>' + nInt(P.wings) + ' ' + plural(P.wings, 'крило', 'крила', 'крил') + ':</b> на них BeeMorf вчився знаходити крило на фото й вимірювати його.</p>' +
      '<p><b>' + nInt(d.ref.wings) + ' ' + plural(d.ref.wings, 'крило', 'крила', 'крил') + ' ' + d.ref.races.length + ' відомих рас:</b> з ними він порівнює ваше крило.</p>' +
      (ov > 0 ? '<p>' + nInt(ov) + ' ' + plural(ov, 'крило', 'крила', 'крил') + ' використано в обох випадках' + (A ? ', тому разом ' + nInt(A.wings) + '.' : '.') + '</p>' : '') +
      '<h3>1. На них система вчилася знаходити й вимірювати крило: ' + nInt(P.wings) + ' ' + plural(P.wings, 'крило', 'крила', 'крил') + '</h3>' +
      '<div class="tbl-wrap"><table class="tbl small tr-tbl"><thead><tr><th>Набір</th><th class="num">Крил</th></tr></thead><tbody>' + setRows(P.sets || []) +
      '<tr><th>Разом</th><th class="num">' + nInt(sum(P.sets || [])) + '</th></tr></tbody></table></div>' +
      (P.by_country ? ctab(P.by_country, 'За країнами (' + P.countries + ')') : '') + '<p class="small muted">' + (P.colonies ? nInt(P.colonies) + ' зразків (сімей або зборів з квіток), ' : '') + P.countries + ' країн. Ще ' + nInt(P.tune + P.test) + ' ' + plural(P.tune + P.test, 'крило', 'крила', 'крил') + ' тих самих країн (' + nInt(P.tune) + ' для налаштування, ' + nInt(P.test) + ' для перевірки) у навчання не входили: на них сайт перевіряли.</p>' +
      '<h3>2. З ними система порівнює ваше крило, щоб визначити расу: ' + nInt(d.ref.wings) + ' ' + plural(d.ref.wings, 'крило', 'крила', 'крил') + ' ' + d.ref.races.length + ' відомих рас</h3>' +
      (rs.length ? '<div class="tbl-wrap"><table class="tbl small tr-tbl"><thead><tr><th>Набір</th><th class="num">Крил</th></tr></thead><tbody>' + setRows(rs) + '<tr><th>Разом</th><th class="num">' + nInt(sum(rs)) + '</th></tr></tbody></table></div>' : '') +
      '<div><details class="small"><summary>За расами (' + (d.ref.races.length + d.ua.length) + ')</summary><div class="tbl-wrap"><table class="tbl small tr-tbl"><thead><tr><th>Раса (підвид)</th><th>Лінія</th><th class="num">Крил</th></tr></thead><tbody>' + ua + rows +
      '<tr><th>Разом</th><th></th><th class="num">' + nInt(d.ref.races.reduce(function (a, r) { return a + r.wings; }, 0)) + '</th></tr></tbody></table></div></details></div>' +
      (A && A.by_country ? ctab(A.by_country, 'Усі ' + nInt(A.wings) + ' крил за країнами (' + A.countries + ')') : '') +
      '<p class="small muted">Українська, карпатська й поліська: крил з відомою расою ще не маємо, порівнюємо лише з нормами кубітального індексу (норми ' + esc(d.norms) + '). Еталон від ' + esc(dt) + ', розпізнавання ' + esc(d.recognition) + '. Числа оновлюються з кожною новою версією.</p>' +
      '<p class="small"><b>Джерела:</b> ' + src + '.</p>' + full);
  }
  document.addEventListener('mouseover', function (e) { var b = e.target.closest && e.target.closest('.hd-i'); if (b && !b.title) b.title = (b.getAttribute('aria-label') || 'Пояснення') + ' (натисніть)'; });
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-train]'); if (b) { e.preventDefault(); trainPop(); } });

  /* 1.49.0: прості лінійні піктограми (замість абзаців); підпис 1-2 слова під кожною. */
  var ICO = {
    cam: '<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13.5" r="3.5"/>',
    pts: '<path d="M3 16C8 8 15 6 21 7"/><path d="M7 12l3 5m3-8 1 7m3-8-1 6"/><circle cx="7" cy="12" r="1.3"/><circle cx="10" cy="17" r="1.3"/><circle cx="13" cy="9" r="1.3"/><circle cx="14" cy="16" r="1.3"/><circle cx="17" cy="8" r="1.3"/><circle cx="16" cy="14" r="1.3"/>',
    res: '<path d="M4 20V4m0 16h16"/><path d="M8 16v-4m4 4V8m4 8v-6"/>',
    box: '<path d="M3 7h7l2 2h9v10H3z"/><path d="M3 7V5h6l2 2"/>',
    img: '<rect x="3" y="5" width="18" height="14" rx="1.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 3 3 3-3 5 5"/>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>'
  };
  function ico(k) { return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + ICO[k] + '</svg>'; }
  function icoFlow() {
    var t = [['cam', 'Фото крила'], ['pts', '19 точок'], ['res', 'Результат'], ['box', 'Кабінет']];
    return '<ol class="ico-flow">' + t.map(function (x) { return '<li>' + ico(x[0]) + '<span>' + x[1] + '</span></li>'; }).join('') + '</ol>';
  }
  function standalone() { return !!(window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone); }
  function installNow() {
    if (S.installEvt) { S.installEvt.prompt(); S.installEvt.userChoice.then(function () { S.installEvt = null; nav(); }); return; }
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    alertBox('Встановити застосунок', ios ? '<p>У Safari натисніть «Поділитися» ⬆, потім «На початковий екран».</p>' : '<p>Відкрийте меню браузера (⋮) і оберіть «Встановити застосунок» або «Додати на головний екран».</p>');
  }
  function installBlock() {
    if (standalone()) return '';
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    // Компактний рядок, другорядна кнопка: не сперечається з головною дією сторінки.
    var ic = '<span class="inst-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="6" y="2" width="12" height="20" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7v7m-3-3 3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 18.5h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span>';
    if (ios) return '<div class="inst">' + ic + '<div class="inst-t"><b>Встановити як застосунок</b><span>У Safari: «Поділитися» ⬆, потім «На початковий екран».</span></div></div>';
    return '<div id="install" class="inst' + (S.installEvt ? '' : ' hidden') + '">' + ic + '<div class="inst-t"><b>Встановити як застосунок</b></div>' +
      '<button class="btn sm" id="install-btn">Встановити</button></div>';
  }
  function bindInstall() {
    var b = qs('#install-btn');
    if (b) b.addEventListener('click', function () {
      if (!S.installEvt) return;
      S.installEvt.prompt();
      S.installEvt.userChoice.then(function () { S.installEvt = null; var i = qs('#install'); if (i) i.classList.add('hidden'); });
    });
  }

  function login() {
    if (S.me) { location.hash = '#/cabinet'; return; }
    var err = S.query.e;
    set('<h1>Вхід</h1>' +
      (err ? '<div class="callout">' + esc(err) + '</div>' : '') +
      '<div class="card"><p>Вхід лише через обліковий запис Google: без паролів і реєстраційних форм.</p>' +
      (S.google
        ? '<a class="btn btn-google big" href="' + BMApi.base + 'auth/google">' + googleIcon() + 'Увійти через Google</a>' + termsLine()
        : '<div class="callout">Вхід через Google ще не налаштовано адміністратором.</div>') +
      '</div><p class="muted small">' + (S.closed && !S.guestSingle ? 'Після входу попросіть доступ, і адміністратор його відкриє.' :
        S.closed ? 'Без входу можна перевірити <a href="' + PUB('quick') + '">одне крило</a>. Після входу попросіть доступ до всіх можливостей.' :
        'Без входу доступний <a href="' + PUB('quick') + '">швидкий розрахунок</a>: дані залишаються лише на вашому пристрої.') + '</p>');
  }
  function googleIcon() {
    return '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.6 0 20.2 0 24s1 7.4 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>';
  }

  // ─────────────────────────────────────── автоточки ───
  /*
   * Автоматична розстановка 19 точок виконується в браузері модулем assets/js/auto.js
   * (порт скрипта «Автоточки», без нейромережі). Домовленість про інтерфейс:
   *   window.BMAuto.ready()            → Promise (завантажити параметри моделі), необовʼязково;
   *   window.BMAuto.detect(imageData)  → {landmarks: 19×[x, y] у пікселях фото, y згори,
   *                                       reliable: true|false, info: {...}} або Promise з ним.
   * Поки модуля немає, крила позначаються «потрібна розмітка» і відкриваються в редакторі.
   */
  if (window.BMAuto && document.body.getAttribute('data-model')) window.BMAuto.modelUrl = document.body.getAttribute('data-model');
  function autoAvailable() { return !!(window.BMAuto && typeof window.BMAuto.detect === 'function'); }
  function loadImage(src) {
    return new Promise(function (res, rej) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = rej; im.src = src; });
  }
  /* Розпізнавання йде у фоновому потоці (assets/js/auto-worker.js): на фото 6 Мп це 6–10 с,
     і сторінка не «замерзає». Якщо Worker недоступний, рахуємо в головному потоці.
     Відповідь: {landmarks|null, reliable, info, reason (чому не знайдено), warning}. */
  /* Пул фонових потоків (1.13.0): кілька фото рахуються одночасно, кожне у своєму потоці, тим самим auto.js,
     тож результат кожного крила такий самий, як при обробці по одному. Скільки потоків - вирішує сам браузер:
     старт обережний (2), далі додаємо потік, поки це справді пришвидшує, і зменшуємо, якщо пристрій сповільнився
     (нагрівання, пам'ять). На телефоні не більше 2. Характеристики пристрою нікуди не надсилаються й не зберігаються. */
  var POOL = [], awSeq = 0, PK = { k: 0, max: 0, lvT: 0, lvN: 0, rate: {}, frozen: false };
  function poolMax() {
    if (PK.max) return PK.max;
    var hc = navigator.hardwareConcurrency || 2, mem = navigator.deviceMemory || 4, mob = deviceKind() === 'mobile';
    PK.max = Math.max(1, Math.min(hc - 1, mob ? Math.min(2, Math.floor(mem / 2)) : Math.floor(mem / 1.5), mob ? 2 : 6));
    return PK.max;
  }
  function poolK() { if (!PK.k) setK(Math.min(2, poolMax())); return PK.k; }
  function setK(k) { PK.k = Math.max(1, Math.min(poolMax(), k)); PK.lvT = Date.now(); PK.lvN = 0; }
  /* Після кожного готового фото: швидкість (фото за секунду) на поточній кількості потоків k, окремо для кожного k.
     Додаємо потік, поки це дає хоча б +8 %; інакше лишаємось на найшвидшому k. Якщо на тому самому k стало
     на третину повільніше, ніж було (нагрівання, інші програми), знімаємо один потік і міряємо заново.
     Міряємо лише поки черга повна, щоб кінець черги не сприймався як сповільнення. */
  function poolTune() {
    PK.lvN++;
    if (!Q.items.some(function (x) { return x.st === 'wait'; })) { PK.lvT = Date.now(); PK.lvN = 0; return; }
    var k = PK.k;
    if (PK.lvN < 2 * k + 2) return;
    var r = PK.lvN / Math.max(1, Date.now() - PK.lvT), old = PK.rate[k];
    if (old && r < 0.67 * old && k > 1) { PK.rate = {}; PK.frozen = false; PK.rate[k] = r; setK(k - 1); return; }
    PK.rate[k] = old ? 0.5 * old + 0.5 * r : r;
    if (PK.frozen) { PK.lvT = Date.now(); PK.lvN = 0; return; }
    var lower = PK.rate[k - 1];
    if (lower && PK.rate[k] < 1.08 * lower) { PK.frozen = true; setK(k - 1); return; } // ще один потік не допоміг
    if (k < poolMax()) setK(k + 1); else { PK.frozen = true; PK.lvT = Date.now(); PK.lvN = 0; }
  }
  function poolFail() { PK.max = Math.max(1, (PK.k || 2) - 1); PK.frozen = true; setK(PK.max); }
  function poolGet() {
    for (var i = 0; i < POOL.length; i++) if (!POOL[i].busy) return POOL[i];
    if (POOL.length >= poolMax()) return null;
    var p = { busy: false, wait: {} };
    try { p.w = new Worker(document.body.getAttribute('data-worker')); } catch (e) { return null; }
    p.w.onmessage = function (e) { var cb = p.wait[e.data.id]; if (!cb) return; if (cb(e.data) !== false) delete p.wait[e.data.id]; };
    p.w.onerror = function () { poolDrop(p); };
    POOL.push(p);
    return p;
  }
  // Потік упав (зазвичай брак пам'яті): прибираємо його, менше потоків, фото рахується ще раз без потоку.
  function poolDrop(p) {
    try { p.w.terminate(); } catch (e) {}
    POOL = POOL.filter(function (x) { return x !== p; });
    poolFail();
    Object.keys(p.wait).forEach(function (k) { var cb = p.wait[k]; delete p.wait[k]; cb({ error: 'worker' }); });
  }
  function abs(u) { return new URL(u, location.href).href; }
  function autoUrls() {
    var scr = document.querySelector('script[src*="auto.js"]');
    return { autoUrl: abs(scr ? scr.getAttribute('src') : 'assets/js/auto.js'), modelUrl: abs(window.BMAuto.modelUrl || 'assets/data/wing_model.json') };
  }
  /* Кілька крил на одному фото. auto.js 4.3: ділянки рахуються паралельно в кількох тимчасових потоках (manyPlan → manyOne → manyFinish),
     прогрес - готові ділянки з усіх. Старіший модуль або збій - один потік, як раніше. Скасування зупиняє всі потоки. */
  /* Скільки ділянок-крил на фото (auto.js manyPlan, менше секунди). Рахуємо у фоновому потоці пулу; без нього - 0 (звичайний шлях). */
  function planCount(img) {
    if (!autoAvailable() || !window.BMAuto.manyPlan) return Promise.resolve(0);
    // 1.39.1: мале фото (бджола великим планом, одне крило) - не скельце. Інакше голова, лапки й тіні ставали 12 «крилами».
    if (Math.max(img.naturalWidth, img.naturalHeight) < 700) return Promise.resolve(0);
    var p = poolGet(); if (!p) return Promise.resolve(0);
    p.busy = true;
    return new Promise(function (res) {
      var id = ++awSeq, c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0); var d = x.getImageData(0, 0, c.width, c.height); c.width = c.height = 0;
      var dog = setTimeout(function () { delete p.wait[id]; poolDrop(p); res(0); }, 15000);   // 1.39.1: завислий потік зупиняємо
      p.wait[id] = function (m) { if (m.progress) return false; clearTimeout(dog); p.busy = false; res(m.result && m.result.length ? m.result.length : 0); };
      var u = autoUrls();
      try { p.w.postMessage({ id: id, plan: true, autoUrl: u.autoUrl, modelUrl: u.modelUrl, image: d }, [d.data.buffer]); } catch (e) { p.w.postMessage({ id: id, plan: true, autoUrl: u.autoUrl, modelUrl: u.modelUrl, image: d }); }
    });
  }
  function detectManyData(data, onProg) {
    var B = window.BMAuto;
    if (B && B.manyPlan && B.manyOne && B.manyFinish && window.Worker) return detectManyPar(data, onProg).catch(function (e) { if (e && (e.message === 'cancel' || e.message === 'slow_plan')) throw e; return detectManyOne(data, onProg); });
    return detectManyOne(data, onProg);
  }
  function detectManyPar(data, onProg) {
    var u = autoUrls(), url = document.body.getAttribute('data-worker'), key = 'k' + Date.now() + Math.random(), ws = [], dead = false;
    var hc = navigator.hardwareConcurrency || 2, mem = navigator.deviceMemory || 4;
    var N = Math.max(1, Math.min(hc - 1, mem <= 2 ? 1 : mem <= 4 ? 2 : 4, 6));   // телефон: 1-2 потоки (памʼять), ноутбук: до 4
    if (data && data.width * data.height > 16e6) N = Math.min(N, mem <= 4 ? 1 : 2);   // оригінал 8160×4592 - ~150 МБ на кожен потік
    var mk = function () { var w = new Worker(url), q = {}, n = 0; w.onmessage = function (e) { var cb = q[e.data.id]; if (!cb || e.data.progress) return; delete q[e.data.id]; cb(e.data); };
      w.onerror = function () { Object.keys(q).forEach(function (k) { var cb = q[k]; delete q[k]; cb({ error: 'worker' }); }); };
      var o = { w: w, sent: false, call: function (msg) { return new Promise(function (res, rej) { var id = ++n; q[id] = function (d) { if (d.error) rej(new Error(d.error)); else res(d.result); }; msg.id = id; msg.autoUrl = u.autoUrl; msg.modelUrl = u.modelUrl; w.postMessage(msg); }); } };
      ws.push(o); return o; };
    var stop = function () { dead = true; ws.forEach(function (o) { try { o.w.terminate(); } catch (e) {} }); manyCancel = null; manySkip = null; };
    var mc = maxCandMs(), lim = Math.max(20000, (mc || 15000) + 8000), fly = {};   // ділянки, що рахуються зараз: i -> функція «пропустити»
    return new Promise(function (res, rej) {
      manyCancel = function () { stop(); rej(new Error('cancel')); };
      // 1.43.0: «Пропустити крило» - ділянки, що рахуються зараз, лишаються без точок, потоки замінюються новими, решта йде далі.
      manySkip = function () { Object.keys(fly).forEach(function (k) { var f = fly[k]; delete fly[k]; f(); }); };
      var w0 = mk(), t0 = Date.now(), tp, gp = new Promise(function (_, rj) { tp = setTimeout(function () { rj(new Error('slow_plan')); }, 60000); });
      Promise.race([w0.call({ plan: true, image: data }), gp]).then(function (plan) {
        clearTimeout(tp);
        if (dead) return;
        plan = plan || []; var results = new Array(plan.length), next = 0, done = 0;
        if (!plan.length) { stop(); Promise.resolve(window.BMAuto.manyFinish(plan, results, t0)).then(res, rej); return; }
        for (var i = 1; i < Math.min(N, plan.length); i++) mk();
        if (onProg) onProg('wing', 0, 0, plan.length);
        var run = function (o) {
          if (dead) return Promise.resolve();
          if (next >= plan.length) return Promise.resolve();
          var i = next++, msg = { one: plan[i], key: key, maxCandMs: mc };
          if (!o.sent) { msg.image = data; o.sent = true; }
          // 1.35.0: одна ділянка не тримає все скельце. Зависла (понад 90 с) чи впала - потік замінюємо новим, ділянка лишається без точок.
          // 1.39.1: межа 20 с на ділянку і 90 с на все фото; що не встигло - «не виміряно», пораховане лишається.
          if (Date.now() - t0 > 90000) { results[i] = null; done++; if (onProg) onProg('wing', done / plan.length, done, plan.length); return run(o); }
          var tm, guard = new Promise(function (_, rj) { tm = setTimeout(function () { rj(new Error('slow')); }, lim); fly[i] = function () { rj(new Error('skip')); }; });
          var step = function () { done++; if (onProg) onProg('wing', done / plan.length, done, plan.length, null, true); };
          return Promise.race([o.call(msg), guard]).then(function (r) { clearTimeout(tm); delete fly[i]; results[i] = r; done++; if (onProg) onProg('wing', done / plan.length, done, plan.length, r); return run(o); }, function () {
            clearTimeout(tm); delete fly[i]; if (dead) return; results[i] = null; step();
            try { o.w.terminate(); } catch (e) {}
            var ix = ws.indexOf(o); if (ix >= 0) ws.splice(ix, 1);
            return run(mk());
          });
        };
        return Promise.all(ws.map(run)).then(function () {
          if (dead) return;
          // 1.40.0: підсумок скельця (дублікати, якість кожного крила) рахує потік, а не сторінка: раніше це давало паузу 2–5 с.
          var o = ws[0], tm2, guard2 = new Promise(function (_, rj) { tm2 = setTimeout(function () { rj(new Error('slow')); }, 20000); });
          var local = function () { return Promise.resolve(window.BMAuto.manyFinish(plan, results, t0)); };
          return Promise.race([o ? o.call({ finish: true, plan: plan, results: results, t0: t0 }) : local(), guard2])
            .then(function (r) { clearTimeout(tm2); return r; }, function () { clearTimeout(tm2); return local(); })
            .then(function (r) { stop(); res(r); }, function (e) { stop(); rej(e); });
        });
      }).catch(function (e) { clearTimeout(tp); if (!dead) { stop(); rej(e); } });
    });
  }
  function detectManyOne(data, onProg) {
    var w = null;
    try { w = new Worker(document.body.getAttribute('data-worker')); } catch (e) {}
    if (!w) return window.BMAuto.ready().then(function () { return window.BMAuto.detectMany(data, { onProgress: onProg }); });
    return new Promise(function (res, rej) {
      var fin = function () { try { w.terminate(); } catch (e) {} manyCancel = null; };
      w.onmessage = function (e) {
        var m = e.data;
        if (m.progress) { if (onProg) onProg(m.progress.stage, m.progress.f, m.progress.i, m.progress.n); return; }
        fin(); if (m.error) rej(new Error(m.error)); else res(m.result);
      };
      w.onerror = function () { fin(); rej(new Error('worker')); };
      manyCancel = function () { fin(); rej(new Error('cancel')); };
      var u = autoUrls();
      w.postMessage({ id: 1, many: true, autoUrl: u.autoUrl, modelUrl: u.modelUrl, image: data });
    });
  }
  var manyCancel = null, manySkip = null;
  /* 1.43.0: на телефоні одна ділянка не довше 5 с (далі auto.js міряє малою мережею, «швидка перевірка»), на ноутбуці - типові 15 с. */
  function maxCandMs() { var ph = window.matchMedia && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820; return ph || (navigator.deviceMemory || 8) <= 4 ? 5000 : 0; }
  // getData() дає ImageData фото; у потік передаємо без копіювання (transfer), тож при збої знімаємо його ще раз.
  function detectData(getData, onProg, mp) {
    var mainThread = function () { return window.BMAuto.ready().then(function () { return window.BMAuto.detect(getData(), { onProgress: onProg }); }); };
    var p = poolGet();
    if (!p) return mainThread();
    p.busy = true;
    return new Promise(function (res, rej) {
      var id = ++awSeq, data = getData(), done = false;
      // Сторож: якщо потік мовчить надто довго (завис або впав без помилки), рахуємо фото без нього.
      // 1.39.1: межа 60 с; потік зупиняємо (terminate), а фото лишається «не виміряно» - без повтору в потоці сторінки,
      // який міг би повиснути разом зі сторінкою.
      var late = false, dog = setTimeout(function () { if (!done) { late = true; poolDrop(p); } }, 60000);
      p.wait[id] = function (m) {
        if (m.progress) { if (onProg) onProg(m.progress.stage, m.progress.f); return false; }
        done = true; clearTimeout(dog); p.busy = false;
        if (m.error === 'worker') return late ? res(null) : mainThread().then(res, rej);
        if (m.error) rej(new Error(m.error)); else res(m.result);
      };
      var u = autoUrls();
      try { p.w.postMessage({ id: id, autoUrl: u.autoUrl, modelUrl: u.modelUrl, image: data }, [data.data.buffer]); }
      catch (e) { p.w.postMessage({ id: id, autoUrl: u.autoUrl, modelUrl: u.modelUrl, image: data }); }
      data = null;
    });
  }
  var NOWING = L('Крило не розпізнано. Спробуйте інше фото: ціле переднє крило, чітке, на світлому тлі.', 'Wing not recognised. Try another photo: a whole forewing, sharp, on a light background.');
  /* Причини відмови модуля BMAuto українською; для англійської версії перекладаємо за початком фрази. */
  function reasonTxt(t) {
    if (!t || LANG !== 'en') return t;
    if (/^На фото не знайдено жилкування/.test(t)) return 'No wing venation found. Upload a photo of a honey bee forewing.';
    if (/^Знайдено щось схоже/.test(t)) return 'Something wing-like was found, but it fails the honey bee forewing check (another insect, hind wing, blurred or too small photo?).';
    if (/^На фото не знайдено переднього крила/.test(t)) return 'No honey bee forewing found on the photo.';
    if (/^Крило дрібне/.test(t)) return 'The wing is small on the photo; indices are approximate. Take the photo closer.';
    return t;
  }
  function autoDetect(img, onProg) {
    if (!autoAvailable()) return Promise.resolve(null);
    var getData = function () {
      var c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
      var d = x.getImageData(0, 0, c.width, c.height); c.width = c.height = 0; // полотно одразу звільняємо
      return d;
    };
    /* Модуль може пройти фото двічі (другий прохід - для фото крила на тілі бджоли) і тоді знову повідомляє
       search/landmarks від 0. Другий прохід показуємо окремим етапом «Повторний пошук», щоб смужка йшла лише вперед. */
    var seenLm = false, pass2 = false, lastS = 0;
    var prog = onProg && function (stage, f) {
      if (stage === 'search') {
        if (!pass2 && (seenLm || f < lastS - 0.01)) pass2 = true;
        lastS = f;
        return pass2 ? onProg('retry', 0.5 * f) : onProg('search', f);
      }
      if (stage === 'landmarks') { if (pass2) return onProg('retry', 0.5 + 0.5 * f); seenLm = true; return onProg('landmarks', f); }
      return onProg(stage, f);
    };
    return detectData(getData, prog, img.naturalWidth * img.naturalHeight / 1e6).then(function (r) {
      var info = (r && r.info) || {}, vv = info.versions || {};
      // Модуль і модель мають бути однієї версії (3.0: ваги уточнення КІ - у wing_model.json). Інакше - стара модель з кешу.
      if (vv.auto && vv.model && parseInt(vv.auto, 10) < parseInt(vv.model, 10)) return { landmarks: null, reliable: false, info: info, reason: 'Браузер тримає стару версію розпізнавання. Оновіть сторінку (потягніть униз або Ctrl+F5) і додайте фото знову.' };
      if (!r || !r.landmarks || r.landmarks.length !== BMWing.N) return { landmarks: null, reliable: false, info: info, reason: info.reason || NOWING };
      // null: точка поза кадром
      return { landmarks: r.landmarks.map(function (p) { return p ? [+(+p[0]).toFixed(2), +(+p[1]).toFixed(2)] : null; }), reliable: !!r.reliable, info: info, warning: info.warning || '',
        // raceOk=false: крило знайдено, але точки надто приблизні (нечітке фото), тож расу й КІ не показуємо, поки точки не виправлено вручну.
        raceOk: r.raceOk !== false && info.raceOk !== false, raceNote: info.raceNote || '',
        // atyp (auto.js 2.1.1): форма крила далека від бази - расу не називаємо, але точки нормальні, індекси показуємо.
        atyp: (info.issues || []).indexOf('atypical') >= 0,
        // auto.js 2.2: точка 1, 2 або 4 слабка - кубітальний індекс ненадійний.
        ciWeak: info.ciReliable === false, ciNote: info.ciNote || '',
        many: (info.wingsFound || 0) >= 2 };
    }).catch(function () { return { landmarks: null, reliable: false, info: {}, reason: NOWING }; });
  }
  /* Лінія й підвид: LDA модуля BMAuto на еталоні Nawrocka et al. 2018 (як в IdentiFly/DeepWings).
     Кілька крил однієї сімʼї класифікуються за середньою формою. */
  function classifyLm(list, exact) {
    if (!autoAvailable() || !window.BMAuto.classify || !list.length) return null;
    // 1.39.1: той самий набір крил не рахуємо вдруге (раніше кожне оновлення екрана - заново, по 300 прогонів на крило).
    var key = (exact ? 'x' : '') + list.map(function (L) { return L.map(function (p) { return p ? Math.round(p[0] * 10) + ',' + Math.round(p[1] * 10) : '-'; }).join(';'); }).join('|');
    if (CLS_MEMO.has(key)) return CLS_MEMO.get(key);
    // exact: без 300 зсувів (для лінії окремого крила в підрахунку помісі досить точного LDA; у 300 разів швидше).
    var r; try { r = window.BMAuto.classify(list.length === 1 ? list[0] : list, exact ? { exact: true } : undefined); } catch (e) { r = null; }
    // 1.40.1: після «Продовжити» модель ще не завантажена - classify падає. Не запамʼятовуємо порожнє, вантажимо модель і перемальовуємо.
    if (!r) { if (!CLS_WAIT && window.BMAuto.ready) { CLS_WAIT = true; window.BMAuto.ready().then(function () { CLS_MEMO.clear(); renderSoon(); }, function () {}); } return null; }
    if (CLS_MEMO.size > 400) CLS_MEMO.clear();
    CLS_MEMO.set(key, r); return r;
  }
  var CLS_MEMO = new Map(), CLS_WAIT = false;

  function sspName(n) { return /^[A-Z]$/.test(n) ? n : 'A. m. ' + n; }
  var LINEAGE = { A: 'A (африканська)', C: 'C (південно-східноєвропейська)', M: 'M (західно- й північноєвропейська)', O: 'O (близькосхідна)' };
  function clsShort(c) { return c && c.subspecies[0].p >= SSP_TH ? c.lineage[0].name + ' · ' + sspName(c.subspecies[0].name) + ' ' + Math.round(c.subspecies[0].p * 100) + ' %' : ''; }
  function clsBlock(c) {
    if (!c) return '';
    var bar = function (name, p) {
      return '<div class="pbar"><span>' + esc(name) + '</span><i><b style="width:' + Math.max(1, Math.round(p * 100)) + '%"></b></i><em>' + fmt(p * 100, 1) + ' %</em></div>';
    };
    return '<div class="card"><h3 style="margin-top:0">Лінія і підвид' + (c.n > 1 ? ' <span class="small muted">за середньою формою ' + c.n + ' крил</span>' : '') + '</h3>' +
      c.lineage.filter(function (x) { return x.p >= 0.005; }).map(function (x) { return bar(LINEAGE[x.name] || x.name, x.p); }).join('') +
      '<div style="height:.6rem"></div>' +
      c.subspecies.slice(0, 4).filter(function (x, i) { return i === 0 || x.p >= 0.005; }).map(function (x) { return bar(sspName(x.name), x.p); }).join('') +
      '<p class="small muted" style="margin-bottom:0">Геометрична морфометрія 19 точок, лінійний дискримінантний аналіз на еталоні Nawrocka et al. 2018 ' +
      '(1832 крила, 187 сімей, 25 підвидів). Карпатської й української бджіл в еталоні немає, тож для них це найближчі підвиди, а не висновок.</p></div>';
  }
  // Пауза між крилами, щоб сторінка лишалася чуйною на телефоні.
  /* Пауза, щоб браузер устиг намалювати сторінку. У фоновій вкладці таймери гальмуються до разу на хвилину, тож там не чекаємо. */
  function tick() { return document.hidden ? Promise.resolve() : new Promise(function (r) { setTimeout(r, 16); }); }
  function stats(a) {
    a = a.filter(function (v) { return v != null && !isNaN(v); });
    if (!a.length) return { n: 0, mean: null, sd: null };
    var m = a.reduce(function (s, v) { return s + v; }, 0) / a.length;
    var sd = a.length > 1 ? Math.sqrt(a.reduce(function (s, v) { return s + (v - m) * (v - m); }, 0) / (a.length - 1)) : null;
    return { n: a.length, mean: m, sd: sd };
  }
  var AUTO_ST = { wait: [L('у черзі', 'queued'), ''], stop: [L('зупинено', 'stopped'), ''], run: [L('аналіз…', 'analysing…'), ''], ok: [L('готово', 'done'), 'ok'], check: [L('перевірити точки', 'check points'), 'warn'],
                  fixed: [L('відредаговано', 'edited'), 'p'], need: [L('не розпізнано', 'not recognised'), 'bad'] };

  // ───────────────────────────── розрахунок (без входу, як DeepWings) ───
  /*
   * Потік: завантажили одне чи кілька фото → точки ставляться автоматично → індекси кожного
   * крила й середнє → вивантаження в Excel (результати й координати), TPS і CSV.
   * Ручний редактор лише для виправлення крил із позначкою «перевірити».
   * Фото й результати живуть лише в памʼяті браузера, на сервер нічого не йде.
   */
  var Q = { items: [], ppm: '', seq: 0, open: {} };
  /* Перевірка одного крила без доступу (налаштування guest_single під час закритого тесту): одне фото,
     без сімʼї, вивантаження, кількох крил і збереження. Моделі розпізнавання сервер віддає лише при цьому налаштуванні. */
  function single() { return !!(S.closed && !S.access && S.guestSingle); }
  var SINGLE_NOTE = 'Одне крило: результат орієнтовний. Сімʼя з 10–20 крил і збереження - після входу.';   // 1.50.4
  var SINGLE_NOTE_OLD = 'Перевірка одного крила: результат орієнтовний, за одним крилом расу надійно не визначити. ' +
    'Висновок по сімʼї з 10–20 крил, кілька фото, збереження й вивантаження - після підтвердження доступу.';
  function quick() {
    if (single() && Q.items.length > 1) Q.items = Q.items.slice(-1);
    set('<h1>' + L('Морфометрія крила', 'Wing morphometry') + '</h1>' + '<div id="q-start">' +
      (single() ? '' : '<p class="small q-slide"><button type="button" class="linkbtn" id="q-howlay">Як розкласти скельце</button></p>') +
      verTag() +
      (autoAvailable() ? '' : '<div class="callout">' + L('Модуль розпізнавання крила не завантажився. Оновіть сторінку.', 'The wing recognition module did not load. Reload the page.') + '</div>') +
      '<div class="drop" id="q-drop">' + ico('cam') + '<p><b>' + L('Перетягніть фото сюди', 'Drop photos here') + '</b><br><span class="small muted">' + (single() ? 'JPG або PNG, одне фото' : L('JPG або PNG, можна багато фото або цілу папку', 'JPG or PNG, many photos or a whole folder')) + '</span> <button type="button" class="hd-i" id="q-tips" title="Як фотографувати" aria-label="Як фотографувати">i</button></p>' +
      '<div class="btns" style="justify-content:center">' +
      '<label class="btn primary">' + ico('img') + (single() ? 'Обрати фото крила' : L('Обрати фото', 'Choose photos')) + '<input type="file" accept="image/*"' + (single() ? '' : ' multiple') + ' id="q-file" hidden></label>' +
      '<label class="btn"' + (single() ? ' style="display:none"' : '') + '>' + ico('box') + L('Обрати папку', 'Choose folder') + '<input type="file" webkitdirectory directory multiple id="q-dir" hidden></label>' +
      '<label class="btn">' + ico('cam') + L('Зняти камерою', 'Use camera') + '<input type="file" accept="image/*" capture="environment" id="q-cam" hidden></label>' +
      '</div><p class="small q-ex"><button type="button" class="linkbtn" id="q-demo">' + L('Показати приклад', 'Show an example') + '</button></p>' +
      '</div>' +
      // 1.50.11 (Євген): підказка не розгортається на сторінці, а відкривається спливаючим вікном.
      '<p class="small q-tips-l"><button type="button" class="linkbtn" id="q-tips-b">ⓘ ' + L('Як сфотографувати крило', 'How to photograph a wing') + '</button></p>' +
      '<div class="small q-tips" id="q-howto" hidden><ul>' +
      '<li>Світло крізь матову плівку, кальку або LED-панель, не голий екран телефона чи монітора. Телефон на опорі, 10–15 см, без зуму; торкніться крила на екрані, щоб навести фокус.</li>' +
      '<li>Передавайте фото файлом (пошта, диск), не через месенджер: він стискає фото.</li>' +
      (single() ? '' : '<li>Можна ціле скельце: праві передні крила рядами в один бік, номер вулика внизу по центру. <button type="button" class="linkbtn" data-lay="1">Як розкласти</button></li>') +
      '<li>' + L('Відокремте праве переднє крило і покладіть окремо на світле рівне тло (білий папір, предметне скло на білому).', 'Detach the right forewing and lay it alone on a light, flat background (white paper, a slide on white).') + '</li>' +
      '<li>' + L('Крила не мають накладатися одне на одне, без складок; тіло бджоли в кадр не потрібне.', 'Wings must not overlap or fold; the bee body is not needed in the frame.') + '</li>' +
      '<li>' + L('Знімайте строго зверху, паралельно крилу, при рівному світлі без тіней і відблисків.', 'Shoot straight from above, parallel to the wing, in even light without shadows or glare.') + '</li>' +
      '<li>' + L('Крило має бути різким і великим: заповнює кадр або хоча б третину його ширини. Не використовуйте цифровий зум, краще підійдіть ближче або візьміть макролінзу.', 'The wing must be sharp and large: filling the frame or at least a third of its width. Avoid digital zoom; move closer or use a macro lens.') + '</li>' +
      '<li>' + L('Найточніше - сканер 1200–2400 dpi або камера мікроскопа. Фото крила на тілі бджоли розпізнається гірше і частіше потребує перевірки.', 'Most accurate: a 1200–2400 dpi scanner or a microscope camera. Photos of a wing still on the bee are recognised worse and more often need checking.') + '</li>' +
      '<li>' + L('Під мікроскопом: усе крило, від основи до верхівки, має бути в кадрі. Якщо не вміщається - зменште збільшення (зазвичай вистачає 2–4×), а не знімайте частинами.', 'Under a microscope: the whole wing, from base to tip, must be in the frame. If it does not fit, lower the magnification (2–4× is usually enough) rather than shooting it in parts.') + '</li>' +
      '</ul><figure class="q-good"><img src="' + BMApi.base + 'assets/demo/good_wing.webp" width="900" height="378" loading="lazy" alt="Приклад правильного фото крила"><figcaption>Крило цілком у кадрі, від основи до верхівки.</figcaption></figure></div></div>' +
      // 1.50.11 (Євген): масштаб і код проби зі сторінки прибрано - вулик вибирають при збереженні, масштаб потрібен лише для мм (спитаємо в експорті).
      '<details class="small q-opts" id="q-opts" hidden><summary>' + L('Масштаб і код проби (необовʼязково)', 'Scale and sample code (optional)') + '</summary><div class="form cols" style="margin-top:.5rem">' +
      '<div class="field"><label for="q-ppm">' + L('Масштаб, пікселів на мм', 'Scale, pixels per mm') + '</label><input type="number" step="any" min="0" id="q-ppm" value="' + esc(Q.ppm) + '">' +
      '<div class="help">' + L('1200 dpi = 47,244; 2400 dpi = 94,488. Дає довжини в мм і SCALE у TPS; індекси від масштабу не залежать.', '1200 dpi = 47.244; 2400 dpi = 94.488. Gives lengths in mm and SCALE in TPS; indices do not depend on scale.') + '</div></div>' +
      '<div class="field"><label for="q-sample">' + L('Код проби', 'Sample code') + '</label><input id="q-sample" value="' + esc(Q.sample || '') + '" placeholder="UA-ZK-0001"><div class="help">' + L('Піде в колонку sample вивантаження.', 'Goes to the sample column of the export.') + '</div></div></div></details>' +
      '<div id="q-out"></div><div id="q-edit"></div>');
    /* Те саме фото вдруге не скануємо: впізнаємо за вмістом (SHA-256), а не за назвою, бо назви різних крил
       можуть збігатися. Видалене зі списку фото можна додати знову. */
    function add(files) {
      var list = Array.prototype.slice.call(files || []).filter(function (f) { return /^image\//.test(f.type) || /\.(jpe?g|png|tiff?|bmp|webp)$/i.test(f.name); });
      if (!list.length) return;
      // 1.39.0: незавершену роботу не замінюємо мовчки - нові фото додаються до неї (раніше нове завантаження її стирало).
      var rz = qs('#q-resume');
      if (rz && rz._w && !single()) { var w0 = rz._w; rz.remove(); qRestore(w0); toast('Додано до незавершеної роботи: було ' + w0.items.length + ' фото. «Очистити» - почати з нуля.'); }
      if (single()) { list = list.slice(0, 1); Q.items = []; } // гість: одне крило, нове фото замінює попереднє
      var dups = [];
      Promise.all(list.map(function (f) {
        return sha256(f).catch(function () { return 'n:' + f.name + ':' + f.size + ':' + f.lastModified; });
      })).then(function (hs) {
        var have = {};
        Q.items.forEach(function (x) { if (x.hash) have[x.hash] = x; });
        list.forEach(function (f, i) {
          var old = have[hs[i]];
          if (old) { dups.push(f.name === old.file ? f.name : f.name + ' = ' + old.file); return; }
          var it = { id: ++Q.seq, file: f.name, rel: f.webkitRelativePath || f._rel || '', src: URL.createObjectURL(f), blob: f, st: 'wait', hash: hs[i] };
          have[hs[i]] = it; Q.items.push(it); Q.ack = false; Q.ckShut = false;
        });
        if (dups.length) toast(dups.length === 1 ? 'Це фото вже є в списку: ' + dups[0] : 'Вже є в списку, пропущено фото: ' + dups.length, true);
        render(); run();
      });
    }
    qs('#q-file').addEventListener('change', function () { add(this.files); this.value = ''; });
    var hl = qs('#q-howlay'); if (hl) hl.addEventListener('click', function (e) { e.preventDefault(); layHelp(); });
    // 1.50.11: ⓘ у полі фото і посилання під ним відкривають одне спливаюче вікно з усіма порадами.
    var howto = function (e) { if (e) { e.preventDefault(); e.stopPropagation(); } opPop(L('Як сфотографувати крило', 'How to photograph a wing'), qs('#q-howto')); };
    qs('#q-tips').addEventListener('click', howto);
    qs('#q-dir').addEventListener('change', function () {
      var fs = Array.prototype.slice.call(this.files || []).sort(function (a, b) { return (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name); });
      add(fs); this.value = '';
    });
    qs('#q-cam').addEventListener('change', function () { add(this.files); this.value = ''; });
    qs('#q-ppm').addEventListener('input', function () { Q.ppm = this.value; Q.items.forEach(calc); render(); });
    qs('#q-sample').addEventListener('input', function () { Q.sample = this.value.trim(); });
    var drop = qs('#q-drop');
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    // Перетягнута папка: обходимо її (з підпапками) через FileSystemEntry.
    function walk(entry, out) {
      if (!entry) return Promise.resolve();
      if (entry.isFile) return new Promise(function (res) { entry.file(function (f) { try { f._rel = String(entry.fullPath || '').replace(/^\//, ''); } catch (e) {} out.push(f); res(); }, function () { res(); }); });
      if (!entry.isDirectory) return Promise.resolve();
      var rd = entry.createReader(), all = [];
      return new Promise(function (res) {
        (function more() { rd.readEntries(function (es) { if (!es.length) return res(); all = all.concat(es); more(); }, function () { res(); }); })();
      }).then(function () { return Promise.all(all.map(function (e) { return walk(e, out); })); });
    }
    var out0 = qs('#q-out');
    ['dragenter', 'dragover'].forEach(function (ev) { out0.addEventListener(ev, function (e) { e.preventDefault(); out0.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { out0.addEventListener(ev, function (e) { e.preventDefault(); out0.classList.remove('over'); }); });
    out0.addEventListener('drop', onDrop);
    drop.addEventListener('drop', onDrop);
    function onDrop(e) {
      var items = e.dataTransfer.items, ents = [];
      if (items) for (var i = 0; i < items.length; i++) { var en = items[i].webkitGetAsEntry && items[i].webkitGetAsEntry(); if (en) ents.push(en); }
      if (!ents.some(function (en) { return en.isDirectory; })) return add(e.dataTransfer.files);
      var out = [];
      Promise.all(ents.map(function (en) { return walk(en, out); })).then(function () {
        add(out.sort(function (a, b) { return a.name.localeCompare(b.name); }));
      });
    }
    qs('#q-tips-b').addEventListener('click', howto);
    qs('#q-demo').addEventListener('click', function () {
      var D = BMWing.DEMO;
      if (single()) Q.items = [];
      if (!Q.ppm) Q.ppm = String(D.pxPerMm);
      qs('#q-ppm').value = Q.ppm;
      // Точки авторів бази Oleksa et al. 2023; автоматика для прикладу не потрібна.
      var it = { id: ++Q.seq, file: D.file, src: BMApi.base + 'assets/demo/AT-0001-031-003678-R.png', st: 'ok', landmarks: D.landmarks.slice(), w: D.width, h: D.height, demo: true };
      Q.items.push(it); Q.ack = false; calc(it); render();
      if (autoAvailable() && window.BMAuto.ready) window.BMAuto.ready().then(function () { calc(it); render(); }).catch(function () {});
    });
    render(); run();
    /* 1.50.15 (Євген, Android: «натиснув вставити фото - і опинився тут без фото», кілька разів): поки відкрита галерея чи камера,
       телефон може закрити вкладку, щоб звільнити памʼять; вибране фото тоді до сторінки не доходить. Не мовчимо - кажемо, що сталося. */
    try { var pk = +sessionStorage.getItem('bm-pick') || 0; sessionStorage.removeItem('bm-pick');
      if (pk && Date.now() - pk < 15 * 60000 && !Q.items.length) { var pn = document.createElement('div'); pn.className = 'card callout warn'; pn.id = 'q-lost'; pn.setAttribute('role', 'status');
        pn.innerHTML = '<p><b>Фото не дійшло.</b> Поки була відкрита галерея, телефон перезавантажив сторінку. Оберіть фото ще раз.</p>';
        var o2 = qs('#q-start') || qs('#q-out'); if (o2) o2.parentNode.insertBefore(pn, o2); } } catch (e) {}
    // Незавершена робота з попереднього відкриття сторінки.
    if (!Q.items.length && !single()) BMApi.workGet('quick').then(function (w) {
      if (!w || !w.items || !w.items.length || Q.items.length) return;
      var nw = w.items.filter(function (x) { return x.st === 'wait'; }).length, el = document.createElement('div');
      el.className = 'card callout info'; el.id = 'q-resume';
      el.innerHTML = '<p><b>Є незавершена робота</b> від ' + esc(new Date(w.at).toLocaleString('uk-UA', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })) + ': ' + w.items.length + ' фото' + (nw ? ', з них ще не пораховано ' + nw : '') + '. Фото й результати збережено лише на цьому пристрої.</p>' +
        '<div class="btns"><button class="btn primary" type="button" id="q-res-go">Продовжити</button><button class="btn" type="button" id="q-res-new">Почати заново</button></div>';
      var out = qs('#q-out'); if (!out) return; out.parentNode.insertBefore(el, out); el._w = w;
      qs('#q-res-go').addEventListener('click', function () { el.remove(); qRestore(w); render(); run(); });
      if (window.BMAuto && BMAuto.ready) BMAuto.ready().then(function () { var o = oldAuto(w.items); if (!o.length || !el.parentNode) return;
        var p = document.createElement('p'); p.className = 'small';
        p.innerHTML = '<b>' + o.length + ' ' + plural(o.length, 'крило', 'крила', 'крил') + '</b> розпізнано попередньою версією ' + esc(autoVerOf(o[0])) + '. Нова версія ' + esc(BMAuto.version) + ' точніше ставить точки на дрібних крилах. Крила, які ви підтвердили чи виправили, лишаться як є. ' +
          '<button class="btn sm primary" type="button" id="q-res-re">Продовжити й перерахувати</button>';
        el.insertBefore(p, el.querySelector('.btns'));
        qs('#q-res-re').addEventListener('click', function () { el.remove(); qRestore(w); qRecompute(); }); }).catch(function () {});
      qs('#q-res-new').addEventListener('click', function () { el.remove(); BMApi.workDel('quick'); });
    });
  }
  /* Конкретні проблеми фото з самих точок: які точки біля краю кадру (крило може бути обрізане)
     і які стоять незвично відносно типової форми крила (Прокрустове суміщення з еталонним крилом, з дзеркаленням). */
  var SIDE_UK = { l: 'лівого', r: 'правого', t: 'верхнього', b: 'нижнього' };
  function photoIssues(it) {
    var L = it.landmarks, out = { pts: [], msgs: [] };
    if (!L || L.length !== 19) return out;
    // Неповне крило (auto.js 2.0): частини точок немає в кадрі. Кажемо, яких саме і що пораховано.
    var inf = it.info || {}, miss = BMWing.missing(L);
    if (it.atyp) out.msgs.push('Форма крила незвична порівняно з крилами в базі, тому расу за ним не визначаємо. Кубітальний індекс показано. Перевірте, чи всі точки стоять на своїх перетинах жилок.');
    var wk0 = it.st === 'check' ? (inf.weakPts || []) : [];
    if (!ciOk(it) && !wk0.length) out.msgs.push('Кубітальний індекс ненадійний: точку 1, 2 або 4 розпізнано погано. У середнє по сімʼї й висновок про расу він не входить. Натисніть «Виправити точки», перевірте ці три точки, і індекс буде враховано.');
    if (it.asp && it.st !== 'fixed') out.msgs.push('Фото розтягнуте ' + (it.asp.axis === 'x' ? 'по ширині' : 'по висоті') + ', пропорції ми виправили самі. Надсилайте фото з камери без зміни розміру.');
    if (miss.length && it.st !== 'fixed') {
      var pm = (inf.partial && inf.partial.missing && inf.partial.missing.length) ? inf.partial.missing.join('; ') : (miss.length === 1 ? 'точка ' : 'точки ') + miss.join(', ');
      out.msgs.push('Крило в кадрі не повністю, бракує: ' + pm + '. ' +
        (it.r && it.r.ci_goetze != null ? (it.atyp ? 'Індекс пораховано ' : 'Індекс і расу пораховано ') + (miss.length > 1 ? 'без них' : 'без неї') + '. ' : 'Кубітального індексу без цих точок немає. ') +
        'Наступного разу зніміть крило цілком, від основи до верхівки.');
    }
    if (it.w && it.h) {
      var m = 0.02 * Math.min(it.w, it.h), sides = {};
      L.forEach(function (p, i) {
        if (!p) return;
        var sd = p[0] < m ? 'l' : p[0] > it.w - m ? 'r' : p[1] < m ? 't' : p[1] > it.h - m ? 'b' : '';
        if (sd) { (sides[sd] = sides[sd] || []).push(i + 1); out.pts.push(i); }
      });
      Object.keys(sides).forEach(function (sd) {
        var a = sides[sd];
        out.msgs.push((a.length === 1 ? 'Точка ' + a[0] + ' біля ' : 'Точки ' + a.join(', ') + ' біля ') + SIDE_UK[sd] + ' краю кадру: крило, ймовірно, обрізане. Зсуньте крило від цього краю (під мікроскопом зменште збільшення) і зніміть ще раз.');
      });
    }
    // Погано розпізнані точки: auto.js віддасть їх як info.weakPts (номери 1–19), коли збіг шаблону в точці низький.
    var wk = ((it.info || {}).weakPts || []).filter(function (k) { return out.pts.indexOf(k - 1) < 0; });
    if (it.st === 'check' && wk.length) {
      wk.forEach(function (k) { out.pts.push(k - 1); });
      out.msgs.push((wk.length === 1 ? 'Точку ' + wk[0] : 'Точки ' + wk.join(', ')) + ' розпізнано погано (червоне коло на фото): жилка там нечітка.' + (it.ciWeak ? ' Тому кубітальний індекс орієнтовний: у середнє по сімʼї й висновок про расу він не входить.' : '') + ' Натисніть «Виправити точки» і перетягніть ' + (wk.length === 1 ? 'її' : 'їх') + ' на перетин жилок.');
    } else if (it.st === 'check' && !out.msgs.length) {
      out.msgs.push('Жилки на фото нечіткі (розмите, дрібне або старе фото), тож частина точок може бути зсунута. Натисніть «Виправити точки» і перевірте, чи кожна точка стоїть на перетині жилок; неточну перетягніть. Або зніміть крило різкіше.');
    }
    return out;
  }
  /* Для крила без частини точок класифікатор потребує еталон wing_ref.json: вантажимо раз і перераховуємо. */
  var refAsked = false;
  function needRef(L) {
    if (refAsked || !L || L.every(Boolean) || !autoAvailable() || !window.BMAuto.refReady) return;
    refAsked = true;
    window.BMAuto.refReady().then(function () { Q.items.forEach(function (x) { if (x.landmarks) calc(x); }); render(); }, function () {});
  }
  /* Точки для вимірів: з виправленням пропорцій кадру (auto.js 2.1, info.aspectFix). На фото малюємо it.landmarks. */
  function mL(x) { return BMWing.toMeasure(x.landmarks, x.asp); }
  function mW(x) { return x.asp && x.asp.axis === 'x' ? +(x.w / x.asp.factor).toFixed(2) : x.w; }
  function mH(x) { return BMWing.measureH(x.h, x.asp); }
  function calc(it) {
    needRef(it.landmarks);
    it.r = it.landmarks ? BMWing.compute(mL(it), (parseFloat(Q.ppm) || 0) * (it.shrunk && it.shrunk.k ? it.shrunk.k : 1) || null) : null;
    it.cls = it.landmarks && !rough(it) && !it.atyp ? classifyLm([mL(it)], true) : null;
    it.iss = photoIssues(it);
    // 1.44.0: межі КІ (BMAuto.indices, сотні випадкових повторів) рахуємо, лише коли їх показують: на роботі з сотнями крил
    // відновлення й перерахунок «замерзали» на секунди.
    var memo; Object.defineProperty(it, 'ind', { configurable: true, enumerable: false, get: function () {
      if (memo === undefined) { memo = null; if (it.landmarks && autoAvailable() && window.BMAuto.indices) { try { memo = window.BMAuto.indices(mL(it)); } catch (e) { memo = null; } } } return memo; },
      set: function (v) { memo = v; } });
  }
  /* КІ з 90 % межами, що враховують похибку автоматичних точок: «2,73 (2,42–3,07)». */
  function ciTxt(it) {
    var v = fmt(it.r.ci_goetze, 2), d = it.ind;
    if (!ciOk(it)) return v + ' <span class="bad-t" title="Точку 1, 2 або 4 розпізнано погано">ненадійний</span>';
    return d && d.ci_lo != null && d.ci_hi != null && it.st !== 'fixed' ? v + ' <span class="muted">(' + fmt(d.ci_lo, 2) + '–' + fmt(d.ci_hi, 2) + ')</span>' : v;
  }
  /* Рівень якості результату (правило Євгена, 25.12.2026): «Надійно», «Швидка перевірка», «Не виміряно».
     Рівень і чек вимог беремо з модуля розпізнавання (auto.js 4.2: info.quality, qualityText, checks), а не рахуємо тут удруге.
     Точки, виправлені людиною, вважаємо перевіреними. Для старішого модуля без цих полів - запасне правило за його ж ознаками. */
  var QLV = { reliable: ['Надійно', 'ok'], quick: ['Швидка перевірка', 'warn'], none: ['Не виміряно', 'bad'] };
  function qual(it) {
    var inf = it.info || {};
    if (it.bad || it.st === 'need' || !it.landmarks) return { lv: 'none', text: it.bad ? 'Файл не відкрився.' : (failWhy(it).t || ''), checks: inf.checks || [] };
    if (it.st === 'fixed') return { lv: 'reliable', text: 'Точки перевірено й виправлено вручну.', checks: [] , fixed: true };
    if (inf.quality && QLV[inf.quality]) return { lv: inf.quality, text: inf.qualityText || inf.ciNote || '', checks: inf.checks || [] };
    var quick = rough(it) || !ciOk(it) || it.st === 'check';
    return { lv: quick ? 'quick' : 'reliable', text: quick ? (it.ciNote || 'Частину точок розпізнано непевно.') : '', checks: [] };
  }
  function qBadge(q) { var l = QLV[q.lv]; return '<span class="q-lv q-lv-' + l[1] + '">' + l[0] + '</span>'; }
  // Службові значення модуля - простими словами.
  var CHK_WORD = { ok: 'пройдено', uncertain: 'непевна', failed: 'не пройдено', template: 'за шаблонами', nn: 'запасна нейромережа' };
  function chkVal(v, unit) {
    if (v == null || v === '') return '';
    if (Array.isArray(v)) return v.length ? v.join(', ') : 'немає';
    if (typeof v === 'number') return fmt(v, v % 1 ? 1 : 0) + (unit ? ' ' + (unit === 'px' ? 'пікс.' : unit) : '');
    return CHK_WORD[v] || String(v);
  }
  function chkLine(c) {
    var need = c.need == null || c.need === '' ? '' : (typeof c.need === 'number' ? 'від ' + chkVal(c.need, c.unit) : Array.isArray(c.need) ? (c.need.length ? c.need.join(', ') : 'жодної') : chkVal(c.need, c.unit));
    return (c.pass ? '✓ ' : '✗ ') + (c.name || c.id) + ': ' + chkVal(c.value, c.unit) + (c.pass || !need ? '' : ' (треба ' + need + ')');
  }
  function chkHtml(q) {
    if (!q.checks || !q.checks.length) return '';
    var n = q.checks.filter(function (c) { return c.pass; }).length;
    return '<details class="q-chk"><summary>Чек фото: пройдено ' + n + ' з ' + q.checks.length + '</summary><ul>' + q.checks.map(function (c) {
      return '<li class="' + (c.pass ? 'ok-t' : 'bad-t') + '">' + esc(chkLine(c)) + '</li>'; }).join('') + '</ul></details>';
  }
  /* Попередження для фото: конкретно, що не так і що зробити. Показуємо окремим рядком на всю ширину під фото. */
  function stMsgs(it) {
    if (it.st === 'fixed') return [];
    var m = (it.iss && it.iss.msgs.slice()) || [];
    // Неповне й розтягнуте крило ми вже пояснили своїми словами (photoIssues), текст модуля про це не повторюємо.
    if (it.warn && !/частина точок непевна/.test(it.warn) && !it.asp && !BMWing.missing(it.landmarks || []).length) m.push(reasonTxt(it.warn));
    return m;
  }
  function stTxt(it) {
    if (it.st === 'fixed') return '<span class="ok-t">✓ ' + L('виправлено', 'edited') + '</span>';
    return qBadge(qual(it));
  }
  /* Кілька проблем фото - окремими пунктами, щоб на телефоні не було суцільного абзацу. */
  function msgList(a) { return a.length === 1 ? esc(a[0]) : '<ul class="q-msgl">' + a.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>'; }
  function msgRow(cls, html, nc) { return '<tr class="q-msg ' + cls + '"><td colspan="' + nc + '"><div class="q-msgin">' + html + '</div></td></tr>'; }
  /* Етапи аналізу одного фото з частками загальної шкали. Етапи всередині розпізнавання
     (пошук крила, точки, перевірка) приходять від модуля BMAuto через onProgress, якщо він їх повідомляє;
     інакше шкала рухається за оцінкою часу (≈1,3 с на мегапіксель) і перескакує, коли етап справді завершено. */
  var STAGES = { load: ['Завантаження фото', 0, 8], prep: ['Підготовка зображення', 8, 14], search: ['Пошук крила', 14, 40],
    landmarks: ['Розстановка точок', 40, 58], retry: ['Шукаю крило під іншим кутом', 58, 74], rotate: ['Шукаю крило під іншим кутом', 58, 74],
    check: ['Перевірка крила', 74, 78], many: ['Розпізнавання кількох крил', 0, 100], nn: ['Пошук нейромережею', 78, 92], classify: ['Класифікація', 92, 100] };
  function setStage(it, st, f) {
    var g = STAGES[st] || STAGES.search;
    it.stage = st; it.pct = Math.max(it.pct || 0, g[1] + (g[2] - g[1]) * Math.min(1, Math.max(0, f || 0)));
    paintProg(it);
  }
  /* Модуль повідомляє про хід дуже часто (сотні разів за фото), а фото рахуються по кілька одночасно:
     малюємо смужку не частіше, ніж раз на 200 мс на фото, щоб не забирати час у розпізнавання. */
  var ppAll = 0;
  /* Живий показ скельця: фото в сірому й притемнене, на ньому білі проколи 1 пікс. кожного готового крила. */
  function liveDraw(it) {
    var cv = document.getElementById('lv-' + it.id); if (!cv || !cv.clientWidth) return;
    var now = Date.now(); if (it._lv && now - it._lv < 300) { clearTimeout(it._lvT); it._lvT = setTimeout(function () { liveDraw(it); }, 320); return; } it._lv = now;
    var go = function (base) {
      if (cv.width !== base.width) { cv.width = base.width; cv.height = base.height; }
      var x = cv.getContext('2d'); x.drawImage(base, 0, 0);
      var k = base.width / base._w, s = Math.max(1, Math.round(window.devicePixelRatio || 1));
      x.fillStyle = 'rgb(232,232,232)';
      (it.live || []).forEach(function (L) { L.forEach(function (p) { if (p) x.fillRect(Math.round(p[0] * k), Math.round(p[1] * k), s, s); }); });
    };
    if (it._lvBase && it._lvBase.width === Math.round(cv.clientWidth * (window.devicePixelRatio || 1))) return go(it._lvBase);
    loadImage(it.src).then(function (img) {
      var W = Math.round(cv.clientWidth * (window.devicePixelRatio || 1)), H = Math.round(W * img.naturalHeight / img.naturalWidth);
      var b = document.createElement('canvas'); b.width = W; b.height = H; b._w = img.naturalWidth; var x = b.getContext('2d'); x.drawImage(img, 0, 0, W, H);
      try { var d = x.getImageData(0, 0, W, H), a = d.data; for (var q = 0; q < a.length; q += 4) { var g = (0.299 * a[q] + 0.587 * a[q + 1] + 0.114 * a[q + 2]) * 0.27 + 4; a[q] = a[q + 1] = a[q + 2] = g; } x.putImageData(d, 0, 0); } catch (e) {}
      it._lvBase = b; go(b);
    }).catch(function () {});
  }
  function paintProg(it) {
    var now = Date.now();
    if (it._pp && now - it._pp < 200) return;
    it._pp = now;
    var b = document.getElementById('pb-' + it.id), t = document.getElementById('ps-' + it.id);
    if (b) b.style.width = Math.round(it.pct || 0) + '%';
    if (t) t.textContent = (it.stageTxt || (STAGES[it.stage] ? STAGES[it.stage][0] : 'Аналіз')) + ' · ' + Math.round(it.pct || 0) + ' %';
    if (now - ppAll < 250) return;
    ppAll = now;
    var pc = qPhotos(), n = pc.n - pc.stopped, done = n - pc.busy;
    var part = Q.items.reduce(function (a, x) { return a + (x.st === 'run' ? (x.pct || 0) / 100 : 0); }, 0);
    var all = n ? 100 * (done + part) / n : 0;
    var ob = document.getElementById('pb-all'), ot = document.getElementById('ps-all');
    if (ob) ob.style.width = all.toFixed(1) + '%';
    if (ot) ot.textContent = Math.round(all) + ' %';
    var on = document.getElementById('pn-all'); if (on) on.textContent = done;
  }
  /* Черга: одночасно рахується стільки фото, скільки потоків у пулі; решта чекає. Людина може додати
     скільки завгодно фото: у пам'яті тримаємо лише посилання на файли, а зображення - тільки тих, що рахуються зараз. */
  var nRun = 0, manyBusy = false, rTimer = null;
  function renderSoon() {
    if (!nRun && !Q.items.some(function (x) { return x.st === 'wait'; })) { clearTimeout(rTimer); rTimer = null; return render(); }
    if (rTimer) return;
    // Перемальовування сторінки зі списком сотень фото важке і забирає час у розпізнавання:
    // поки йде обробка, малюємо не частіше, ніж щоб воно займало ~10 % часу.
    rTimer = setTimeout(function () { rTimer = null; var t = performance.now(); render(); rCost = performance.now() - t; }, Math.max(600, 10 * rCost));
  }
  var rCost = 0;
  function run() {
    if (manyBusy) return;
    // Скельце (1.34.0): коли поодинокі фото дораховано, беремо фото, де швидкий план знайшов кілька крил.
    if (!nRun) { var mq = Q.items.filter(function (x) { return x.st === 'manyq'; })[0]; if (mq) { mq.st = 'need'; runMany(mq); if (manyBusy) return; } }
    var started = false;
    while (nRun < (autoAvailable() ? poolK() : 1)) {
      var it = Q.items.filter(function (x) { return x.st === 'wait'; })[0];
      if (!it) break;
      runOne(it); started = true;
    }
    if (started) renderSoon();
    else if (!nRun && !manyBusy) setTimeout(autoCheck, 300);   // 1.44.0: усе пораховано - вікно перевірки відкривається само
  }
  /* 1.35.0: великий оригінал (понад 16 Мп, напр. 8160×4592) до пошуку крил зводимо до 4080 пікс. по довшій стороні.
     У повному розмірі одне скельце - 8-10 хв і ~470 МБ памʼяті. Поворот за EXIF враховує createImageBitmap.
     Далі всі точки й рамки - у пікселях зменшеної копії; сам файл людини не змінюється. */
  var BIG_PX = 16e6, BIG_SIDE = 4080;
  function shrinkBig(it) {
    if (it.shrunk != null || !it.blob || !window.createImageBitmap || it.blob.size < 1e6) return Promise.resolve();
    return createImageBitmap(it.blob, { imageOrientation: 'from-image' }).then(function (bm) {
      var W = bm.width, H = bm.height;
      if (W * H <= BIG_PX) { it.shrunk = 0; bm.close(); return; }
      var k = BIG_SIDE / Math.max(W, H), c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k);
      c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); bm.close();
      return new Promise(function (r) { c.toBlob(r, 'image/jpeg', 0.92); }).then(function (b) {
        c.width = c.height = 1; if (!b) { it.shrunk = 0; return; }
        try { URL.revokeObjectURL(it.src); } catch (e) {}
        it.blob = new File([b], it.file, { type: 'image/jpeg' }); it.src = URL.createObjectURL(it.blob); it.shrunk = { w: W, h: H, k: k };
      });
    }).catch(function () { it.shrunk = 0; });
  }
  /* 1.35.0: фото хоботків (з карткою-лінійкою) спершу пізнаємо через objects.js (~1 с) і не шукаємо на них крил (понад хвилину).
     Хоботок рахуємо, лише коли є довжина: помилкові об'єкти на фото крил довжини не мають. */
  function probCheck(it) {
    var b = document.body; if (!b.getAttribute('data-objworker') || !b.getAttribute('data-objects') || !it.blob) return Promise.resolve(false);
    return Promise.race([objectsDetect(it.blob, {}), new Promise(function (r) { setTimeout(function () { r(null); }, 20000); })]).then(function (o) {
      if (!o) return false;
      var P = (o.P || []).filter(function (p) { return p.lengthMm != null && (p.status === 'ok' || p.status === 'range'); });
      if (P.length >= 2 || (P.length >= 1 && o.r && o.r.scale && o.r.scale.card) || (o.P || []).length >= 6) { it.prob = { n: (o.P || []).length }; return true; }
      return false;
    }).catch(function () { return false; });
  }
  function runOne(it) {
    nRun++; it.st = 'run'; it.pct = 0; it.stage = 'load'; setStage(it, 'load', 0);
    shrinkBig(it).then(function () { return it.prob === undefined ? probCheck(it) : !!it.prob; }).then(function (isP) {
      nRun--;
      if (isP) { it.st = 'need'; it.pct = 100; run(); renderSoon(); return; }
      runOneW(it);
    });
  }
  function runOneW(it) {
    nRun++; it.st = 'run'; it.pct = 0; it.stage = 'load'; setStage(it, 'load', 0);
    var timer = null, real = false;
    shrinkBig(it).then(function () { return loadImage(it.src); }).then(function (img) {
      it.w = img.naturalWidth; it.h = img.naturalHeight;
      setStage(it, 'prep', 0);
      var est = 6000 + it.w * it.h / 1e6 * 1500, t0 = Date.now();
      timer = setInterval(function () {
        if (real) return;
        var f = 1 - Math.exp(-(Date.now() - t0) / est * 1.6); // плавно; довше за оцінку - повільніше, але не стоїть
        var p = 14 + 74 * f;
        setStage(it, p < 40 ? 'search' : p < 58 ? 'landmarks' : 'check', p < 40 ? (p - 14) / 26 : p < 58 ? (p - 40) / 18 : (p - 74) / 4);
      }, 200);
      // Спершу швидкий план (≈0,6 с): якщо на фото кілька крил, це скельце - одразу паралельний розбір усіх крил,
      // без повільного пошуку «одного крила» (на скельці він тривав понад хвилину).
      return (document.hidden ? Promise.resolve() : tick()).then(function () { return single() ? 0 : planCount(img); }).then(function (nc) {
        if (nc >= 3) { it.multi = true; it.planN = nc; return { _many: true }; }
        setStage(it, 'search', 0); return autoDetect(img, function (stage, f) { real = true; setStage(it, stage, f); }); })
        .then(function (r) { clearInterval(timer); setStage(it, 'classify', 0); return autoAvailable() && window.BMAuto.ready ? window.BMAuto.ready().then(function () { return r; }, function () { return r; }) : r; });
    }).then(function (r) {
      if (r && r._many) { clearInterval(timer); it.st = 'manyq'; it.stageTxt = 'Скельце: крил ' + it.planN + ', чекає розбору'; return; }
      if (r && r.landmarks) { it.landmarks = r.landmarks; it.asp = (r.info && r.info.aspectFix) || null; it.st = r.reliable ? 'ok' : 'check'; it.info = r.info; it.warn = r.warning; it.atyp = !!r.atyp; it.noRace = !r.raceOk && !r.atyp; it.raceNote = r.raceNote; it.ciWeak = !!r.ciWeak; it.ciNote = r.ciNote; it.multi = !!r.many; } else { it.st = 'need'; it.reason = r && r.reason; it.info = r && r.info; }
      calc(it); it.pct = 100;
    }).catch(function () { it.st = 'need'; it.bad = true; })
      .then(function () { clearInterval(timer); nRun--; if (autoAvailable()) poolTune(); run(); renderSoon(); });
  }
  /* Кілька крил на одному фото (auto.js 2.2, detectMany): кожне знайдене крило стає окремим рядком
     «назва · крило k»; координати - у пікселях усього фото. Скасування зупиняє фоновий потік, фото лишається як було. */
  /* Карта скельця: рамки й номери К1, К2… на самому фото, ті самі, що в списку (виміряні - зелені, невиміряні - червоні). */
  // Скельце розгорнуте: людина відкрила сама, а якщо скельце одне - відкрите одразу.
  function gOpen(id) { var o = Q.openG || {}; if (o[id] != null) return !!o[id]; var g = {}; Q.items.forEach(function (x) { if (x.manyOf) g[x.manyOf] = 1; }); return Object.keys(g).length === 1; }
  function mapsBlock() { return ''; }
  function mapsBlockOld() {
    var ks = Object.keys(Q.maps || {}).filter(function (id) { return gOpen(+id) && Q.items.some(function (x) { return x.manyOf === +id; }); });
    return ks.map(function (id) { var m = Q.maps[id];
      return '<div class="card q-mapc"><h3>Номери крил на фото ' + esc(m.file) + '</h3><canvas class="q-map" data-m="' + id + '"></canvas>' +
        '<p class="small muted">Нумерація: рядами згори вниз, у ряду зліва направо. На тому самому фото номери ті самі за кожного аналізу. Зелена рамка - виміряно, червона - не виміряно (причина в списку).</p></div>'; }).join('');
  }
  function drawMap(cv) {
    var m = (Q.maps || {})[cv.getAttribute('data-m')]; if (!m) return;
    loadImage(m.src).then(function (img) {
      // 1.40.0: лише ділянка з крилами (рамки + поля), не вище 380 пікс.: фото скельця часто вертикальне й переважно порожнє.
      var X0 = 0, Y0 = 0, X1 = img.naturalWidth, Y1 = img.naturalHeight, allP = [].concat.apply([], m.cands.map(function (c) { return c.poly || []; }));
      if (allP.length) { X0 = Math.min.apply(null, allP.map(function (p) { return p[0]; })); X1 = Math.max.apply(null, allP.map(function (p) { return p[0]; }));
        Y0 = Math.min.apply(null, allP.map(function (p) { return p[1]; })); Y1 = Math.max.apply(null, allP.map(function (p) { return p[1]; }));
        var pdd = 0.04 * Math.max(X1 - X0, Y1 - Y0); X0 = Math.max(0, X0 - pdd); Y0 = Math.max(0, Y0 - pdd); X1 = Math.min(img.naturalWidth, X1 + pdd); Y1 = Math.min(img.naturalHeight, Y1 + pdd); }
      var PW = (cv.parentNode && cv.parentNode.clientWidth) || 900, k = Math.min(Math.min(900, PW) / (X1 - X0), 380 / (Y1 - Y0)), d = window.devicePixelRatio || 1;
      var W = Math.round((X1 - X0) * k);
      cv.width = W; cv.height = Math.round((Y1 - Y0) * k); cv.style.maxWidth = W + 'px';
      var x = cv.getContext('2d'); x.drawImage(img, X0, Y0, X1 - X0, Y1 - Y0, 0, 0, cv.width, cv.height);
      x.translate(-X0 * k, -Y0 * k); void d;
      var fs = Math.max(11, Math.min(15, Math.round(W / 40)));
      var mid = +cv.getAttribute('data-m'), byL = {}; Q.items.forEach(function (it) { if (it.manyOf === mid) byL[it.wlabel] = it; });
      cv._hit = [];
      m.cands.forEach(function (c) {
        var it2 = byL[c.label], st = it2 ? wSt(it2) : (c.status === 'measured' ? 'ok' : 'no'), ok = st === 'ok';
        if (it2) cv._hit.push({ id: it2.id, poly: c.poly.map(function (p) { return [(p[0] - X0) * k, (p[1] - Y0) * k]; }) });
        x.strokeStyle = ok ? '#15803d' : st === 'dbt' ? '#d97706' : '#dc2626'; x.lineWidth = 2; x.beginPath();
        c.poly.forEach(function (p, i) { if (i) x.lineTo(p[0] * k, p[1] * k); else x.moveTo(p[0] * k, p[1] * k); }); x.closePath(); x.stroke();
        x.font = 'bold ' + fs + 'px sans-serif'; var t = c.label, tw = x.measureText(t).width, cx = c.cx * k, cy = c.cy * k;
        x.fillStyle = 'rgba(255,255,255,.9)'; x.fillRect(cx - tw / 2 - 4, cy - fs / 2 - 3, tw + 8, fs + 6);
        x.fillStyle = ok ? '#14532d' : st === 'dbt' ? '#92400e' : '#991b1b'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, cx, cy);
      });
    }).catch(function () {});
  }
  function runMany(it) {
    if (nRun || manyBusy || !autoAvailable() || !window.BMAuto.detectMany) return;
    manyBusy = true;
    var keep = { st: it.st, pct: it.pct };
    it.st = 'run'; it.manyRun = true; it.pct = 0; it.stage = 'many'; it.stageTxt = 'Шукаємо крила на фото'; render();
    // 1.43.0: живий рядок «Ділянка 10 з 13 · крил 5 · 24 с» іде від таймера сторінки, а не від потоку: видно рух, навіть коли ділянка рахується довго.
    var tS = Date.now(), tL = tS, pI = 0, pN = 0, wl = 0, skp = 0;
    var line = function () { var now = Date.now(), slow = pN && pI < pN && now - tL > 10000;
      it.stageTxt = (pN ? 'Ділянка ' + Math.min(pI + 1, pN) + ' з ' + pN + (it.live ? ' · крил з точками ' + it.live.length : '') : 'Шукаємо крила на фото') + ' · ' + Math.round((now - tS) / 1000) + ' с' + (slow ? ' · складне крило, ще трохи' : '');
      var sb = document.getElementById('q-many-skip'); if (sb) sb.hidden = !slow;
      it._pp = 0; paintProg(it); };
    var tick = setInterval(line, 1000);
    var done = function () { clearInterval(tick); it.manyRun = false; it.stageTxt = null; manyBusy = false; manyCancel = null; manySkip = null; };
    loadImage(it.src).then(function (img) {
      var c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
      var dd = x.getImageData(0, 0, c.width, c.height); c.width = c.height = 0;
      return detectManyData(dd, function (stage, f, i, n) {
        if (stage === 'wing' && n) {
          // 1.38.0: кожне крило показуємо, щойно воно готове - проколи на фото скельця ростуть по одному.
          var R4 = arguments[4], L = R4 && ((R4.r && R4.r.landmarks) || R4.landmarks); if (L && L.filter(Boolean).length >= 10) (it.live = it.live || []).push(L);
          if (arguments[5]) skp++;
          pI = i; pN = n; tL = Date.now(); it.pct = Math.max(it.pct || 0, 100 * (f || 0)); line(); liveDraw(it);
        }
      });
    }).then(function (res) {
      done();
      var ws = (res && res.wings) || [];
      var mi = (res && res.info) || {};
      // Сталі номери К1, К2… (auto.js 4.2): виміряні й невиміряні крила скельця, рядами згори вниз, у ряду зліва направо.
      // Якщо жодне крило не виміряно, але ділянки знайдено, показуємо їх на карті з номерами й причинами, а не лише повідомлення.
      var cands = (mi.candidates || []).filter(function (c) { return c.kind === 'wing' && c.status !== 'other'; });
      var nm = cands.filter(function (c) { return c.status === 'not_measurable'; });
      if (!ws.length && !nm.length && mi.wingLikeNotMeasured && mi.reasonText) { it.st = keep.st; it.pct = 100; it.multi = false; render(); run(); return toast('Окремих крил виміряти не вдалося.', true); }
      if (!ws.length && !nm.length && keep.st === 'need') { it.st = keep.st; it.pct = 100; render(); run(); return toast('Окремих крил на фото розпізнати не вдалося.', true); }
      if (ws.length < 2 && !nm.length && keep.st !== 'need') { it.st = keep.st; it.pct = 100; it.multi = false; render(); run(); return toast('Знайдено лише одне крило. Крила не мають торкатися.'); }
      ws = ws.slice().sort(function (a, b) { return (a.n || 1e9) - (b.n || 1e9); });
      Q.maps = Q.maps || {};
      Q.maps[it.id] = { src: it.src, blob: it.blob, file: it.file, w: it.w, h: it.h, cands: cands, rule: mi.numbering || null };
      var at = Q.items.indexOf(it), rows = ws.map(function (w, k) {
        var info = w.info || {}, lab = w.label || ('К' + (k + 1)), cd = cands.filter(function (c) { return c.label === lab; })[0] || null, n = {
          id: ++Q.seq, file: it.file + ' · ' + lab, wlabel: lab, blob: it.blob, cand: cd ? { cx: cd.cx, cy: cd.cy, lengthPx: cd.lengthPx } : null, rel: it.rel, src: it.src, hash: it.hash, w: it.w, h: it.h, manyOf: it.id, shrunk: it.shrunk,
          landmarks: w.landmarks.map(function (p) { return p ? [+(+p[0]).toFixed(2), +(+p[1]).toFixed(2)] : null; }),
          asp: info.aspectFix || null, st: w.reliable ? 'ok' : 'check', info: info, warn: info.warning || '', pct: 100,
          atyp: (info.issues || []).indexOf('atypical') >= 0, ciWeak: info.ciReliable === false, ciNote: info.ciNote || '', raceNote: info.raceNote || '' };
        n.noRace = w.raceOk === false && !n.atyp;
        // auto.js 5.x: форма крила на скельці відхиляється від спільної більше ніж удвічі від медіани - «сумнівне», у середнє не входить.
        if (info.counted === false) n.excl = 'shape';
        calc(n); return n;
      });
      // Невиміряні крила теж у списку, зі своїм номером і причиною.
      nm.forEach(function (c) {
        rows.push({ id: ++Q.seq, file: it.file + ' · ' + c.label, wlabel: c.label, blob: it.blob, cand: { cx: c.cx, cy: c.cy, lengthPx: c.lengthPx }, rel: it.rel, src: it.src, hash: it.hash, w: it.w, h: it.h, manyOf: it.id, shrunk: it.shrunk,
          approx: c.approxLandmarks && c.approxLandmarks.length === 19 ? c.approxLandmarks : null, landmarks: null, st: 'need', pct: 100, info: { code: 'not_measurable', reasonCode: c.reasonCode, reasonText: c.reasonText, quality: 'none', qualityText: c.reasonText } });
      });
      rows.sort(function (a, b) { return (parseInt((a.wlabel || '').slice(1), 10) || 1e9) - (parseInt((b.wlabel || '').slice(1), 10) || 1e9); });
      Q.items.splice.apply(Q.items, [at, 1].concat(rows));
      render(); run(); toast('Виміряно ' + ws.length + ' з ' + (ws.length + nm.length) + ' крил' + (skp ? '; ' + skp + ' ділянок пропущено: рахувались задовго' : ''));
    }).catch(function (e) {
      done(); it.st = keep.st; it.pct = 100; render(); run();
      if (!(e && e.message === 'cancel')) toast(e && e.message === 'slow_plan' ? 'Пошук крил на фото триває задовго. Спробуйте менше фото або на компʼютері.' : 'Не вдалося розпізнати кілька крил на цьому фото.', true);
    });
  }
  // Точки з нечіткого фото без ручного виправлення: у результат і середні не входять.
  function rough(x) { return !!x.noRace && x.st !== 'fixed' && !smallQ(x); }
  // auto.js 4.4.0: дрібне крило скельця з точками малої мережі (якість «Швидка перевірка», raceOk=false) - не розмите, а орієнтовне.
  function smallQ(x) { return !!(x.manyOf && x.landmarks && x.st !== 'fixed' && (x.info || {}).quality === 'quick'); }
  // Кубітальний індекс надійний, якщо точки 1, 2, 4 знайдено впевнено (auto.js 2.2) або людина перевірила точки.
  // 1.46.0: людина подивилась і прийняла точки («Проколи на місці») - індекс враховуємо, як і після виправлення.
  function ciOk(x) { return !(x.ciWeak && x.st !== 'fixed' && !(x.conf && !x.conf.skip)); }
  /* Анонімна статистика вимірів: один рядок на вимір, коли всі фото оброблено. Без фото, назв файлів, точок і IP.
     Ключ виміру випадковий (оновлення того самого виміру не множить рядки), хеш набору фото не дає повторному
     скануванню тих самих фото додати рядок. Вимикається на сторінці; помилки запису на аналіз не впливають. */
  var STAT_VER = 'v45';
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  function statOff() { return lsGet('bm-nostats') === '1'; }
  function hex(n) { var a = new Uint8Array(n / 2); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function deviceKind() {
    var w = Math.min(screen.width || innerWidth, innerWidth), touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    return touch && w < 768 ? 'mobile' : touch && w < 1200 ? 'tablet' : 'desktop';
  }
  function statsKick() {
    clearTimeout(Q.statT);
    if (Q.items.some(function (x) { return x.st === 'run' || x.st === 'wait'; })) return;
    Q.statT = setTimeout(function () {
      rawSend();
      if (!statOff() && S.statsOn !== false && window.crypto && crypto.subtle) statsSend();
    }, 4000);
  }
  /* Сирі дані (методика 09, 12.1.3): 19 точок кожного крила, розміри, масштаб, SHA-256 і назва файлу.
     Фото не надсилається. Кожен новий набір точок (автоматичний чи виправлений) - окремий запис. */
  function rawSend() {
    if (S.rawOn === false || !S.me) return; // гість: сирі дані лишаються в браузері й у файлі вивантаження
    try {
      Q.rawSent = Q.rawSent || {};
      var items = Q.items.filter(function (x) { return !x.demo && x.landmarks && x.w && x.h && /^[0-9a-f]{64}$/.test(x.hash || ''); }).map(function (x) {
        return { key: x.hash + JSON.stringify(x.landmarks) + (x.excl || ''), o: { sha256: x.hash, file: x.file, rel: x.rel || '', width: x.w, height: x.h,
          px_per_mm: parseFloat(Q.ppm) || null, landmarks: x.landmarks, aspect_fix: BMWing.aspStr(x.asp), lm_source: x.st === 'ok' ? 'auto' : x.st === 'check' ? 'check' : null, rejected: x.excl || null } };
      }).filter(function (it) { return !Q.rawSent[it.key]; });
      if (!items.length) return;
      var run = Q.run || (Q.run = hex(32));
      BMApi.post('/raw', { run: run, items: items.map(function (it) { return it.o; }) }).then(function () {
        items.forEach(function (it) { Q.rawSent[it.key] = 1; });
      }).catch(function () {});
    } catch (e) {}
  }
  function statsSend() {
    try {
      var real = Q.items.filter(function (x) { return !x.demo && x.hash && x.st !== 'stop'; });
      if (!real.length) return;
      var done = real.filter(function (x) { return x.r && !rough(x) && !x.excl; }), fails = {};
      real.forEach(function (x) {
        if (done.indexOf(x) >= 0) return;
        var k = x.bad ? 'bad_file' : x.st === 'need' ? failWhy(x).k : rough(x) ? 'rough' : 'unknown';
        fails[k] = (fails[k] || 0) + 1;
      });
      var E = done.length ? normEval(done) : null, mean = function (k) { return done.length ? stats(done.map(function (x) { return x.r[k]; })).mean : null; };
      var body = { n_photos: real.length, n_ok: done.length, n_check: done.filter(function (x) { return x.st === 'check'; }).length,
        n_fail: real.length - done.length, fails: fails, ci: mean('ci_goetze'), alp: mean('ci_alpatov'),
        races: E ? E.hits.map(function (o) { return o.rc.id; }) : [], tz: (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } })(), device: deviceKind(), ver: ((S.versions && S.versions.site) || STAT_VER) };
      var sig = JSON.stringify(body) + real.map(function (x) { return x.hash; }).sort().join();
      if (sig === Q.statSig) return;
      var hs = real.map(function (x) { return x.hash; }).sort().join('|');
      crypto.subtle.digest('SHA-256', new TextEncoder().encode(hs)).then(function (h) {
        body.set = Array.prototype.map.call(new Uint8Array(h), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('').slice(0, 32);
        body.run = Q.run || (Q.run = hex(32));
        Q.statSig = sig;
        return BMApi.post('/stats', body);
      }).catch(function () {});
    } catch (e) {}
  }
  /* Коли зроблено аналіз і якими версіями: для порівняння з наступними вимірами. */
  /* Рядок «пораховано версіями…» для екранів і друку. */
  function verLine() {
    var V = S.versions || {};
    var v = [S.algoVer && 'розпізнавання ' + verShort(S.algoVer), V.formulas && 'формули ' + V.formulas, S.normsVer && 'норми ' + S.normsVer].filter(Boolean).join(', ');
    return v ? ' · BeeMorf ' + (V.site || '') + ' (' + v + ')' : '';
  }
  /* 1.48.6 (Євген: «ніякого І… винесемо в кут»): позначку під блоками прибрано, версії - у закріпленому написі в куті (verFix) і відкритим рядком у «Довідці». */
  function verTag() { return ''; }
  function verFull() { var V = S.versions || {}; if (!V.site) return '';
    return 'Версії: сайт ' + V.site + ', ' + [S.algoVer && 'розпізнавання ' + verShort(S.algoVer), V.formulas && 'формули ' + V.formulas, S.normsVer && 'норми ' + S.normsVer].filter(Boolean).join(', ') + '. Перша цифра змінюється, коли змінюються результати.'; }
  function verFix() { var st = verStamp(); if (!st) return; document.querySelectorAll('.ver-fix').forEach(function (x) { x.textContent = st; }); }
  function verShort(v) { return String(v || '').split('+')[0]; }
  /* 1.48.5 (Євген: версія розпізнавання потрібна на скріншотах): один дрібний напис «website v1.48.5 · scan v6.2.0». */
  function verStamp() { var V = S.versions || {}, rec = S.algoVer ? verShort(S.algoVer) : V.recognition; return (V.site ? 'website v' + V.site : '') + (V.site && rec ? ' · ' : '') + (rec ? 'scan v' + rec : ''); }
  /* 1.50.12 (Євген): експорт для всіх. «Експорт» одразу завантажує файл за останнім вибором (типово Excel), ▾ - короткий вибір.
     Назва файла: BeeMorf_<фото>_<дата>; у CSV і TPS до назви ще й версії (у самому файлі лише дані, щоб читали інші програми);
     в Excel і на картинці дата, джерело й версії - підписом унизу. Норм у файлі немає. Перший стовпець - фото, другий - номер крила на ньому. */
  var EXP = (function () { var d = { f: 'xlsx', u: 'px', ci: 'n', sep: 'auto' }; try { var j = JSON.parse(localStorage.getItem('bm-exp') || '{}'); for (var k in j) d[k] = j[k]; } catch (e) {} return d; })();
  function expSave() { try { localStorage.setItem('bm-exp', JSON.stringify(EXP)); } catch (e) {} }
  function expVers() { var V = S.versions || {}; return { site: V.site || '', scan: verShort(S.algoVer) || V.recognition || '', norms: S.normsVer || V.norms || '' }; }
  function expDay() { var t = Q.at || new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }
  function expName(items, ext, withVer) {
    var nm = items.length === 1 ? String(items[0].file || 'krylo').replace(/\.\w+$/, '') : items.length + '_kryl';
    nm = nm.replace(/[\\\/:*?"<>|\s]+/g, '_').replace(/^[=+\-@]+/, '').slice(0, 60) || 'krylo';
    var v = expVers(); return 'BeeMorf_' + nm + '_' + expDay() + (withVer ? '_site' + v.site + '_scan' + v.scan + '_norms' + v.norms : '') + '.' + ext;
  }
  function expFoot() { var v = expVers(), site = location.origin + BMApi.base;
    return ['Дата аналізу: ' + fmtWhen(Q.at || new Date()), 'Джерело: BeeMorf, ' + site, 'Версії: сайт ' + v.site + ', розпізнавання ' + v.scan + ', норми ' + v.norms]; }
  function expRows(items) {
    var mm = false, k = mm ? 1 / parseFloat(Q.ppm) : 1, u = mm ? 'мм' : 'px', seen = {};
    var head = ['Фото', 'Крило №', EXP.ci === 'p' ? 'Кубітальний індекс, %' : 'Кубітальний індекс (a/b)', 'Гантельний індекс', 'Дискоїдальне зміщення, °', 'Зміщення, напрям', 'Ширина фото, px', 'Висота фото, px'];
    for (var i = 1; i <= BMWing.N; i++) head.push('x' + i + ', ' + u, 'y' + i + ', ' + u);
    var safe = function (t) { t = String(t == null ? '' : t); return /^[=+\-@\t\r]/.test(t) ? "'" + t : t; };
    var num = function (x, d) { return x == null || !isFinite(x) ? '' : +(+x).toFixed(d); };
    var rows = items.map(function (it) { var r = it.r || {}; seen[it.file] = (seen[it.file] || 0) + 1;
      var ci = r.ci_goetze == null ? '' : EXP.ci === 'p' ? num(r.ci_alpatov != null ? r.ci_alpatov : 100 / r.ci_goetze, 1) : num(r.ci_goetze, 3);
      var row = [safe(it.file), seen[it.file], ci, num(hantel(it), 3), r.ds_angle != null ? num(Math.abs(r.ds_angle), 1) : '', r.ds_sign == null ? '' : r.ds_sign > 0 ? 'вправо' : r.ds_sign < 0 ? 'вліво' : 'немає', it.w || '', it.h || ''];
      var L0 = mL(it), H = mH(it); for (var j = 0; j < BMWing.N; j++) { var q = L0[j]; row.push(q ? num(q[0] * k, mm ? 4 : 2) : '', q ? num((H - q[1]) * k, mm ? 4 : 2) : ''); }
      return row; });
    return [head].concat(rows);
  }
  function expImage(it) {
    return new Promise(function (ok, no) { var im = new Image(); im.onload = function () {
      var W = im.naturalWidth, H = im.naturalHeight, fs = Math.max(12, Math.round(W / 70)), foot = expFoot(), fh = fs * 1.5 * foot.length + fs;
      var c = document.createElement('canvas'); c.width = W; c.height = H + fh; var g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H + fh); g.drawImage(im, 0, 0);
      var rr = Math.max(2, W / 300); (it.landmarks || []).forEach(function (p, i) { if (p) window.BMDot(g, p[0], p[1], rr, i, false, false); });
      g.fillStyle = '#333'; g.font = fs + 'px sans-serif'; foot.forEach(function (t, i) { g.fillText(t, fs * 0.6, H + fs * 1.4 * (i + 1)); });
      c.toBlob(function (b) { b ? ok(b) : no(new Error('png')); }, 'image/png'); }; im.onerror = function () { no(new Error('Не вдалося прочитати фото.')); }; im.src = it.src; });
  }
  function expRun() {
    var items = qUsed().filter(function (x) { return x.r && x.landmarks; }); if (!items.length) return toast('Немає виміряних крил для експорту.');
    if (EXP.u === 'mm' && !(parseFloat(Q.ppm) > 0)) { EXP.u = 'px'; expSave(); }
    if (!expMenuOK() && EXP.f !== 'xlsx') { EXP.f = 'xlsx'; expSave(); }
    if (EXP.f === 'png') { if (items.length > 1) return toast('Картинка - для одного крила. Виберіть Excel або CSV.'); return expImage(items[0]).then(function (b) { download(expName(items, 'png'), 'image/png', b); }, function (e) { toast(e.message); }); }
    if (EXP.f === 'tps') { if (!proOK('export')) return proAsk('export'); return download(expName(items, 'tps', true), 'text/plain', BMWing.toTps(items.map(function (x) { return { landmarks: mL(x), height: mH(x), file: x.file, pxPerMm: parseFloat(Q.ppm) || null }; }))); }
    var rows = expRows(items);
    if (EXP.f === 'csv') { var uk = EXP.sep === 'auto' ? (navigator.language || 'uk').slice(0, 2) !== 'en' : EXP.sep === 'semi';
      var cell = function (x) { var t = typeof x === 'number' ? (uk ? String(x).replace('.', ',') : String(x)) : String(x); return /[";,\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
      return download(expName(items, 'csv', true), 'text/csv;charset=utf-8', '\ufeff' + rows.map(function (r) { return r.map(cell).join(uk ? ';' : ','); }).join('\r\n') + '\r\n'); }
    download(expName(items, 'xlsx'), '', BMXlsx.build([{ name: 'Виміри', rows: rows.concat([[]], expFoot().map(function (t) { return [t]; })) }]));
  }
  function proAsk(f) { return proPop(f); }
  /* 1.50.13 (Євген: смуга «Одне крило…» вгорі дратує - прибрано): гостю біля «Експорт» - «Зберегти». Вхід відкривається в новій вкладці,
     ця сторінка чекає й після входу відкриває збереження: фото й точки не губляться. */
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-gsave]'); if (!b) return; e.preventDefault();
    if (!S.google) { location.hash = '#/login'; return; }
    window.open(BMApi.base + 'auth/google?back=tab', '_blank', 'noopener');
    b.disabled = true; b.textContent = 'Чекаю на вхід…'; var t0 = Date.now();
    // 1.50.15: вікно входу закрили або не увійшли - через 15 с кнопка знову активна («Зберегти»), перевірка входу триває.
    setTimeout(function () { if (b.isConnected) { b.disabled = false; b.textContent = 'Зберегти'; } }, 15000);
    if (window.__gsPoll) return; window.__gsPoll = 1;
    var tick = function () { if (Date.now() - t0 > 900000) { window.__gsPoll = 0; return; }
      BMApi.get('/me').then(function (d) { if (d && d.user) { window.__gsPoll = 0; loadMe().then(function () { nav(); render(); toast('Вхід виконано. Тепер можна зберегти в кабінет.'); setTimeout(function () { var q = qs('#q-save'); if (q) q.click(); }, 300); }); } else setTimeout(tick, 3000); }, function () { setTimeout(tick, 3000); }); };
    setTimeout(tick, 3000);
  });
  if (/[?&]bmtest\b/.test(location.search)) window.__exp = { run: function () { return expRun(); }, rows: function () { return expRows(qUsed()); }, name: function (e, v) { return expName(qUsed(), e, v); }, foot: function () { return expFoot(); }, E: EXP };
  function expMenu(btn) {
    var old = document.getElementById('exp-menu'); if (old) { old.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
    var mmOk = parseFloat(Q.ppm) > 0, one = qUsed().filter(function (x) { return x.r && x.landmarks; }).length === 1;
    var seg = function (key, opts) { return '<div class="exp-seg">' + opts.map(function (o) { return '<button type="button" data-ek="' + key + '" data-ev="' + o[0] + '"' + (EXP[key] === o[0] ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + (o[2] ? ' disabled title="' + esc(o[2]) + '"' : '') + '>' + o[1] + '</button>'; }).join('') + '</div>'; };
    var m = document.createElement('div'); m.id = 'exp-menu'; m.className = 'exp-menu';
    m.innerHTML = '<h5>Файл</h5>' + seg('f', [['xlsx', 'Excel'], ['csv', 'CSV'], ['png', 'Картинка з точками', one ? '' : 'Лише для одного крила'], ['tps', 'TPS' + (proOK('export') ? '' : proTag())]]) +
      '<h5>Кубітальний індекс</h5>' + seg('ci', [['n', 'число a/b'], ['p', 'у відсотках']]) +
      '<details class="exp-more"><summary>Додатково</summary><h5>Роздільник CSV</h5>' + seg('sep', [['auto', 'за мовою'], ['semi', '; і кома'], ['comma', ', і крапка']]) + '</details>' +
      '<button type="button" class="btn sm exp-go" data-exp="1">⤓ Завантажити</button>';
    btn.parentNode.appendChild(m); btn.setAttribute('aria-expanded', 'true');
    m.addEventListener('click', function (e) { var b = e.target.closest('[data-ek]'); if (!b || b.disabled) return; EXP[b.getAttribute('data-ek')] = b.getAttribute('data-ev'); expSave();
      if (EXP.f === 'tps' && !proOK('export')) { EXP.f = 'xlsx'; expSave(); return proAsk('export'); }
      qsa('[data-ek="' + b.getAttribute('data-ek') + '"]', m).forEach(function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); }); });
    var pp = qs('#exp-ppm', m); if (pp) pp.addEventListener('change', function () { var v = parseFloat(String(pp.value).replace(',', '.')); if (v > 0) { Q.ppm = String(v); var o = qs('#q-ppm'); if (o) o.value = Q.ppm; EXP.u = 'mm'; expSave(); m.remove(); expMenu(btn); } });
  }
  document.addEventListener('click', function (e) {
    var g = e.target.closest && e.target.closest('[data-exp]'); if (g) { e.preventDefault(); var mm = document.getElementById('exp-menu'); expRun(); if (mm) mm.remove(); return; }
    var mb = e.target.closest && e.target.closest('[data-expm]'); if (mb) { e.preventDefault(); return expMenu(mb); }
    var mn = document.getElementById('exp-menu'); if (mn && !mn.contains(e.target)) mn.remove();
  });
  function qWhen(done) {
    if (!done.length) return '';
    if (!Q.at) Q.at = new Date();
    var V = S.versions || {};
    var v = [S.algoVer && 'розпізнавання ' + verShort(S.algoVer), V.formulas && 'формули ' + V.formulas, S.normsVer && 'норми ' + S.normsVer].filter(Boolean).join(', ');
    return '<div class="q-when small muted">Аналіз: ' + esc(fmtWhen(Q.at)) + ' ' + verTag() + '</div>';
  }
  function statsBox() {
    var raw = S.rawOn === false ? '' : S.me ? 'Координати 19 точок кожного крила, розмір і назва файлу зберігаються у вашому кабінеті: за методикою сирі дані мають бути завжди, щоб результат можна було перерахувати. Саме фото не надсилається. '
      : 'Координати точок лишаються у вашому браузері та у файлах вивантаження (Excel, CSV, TPS) - збережіть їх, щоб потім перерахувати. ';
    // 1.49.0: пояснення про дані згорнуте; рядок-заголовок лишається, щоб знайти перемикач статистики.
    var o = '<details class="q-stat small muted"><summary>Дані й приватність</summary>';
    if (S.statsOn === false) return raw ? o + raw + '</details>' : '';
    return o + raw + (statOff() ? 'Анонімну статистику вимкнено. <button type="button" class="linkbtn" id="q-nostat">Увімкнути</button>'
      : 'Збираємо анонімну статистику: дата, країна (за часовим поясом пристрою), кількість фото, результат. Без фото, назв файлів, пошти й IP. <button type="button" class="linkbtn" id="q-nostat">Вимкнути</button>') + '</details>';
  }
  function qDone() { return Q.items.filter(function (x) { return x.r && !rough(x); }); }
  // «Швидка перевірка» в середнє й висновок про расу не входить (рівень з модуля; виправлені вручну точки - входять).
  function qUsed() { return qDone().filter(function (x) { return !x.excl && !unclear(x) && !(x.st !== 'fixed' && (x.info || {}).quality === 'quick'); }); }
  /* 1.44.0 (Євген, 29.12): нечітке крило в середнє й висновок не йде, поки людина не підтвердить «Точки видно, врахувати».
     Ознаку дає модуль розпізнавання (info.unclear); старі роботи її не мають - для них нічого не змінюється. */
  function unclear(x) { return !!(x && x.st !== 'fixed' && x.info && x.info.unclear && !(x.conf && !x.conf.skip)); }
  var REJECT = { blur: 'нечітке крило', wrong: 'неправильно визначені точки', damaged: 'пошкоджене крило', photo: 'погане фото', left: 'ліве крило', other: 'інша причина',
    outlier: 'відрізняється від решти сімʼї (автоматично)', shape: 'форма відрізняється від решти крил скельця (автоматично)', tilted: 'фото навскоси (автоматично)' };
  /* Висновок по сімʼї від модуля розпізнавання (auto.js 2.2, BMAuto.colony): помісь, незвична форма, крила, що випадають,
     фото навскоси. Крила, які модуль не врахував, позначаємо «не враховано автоматично»; людина може повернути їх. */
  var AUTO_EX = { outlier: 1, tilted: 1, shape: 1 };
  /* Аналіз сімʼї (BMAuto.colony) дорожчає з кількістю крил; поки фото ще рахуються, оновлюємо його не частіше, ніж раз на 5 с,
     а після останнього фото - обовʼязково. */
  var colAt = 0;
  function colonySync() {
    // 1.39.1: аналіз сімʼї важкий (сотні крил × 300 прогонів) і йде в потоці сторінки: поки фото рахуються, не запускаємо
    // зовсім (раніше раз на 5 с, і Chrome «замерзав» на 4–5 с щоразу). Після останнього фото - один раз.
    if (nRun || manyBusy) return;
    colAt = Date.now();
    Q.col = null;
    if (!autoAvailable() || !window.BMAuto.colony) return;
    var cand = qDone().filter(function (x) { return (!x.excl || (AUTO_EX[x.excl] && x.excl !== 'shape')) && x.landmarks; });   // «сумнівне за формою» лишається, доки людина не поверне
    // Як і в показниках: крила незвичної форми окремо не беремо, якщо є звичайні (інакше одне таке крило «робить» помісь).
    var typ = cand.filter(function (x) { return !x.atyp; }); if (typ.length) cand = typ;
    if (cand.length < 2) { cand.forEach(function (x) { if (AUTO_EX[x.excl]) x.excl = null; }); return; }
    var col; try { col = window.BMAuto.colony(cand.map(function (x) { return { landmarks: mL(x), name: x.file }; })); } catch (e) { return; }
    var used = {}; col.usedIdx.forEach(function (i) { used[i] = 1; });
    cand.forEach(function (x, i) {
      var p = col.wings.filter(function (w) { return w.index === i; })[0] || {};
      x.excl = !used[i] && !x.keepFam ? (p.tilted ? 'tilted' : 'outlier') : (AUTO_EX[x.excl] ? null : x.excl);
    });
    Q.col = col;
  }
  /* Дискоїдальне зміщення: побудову звірено з McMullan & Brown 2006, знак перевірено на 6 388 крилах (25.12.2026).
     Показуємо скрізь з позначкою «попередньо». Вершину кута (точка 3 чи лінія 19–7) і межу нуля ще має вибрати Євген,
     тому автоматичне ДЗ у висновок про расу не входить (DS_VERDICT = false); внесене вручну з мікроскопа враховується в пробі. */
  var DS_ON = true, DS_VERDICT = false, DS_PREP = 'Дискоїдальне зміщення: готується, формулу звіряємо';
  var dsTxt = function (r) { return r.ds_sign == null ? '–' : r.ds_sign > 0 ? '+' : r.ds_sign < 0 ? '−' : '0'; };
  var mm = function (px) { var k = parseFloat(Q.ppm); return k ? px / k : null; };
  /* Зведена таблиця, як у DeepWings: рядок на кожне фото + СЕРЕДНЄ.
     Лінія й підвиди: LDA на еталоні Nawrocka 2018; КІ за Гетце a/b і Алпатовим; ДЗ зі знаком у градусах. */
  function pc(p) { return p == null ? '' : fmt(p * 100, 1); }
  function clsCells(c) {
    if (!c) return '<td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>';
    var h = '<td><b>' + esc(c.lineage[0].name) + '</b></td><td class="num">' + pc(c.lineage[0].p) + '</td>';
    for (var k = 0; k < 3; k++) { var x = c.subspecies[k]; h += '<td>' + (x ? esc(sspName(x.name)) : '') + '</td><td class="num">' + (x ? pc(x.p) : '') + '</td>'; }
    return h;
  }
  /* Українська підказка: у межі якої української раси потрапляють КІ і ДЗ проби за трьома джерелами,
     зведеними в методиці 09 (таблиця 2.4): наказ № 234/2015, монографія «Бджільництво України» 2021, чинна методика.
     Наказ і монографія дають КІ за Алпатовим (%), чинна методика за Гетце (a/b). Хоботок, тергіти й дзеркальце
     з фото крила не виміряти, тому це підказка, а не висновок. */
  // Норми приходять з сервера (/me → ua_norms), адміністратор редагує їх у «Адміністрування → Норми рас».
  /* 1.37.0: на екранах сайту - «українська»: так просив Євген. Повна назва з наказу 234 лишається
     в нормах (адмінка, збереження) і в офіційних бланках, які формує сервер; тут - лише копія для показу. */
  var NV = { src: null, out: null };
  function normsOf() {
    if (!(S.norms && S.norms.races)) return { races: [], sources: [] };
    if (NV.src !== S.norms) { NV.src = S.norms; NV.out = Object.assign({}, S.norms, { races: S.norms.races.map(function (r) { return r.id === 'steppe' ? Object.assign({}, r, { name: 'українська' }) : r; }) }); }
    return NV.out;
  }
  function dsOkN(g, pos, neg) {
    var e = 1e-6;
    return !((g.pos_min != null && pos < g.pos_min - e) || (g.pos_max != null && pos > g.pos_max + e) ||
             (g.neg_min != null && neg < g.neg_min - e) || (g.neg_max != null && neg > g.neg_max + e));
  }
  function normTxt(g, scale, wingOnly) {
    var d = scale === 'alp' ? 0 : 2, u = scale === 'alp' ? ' %' : '', t = [];
    if (g.ci_min != null || g.ci_max != null) t.push('КІ ' + (g.ci_min != null ? fmt(g.ci_min, d) : '…') + '–' + (g.ci_max != null ? fmt(g.ci_max, d) : '…') + u);
    var ds = [];
    if (g.pos_min != null && g.pos_max != null) ds.push('ДЗ+ ' + fmt(g.pos_min, 0) + '–' + fmt(g.pos_max, 0) + ' %');
    else { if (g.pos_min != null) ds.push('ДЗ+ ≥ ' + fmt(g.pos_min, 0) + ' %'); if (g.pos_max != null) ds.push('ДЗ+ ≤ ' + fmt(g.pos_max, 0) + ' %'); }
    if (g.neg_min != null && g.neg_max != null) ds.push('ДЗ− ' + fmt(g.neg_min, 0) + '–' + fmt(g.neg_max, 0) + ' %');
    else { if (g.neg_min != null) ds.push(g.neg_min >= 100 ? 'ДЗ тільки −' : 'ДЗ− ≥ ' + fmt(g.neg_min, 0) + ' %'); if (g.neg_max != null) ds.push('ДЗ− ≤ ' + fmt(g.neg_max, 0) + ' %'); }
    if (wingOnly) return t.concat(ds).join('; ');
    var r = function (p, lab, u, d) {
      var lo = g[p + '_min'], hi = g[p + '_max'];
      if (lo == null && hi == null) return;
      if (u === '%' && lo != null && lo >= 100) { ds.push(lab + ' 100 %'); return; }
      if (u === '%' && hi != null && hi <= 0 && lo == null) { ds.push(lab + ' 0 %'); return; }
      ds.push(lab + ' ' + (lo != null && hi != null ? fmt(lo, d) + '–' + fmt(hi, d) : lo != null ? '≥ ' + fmt(lo, d) : '≤ ' + fmt(hi, d)) + ' ' + u);
    };
    r('prob', 'хоботок', 'мм', 1); r('t3', 'T3', 'мм', 1); r('wm', 'S5 вигнутий', '%', 0); r('hair', 'волоски T5', 'мм', 2); r('mass', 'маса', 'мг', 0); r('wl', 'крило', 'мм', 3);
    if (g.colour) ds.push('забарвлення ' + g.colour);
    return t.concat(ds).join('; ');
  }
  /* Два блоки підказок за класичними нормами (КІ, ДЗ):
     intl - міжнародні підвиди (методика 09, додаток Е), показується завжди;
     ua   - українські раси (09, табл. 2.4), лише коли форма крила близька до повʼязаного підвиду. */
  /* ===== Відповідність нормам рас: головний результат для пасічника =====
     Для кожного ввімкненого джерела норм і кожної раси перевіряємо середній кубітальний індекс (у шкалі цього
     джерела: Гетце a/b або Алпатов %, обидва виміряні напряму, без перерахунку) і частку бджіл з додатним
     або відʼємним дискоїдальним зміщенням. Норми задані для середнього по вибірці з сімʼї. */
  /* Пороги схожості, нижче яких підвид чи гілку не називаємо. Перевірено на еталоні Nawrocka et al. 2018
     (1 832 крила, 187 сімей, «залишити одну сімʼю»): підвид одного крила при ≥ 0,9 правильний у 96 % випадків,
     середнього з ≥ 10 крил при ≥ 0,7 - у 98 %; гілка одного крила при ≥ 0,8 - 97,5 %, середнього з ≥ 10 крил при ≥ 0,6 - 99,5 %.
     A. m. macedonica не називаємо: в еталоні лише 2 сімʼї, і обидві класифікатор відносить до cecropia. */
  var SSP_TH = 0.9;
  function sspTh(n) { return n >= 10 ? 0.7 : 0.9; }
  function linTh(n) { return n >= 10 ? 0.6 : 0.8; }
  function raceUk(rc) {
    if ((rc.group || 'ua') === 'intl' && rc.near && SSP_UK[rc.near[0]]) { var u = SSP_UK[rc.near[0]]; return u.charAt(0).toUpperCase() + u.slice(1); }
    return rc.name.charAt(0).toUpperCase() + rc.name.slice(1);
  }
  function normEval(done) {
    // Норми - за кубітальним індексом: крила без нього (неповне крило без точок 1, 2 або 4) у висновок не входять.
    done = done.filter(function (x) { return x.r && x.r.ci_goetze != null && !x.atyp && ciOk(x); }); // нетипова форма або ненадійний КІ - у висновок не входять
    var N = normsOf(), n = done.length;
    if (!n) return null;
    var m = function (k) { return stats(done.map(function (x) { return x.r[k]; })); };
    var goe = m('ci_goetze'), alp = m('ci_alpatov'), dsa = m('ds_angle');
    var nds = done.filter(function (x) { return x.r.ds_sign != null; }).length || 1; // неповне крило може бути без ДЗ
    var pos = 100 * done.filter(function (x) { return x.r.ds_sign > 0; }).length / nds, neg = 100 * done.filter(function (x) { return x.r.ds_sign < 0; }).length / nds;
    var rows = [], byRace = {};
    N.sources.filter(function (x) { return x.enabled; }).forEach(function (src) {
      N.races.forEach(function (rc) {
        var g = (src.ranges || {})[rc.id]; if (!g) return;
        var hasCi = g.ci_min != null || g.ci_max != null, hasDs = g.pos_min != null || g.pos_max != null || g.neg_min != null || g.neg_max != null;
        if (!hasCi && !hasDs && !Object.keys(g).some(function (k) { return /_(min|max)$/.test(k) && g[k] != null; })) return;
        var v = src.scale === 'goe' ? goe.mean : alp.mean, e = 1e-9;
        var ciOk = !hasCi || ((g.ci_min == null || v >= g.ci_min - e) && (g.ci_max == null || v <= g.ci_max + e));
        var dsOk = !hasDs || dsOkN(g, pos, neg);
        var row = { rc: rc, src: src, g: g, scale: src.scale, off: /234\/2015/.test(src.name || ''), met: src.name === 'чинна методика', hasCi: hasCi, hasDs: hasDs, ciOk: ciOk, dsOk: dsOk, ok: ciOk && (dsOk || !DS_VERDICT) };
        rows.push(row);
        (byRace[rc.id] = byRace[rc.id] || { rc: rc, rows: [] }).rows.push(row);
      });
    });
    /* Раса «відповідає», лише якщо не порушено жодної її відомої норми кубітального індексу (усі джерела).
       Дискоїдальне зміщення у висновок поки не входить: джерела по-різному описують його опорну точку
       (методика 09, п. 8.3.6), тож його показуємо лише в «Детальніше» з позначкою «попередньо». */
    var E0 = { goe: goe, alp: alp, hi: stats(done.map(hantel)), dsN: done.filter(function (x) { return x.r.ds_sign != null; }).length, pos: pos, neg: neg };
    /* Чек-лист показників раси (raceInd): «відповідає нормі за N з M показників», де M - виміряні показники, для яких
       в основному джерелі раси є норма. Немає норми або не виміряно - не провал. */
    var races = Object.keys(byRace).map(function (k) {
      var o = byRace[k];
      o.ind = raceInd(o, E0);
      var m = o.ind.filter(function (x) { return x.st === 'ok' || x.st === 'bad'; });
      o.met = m.filter(function (x) { return x.st === 'ok'; }).length; o.total = m.length;
      o.ok = o.total > 0 && o.met === o.total; o.noIntl = o.total === 0;
      o.fit = raceFit(o, E0);
      return o;
    }).sort(function (a, b) { return (a.noIntl - b.noIntl) || (b.met / (b.total || 1)) - (a.met / (a.total || 1)) || (a.fit - b.fit) || ((a.rc.group || 'ua') === 'ua' ? -1 : 1) - ((b.rc.group || 'ua') === 'ua' ? -1 : 1) || b.total - a.total; });
    return { n: n, goe: goe, alp: alp, hi: E0.hi, dsa: dsa, pos: pos, neg: neg, dsN: E0.dsN, rows: rows, races: races,
      hits: races.filter(function (o) { return o.ok; }), check: done.some(function (x) { return x.st === 'check'; }) };
  }
  /* Показники чек-листа. Крило вимірюємо на фото; ознаки тіла поки вносять вручну в кабінеті (проба), на сторінці «Крило» - «не виміряно».
     Новий показник: поля X_min / X_max у нормах адмінки (Settings::UA_NORM_FIELDS, NF) і рядок тут. */
  var IND_BODY = [['prob', 'Довжина хоботка', 'мм'], ['t3', 'Ширина 3-го тергіта', 'мм'], ['wm', 'Вигнутий край воскового дзеркальця', '%'],
    ['hair', 'Довжина волосків 5-го тергіта', 'мм'], ['mass', 'Маса бджоли', 'мг'], ['t34', 'Тергіти III + IV, сума ширин', 'мм']];
  function hasF(g, k) { return g[k + '_min'] != null || g[k + '_max'] != null; }
  function inF(g, k, v) { var e = 1e-9; return (g[k + '_min'] == null || v >= g[k + '_min'] - e) && (g[k + '_max'] == null || v <= g[k + '_max'] + e); }
  function srcShort(s) { return s.name === 'чинна методика' ? 'методичні рекомендації 2009' : s.name; }
  // Основне джерело: для українських рас - державна норма (наказ № 234/2015), для інших - усі інші ввімкнені джерела.
  function mainRows(o) {
    var ua = (o.rc.group || 'ua') !== 'intl', off = o.rows.filter(function (r) { return r.off; });
    return ua && off.length ? off : o.rows.filter(function (r) { return !r.off; });
  }
  /* 1.44.0 (Євген, 29.12: «щоб воно працювало»): норма кубітального індексу українських рас - методичні рекомендації 2009
     (2,2–2,5 / 2,4–2,6 / 1,4–1,9): наказ 234 (55–60 % і т. д.) для сучасних вимірів не досяжний. Наказ лишається поруч для лабораторії,
     решта ознак (хоботок, тергіт, ДЗ) - за наказом, як було. */
  function ciMain(o) {
    var ua = (o.rc.group || 'ua') !== 'intl';
    if (ua) { var m = o.rows.filter(function (r) { return r.met && r.hasCi; }); if (m.length) return m; }
    return mainRows(o).filter(function (r) { return r.hasCi; });
  }
  function ciOrder(o) { return o.rows.filter(function (r) { return r.off && r.hasCi; })[0] || null; }
  /* 1.42.0: наскільки близько зразок до раси за всіма виміряними ознаками її основного джерела (КІ, гантельний індекс, частка ДЗ вправо).
     Для кожної ознаки z = відстань від середини норми в півширинах норми (усередині норми < 1); беремо середнє. Менше - ближче.
     Використовується лише для порядку рас з однаковою кількістю виконаних норм, сам висновок «відповідає / ні» не змінює. */
  function zOf(lo, hi, v) {
    if (v == null || (lo == null && hi == null)) return null;
    if (lo != null && hi != null) { var h = (hi - lo) / 2 || Math.abs(hi) * 0.05 || 1; return Math.abs(v - (lo + hi) / 2) / h; }
    var bnd = lo != null ? lo : hi, out = lo != null ? bnd - v : v - bnd, sc = Math.abs(bnd) * 0.1 || 1;
    return out <= 0 ? 0.5 : 1 + out / sc;
  }
  function raceFit(o, E) {
    var zs = [];
    ciMain(o).forEach(function (r) { var g = r.g, z = zOf(g.ci_min, g.ci_max, r.scale === 'goe' ? E.goe.mean : E.alp.mean); if (z != null) zs.push(z); });
    mainRows(o).forEach(function (r) { var g = r.g;
      if (hasF(g, 'hi') && E.hi.mean != null) zs.push(zOf(g.hi_min, g.hi_max, E.hi.mean));
      if (DS_ON && r.hasDs && E.dsN) { var zd = g.pos_min != null || g.pos_max != null ? zOf(g.pos_min, g.pos_max, E.pos) : zOf(g.neg_min, g.neg_max, E.neg); if (zd != null) zs.push(zd); } });
    return zs.length ? zs.reduce(function (a, b) { return a + b; }, 0) / zs.length : 99;
  }
  function raceInd(o, E) {
    var main = mainRows(o), other = o.rows.filter(function (r) { return main.indexOf(r) < 0; }), out = [];
    var ciR = ciMain(o);
    out.push({ k: 'ci', name: 'Кубітальний індекс', val: E.goe.mean, rows: ciR, other: other.filter(function (r) { return r.hasCi; }),
      st: E.goe.mean == null ? 'na' : !ciR.length ? 'nonorm' : ciR.every(function (r) { return r.ciOk; }) ? 'ok' : 'bad' });
    var hiR = main.filter(function (r) { return hasF(r.g, 'hi'); }), hv = E.hi.mean;
    out.push({ k: 'hi', name: 'Гантельний індекс', pre: true, val: hv, rows: hiR,
      st: hv == null ? 'na' : !hiR.length ? 'nonorm' : hiR.every(function (r) { return inF(r.g, 'hi', hv); }) ? 'ok' : 'bad' });
    var dsR = main.filter(function (r) { return r.hasDs; });
    out.push({ k: 'ds', name: 'Дискоїдальне зміщення', pre: !DS_VERDICT, rows: dsR,
      st: !DS_ON ? 'prep' : !E.dsN ? 'na' : !dsR.length ? 'nonorm' : dsR.every(function (r) { return r.dsOk; }) ? 'ok' : 'bad' });
    IND_BODY.forEach(function (b) { var r = main.filter(function (x) { return hasF(x.g, b[0]); }); if (r.length) out.push({ k: b[0], name: b[1], unit: b[2], body: true, rows: r, st: 'none' }); });
    return out;
  }
  function rangeTxt(g, k, scale, unit) {
    var a = g[k + '_min'], b = g[k + '_max'];
    // Стільки знаків, скільки в самій нормі (0,923; 6,3; 105), але не менше двох для індексів у шкалі Гетце.
    var dp = function (v) { var s = String(v), i = s.indexOf('.'); return i < 0 ? 0 : Math.min(3, s.length - i - 1); };
    var d = Math.max(a != null ? dp(a) : 0, b != null ? dp(b) : 0, (k === 'ci' && scale === 'goe') || k === 'hi' ? 2 : 0);
    var u = k === 'ci' ? (scale === 'goe' ? '' : ' % за Алпатовим') : unit ? ' ' + unit : '';
    return (a != null && b != null ? fmt(a, d) + '–' + fmt(b, d) : a != null ? 'від ' + fmt(a, d) : 'менше ' + fmt(b, d)) + u;
  }
  function listUk(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' і ' + a[a.length - 1]; }
  /* 1.50.4: дискоїдальне зміщення скрізь однаково - кут і одне слово: «8,5°, вправо». */
  function dsHuman(r) { if (!r || r.ds_sign == null) return '–'; var w = r.ds_sign > 0 ? 'вправо' : r.ds_sign < 0 ? 'вліво' : 'без зміщення';
    return r.ds_angle != null && r.ds_sign !== 0 ? fmt(Math.abs(r.ds_angle), 1) + '°, ' + w : w; }
  function dsWord(E) { return E.n === 1 ? (E.pos ? 'вправо' : E.neg ? 'вліво' : 'не зміщена') : 'вправо в ' + fmt(E.pos, 0) + ' % бджіл'; }
  /* Перший екран: одна відповідь, наскільки їй вірити, що робити далі, і проста схема по расах. Без скорочень. */
  function stdVerdict(done) {
    var E = normEval(done);
    if (!E && done.length && done.every(function (x) { return x.atyp; })) return '<div class="q-verdict low"><span class="q-badge">Расу не визначаємо</span><h3>Форма крила незвична, расу за ним не визначаємо</h3>' +
      '<p>Крило помітно відрізняється від тисяч крил у базі, з якою ми порівнюємо. Так буває, коли точка стала не на свій перетин жилок, крило пошкоджене, зігнуте або зняте під кутом. Кубітальний індекс показано нижче.</p>' +
      '<p class="small"><b>Що далі:</b> Натисніть «Виправити точки» й перевірте, чи кожна точка стоїть на своєму перетині. Або сфотографуйте інше крило рівно, згори.</p>' + verTag() + '</div>';
    if (!E && done.length) {
      // Одне твердження на причину: індекс є, але орієнтовний (точки 1, 2, 4 слабкі), або точок справді немає в кадрі.
      var hasCi = done.filter(function (x) { return x.r && x.r.ci_goetze != null; });
      if (hasCi.length && hasCi.every(function (x) { return !ciOk(x); })) return '<div class="q-verdict low"><span class="q-badge">Кубітальний індекс орієнтовний</span><h3>Расу за ' + (done.length === 1 ? 'цим крилом' : 'цими крилами') + ' поки не визначаємо</h3>' +
        '<p>Індекс пораховано, але точку 1, 2 або 4 розпізнано погано, тому для визначення раси він не береться.</p>' +
        '<p class="small"><b>Що далі:</b> Натисніть «Виправити точки» біля фото, перевірте точки, позначені червоним колом, і індекс буде враховано.</p></div>';
      var cut = done.some(function (x) { var m = x.landmarks ? BMWing.missing(x.landmarks) : []; return m.indexOf(1) >= 0 || m.indexOf(2) >= 0 || m.indexOf(4) >= 0; });
      return '<div class="q-verdict low"><span class="q-badge">Немає кубітального індексу</span><h3>Расу за нормами визначити не вдалося</h3>' +
        (cut ? '<p>Крило в кадрі не повністю: немає точки 1, 2 або 4, а без них кубітальний індекс не порахувати.</p><p class="small"><b>Що далі:</b> Сфотографуйте крило цілком, від основи до верхівки, і додайте фото знову.</p>'
          : '<p>Кубітальний індекс порахувати не вдалося.</p><p class="small"><b>Що далі:</b> Подивіться пояснення біля фото нижче.</p>') + '</div>';
    }
    if (!E || !E.rows.length) return '';
    var nm = function (o) { return raceUk(o.rc).toLowerCase(); }, best = E.races[0];
    var k, badge, title;
    if (E.hits.length === 1) { title = 'Відповідає нормам раси за всіма виміряними показниками: ' + nm(E.hits[0]); k = 'ok'; }
    else if (E.hits.length > 1) { title = 'Відповідає нормам кількох рас за всіма виміряними показниками: ' + listUk(E.hits.map(nm)); k = 'mid'; }
    else { title = 'Расу визначити не вдалося'; k = 'low'; }
    if (E.check || E.n < 20) k = k === 'ok' ? 'mid' : k;
    badge = E.check ? 'Спершу перевірте точки' : E.n < 20 ? 'Орієнтовно: ' + (E.n === 1 ? 'одне крило' : E.n + ' крил') : E.hits.length ? 'Надійно' : 'Не відповідає нормам';
    var why = !E.hits.length ? 'Крило не збігається з усіма нормами жодної раси, які ми маємо.'
      : E.hits.length > 1 ? 'Норми цих рас частково перекриваються, тому за самим крилом їх не розрізнити.' : '';
    var next = E.check ? 'Натисніть на фото в таблиці нижче й перевірте, чи точки стоять на перетинах жилок.' + (E.n < 20 ? ' Потім сфотографуйте ще ' + (20 - E.n) + ' крил бджіл з цього вулика: норми задані для середнього по 20–30 бджолах.' : '')
      : single() ? 'Норми рас задані для середнього по 20–30 бджолах однієї сімʼї. Висновок по сімʼї з багатьох крил доступний учасникам закритого тестування.'
      : E.n < 20 ? 'Норми рас задані для середнього по 20–30 бджолах однієї сімʼї. Сфотографуйте ще ' + (20 - E.n) + ' крил бджіл з цього вулика, і висновок стане надійним.'
      : 'Для повного висновку за нормами потрібні ще довжина хоботка, ширина тергітів і опушення: їх за фото крила не виміряти.';
    var dots = function (o) { return o.ind.filter(function (x) { return !x.body; }).map(function (x) { return x.st === 'ok' ? '●' : x.st === 'bad' ? '○' : '·'; }).join(''); };
    var list = E.races.map(function (o) {
      var sum = o.noIntl ? '<span class="muted">норми для крила немає</span>' : (o.ok ? '✓ ' : '') + 'пройшло ' + o.met + ' з ' + o.total;
      return '<li class="' + (o.ok ? 'on' : o.met ? 'half' : '') + '"><details><summary class="rl-s"><span class="rl-n">' + esc(raceUk(o.rc)) + '</span><span class="rl-d" aria-hidden="true">' + dots(o) + '</span>' +
        '<span class="rl-t">' + sum + '</span></summary>' + raceChecks(o, E) + '</details></li>';
    }).join('');
    return '<div class="q-verdict ' + k + '"><span class="q-badge">' + esc(badge) + '</span><h3>' + esc(title) + '</h3>' + (why ? '<p>' + why + '</p>' : '') +
      '<p class="small"><b>Що далі:</b> ' + esc(next) + '</p>' + verTag() + '</div>' +
      '<div class="q-races"><h4>Перевірка по расах: вимірюємо 3 показники крила</h4>' +
      '<p class="small">Кубітальний індекс, гантельний індекс' + (DS_ON ? ' і дискоїдальне зміщення' : '; дискоїдальне зміщення готується') + '. Рахуємо лише показники, для яких у раси є норма: ● пройшов, ○ ні, · немає норми або ще не міряємо.</p>' +
      '<ul class="race-list">' + list + '</ul>' +
      '<p class="small muted">Норми: для українських рас державні (наказ № 234/2015), для інших - міжнародні стандарти й наукові джерела; версія норм ' + esc(S.normsVer || '') + '. ' +
      'Раса «відповідає», коли пройдено всі показники, для яких є норма. Якщо підходять кілька рас, показуємо всі. <b>Натисніть на расу</b>, щоб побачити, що пройшло, а що ні. ' +
      'Хоботок і ширину 3-го тергіта можна внести вручну в пробі в кабінеті.</p></div>';
  }
  /* Підсумок зразка (1.35.0), згори вниз: раса (проходить чи ні, частка крил у нормі КІ) → підвид латиною й еволюційна лінія →
     ознаки помісі → головні індекси на шкалі → точки всіх крил на темному тлі. Перевірки по расах - згорнуті нижче.
     Раса - одна з тих, що цікавлять пасічника в Україні: українська, карпатська, поліська, карніка (норми з адмінки). */
  // 1.39.0: висновок - лише за українськими расами суворо за наказом 234 (таблиці В. Андріюка, слайд 8); міжнародні - «найближчий підвид».
  var HD_FOCUS = ['steppe', 'carp', 'polis'];
  var HD_LIN = { polis: 'M', carp: 'C', carnica: 'C', mellifera: 'M', ligustica: 'C', macedonica: 'C', caucasica: 'O' };
  var HD_MIX = { C: 'бджолою лінії C (карніка, італійська або Бакфаст)', M: 'темною лісовою (поліською)', O: 'кавказькою', A: 'африканською лінією' };
  var HD_COL = { steppe: '#e0a526', carp: '#2bb3a3', polis: '#5b8f3a', carnica: '#4a7fd6' };
  /* Межі КІ раси в шкалі Гетце (a/b). Норма в % за Алпатовим (100·b/a) переводиться як 100 / % (той самий перерахунок, що на слайді 8). */
  function ciGoe(r) {
    var g = r.g; if (g.ci_min == null && g.ci_max == null) return null;
    if (r.scale === 'goe') return [g.ci_min != null ? g.ci_min : null, g.ci_max != null ? g.ci_max : null];
    return [g.ci_max != null ? 100 / g.ci_max : null, g.ci_min != null ? 100 / g.ci_min : null];
  }
  function inGoe(b, v) { var e = 1e-9; return (b[0] == null || v >= b[0] - e) && (b[1] == null || v <= b[1] + e); }
  var H_IN = [];
  /* 1.46.0 (Євген, 30.12): тексти екрана результату окремо від коду - щоб потім перекласти. */
  var RT = {
    measured: 'Виміряно', wings: function (n, t) { return n + ' ' + plural(n, 'надійне крило', 'надійні крила', 'надійних крил') + (t > n ? ' з ' + t : ''); },
    ci: 'кубітальний індекс', hi: 'гантельний', ds: 'зміщення',
    sure: 'впевнено', rec: 'рекомендація', pre: 'попередньо', mixB: 'можлива помісь',
    nearT: 'Найближче: ', noRace: 'Расу не визначаємо',
    mixShape: 'Можлива помісь: кубітальний індекс і форма крила вказують на різні раси.',
    mixSpread: 'Можлива помісь: крила дуже різні між собою. Перевірте, чи всі фото з однієї сімʼї.',
    mixHyb: 'Можлива помісь: за формою крила частина бджіл іншої лінії.',
    recUa: 'Це рекомендація: для українських рас немає еталона форми крила, тож упевнено їх за фото не визначити. Офіційний висновок дає лабораторія за українськими нормами.',
    recFew: function (n) { return 'Для впевненого висновку потрібно щонайменше 30 надійних крил (зараз ' + n + ').'; },
    outAll: 'Середнє поза нормами всіх рас, з якими порівнюємо; показуємо найближчу.',
    cSure: 'За формою крила впевнено лінія C. Карніку, карпатську й українську сайт за формою крила поки не розрізняє: еталона наших рас немає. Тому підвид - лише рекомендація.',
    lineT: 'лінія ', lineC: 'Лінія ', maybe: 'Може бути: ',
    few10: 'Для точнішої відповіді сфотографуйте 10 бджіл з одного вулика.',
    cNote: 'Карніку, карпатську й українську сайт за формою крила поки не розрізняє.',
    normsH: 'Норми, з якими порівняли', normCi: 'КІ', srcUa: 'методичні рекомендації 2009', srcIntl: 'Ruttner 1988',
    country: 'Країна', countryHelp: 'Впливає на порядок рас у порівнянні й на приклади в текстах: в Україні - українські раси й норми наказу, деінде - поширені в Європі й Америці. Норми інших країн додамо після перевірки. Сам результат від країни не залежить.',
    cUA: 'Україна', cOther: 'Інша країна'
  };
  /* Країна - приблизно за часовим поясом браузера, без запиту геолокації; людина може змінити в «Налаштуваннях». */
  /* 1.48.2: конкретна країна (для норм своєї країни, коли їх перевіримо). Поки норми лише України; решта - як «інша країна». */
  var COUNTRIES = [['UA', 'Україна'], ['AU', 'Австралія'], ['AT', 'Австрія'], ['AZ', 'Азербайджан'], ['AX', 'Аландські острови'], ['AL', 'Албанія'], ['DZ', 'Алжир'], ['AS', 'Американське Самоа'], ['AI', 'Ангілья'], ['AO', 'Ангола'], ['AD', 'Андорра'], ['AQ', 'Антарктида'], ['AG', 'Антигуа і Барбуда'], ['AR', 'Аргентина'], ['AW', 'Аруба'], ['AF', 'Афганістан'], ['BS', 'Багамські острови'], ['BD', 'Бангладеш'], ['BB', 'Барбадос'], ['BH', 'Бахрейн'], ['BZ', 'Беліз'], ['BE', 'Бельгія'], ['BJ', 'Бенін'], ['BM', 'Бермудські острови'], ['BY', 'Білорусь'], ['BG', 'Болгарія'], ['BO', 'Болівія'], ['BQ', 'Бонайре, Сінт-Естатіус і Саба'], ['BA', 'Боснія і Герцеговина'], ['BW', 'Ботсвана'], ['BR', 'Бразилія'], ['IO', 'Британська територія в Індійському океані'], ['VG', 'Британські Віргінські острови'], ['BN', 'Бруней'], ['BF', 'Буркіна-Фасо'], ['BI', 'Бурунді'], ['BT', 'Бутан'], ['VU', 'Вануату'], ['VA', 'Ватикан'], ['GB', 'Велика Британія'], ['VE', 'Венесуела'], ['VI', 'Віргінські острови США'], ['AM', 'Вірменія'], ['WF', 'Волліс і Футуна'], ['VN', 'В’єтнам'], ['GL', 'Ґренландія'], ['GA', 'Габон'], ['HT', 'Гаїті'], ['GM', 'Гамбія'], ['GH', 'Гана'], ['GY', 'Гаяна'], ['GP', 'Гваделупа'], ['GT', 'Гватемала'], ['GN', 'Гвінея'], ['GW', 'Гвінея-Бісау'], ['GI', 'Гібралтар'], ['HN', 'Гондурас'], ['HK', 'Гонконг'], ['GD', 'Гренада'], ['GR', 'Греція'], ['GE', 'Грузія'], ['GU', 'Гуам'], ['DK', 'Данія'], ['JE', 'Джерсі'], ['DJ', 'Джибуті'], ['DM', 'Домініка'], ['DO', 'Домініканська Республіка'], ['CD', 'ДР Конго'], ['EG', 'Єгипет'], ['YE', 'Ємен'], ['EC', 'Еквадор'], ['GQ', 'Екваторіальна Гвінея'], ['ER', 'Еритрея'], ['SZ', 'Есватіні'], ['EE', 'Естонія'], ['ET', 'Ефіопія'], ['ZM', 'Замбія'], ['EH', 'Західна Сахара'], ['ZW', 'Зімбабве'], ['UM', 'Зовнішні малі острови США'], ['IL', 'Ізраїль'], ['IN', 'Індія'], ['ID', 'Індонезія'], ['IQ', 'Ірак'], ['IR', 'Іран'], ['IE', 'Ірландія'], ['IS', 'Ісландія'], ['ES', 'Іспанія'], ['IT', 'Італія'], ['JO', 'Йорданія'], ['CV', 'Кабо-Верде'], ['KZ', 'Казахстан'], ['KY', 'Кайманові острови'], ['KH', 'Камбоджа'], ['CM', 'Камерун'], ['CA', 'Канада'], ['QA', 'Катар'], ['KE', 'Кенія'], ['CY', 'Кіпр'], ['KI', 'Кірибаті'], ['KG', 'Киргизстан'], ['CN', 'Китай'], ['CC', 'Кокосові острови'], ['CO', 'Колумбія'], ['KM', 'Коморські острови'], ['XK', 'Косово'], ['CR', 'Коста-Рика'], ['CI', 'Кот-д’Івуар'], ['CU', 'Куба'], ['KW', 'Кувейт'], ['CW', 'Кюрасао'], ['LA', 'Лаос'], ['LV', 'Латвія'], ['LS', 'Лесото'], ['LR', 'Ліберія'], ['LB', 'Ліван'], ['LY', 'Лівія'], ['LI', 'Ліхтенштейн'], ['LT', 'Литва'], ['LU', 'Люксембург'], ['MU', 'Маврикій'], ['MR', 'Мавританія'], ['MG', 'Мадагаскар'], ['YT', 'Майотта'], ['MO', 'Макао'], ['MW', 'Малаві'], ['MY', 'Малайзія'], ['ML', 'Малі'], ['MV', 'Мальдіви'], ['MT', 'Мальта'], ['MA', 'Марокко'], ['MQ', 'Мартиніка'], ['MH', 'Маршаллові острови'], ['MX', 'Мексика'], ['FM', 'Мікронезія'], ['MZ', 'Мозамбік'], ['MD', 'Молдова'], ['MC', 'Монако'], ['MN', 'Монголія'], ['MS', 'Монтсеррат'], ['MM', 'М’янма'], ['NA', 'Намібія'], ['NR', 'Науру'], ['NP', 'Непал'], ['NE', 'Нігер'], ['NG', 'Нігерія'], ['NL', 'Нідерланди'], ['NI', 'Нікарагуа'], ['DE', 'Німеччина'], ['NU', 'Ніуе'], ['NZ', 'Нова Зеландія'], ['NC', 'Нова Каледонія'], ['NO', 'Норвегія'], ['AE', 'ОАЕ'], ['OM', 'Оман'], ['BV', 'Острів Буве'], ['GG', 'Острів Гернсі'], ['IM', 'Острів Мен'], ['NF', 'Острів Норфолк'], ['CX', 'Острів Різдва'], ['SH', 'Острів Святої Єлени'], ['HM', 'Острови Герд і Макдональд'], ['CK', 'Острови Кука'], ['TC', 'Острови Теркс і Кайкос'], ['PK', 'Пакистан'], ['PW', 'Палау'], ['PS', 'Палестина'], ['PA', 'Панама'], ['PG', 'Папуа Нова Гвінея'], ['PY', 'Парагвай'], ['PE', 'Перу'], ['ZA', 'Південна Африка'], ['GS', 'Південна Джорджія та Південні Сандвічеві острови'], ['KR', 'Південна Корея'], ['SS', 'Південний Судан'], ['KP', 'Північна Корея'], ['MK', 'Північна Македонія'], ['MP', 'Північні Маріанські острови'], ['PN', 'Піткерн'], ['PL', 'Польща'], ['PT', 'Португалія'], ['PR', 'Пуерто-Рико'], ['CG', 'Республіка Конго'], ['RE', 'Реюньйон'], ['RU', 'Росія'], ['RW', 'Руанда'], ['RO', 'Румунія'], ['SV', 'Сальвадор'], ['WS', 'Самоа'], ['SM', 'Сан-Марино'], ['ST', 'Сан-Томе і Принсіпі'], ['SA', 'Саудівська Аравія'], ['SC', 'Сейшели'], ['BL', 'Сен-Бартельмі'], ['MF', 'Сен-Мартен'], ['PM', 'Сен-П’єр і Мікелон'], ['SN', 'Сенегал'], ['VC', 'Сент-Вінсент і Гренадини'], ['KN', 'Сент-Кіттс і Невіс'], ['LC', 'Сент-Люсія'], ['RS', 'Сербія'], ['SG', 'Сінгапур'], ['SX', 'Сінт-Мартен'], ['SY', 'Сирія'], ['SK', 'Словаччина'], ['SI', 'Словенія'], ['SB', 'Соломонові Острови'], ['SO', 'Сомалі'], ['SD', 'Судан'], ['SR', 'Суринам'], ['TL', 'Східний Тимор'], ['US', 'США'], ['SL', 'Сьєрра-Леоне'], ['TJ', 'Таджикистан'], ['TH', 'Таїланд'], ['TW', 'Тайвань'], ['TZ', 'Танзанія'], ['TG', 'Того'], ['TK', 'Токелау'], ['TO', 'Тонга'], ['TT', 'Тринідад і Тобаго'], ['TV', 'Тувалу'], ['TN', 'Туніс'], ['TR', 'Туреччина'], ['TM', 'Туркменістан'], ['UG', 'Уганда'], ['HU', 'Угорщина'], ['UZ', 'Узбекистан'], ['UY', 'Уругвай'], ['FO', 'Фарерські острови'], ['FJ', 'Фіджі'], ['PH', 'Філіппіни'], ['FI', 'Фінляндія'], ['FK', 'Фолклендські острови'], ['FR', 'Франція'], ['GF', 'Французька Гвіана'], ['PF', 'Французька Полінезія'], ['TF', 'Французькі Південні території'], ['HR', 'Хорватія'], ['CF', 'ЦАР'], ['TD', 'Чад'], ['CZ', 'Чехія'], ['CL', 'Чилі'], ['ME', 'Чорногорія'], ['CH', 'Швейцарія'], ['SE', 'Швеція'], ['SJ', 'Шпіцберген і Ян-Маєн'], ['LK', 'Шрі-Ланка'], ['JM', 'Ямайка'], ['JP', 'Японія'], ['XX', 'Інша країна']];
  function country() { var v = ''; try { v = localStorage.getItem('bm-country') || ''; } catch (e) {}
    if (v && COUNTRIES.some(function (c) { return c[0] === v; })) return v; var tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    if (/^Europe\/(Kyiv|Kiev|Simferopol|Uzhgorod|Zaporozhye)$/.test(tz)) return 'UA';
    var TZ = { 'Europe/Warsaw': 'PL', 'Europe/Berlin': 'DE', 'Europe/Vienna': 'AT', 'Europe/Ljubljana': 'SI', 'Europe/Prague': 'CZ', 'Europe/Bratislava': 'SK', 'Europe/Zagreb': 'HR',
      'Europe/Bucharest': 'RO', 'Europe/Chisinau': 'MD', 'Europe/Vilnius': 'LT', 'Europe/Riga': 'LV', 'Europe/Tallinn': 'EE', 'Asia/Almaty': 'KZ', 'Asia/Qostanay': 'KZ', 'Asia/Aqtobe': 'KZ',
      'Asia/Tbilisi': 'GE', 'Europe/Istanbul': 'TR', 'Asia/Shanghai': 'CN', 'Europe/London': 'GB', 'Europe/Paris': 'FR', 'Europe/Rome': 'IT', 'Europe/Madrid': 'ES' };
    return TZ[tz] || 'XX'; }
  window.BMCountry = country; window.BMPct = function () { return pctOn(); };   // 1.48.1: для points.js (тексти довідки за країною)
  var INTL_CMP = ['ligustica', 'carnica', 'caucasica', 'mellifera'];   // поза Україною: італійська, карніка, кавказька, темна європейська
  // 1.44.0: наскрізний тест висновку (bin/test-verdict.mjs) - лише коли в адресі є ?bmtest, на роботу сайту не впливає.
  if (/[?&]bmtest\b/.test(location.search)) window.BMT = { hdEval: function (d, o) { return hdEval(d, o); }, hdBox: function (d, o) { return hdBox(d, o); }, Q: function () { return Q; }, hiveOf: function (x) { return hiveOf(x); }, normEval: function (d) { return normEval(d); }, render: function () { return render(); }, compareBox: function (d) { return compareBox(d); }, qUsed: function () { return typeof qUsed === 'function' ? qUsed() : null; } };
  function hdEval(done, opts) {
    opts = opts || {};
    var E = normEval(done); if (!E) return null;
    var w = done.filter(function (x) { return x.r && x.r.ci_goetze != null && !x.atyp && ciOk(x); }), n = w.length;
    var foc = E.races.filter(function (o) { return HD_FOCUS.indexOf(o.rc.id) >= 0 && !o.noIntl; });
    var ciRows = ciMain;
    var dist = function (o) { var v = E.goe.mean, d = Infinity;
      ciRows(o).forEach(function (r) { var b = ciGoe(r); if (!b) return; var x = b[0] != null && v < b[0] ? b[0] - v : b[1] != null && v > b[1] ? v - b[1] : 0; d = Math.min(d, x); }); return d; };
    var hits = foc.filter(function (o) { return o.ok; });
    var best = hits.length ? hits[0] : foc.slice().sort(function (a, b) { return dist(a) - dist(b); })[0];
    if (!best) return null;
    // Українська: норма наказу (КІ 55–60 %) розходиться з опублікованими вимірами (Galatyuk 2023, 2,16–2,47 за Гетце; звіт 13).
    var gal = best.rc.id === 'steppe' ? best.rows.filter(function (r) { return /Galatyuk/.test(r.src.name || '') && r.hasCi; })[0] : null;
    var steppeLike = false; // 1.39.0: без помʼякшення - сучасні виміри (Galatyuk 2023) лише довідка
    void gal;
    // 1.36.0: одна норма для обох чисел - та, за якою раса пройшла (або перша норма КІ цієї раси), а не перетин усіх джерел.
    var cr = ciRows(best), prim = (best.ok ? cr.filter(function (r) { return r.ciOk; })[0] : null) || cr[0], pb = prim ? ciGoe(prim) : null, bands = pb ? [pb] : [];
    var meanOk = !!(pb && inGoe(pb, E.goe.mean));
    var inN = n >= 1 && pb ? w.filter(function (x) { return inGoe(pb, x.r.ci_goetze); }).length : null;
    var c = classifyLm(w.map(mL));
    var ssp = c && n && c.subspecies[0].p >= sspTh(n) ? c.subspecies[0].name : null, lin = c && n && c.lineage[0].p >= linTh(n) ? c.lineage[0].name : null;
    // Ознаки помісі: за формою крила кожної бджоли (лінія з класифікатора), лише для зразка від hyb_min_wings крил.
    // Наказ 234 (30 бджіл) обовʼязковий лише для платних замовлень лабораторії (opts.lab); у звичайній перевірці - від 10 крил, з певністю словами.
    // Стандарт - рекомендація: не блокуємо, а для замовлення показуємо відхилення, рішення за керівником.
    var th = (S.limits && S.limits.hyb_th) || 0.75, minW = 10, hyb;
    if (n < minW) hyb = { k: 'na', t: 'Замало крил, щоб судити про помісь (' + n + ', потрібно хоча б ' + minW + ').' };
    else {
      var cnt = {}, m = 0;
      w.forEach(function (x) { var k = x.cls || classifyLm([mL(x)], true); if (!k) return; var l = k.lineage[0].name; cnt[l] = (cnt[l] || 0) + 1; m++; });
      var ord = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; });
      // Очікувана лінія раси; для української еталона немає, тож для неї рахуємо лише домішку темної лісової (лінія M).
      var exp = best.rc.id === 'steppe' ? null : HD_LIN[best.rc.id] || ord[0];
      var own = exp ? (cnt[exp] || 0) / (m || 1) : 1 - (cnt.M || 0) / (m || 1);
      var oth = ord.filter(function (l) { return exp ? l !== exp : l === 'M'; })[0];
      var s2 = oth ? cnt[oth] / (m || 1) : 0;
      if (!m) hyb = { k: 'na', t: 'Ознаки помісі оцінити не вдалося.' };
      else if (own >= th || !oth) hyb = { k: 'ok', t: 'Ознак помісі немає', s: 'за крилом, без ДНК' };
      else if (s2 >= 0.4 && own < 0.6) hyb = { k: 'bad', t: 'Сильна помісь, раси не визначено', s: 'з ' + HD_MIX[oth] };
      else { var deg = own >= th - 0.1 ? 'слабка' : 'помітна';
        hyb = { k: deg === 'слабка' ? 'mid' : 'bad', t: 'Ймовірна помісь: ' + raceUk(best.rc).toLowerCase() + ' з домішкою ' + (HD_MIX[oth] || oth), s: deg + (deg === 'слабка' ? ', варто перевірити' : ''), c: oth === 'C' }; }
      hyb.own = own; hyb.m = m;
    }
    var unk = !hits.length;
    // Найближчий підвид із таблиці Ruttner 1988 (слайди 6-7): середній КІ в межах середнє ± SD, серед таких - за формою крила (класифікатор), інакше найменше відхилення.
    var near = null;
    if (unk) {
      var pOf = {}; if (c) c.subspecies.forEach(function (x) { pOf[x.name] = x.p; });
      var cand = E.races.filter(function (o) { return (o.rc.group || 'ua') === 'intl'; }).map(function (o) {
        var r = o.rows.filter(function (x) { return x.hasCi && /Ruttner/.test(x.src.name || ''); })[0]; var b = r ? ciGoe(r) : null; if (!b || b[0] == null || b[1] == null) return null;
        var mid = (b[0] + b[1]) / 2, sd = (b[1] - b[0]) / 2 || 1, z = Math.abs(E.goe.mean - mid) / sd;
        var p = 0; (o.rc.near || []).forEach(function (k) { p = Math.max(p, pOf[k] || 0); });
        return { o: o, b: b, z: z, p: p };
      }).filter(Boolean);
      // 1.42.0: порядок «у межах» - за всіма виміряними ознаками (raceFit: КІ, гантельний індекс, ДЗ), форма крила - як підказка (віднімаємо її ймовірність).
      var inside = cand.filter(function (x) { return x.z <= 1; }).sort(function (a, b) { return ((a.o.fit != null ? a.o.fit : a.z) - a.p) - ((b.o.fit != null ? b.o.fit : b.z) - b.p); });
      near = inside[0] || cand.sort(function (a, b) { return a.z - b.z; })[0] || null;
      H_IN = inside;
    } else H_IN = [];
    if (unk) hyb = { k: 'na', t: 'Помісь оцінюємо лише тоді, коли раса відповідає нормам.' };
    return { inside: H_IN, E: E, n: n, w: w, best: best, hits: hits, prim: prim, meanOk: meanOk, steppeLike: steppeLike, inN: inN, bands: bands, c: c, ssp: ssp, lin: lin, hyb: hyb, unk: unk, foc: foc, near: near };
  }
  /* Шкала одного показника: смуги норм рас, тонкі риски - окремі крила, кружок - середнє по зразку. */
  function hdScale(lo, hi, bands, vals, mean, marks) {
    var P = function (v) { return Math.max(0, Math.min(100, 100 * (v - lo) / (hi - lo))).toFixed(1); };
    var h = '<div class="hd-sc" aria-hidden="true">';
    bands.forEach(function (b) { var a = b.lo == null ? lo : b.lo, z = b.hi == null ? hi : b.hi; h += '<i class="hd-b" style="left:' + P(a) + '%;width:' + (P(z) - P(a)).toFixed(1) + '%;background:' + b.col + '" title="' + esc(b.name) + '"></i>'; });
    (marks || []).forEach(function (m) { h += '<i class="hd-m" style="left:' + P(m) + '%"></i>'; });
    if (vals.length > 1) vals.forEach(function (v) { h += '<i class="hd-t" style="left:' + P(v) + '%"></i>'; });
    if (mean != null) h += '<i class="hd-d" style="left:' + P(mean) + '%"></i>';
    return h + '</div>';
  }
  function hdBox(done, opts) {
    opts = opts || {};
    var H = hdEval(done, opts); if (!H) return '';
    if (opts.quick) H.hyb = { k: 'na', t: 'Помісь за орієнтовними точками не оцінюємо' };
    var E = H.E, n = H.n, b = H.best, nm = raceUk(b.rc);
    var pass = b.ok, few = n < 20, badge, kl;
    if (H.hits.length > 1) nm = H.hits.map(function (o) { return raceUk(o.rc); }).join(' або ');
    // Позначка - за правилом BMHdRule (assets/js/hdrule.js, автотест bin/test-hdrule.js): середнє й крила за однією нормою.
    var vd = window.BMHdRule.verdict({ hits: H.hits.length, unk: H.unk, quick: !!opts.quick, meanOk: H.meanOk && pass, inN: H.inN, n: n }), badge = vd.badge, kl = vd.kl;
    // 1.39.0: суворо за нормами наказу 234 (таблиці В. Андріюка). Не відповідає жодній українській расі - так і пишемо, плюс найближчий підвид за Ruttner 1988.
    var title = H.unk ? 'Українським нормам не відповідає' : nm, alt = '', two = false;
    if (H.unk && opts.quick) { badge = 'попередньо'; kl = 'mid'; }
    if (!H.unk && opts.quick) title = 'Можливо, ' + title.toLowerCase();
    var sub = '';
    if (H.unk && H.near) sub = 'Найближчий підвид за таблицею Ruttner 1988: <i>' + esc(H.near.o.rc.name) + '</i>' + (SSP_UK[(H.near.o.rc.near || [])[0]] ? ' (' + esc(SSP_UK[H.near.o.rc.near[0]]) + ')' : '') +
      ', КІ ' + fmt(H.near.b[0], 2) + '–' + fmt(H.near.b[1], 2) + (H.near.z <= 1 ? ' (середнє зразка в цих межах)' : '') + '. ';
    if (H.unk) sub += 'Норми українських рас (методичні рекомендації 2009): КІ ' + E.races.filter(function (o) { return (o.rc.group || 'ua') !== 'intl' && HD_FOCUS.indexOf(o.rc.id) >= 0; }).map(function (o) { var b = ciMain(o).map(ciGoe).filter(Boolean)[0]; return b ? fmt(b[0], 1) + '–' + fmt(b[1], 1) + ' ' + raceUk(o.rc).toLowerCase() : ''; }).filter(Boolean).join(', ') + '; у зразка ' + fmt(E.goe.mean, 2) + '. <button type="button" class="hd-i" data-hdi="nr" aria-label="Про норми">i</button>';
    var share = H.inN != null ? '<span class="hd-pc"' + (H.prim ? ' title="Норма: ' + esc(H.prim.src.name || '') + '"' : '') + '><b>' + H.inN + ' з ' + n + '</b> крил у межах норми КІ</span>' : '';
    if (H.unk) { var nb = H.near ? H.w.filter(function (x) { return x.r.ci_goetze >= H.near.b[0] - 1e-9 && x.r.ci_goetze <= H.near.b[1] + 1e-9; }).length : null;
      share = nb != null ? '<span class="hd-pc" title="Ruttner 1988, середнє ± SD"><b>' + nb + ' з ' + n + '</b> крил у межах КІ ' + esc(H.near.o.rc.name) + '</span>' : ''; }
    var lat = (H.ssp && specialist() ? '<i>' + esc(sspName(H.ssp)) + '</i>' + (SSP_UK[H.ssp] ? ' (' + esc(SSP_UK[H.ssp]) + ')' : '') : '') +
      (H.lin ? (H.ssp && specialist() ? ' · ' : '') + 'еволюційна лінія ' + esc(H.lin) : '') + (opts.line ? ' · лінія матки: ' + esc(opts.line) : '');
    // «Бакфаст» за самим крилом не пишемо (звіт 16): лише коли власник указав походження матки.
    if (opts.buck) lat += (lat ? ' · ' : '') + 'походження матки за даними власника: Бакфаст (за крилом не перевіряється)';
    // 1.36.1: менше половини крил у нормі - помісь за такими крилами не оцінюємо і високої певності не пишемо.
    var wide = window.BMHdRule.spread({ n: n, inN: H.inN });
    if (wide && !opts.quick && H.hyb.k !== 'na') H.hyb = { k: 'na', t: 'Помісь не оцінюємо: крила зразка дуже різні (' + H.inN + ' з ' + n + ' у нормі). Перевірте, чи всі фото з однієї сімʼї.' };
    var hy = H.hyb, hyH = '<p class="hd-hy hd-' + hy.k + '"><b>' + esc(hy.t) + '</b>' + (hy.s ? ' <span>' + esc(hy.s) + '</span>' : '') +
      (hy.k !== 'na' ? ' <button type="button" class="hd-i" data-hdi="hy" aria-label="Як це рахується">i</button>' : '') + '</p>' +
      (hy.c ? '<p class="small muted hd-note">Бакфаст дає такий самий результат: за крилом їх не розрізнити.</p>' : '');
    // Головні індекси: КІ (Гетце), гантельний, дискоїдальне зміщення.
    var ci = E.goe.mean, cis = H.w.map(function (x) { return x.r.ci_goetze; }), sp = window.BMHdRule.span(cis);   // шкала вміщає всі крила, не обрізає їх
    var bands0 = H.near ? [{ lo: H.near.b[0], hi: H.near.b[1], col: HD_COL[H.near.o.rc.id] || '#6b8fd6', name: H.near.o.rc.name }] : [];
    var bands = H.foc.map(function (o) { var bb = mainRows(o).filter(function (r) { return r.hasCi; }).map(ciGoe).filter(Boolean)[0]; return bb ? { lo: bb[0], hi: bb[1], col: HD_COL[o.rc.id] || '#888', name: raceUk(o.rc) } : null; }).filter(Boolean).concat(bands0);
    var hv = H.w.map(hantel).filter(function (v) { return v != null; }), hm = stats(hv).mean;
    var wd = H.w.filter(function (x) { return x.r.ds_sign != null; }), pos = wd.length ? 100 * wd.filter(function (x) { return x.r.ds_sign > 0; }).length / wd.length : null;
    // 1.36.0: індекси - маленькими плитками-метриками в ряд (назва дрібно, число, тонка шкала з точкою).
    var row = function (name, val, sc, note) { return '<div class="hd-tile"><div class="hd-tn">' + name + (note ? ' <span>' + note + '</span>' : '') + '</div><div class="hd-tv">' + val + '</div>' + sc + '</div>'; };
    var leg = bands.map(function (x) { return '<span><i style="background:' + x.col + '"></i>' + esc(x.name.toLowerCase()) + '</span>'; }).join('');
    var ind = '<div class="hd-mt">' +
      row('Кубітальний індекс', fmt(ci, 2) + (pctOn() ? ' <small>' + fmt(E.alp.mean, 1) + ' %</small>' : ''), hdScale(Math.min(1.3, (sp ? sp.min : 9) - 0.1), Math.max(3.2, (sp ? sp.max : 0) + 0.1), bands, cis, ci)) +
      (hm != null ? row('Гантельний індекс', fmt(hm, 2), hdScale(0.75, 1.15, [{ lo: null, hi: 0.923, col: HD_COL.polis, name: 'темна лісова' }], hv, hm), 'попередньо') : '') +
      (DS_ON && pos != null ? row('Дискоїдальне зміщення', (n === 1 ? dsHuman(wd[0].r) : 'вправо у ' + Math.round(pos) + ' %'), hdScale(0, 100, [{ lo: 80, hi: null, col: HD_COL.steppe, name: 'українська, карпатська' }], [], pos), 'попередньо') : '') +
      '</div><p class="hd-leg">' + leg + '<span><i class="hd-dl"></i>зразок</span>' + (n > 1 ? '<span><i class="hd-tl"></i>окремі крила</span>' : '') + '</p>';
    var cloud = opts.cloud !== false ? hdCloud(H.w) : '';
    // 1.40.0: два рівноправні висновки поруч і рядки-піктограми (Євген: «піктограмки… не скатерть»). Подробиці - за «i».
    var cert = opts.quick ? 'низька' : window.BMHdRule.certainty({ n: n, inN: H.inN });
    HD_DET = (sub ? '<p>' + sub.replace(/<button[^>]*>i<\/button>/g, '') + '</p>' : '') + (lat ? '<p>' + lat + '</p>' : '') +
      '<p>Певність: ' + esc(cert) + (opts.quick ? '. Крила дрібні, точки орієнтовні: це швидка перевірка, не висновок.' : '') + '</p>' +
      (n > 1 ? '<p><b>' + esc(hy.t) + '</b>' + (hy.s ? ' (' + esc(hy.s) + ')' : '') + '</p>' : '') +
      (H.c ? '<p>За формою крила (19 точок, еталон Nawrocka et al. 2018): лінія ' + esc(H.c.lineage[0].name) + '.' + (specialist() ? ' Найближчі підвиди еталона: ' + H.c.subspecies.slice(0, 3).map(function (x) { return '<i>' + esc(sspName(x.name)) + '</i>' + (SSP_UK[x.name] ? ' (' + esc(SSP_UK[x.name]) + ')' : ''); }).join(', ') +
        '. Українських рас в еталоні немає, тому карніка чи інший підвид лінії C тут може означати карпатську або українську.' : '') + '</p>' : '') +
      '<p>Кубітальний індекс: ' + fmt(ci, 2) + pctTxt(E.alp.mean) + (hm != null ? '; гантельний ' + fmt(hm, 2) + ' (попередньо)' : '') + '.</p>' +
      (opts.lab && n < ((S.limits && S.limits.hyb_min_wings) || 30) ? '<p>Відхилення від наказу 234: крил менше ' + ((S.limits && S.limits.hyb_min_wings) || 30) + '. Рішення за науковим керівником.</p>' : '');
    // Висновок за нормами (КІ, ДЗ - таблиці В. Андріюка, наказ 234; поза ними - Ruttner 1988).
    var ins = H.inside || [];
    var nTxt = H.unk && ins.length > 1 ? 'У межах: ' + ins.slice(0, 3).map(function (x) { return '<i>' + esc(x.o.rc.name) + '</i>'; }).join(', ') + (ins.length > 3 ? ' та ін.' : '') : H.unk ? (H.near ? 'Найближче: <i>' + esc(H.near.o.rc.name) + '</i>' + (SSP_UK[(H.near.o.rc.near || [])[0]] ? ' (' + esc(SSP_UK[H.near.o.rc.near[0]]) + ')' : '') : 'Українським нормам не відповідає') : esc(n < 10 ? 'Індекс у межах норми: ' + nm.toLowerCase() : opts.quick ? 'Можливо, ' + nm.toLowerCase() : nm);
    // 1.50.4: «КІ поза нормами» лише коли справді сам КІ поза всіма нормами українських рас (раніше - коли не збігалась хоч одна ознака: 2,51 і карпатська).
    var ciUa = H.unk && H.E ? H.E.races.filter(function (o) { var r = ciMain(o); return (o.rc.group || 'ua') !== 'intl' && r.length && r.every(function (x) { return x.ciOk; }); }).map(function (o) { return o.rc.name; }) : [];
    var nSub = H.unk ? (ciUa.length ? 'КІ як у раси: ' + esc(listUk(ciUa)) + '; інші ознаки - ні' : 'КІ поза нормами українських рас') : (H.inN != null ? H.inN + ' з ' + n + ' крил у нормі' : '');
    // Висновок за формою (лінія й найближчий підвид). Українських рас за формою не називаємо: еталона форми для них немає.
    var c = H.c, lin0 = c && c.lineage[0], ss0 = c && c.subspecies[0], word = function (p) { return p >= 0.8 ? 'ймовірно' : 'можливо'; };
    // 1.44.0 (Євген): у еталоні форми немає карпатської, української й поліської, тож найближчий підвид (часто карніка) збиває з пантелику.
    // Користувачу - лише лінія; найближчі підвиди - фахівцю в подробицях, з поясненням.
    var fTxt = c ? (H.lin ? 'Лінія ' + esc(H.lin) : 'Лінія ' + esc(lin0.name) + '?') : 'Не визначено';
    var fSub = c ? (LINEAGE[lin0.name] ? esc(LINEAGE[lin0.name].replace(/^[A-Z] /, '')) : '') : 'потрібні всі 19 точок';
    // Збіг висновків: очікувана лінія раси за нормами (або підвид Ruttner) проти лінії й підвиду за формою.
    var expL = H.unk ? (H.near ? HD_LIN[(H.near.o.rc.near || [])[0]] || null : null) : HD_LIN[b.rc.id] || null;
    var expS = H.unk && H.near ? (H.near.o.rc.near || [])[0] : null;
    var agree = !c || !lin0 ? '' : expS && ss0 && expS === ss0.name ? 'ok' : expL ? (expL === lin0.name ? 'ok' : 'bad') : '';
    var agH = agree === 'ok' ? '<p class="hd-ag ok"><b>✓</b> Висновки збігаються: певність вища.</p>' : agree === 'bad' ? '<p class="hd-ag bad"><b>!</b> Висновки різні: можлива помісь або неточні точки.</p>' : '';
    // Рядки-піктограми: назва, тонка шкала (зелена зона - норма, риска - значення), число, знак стану.
    var IC = {
      ci: '<svg viewBox="0 0 24 24"><path d="M3 18 L10 6 L21 9 L14 19 Z"/><path d="M10 6 L14 19"/></svg>',
      ds: '<svg viewBox="0 0 24 24"><path d="M4 16 L20 16"/><path d="M12 6 L12 16"/><circle cx="15" cy="11" r="2.2"/></svg>',
      sh: '<svg viewBox="0 0 24 24"><path d="M3 15 C8 6 18 5 21 9 C19 14 10 18 3 15 Z"/><circle cx="9" cy="12" r="1"/><circle cx="13" cy="10" r="1"/><circle cx="16" cy="12" r="1"/></svg>',
      ha: '<svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="3"/><circle cx="18" cy="12" r="3"/><path d="M9 12 L15 12"/></svg>' };
    var mk = function (k) { return k === 'ok' ? '<b class="hd-k ok" title="у нормі">✓</b>' : k === 'bad' ? '<b class="hd-k bad" title="поза нормою">✕</b>' : k === 'mid' ? '<b class="hd-k mid" title="на межі">?</b>' : '<b class="hd-k"></b>'; };
    var bar = function (lo, hi, zone, v) { var P = function (x) { return Math.max(0, Math.min(100, 100 * (x - lo) / (hi - lo))).toFixed(1); };
      return '<span class="hd-bar">' + (zone ? '<i class="z" style="left:' + P(zone[0] == null ? lo : zone[0]) + '%;width:' + (P(zone[1] == null ? hi : zone[1]) - P(zone[0] == null ? lo : zone[0])).toFixed(1) + '%"></i>' : '') + (v != null ? '<i class="v" style="left:' + P(v) + '%"></i>' : '') + '</span>'; };
    var pb = H.bands[0] || null, zCi = H.unk ? (H.near ? H.near.b : null) : pb;   // 1.42.1: pb тут не було визначено - висновок «відповідає нормам» падав і зупиняв екран
    var kCi = zCi ? (ci >= zCi[0] && ci <= zCi[1] ? 'ok' : 'bad') : '';
    var rowI = function (ic, name, note, b2, val, k) { return '<div class="hd-r"><span class="hd-ic">' + IC[ic] + '</span><span class="hd-rn">' + name + (note ? ' <small>' + note + '</small>' : '') + '</span>' + b2 + '<span class="hd-rv">' + val + '</span>' + mk(k) + '</div>'; };
    // 1.40.0 (Євген: «в стовпець порівнюй»): кубітальний індекс - рядок на расу: назва, смуга з зеленою зоною норми, норма числом, ✓/✕.
    // Значення зразка - риска в тому самому місці кожної смуги, тож вони стають однією вертикальною лінією.
    // Рядки - найближчі до зразка раси й підвиди (порядок не сталий): три найближчі з усіх; якщо серед них немає української - найближча українська четвертою.
    // Близькість: наскільки КІ зразка поза межами норми (0 - у межах), за рівності - за формою крила (класифікатор).
    var pOf = {}; if (H.c) H.c.subspecies.forEach(function (x) { pOf[x.name] = x.p; });
    var all = E.races.map(function (o) { var ua = (o.rc.group || 'ua') !== 'intl', bb;
        if (ua) { if (HD_FOCUS.indexOf(o.rc.id) < 0 || o.noIntl) return null; bb = ciMain(o).map(ciGoe).filter(Boolean)[0]; }
        else { var rr = o.rows.filter(function (x) { return x.hasCi && /Ruttner/.test(x.src.name || ''); })[0]; bb = rr ? ciGoe(rr) : null; }
        if (!bb || bb[0] == null || bb[1] == null) return null;
        var k = (o.rc.near || [])[0], av0 = E.goe.mean, d = av0 < bb[0] ? bb[0] - av0 : av0 > bb[1] ? av0 - bb[1] : 0;
        return { ua: ua, d: d, sp: pOf[k] || 0, b: bb, raw: !ua, name: ua ? raceUk(o.rc) : '<i>' + esc(o.rc.name) + '</i>' + (SSP_UK[k] ? ' <small>' + esc(SSP_UK[k]) + '</small>' : ''),
          src: ua ? 'методичні рекомендації 2009' : 'Ruttner 1988 (таблиці В. Андріюка)', o: o }; }).filter(Boolean)
      .sort(function (a, b) { return a.d - b.d || b.sp - a.sp; });
    // 1.44.0 (Євген, 29.12: «одна шкала, числа на бігунках»): три українські раси, спільна шкала 1,3–2,9. Риска сімʼї одна
    // через усі смуги, над нею число один раз; межі - під кінцями смуг; зелена лише смуга, куди риска влучила.
    var ord = { polis: 0, steppe: 1, carp: 2 }, cUA = country() === 'UA' || opts.lab;
    var cmp = cUA ? all.filter(function (x) { return x.ua; }).sort(function (a, b) { return (ord[a.o.rc.id] || 0) - (ord[b.o.rc.id] || 0); })
      : all.filter(function (x) { return !x.ua && INTL_CMP.indexOf(x.o.rc.id) >= 0; }).sort(function (a, b) { return INTL_CMP.indexOf(a.o.rc.id) - INTL_CMP.indexOf(b.o.rc.id); });
    cmp.forEach(function (x) { x.disp = x.ua ? x.name : (SSP_UK[(x.o.rc.near || [])[0]] || x.o.rc.name); });
    var av = E.goe.mean, lo = 1.3, hi = cUA ? 2.9 : 3.1;
    var P = function (v) { return Math.max(0, Math.min(100, 100 * (v - lo) / (hi - lo))).toFixed(1); };
    var pa = +P(av), out = av < lo ? '← ' : '', out2 = av > hi ? ' →' : '', tx = pa < 10 ? '0' : pa > 90 ? '-100%' : '-50%';
    var ciBlock = '<div class="hd-cmp hd-c2"><div class="hd-c2h"><b>Кубітальний індекс</b></div>' +
      '<div class="hd-c2g"><span class="hd-c2n"></span><span class="hd-c2b hd-c2top"><span class="hd-our" style="left:' + pa + '%;transform:translateX(' + tx + ')">' + out + fmt(av, 2) + out2 + '</span></span></div>' +
      cmp.map(function (x) { var ok = av >= x.b[0] - 1e-9 && av <= x.b[1] + 1e-9, l = +P(x.b[0]), r = +P(x.b[1]);
        return '<div class="hd-c2g' + (ok ? ' in' : '') + '" title="' + esc(x.src) + '"><span class="hd-c2n">' + esc(x.disp) + (ok ? ' ✓' : '') + '</span>' +
          '<span class="hd-c2b"><span class="hd-bar"><i class="z" style="left:' + l + '%;width:' + (r - l).toFixed(1) + '%"></i><i class="v" style="left:' + pa + '%"></i></span>' +
          '<span class="hd-c2l" style="left:' + l + '%">' + fmt(x.b[0], 1) + '</span><span class="hd-c2l r" style="left:' + r + '%">' + fmt(x.b[1], 1) + '</span></span></div>'; }).join('') +
      (specialist() && pctOn() ? cmp.map(function (x) { var r = ciOrder(x.o); if (!r) return ''; var a = E.alp.mean, okk = (r.g.ci_min == null || a >= r.g.ci_min) && (r.g.ci_max == null || a <= r.g.ci_max);
        return '<p class="small muted hd-crs">Наказ № 234/2015, ' + esc(x.name) + ': ' + fmt(r.g.ci_min, 0) + '–' + fmt(r.g.ci_max, 0) + ' %, у зразка ' + fmt(a, 1) + ' % - ' + (okk ? 'проходить' : 'не проходить') + '.</p>'; }).join('') : '') +
      '</div>';
    HD_DET += '<p>Норми кубітального індексу: українські раси - методичні рекомендації 2009 (Поліщук та ін., Київ, с. 4), відповідність наказу № 234/2015 - поруч для лабораторії; формула сайту a/b = d(2,4)/d(1,2) дає на 1–10 % менше, ніж шкала Рутнера, тож значення біля межі - «близько до межі»; підвиди - Ruttner 1988, середнє ± SD (таблиці В. Андріюка). Інші раси й підвиди: ' +
      all.filter(function (x) { return !x.ua; }).map(function (x) { return x.name.replace(/<small>.*<\/small>/, '') + ' ' + fmt(x.b[0], 2) + '–' + fmt(x.b[1], 2) + (av >= x.b[0] && av <= x.b[1] ? ' ✓' : ''); }).join(', ') + '.</p>';
    /* 1.46.0 (Євген, 30.12): «показувати в першу чергу, що наміряли, а расу - де точно впевнені, або як рекомендація».
       Три стани: «впевнено» (від 30 надійних крил, норми й форма крила кажуть те саме; українські раси - щонайбільше рекомендація,
       бо еталона форми їхніх крил немає), «найближче» (рекомендація), «расу не визначаємо, можлива помісь» з причиною.
       Відсоток помісі не пишемо. Результат від країни не залежить. */
    // «Крила дуже різні» - за справжнім розкидом КІ (коефіцієнт варіації понад 18 %), а не за часткою крил у вузькій нормі:
    // у чистій сімʼї окремі крила природно розходяться на ~10 %, і в норму української раси потрапляє менше половини (прогін 28 скелець 28.12).
    var cv = E.goe && E.goe.sd != null && E.goe.mean ? E.goe.sd / E.goe.mean : 0, wideCv = n >= 5 && cv > 0.18;
    var mixW = opts.quick ? '' : agree === 'bad' ? RT.mixShape : wideCv ? RT.mixSpread : hy.k === 'bad' ? RT.mixHyb : '';
    var top0 = H.unk ? all[0] : null;   // найближча з усіх (українські й міжнародні), за відстанню КІ, далі за формою крила
    var vName = H.unk ? (top0 ? (top0.ua ? top0.name : '<i>' + esc(top0.o.rc.name) + '</i>' + (SSP_UK[(top0.o.rc.near || [])[0]] ? ' (' + esc(SSP_UK[top0.o.rc.near[0]]) + ')' : '')) : '') : esc(nm);
    var vUa = H.unk ? !!(top0 && top0.ua) : true;
    var sureOk = !opts.quick && !mixW && !vUa && n >= 30 && top0 && top0.d === 0 && expS && H.ssp === expS && (top0.o.rc.near || [])[0] === expS;   // H.ssp - підвид лише понад поріг ймовірності (sspTh)
    var vState = mixW ? 'mix' : sureOk ? 'sure' : 'near';
    /* 1.46.2 (перевірка на базі Oleksa 2023, 30.12): Хорватія - 56 з 57 «впевнено» правильні (карніка), але Румунія - 85 «впевнено: карніка»
       там, де місцева карпатська. Карпатської й української в еталоні форми немає, тож для лінії C впевнено кажемо лише про лінію. */
    var cOnly = vState === 'sure' && HD_LIN[expS] === 'C';
    if (cOnly) vState = 'near';
    // За одним чи кількома крилами (менше 10) підвид випадковий (зокрема для бджіл США й Канади) - називаємо лише лінію, однаково для всіх країн.
    var vTitle = vState === 'mix' || !vName ? RT.noRace : vState === 'sure' ? vName : RT.nearT + vName;
    /* 1.47.2 (Євген, 30.12): до 10 надійних крил жодної раси одну не називаємо, однаково для всіх (і українських теж).
       Показуємо лінію за формою крила й кілька рас, з якими сумісні лінія та кубітальний індекс цього крила,
       і радимо сфотографувати 10 бджіл з вулика. Від 10 крил - як і було, «Найближче: …». */
    var few = vState === 'near' && n < 10;
    if (few) { var lz = H.lin || (lin0 && lin0.name), linOf = function (x) { return x.ua ? (x.o.rc.id === 'polis' ? 'M' : 'C') : HD_LIN[(x.o.rc.near || [])[0]] || ''; };
      var pool = all.filter(function (x) { return (cUA || !x.ua) && (!lz || linOf(x) === lz); }), d0 = pool.length ? pool[0].d : 0;
      var cand = pool.filter(function (x) { return x.d <= d0 + 0.05; }).sort(function (a, b) { return cUA ? (b.ua - a.ua) || a.d - b.d : a.d - b.d; });
      var cN = cand.slice(0, 3).map(function (x) { return x.ua ? raceUk(x.o.rc).toLowerCase() : SSP_UK[(x.o.rc.near || [])[0]] || x.o.rc.name; });
      var cL = cN.length > 1 ? cN.slice(0, -1).join(', ') + ' або ' + cN[cN.length - 1] : cN[0] || '';
      vTitle = (lz ? RT.lineC + esc(LINEAGE[lz] || lz) + (H.lin ? '' : '?') + '. ' : '') + (cL ? RT.maybe + esc(cL) + (cand.length > 3 ? ' та ін.' : '') : lz ? '' : RT.noRace);
      vTitle = vTitle.replace(/\. $/, ''); }
    var vBadge = vState === 'mix' ? RT.mixB : vState === 'sure' ? RT.sure : opts.quick ? RT.pre : RT.rec;
    kl = vState === 'mix' ? 'low' : vState === 'sure' ? 'ok' : 'mid';
    var vNote = vState === 'mix' ? mixW : few ? RT.few10 : vState === 'near' ? (cOnly ? RT.cSure : (vUa ? RT.recUa + ' ' : '') + (n < 30 && !vUa ? RT.recFew(n) + ' ' : '') + (H.unk && top0 && top0.d > 0 ? RT.outAll + ' ' : '') + (!vUa && top0 && HD_LIN[(top0.o.rc.near || [])[0]] === 'C' ? RT.cNote : '')) : '';
    var meas = '<p class="hd-meas"><span class="hd-ml">' + RT.measured + ':</span> ' + RT.ci + ' <b>' + fmt(ci, 2) + '</b>' + pctTxt(E.alp.mean) +
      (DS_ON && pos != null ? ' · ' + RT.ds + ' <b>' + (n === 1 && wd[0] ? dsHuman(wd[0].r) : 'вправо у ' + Math.round(pos) + ' %') + '</b>' : '') +
      (hm != null ? ' · ' + RT.hi + ' <b>' + fmt(hm, 2) + '</b>' : '') + ' · ' + RT.wings(n, done.length) + '</p>';
    var normsD = '<details class="hd-norms"><summary class="small">' + RT.normsH + '</summary><table class="tbl small"><tbody>' +
      cmp.concat(all.filter(function (x) { return cmp.indexOf(x) < 0 && x === top0; })).map(function (x) {
        var r0 = mainRows(x.o)[0], g = r0 && r0.g, extra = [];
        if (g && hasF(g, 'hi')) extra.push('гантельний ' + rangeTxt(g, 'hi'));
        if (g && (g.pos_min != null || g.pos_max != null)) extra.push('ДЗ+ ' + rangeTxt(g, 'pos', null, '%'));
        return '<tr><th>' + (x.ua ? esc(x.name) : esc(SSP_UK[(x.o.rc.near || [])[0]] || x.o.rc.name)) + '</th><td>' + RT.normCi + ' ' + fmt(x.b[0], 2) + '–' + fmt(x.b[1], 2) + (extra.length ? '; ' + extra.join('; ') : '') +
          ' <span class="muted">(' + (x.ua ? RT.srcUa : RT.srcIntl) + ')</span></td></tr>'; }).join('') + '</tbody></table></details>';
    var rows = ciBlock +
      (DS_ON && pos != null ? rowI('ds', 'Дискоїдальне зміщення', 'попередньо', '<span class="hd-sp"></span>', n === 1 ? dsHuman(wd[0].r) : 'вправо у ' + Math.round(pos) + ' % крил', pos >= 80 ? 'ok' : pos < 50 ? 'bad' : 'mid') : '') +
      (c && ss0 ? rowI('sh', 'Форма крила, 19 точок', '', '<span class="hd-sp"></span>', 'лінія ' + esc(lin0.name), lin0.p >= 0.8 ? 'ok' : 'mid') : '');
    // 1.44.0 (Євген): внутрішньопородні типи у визначенні й результатах не враховуємо ніде (лише довідка в «Довідці»); khmRow лишився невикористаним.
    return '<div class="hd hd2 hd-' + kl + '">' + meas + '<div class="hd-top"><h3>' + vTitle + '</h3><span class="hd-bd">' + esc(vBadge) + '</span>' +
      '<button type="button" class="hd-i" data-hdi="det" aria-label="Подробиці">i</button></div>' + (vNote ? '<p class="small hd-vn">' + esc(vNote) + '</p>' : '') +
      '<div class="hd-body' + (cloud ? ' two' : '') + '"><div>' +
      '<div class="hd-two"><div class="hd-c"><span class="hd-cl2">За нормами</span><b>' + nTxt + '</b><small>' + esc(nSub) + '</small></div>' +
      '<div class="hd-c"><span class="hd-cl2">За формою крила <button type="button" class="hd-i" data-hdi="form" aria-label="Що таке форма крила">i</button></span><b>' + fTxt + '</b><small>' + fSub + '</small></div></div>' + agH +
      '<div class="hd-rows">' + rows + '</div>' + normsD +
      (n > 1 && hy.k !== 'na' ? '<p class="hd-hy hd-' + hy.k + '"><b>' + esc(hy.t) + '</b></p>' : '') + '</div>' + cloud + '</div></div>';
  }
  var HD_DET = '';
  function hdCloud(w) {
    var seen = {}, list = w.filter(function (x) { var L0 = x.landmarks && mL(x); if (!L0 || L0.some(function (p) { return !p; })) return false;
      var key = L0.map(function (p) { return Math.round(p[0]) + ',' + Math.round(p[1]); }).join(';'); if (seen[key]) return false; seen[key] = 1; return true; });
    if (!list.length) return '';
    // 1.37.0: як у DeepWings - справжнє фото крила під легким сірим фільтром і світлі проколи в точках усіх крил зразка.
    var ref = list.filter(function (x) { var P = pinOf(x); return P && P.pts && P.pts.length === 19 && P.pts.every(Boolean); })[0];
    if (ref) return '<div class="hd-cl">' + pinView(pinOf(ref), list.map(function (x) { return x === ref ? null : mL(x); })) + '</div>';
    if (list.length < 3) return '';
    return '<div class="hd-cl">' + wingCloud(list.map(function (x) { return { L: mL(x), label: x.file || x.label || '', href: x.href }; })) + '</div>';
  }
  /* Фото крила для «проколів»: на «Крилі» - сам файл людини, у пробі - мініатюра з сервера (вирізка рамки). Точки - у пікселях фото. */
  function pinOf(x) {
    if (x.pin) return x.pin;
    if (x.src && x.landmarks && x.w && x.h && !x.demo) return { src: x.src, box: [0, 0, x.w, x.h], pts: x.landmarks };
    return null;
  }
  /* Подібність (зсув, поворот, масштаб) набору точок A на B, найменші квадрати. */
  function simFit(A, B) {
    var n = 0, a0 = [0, 0], b0 = [0, 0];
    A.forEach(function (p, k) { if (!p || !B[k]) return; n++; a0[0] += p[0]; a0[1] += p[1]; b0[0] += B[k][0]; b0[1] += B[k][1]; });
    if (n < 3) return null; a0 = [a0[0] / n, a0[1] / n]; b0 = [b0[0] / n, b0[1] / n];
    var nr = 0, ni = 0, dd = 0;
    A.forEach(function (p, k) { if (!p || !B[k]) return; var a = p[0] - a0[0], b = p[1] - a0[1], c = B[k][0] - b0[0], d = B[k][1] - b0[1]; nr += c * a + d * b; ni += d * a - c * b; dd += a * a + b * b; });
    if (!dd) return null; var ar = nr / dd, ai = ni / dd;
    return function (p) { var a = p[0] - a0[0], b = p[1] - a0[1]; return [b0[0] + ar * a - ai * b, b0[1] + ai * a + ar * b]; };
  }
  /* «Проколи» (1.38.0, зі зразка DeepWings): фото крила в сірому, сильно притемнене (яскравість ~0,27), у кожній точці -
     одна чітка світла крапка 1 пікс. екрана (на щільних екранах - 1 CSS-піксель), без ореолу, кілець і номерів.
     others - точки інших крил зразка (координати вимірів), суміщені з цим крилом: окремі проколи, не пляма.
     Малюється на canvas у розмірі показу, тож крапка не розтягується разом із фото. */
  var pinN = 0, PINS = {};
  function pinView(ref, others) {
    var P = ref.pts, xs = [], ys = [];
    var sets = [P].concat((others || []).filter(Boolean).map(function (L) { var f = simFit(L, P); return f ? L.map(function (p) { return p ? f(p) : null; }) : null; }).filter(Boolean));
    P.forEach(function (p) { if (p) { xs.push(p[0]); ys.push(p[1]); } });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys), w = x1 - x0, h = y1 - y0;
    var px = 0.14 * w, py = Math.max(0.3 * h, 0.12 * w), b = ref.box;
    var vx = Math.max(b[0], x0 - px), vy = Math.max(b[1], y0 - py), vw = Math.min(b[2], x1 + px) - vx, vh = Math.min(b[3], y1 + py) - vy;
    var id = 'pv' + (++pinN); PINS[id] = { src: ref.src, box: b, v: [vx, vy, vw, vh], sets: sets };
    setTimeout(pinDrawAll, 0); setTimeout(pinDrawAll, 120);
    return '<canvas class="pin-cv" id="' + id + '" style="aspect-ratio:' + (vw / vh).toFixed(4) + '" role="img" aria-label="Точки 19 на фото крила"></canvas>';
  }
  function pinDrawAll() {
    Object.keys(PINS).forEach(function (id) {
      var cv = document.getElementById(id); if (!cv) return; var S0 = PINS[id];
      if (!cv.clientWidth) return; delete PINS[id];
      loadImage(S0.src).then(function (img) {
        var dpr = window.devicePixelRatio || 1, W = Math.round(cv.clientWidth * dpr), v = S0.v, H = Math.round(W * v[3] / v[2]);
        cv.width = W; cv.height = H; var x = cv.getContext('2d'), b = S0.box;
        var kx = img.naturalWidth / (b[2] - b[0]), ky = img.naturalHeight / (b[3] - b[1]);
        x.imageSmoothingQuality = 'high';
        x.drawImage(img, (v[0] - b[0]) * kx, (v[1] - b[1]) * ky, v[2] * kx, v[3] * ky, 0, 0, W, H);
        try {
          var d = x.getImageData(0, 0, W, H), a = d.data;
          for (var k = 0; k < a.length; k += 4) { var g = (0.299 * a[k] + 0.587 * a[k + 1] + 0.114 * a[k + 2]) * 0.27 + 4; a[k] = a[k + 1] = a[k + 2] = g; }
          x.putImageData(d, 0, 0);
        } catch (e) { x.fillStyle = 'rgba(0,0,0,.7)'; x.fillRect(0, 0, W, H); }
        // 1.44.0 (Євген, 29.12: «купки пікселів, більше 19»): точки інших крил сімʼї, суміщені з цим крилом, читались як
        // подвійні криві точки. Тепер лише 19 точок цього крила: круглий прокол ~1,2 CSS-пікселя, у центрі пікселя фото.
        var sc = W / v[2], rr = Math.max(1.2, 1.2 * dpr);
        x.fillStyle = 'rgb(236,236,236)';
        S0.sets[0].forEach(function (p) { if (!p) return; x.beginPath(); x.arc((p[0] + 0.5 - v[0]) * sc, (p[1] + 0.5 - v[1]) * sc, rr, 0, 7); x.fill(); });
      }).catch(function () {});
    });
  }
  document.addEventListener('toggle', function () { setTimeout(pinDrawAll, 0); }, true);
  setInterval(function () { if (Object.keys(PINS).length) pinDrawAll(); }, 700);   // показ у прихованому блоці - домалюємо, щойно стане видно
  /* Пояснення за іконкою «i»: коротко, як рахується рядок про помісь. */
  /* 1.42.0: що таке форма крила і з чим її порівнюємо (звіт 18; еталони - assets/data/wing_model.json, classifier). */
  var FORM_INFO = '<p><b>Форма крила</b> - це взаємне розташування всіх 19 точок одразу. Розмір і поворот крила прибираємо, тож важить лише, як точки стоять одна відносно одної.</p>' +
    '<p><b>З чим порівнюємо.</b> З еталонними крилами відкритих баз: Nawrocka et al. 2018 (1832 крила, 187 сімей) і частина Oleksa et al. 2023 (словенські й австрійські карніки, іберійські бджоли). Там 4 лінії (M, C, O, A) і 25 підвидів.</p>' +
    '<p>Найточніше розрізняють усі 19 точок разом; самих точок кубітального індексу для близьких рас замало. Тому ставимо всі 19.</p>' +
    '<p><b>Що показує надійно.</b> Лінію: поліську бджолу (лінія M) від української й карпатської (лінія C) форма відрізняє майже завжди.</p>' +
    '<p><b>Що поки ні.</b> Близькі раси однієї лінії форма розрізняє слабко. Еталонних крил української, карпатської й поліської рас з підтвердженим походженням у відкритих базах немає, тому української від карпатської за формою поки не відрізнити. Расу визначаємо за нормами (кубітальний індекс, дискоїдальне зміщення та інші ознаки), а форма її підтверджує чи ні.</p>' +
    '<p class="small muted">Щоб розрізняти й наші раси, потрібен власний еталон: 30-50 сімей на расу з підтвердженим походженням, по 10 крил.</p>';
  document.addEventListener('click', function (e) {
    var ib = e.target.closest && e.target.closest('a[href="#install"]'); if (ib) { e.preventDefault(); return installNow(); }
    var pb = e.target.closest && e.target.closest('[data-pro]'); if (pb) { e.preventDefault(); e.stopPropagation(); return proPop(pb.getAttribute('data-pro')); }
    var ly = e.target.closest && e.target.closest('[data-lay]'); if (ly) { e.preventDefault(); e.stopPropagation(); return layHelp(); }
    var b = e.target.closest && e.target.closest('[data-hdi]'); if (!b) return;
    if (b.getAttribute('data-hdi') === 'form') return alertBox('Що таке форма крила', FORM_INFO);
    if (b.getAttribute('data-hdi') === 'note') return alertBox(b.getAttribute('data-ttl') || 'Пояснення', '<p>' + esc(b.getAttribute('data-t') || '') + '</p>');   // 1.49.0: пояснення за «i»
    if (b.getAttribute('data-hdi') === 'why') return alertBox('Чому не виміряно', '<p>' + esc(b.getAttribute('data-t') || '') + '</p>');
    if (b.getAttribute('data-hdi') === 'det') return alertBox('Подробиці результату', HD_DET || '<p>Немає даних.</p>');
    if (b.getAttribute('data-hdi') === 'pts') { alertBox('19 точок на крилі', '<div id="pts-pop"></div>'); var pp = qs('#pts-pop'); if (pp && window.BMPoints) try { BMPoints.mount(pp); } catch (e2) {} return; }
    if (b.getAttribute('data-hdi') === 'qk') return alertBox('Чому раса лише припущення', '<p>На дрібних крилах (скельце сфотографоване здалеку) точки ставить мала мережа, і кубітальний індекс у неї зміщений до середини: справжні 2,17 вона показує приблизно як 2,36, а 2,85 як 2,69. Тому за такими крилами раса - лише припущення.</p><p>Точніше буде, якщо сфотографувати скельце ближче або поправити точки вручну.</p>');
    if (b.getAttribute('data-hdi') === 'nr') return alertBox('Норми, за якими визначаємо расу', '<p>Кубітальний індекс українських рас - за методичними рекомендаціями 2009 (Поліщук та ін., Київ, с. 4): українська 2,2–2,5, карпатська 2,4–2,6, поліська 1,4–1,9. 2,4–2,5 підходить обом: тоді пишемо «українська або карпатська». Якщо зразок не входить у жодну, ми не вигадуємо расу, а показуємо найближчий підвид за таблицями Ruttner (1988).</p><p>Хоботок, 3-й тергіт, дискоїдальне зміщення, забарвлення - за наказом Мінагрополітики № 234/2015.</p><p class="small muted">Наказ № 234 дає для КІ у перерахунку на коефіцієнт 1,67–1,82 (українська), 2,00–2,22 (карпатська), 1,54–1,67 (поліська); сучасні виміри в ці межі майже не потрапляють, тому для лабораторії відповідність наказу показуємо поруч, а офіційні форми додатків 2–3 заповнюються за наказом.</p>');
    var th = (S.limits && S.limits.hyb_th) || 0.75;
    alertBox('Як рахуються ознаки помісі', '<p>Форму кожного крила порівнюємо з еталоном еволюційних ліній (A, C, M, O). Якщо до лінії раси належить щонайменше ' +
      Math.round(th * 100) + ' % крил, ознак помісі немає. Менше - ймовірна помісь; ступінь: слабка, помітна, сильна.</p>' +
      '<p>Це ознаки за крилом, а не аналіз ДНК. Частку чужої крові за крилом не виміряти, тому відсотка немає. Слабку помісь варто перевірити, а не бракувати сімʼю.</p>' +
      '<p class="small muted">Попередньо: перевірка на 200 польських сімʼях показала, що при такому порозі третину чистих сімей усе одно названо помісями. Для української еталона немає, тож для неї рахуємо лише домішку темної лісової.</p>');
  });
  /* 1.43.0: як розкласти ціле скельце (крила чи хоботки) і що сайт робить сам. Схема - assets/demo/skelce.svg. */
  function layHelp() {
    alertBox('Як розкласти скельце', '<img class="lay-img" src="' + BMApi.base + 'assets/demo/skelce.svg" width="1200" height="806" alt="Схема: праві передні крила рядами в один бік, номер вулика внизу по центру">' +
      '<ul class="small">' +
      '<li><b>Крила:</b> лише праві передні, рядами, усі в один бік, не торкаються одне одного. Номер вулика внизу по центру. Одне скельце - один вулик.</li>' +
      '<li><b>Хоботки:</b> кілька відпрепарованих на скельці, лінійка в тому самому кадрі, номер так само внизу. З фото телефоном довжина орієнтовна.</li>' +
      '<li><b>Сайт сам</b> знаходить усі крила, ставить точки, читає номер вулика і рахує. Ви перевіряєте точки й номер.</li></ul>' +
      '<p class="small muted">Знімайте строго зверху, світло крізь матову плівку, без зуму. Передавайте фото файлом, не через месенджер.</p>');
  }
  function alertBox(title, html) { var d = document.createElement('div'); d.hidden = true; d.className = 'card'; d.innerHTML = html; document.body.appendChild(d); opPop(title, d); }
  /* Перевірки однієї раси простими словами: ознака, стан (відповідає / не відповідає / не вдалося виміряти).
     Діапазони норм і назви джерел тут не показуємо - вони в «Детальніше» і в адмінці. */
  function raceChecks(o, E) {
    var li = function (st, t) { return '<li class="rc-' + (st === 'ok' ? 'ok' : st === 'bad' ? 'bad' : 'na') + '"><b>' + (st === 'ok' ? '✓' : st === 'bad' ? '✗' : '–') + '</b> ' + t + '</li>'; };
    var pre = ' <span class="muted">(попередньо)</span>';
    var out = o.ind.map(function (x) {
      if (x.st === 'prep') return li('na', esc(x.name) + ': готується, формулу звіряємо. У підсумок не входить.');
      if (x.body) return li('na', esc(x.name) + ': не виміряно. Норма для цієї раси є (' + esc(rangeTxt(x.rows[0].g, x.k, null, x.unit)) + '): внесіть вимір у пробі в кабінеті, і висновок буде повнішим.');
      var v = x.val == null ? '' : ' ' + fmt(x.val, 2);
      if (x.st === 'na') return li('na', esc(x.name) + ': не вдалося виміряти (бракує точок на фото).');
      if (x.st === 'nonorm') return li('na', esc(x.name) + v + ': норми для цієї раси немає' + (x.pre ? pre : '') + '.');
      var r = x.rows[0], okF = function (q) { return x.k === 'ci' ? q.ciOk : x.k === 'hi' ? inF(q.g, 'hi', x.val) : q.dsOk; }, t;
      if (x.rows.length === 1) t = esc(x.name) + v + (x.st === 'ok' ? ': відповідає нормі ' : ': не відповідає нормі ') + esc(rangeTxt(r.g, x.k, r.scale)) + ' <span class="muted">(' + esc(srcShort(r.src)) + ')</span>' + (x.pre ? pre : '');
      else { var nOk = x.rows.filter(okF).length;
        t = esc(x.name) + v + (x.st === 'ok' ? ': відповідає нормам усіх ' + x.rows.length + ' джерел' : ': відповідає ' + nOk + ' з ' + x.rows.length + ' норм') + (x.pre ? pre : '') +
          '<br><span class="small muted">' + x.rows.map(function (q) { return esc(srcShort(q.src)) + ': ' + esc(rangeTxt(q.g, x.k, q.scale)) + (okF(q) ? ' (так)' : ' (ні)'); }).join('; ') + '</span>'; }
      if (x.k === 'ci' && x.other && x.other.length) t += '<br><span class="small muted">Інші джерела: ' + x.other.map(function (q) {
        return esc(srcShort(q.src)) + ' ' + esc(rangeTxt(q.g, 'ci', q.scale)) + (q.ciOk ? ' (так)' : ' (ні)'); }).join('; ') + '</span>';
      return li(x.st, t);
    });
    return '<ul class="rl-x">' + out.join('') + '</ul>';
  }
  /* «Детальніше»: шкали з нормою кожної раси за кожним джерелом і лінія «ваше крило». */
  function stdScheme(done) {
    var E = normEval(done);
    if (!E || !E.rows.length) return '<p class="muted">Немає ввімкнених норм.</p>';
    var block = function (scale) {
      var rows = E.rows.filter(function (r) { return r.scale === scale && r.hasCi; });
      if (!rows.length) return '';
      var st = scale === 'goe' ? E.goe : E.alp, v = st.mean, d = scale === 'goe' ? 2 : 0, u = scale === 'goe' ? '' : ' %';
      var lo = Math.min.apply(null, rows.map(function (r) { return r.g.ci_min != null ? r.g.ci_min : r.g.ci_max; }).concat([v - (st.sd || 0)]));
      var hi = Math.max.apply(null, rows.map(function (r) { return r.g.ci_max != null ? r.g.ci_max : r.g.ci_min; }).concat([v + (st.sd || 0)]));
      var padv = (hi - lo) * 0.08 || 0.1; lo -= padv; hi += padv;
      var X = function (x) { return Math.max(0, Math.min(100, 100 * (x - lo) / (hi - lo))); };
      var line = '<i class="sc-v" style="left:' + X(v).toFixed(2) + '%"></i>';
      var ticks = '', stp = scale === 'goe' ? (hi - lo > 1.2 ? 0.5 : 0.2) : 5;
      for (var t = Math.ceil(lo / stp) * stp; t <= hi + 1e-9; t += stp) ticks += '<span style="left:' + X(t).toFixed(2) + '%">' + fmt(t, scale === 'goe' ? 1 : 0) + '</span>';
      var head = '<div class="sc-row sc-you"><span class="sc-lab"><b>Ваше крило' + (E.n > 1 ? ' (середнє ' + E.n + ')' : '') + '</b></span><span class="sc-track">' +
        (E.n > 1 && st.sd ? '<i class="sc-sd" style="left:' + X(v - st.sd).toFixed(2) + '%;width:' + (X(v + st.sd) - X(v - st.sd)).toFixed(2) + '%"></i>' : '') + line +
        '<em class="sc-val" style="left:' + X(v).toFixed(2) + '%">' + fmt(v, d) + u + '</em></span><span class="sc-res"></span></div>';
      var body = rows.map(function (r) {
        var a = r.g.ci_min != null ? X(r.g.ci_min) : 0, b = r.g.ci_max != null ? X(r.g.ci_max) : 100;
        var res = r.ciOk ? '<span class="ok-t">✓ так</span>' : '<span class="muted">✗ ні</span>';
        return '<div class="sc-row' + (r.ciOk && mainRows(E.races.filter(function (o) { return o.rc.id === r.rc.id; })[0] || { rc: r.rc, rows: [r] }).indexOf(r) >= 0 ? ' on' : '') + '"><span class="sc-lab">' + esc(raceUk(r.rc)) + '<small>' + esc(r.src.name) + (r.off ? ' · основна норма' : '') + '</small></span>' +
          '<span class="sc-track"><i class="sc-bar' + (r.g.ci_min == null ? ' open-l' : '') + (r.g.ci_max == null ? ' open-r' : '') + '" style="left:' + a.toFixed(2) + '%;width:' + Math.max(0.8, b - a).toFixed(2) + '%"></i>' + line + '</span>' +
          '<span class="sc-res">' + res + '</span></div>';
      }).join('');
      return '<div class="sc"><h4>' + (scale === 'goe' ? 'Кубітальний індекс a/b (за Гетце)' : 'Кубітальний індекс за Алпатовим, %') + '</h4>' + head + body +
        '<div class="sc-row sc-axis"><span class="sc-lab"></span><span class="sc-track">' + ticks + '</span><span class="sc-res"></span></div></div>';
    };
    // Дискоїдальне зміщення: частка бджіл зі зміщенням управо, 0–100 %.
    var dsRows = DS_ON ? E.rows.filter(function (r) { return r.hasDs; }) : [];
    var dsBlock = !dsRows.length ? '' : (function () {
      var X = function (x) { return Math.max(0, Math.min(100, x)); }, line = '<i class="sc-v" style="left:' + X(E.pos).toFixed(2) + '%"></i>';
      var body = dsRows.map(function (r) {
        var g = r.g, a = g.pos_min != null ? g.pos_min : 0, b = g.pos_max != null ? g.pos_max : 100;
        if (g.neg_min != null) b = Math.min(b, 100 - g.neg_min);
        if (g.neg_max != null) a = Math.max(a, 100 - g.neg_max);
        return '<div class="sc-row' + (r.dsOk ? ' on' : '') + '"><span class="sc-lab">' + esc(raceUk(r.rc)) + '<small>' + esc(r.src.name) + '</small></span>' +
          '<span class="sc-track"><i class="sc-bar" style="left:' + X(a).toFixed(2) + '%;width:' + Math.max(0.8, X(b) - X(a)).toFixed(2) + '%"></i>' + line + '</span>' +
          '<span class="sc-res">' + (r.dsOk ? '<span class="ok-t">✓ так</span>' : '<span class="muted">✗ ні</span>') + '</span></div>';
      }).join('');
      var ticks = [0, 25, 50, 75, 100].map(function (t) { return '<span style="left:' + t + '%">' + t + ' %</span>'; }).join('');
      return '<div class="sc"><h4>Дискоїдальне зміщення: частка бджіл зі зміщенням управо <span class="badge warn">попередньо</span></h4>' +
        '<p class="small muted">У висновок не входить: джерела по-різному описують, від якої точки його міряти (методика 09, п. 8.3.6), тож знак може не збігатися з тим, як міряли автори норм.</p>' +
        '<div class="sc-row sc-you"><span class="sc-lab"><b>Ваше крило' + (E.n > 1 ? ' (' + E.n + ')' : '') + '</b></span><span class="sc-track">' + line + '<em class="sc-val" style="left:' + X(E.pos).toFixed(2) + '%">' + fmt(E.pos, 0) + ' %</em></span><span class="sc-res"></span></div>' +
        body + '<div class="sc-row sc-axis"><span class="sc-lab"></span><span class="sc-track">' + ticks + '</span><span class="sc-res"></span></div></div>';
    })();
    var src = {}; E.rows.forEach(function (r) { src[r.src.name] = r.src; });
    return '<p class="small">Кожен рядок - норма однієї раси за одним джерелом (смуга), червона лінія - ваше крило. Зелена смуга - ваше значення в межах норми.</p>' +
      block('goe') + block('alp') + dsBlock +
      '<p class="small muted">Кубітальний індекс подано двічі: як відношення a/b (за Гетце) і в відсотках (за Алпатовим, b/a × 100 %). Це той самий індекс. Норми наказу № 234/2015 у висновок не входять: для української й карпатської вони не підтверджуються сучасними вимірами (Galatyuk et al. 2023 та еталонні крила).</p>' +
      '<details class="small"><summary>Точні норми і джерела</summary><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Раса</th><th>Джерело</th><th>Норма</th><th>Кубітальний індекс</th><th>Зміщення</th></tr></thead><tbody>' +
      E.rows.map(function (r) { return '<tr><td>' + esc(raceUk(r.rc)) + '</td><td>' + esc(r.src.name) + '</td><td>' + esc(normTxt(r.g, r.scale, true)) + '</td><td>' + (r.hasCi ? (r.ciOk ? '✓' : '✗') : 'норми немає') + '</td><td>' + (r.hasDs ? (r.dsOk ? '✓' : '✗') : 'норми немає') + '</td></tr>'; }).join('') +
      '</tbody></table></div><ul>' + Object.keys(src).map(function (k) { return '<li><b>' + esc(k) + '</b>: ' + esc(src[k].cite || '') + '</li>'; }).join('') +
      '</ul><p>Buckfast - селекційна гібридна лінія, офіційного морфологічного стандарту для неї немає, тому в нормах її немає.</p></details>';
  }
  function uaHint(done) { return normBlock(done, 'intl') + normBlock(done, 'ua'); }
  function normBlock(done, group) {
    var N = normsOf(), races = N.races.filter(function (r) { return (r.group || 'ua') === group; });
    var ids = races.map(function (r) { return r.id; });
    var srcs = N.sources.filter(function (x) { return x.enabled && ids.some(function (id) { return x.ranges && x.ranges[id]; }); });
    if (!done.length || !srcs.length) return '';
    var cAll = classifyLm(done.map(mL));
    var pOf = {}; if (cAll) cAll.subspecies.forEach(function (x) { pOf[x.name] = x.p; });
    var near = {};
    if (group === 'ua') {
      if (!cAll) return '';
      cAll.subspecies.slice(0, 3).forEach(function (x) {
        if (x.p < 0.05) return;
        races.forEach(function (rc) { if ((rc.near || []).indexOf(x.name) >= 0 && !near[rc.id]) near[rc.id] = x; });
      });
      if (!Object.keys(near).length) return '';
    }
    races = races.filter(function (rc) { return srcs.some(function (sr) { return sr.ranges[rc.id]; }); });
    var m = function (k) { return stats(done.map(function (x) { return x.r[k]; })).mean; };
    var alp = m('ci_alpatov'), goe = m('ci_goetze'), n = done.length;
    var nds = done.filter(function (x) { return x.r.ds_sign != null; }).length || 1; // неповне крило може бути без ДЗ
    var pos = 100 * done.filter(function (x) { return x.r.ds_sign > 0; }).length / nds, neg = 100 * done.filter(function (x) { return x.r.ds_sign < 0; }).length / nds;
    var judge = function (src, race) {
      var g = (src.ranges || {})[race.id]; if (!g) return null;
      var v = src.scale === 'goe' ? goe : alp;
      return { g: g, ci: (g.ci_min == null || v >= g.ci_min) && (g.ci_max == null || v <= g.ci_max), ds: !DS_VERDICT || dsOkN(g, pos, neg) };
    };
    var hits = races.filter(function (rc) { return srcs.some(function (sr) { var j = judge(sr, rc); return j && j.ci && j.ds; }); });
    var cell = function (sr, rc) {
      var j = judge(sr, rc); if (!j) return '<td class="muted">–</td>';
      var mk = j.ci && j.ds ? '✓' : j.ci ? '≈' : '✗';
      return '<td class="' + (j.ci && j.ds ? 'ok-t' : 'muted') + '">' + mk + ' ' + esc(normTxt(j.g, sr.scale, true)) + '</td>';
    };
    var geo = function (rc) { var p = null; (rc.near || []).forEach(function (nm) { if (pOf[nm] != null) p = Math.max(p || 0, pOf[nm]); }); return p; };
    var nm = function (id) { var r = races.filter(function (q) { return q.id === id; })[0]; return r ? r.name : id; };
    var intl = group === 'intl';
    return '<div class="card q-ua"><h3>' + (intl ? 'Класичні ознаки: норми підвидів' : 'Українські раси: підказка за національними нормами') + '</h3>' +
      '<p class="small">Ваша проба (n = ' + n + '): КІ за Гетце <b>' + fmt(goe, 2) + '</b>, за Алпатовим <b>' + fmt(alp, 1) + ' %</b>' + (DS_ON ? '; ДЗ позитивне <b>' + fmt(pos, 0) + ' %</b>, негативне <b>' + fmt(neg, 0) + ' %</b>' : '') + '.</p>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>' + (intl ? 'Підвид' : 'Раса') + '</th>' + (intl ? '<th>За формою крила</th>' : '') +
      srcs.map(function (sr) { return '<th>' + esc(sr.name) + '<br><span class="muted">КІ ' + (sr.scale === 'goe' ? 'за Гетце a/b' : 'за Алпатовим, %') + '</span></th>'; }).join('') + '</tr></thead><tbody>' +
      races.map(function (rc) { var p = geo(rc);
        return '<tr><th>' + esc(rc.name) + '</th>' + (intl ? '<td class="num">' + (p != null ? fmt(p * 100, 1) + ' %' : '–') + '</td>' : '') + srcs.map(function (sr) { return cell(sr, rc); }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div>' +
      (intl ? '' : '<p class="small">' + Object.keys(near).map(function (id) { return 'За формою крила проба близька до ' + sspName(near[id].name) + ' (' + fmt(near[id].p * 100, 0) + ' %), з цим підвидом методика 09 повʼязує расу «' + esc(nm(id)) + '».'; }).join(' ') + '</p>') +
      '<p class="small"><b>' + (hits.length ? 'У межі норм потрапляє: ' + hits.map(function (rc) { return esc(rc.name); }).join(', ') : (intl ? 'Жоден підвид не підходить за цими нормами.' : 'Жодна українська раса не підходить за цими нормами.')) + '</b></p>' +
      '<p class="small muted">' + (DS_ON ? '✓ кубітальний індекс і дискоїдальне зміщення в межах норми; ≈ індекс у межах, зміщення ні; ' : '✓ кубітальний індекс у межах норми (' + DS_PREP.toLowerCase() + '); ') + '✗ індекс поза межами; – норми в джерелі немає. ' +
      (intl ? 'Межі Ruttner 1988 - середнє ± одне стандартне відхилення окремих бджіл, тому діапазони підвидів перекриваються: один кубітальний індекс підвид не визначає. ' +
        'Головне визначення - стовпчик «За формою крила» (19 точок, еталон Nawrocka et al. 2018). Значення взято з методики BeeMorf 09, додаток Е. <a href="' + PUB('criteria') + '">Усі параметри і джерела</a>.'
        : 'Норми зведено в методиці BeeMorf 09 (таблиця 2.4); джерела помітно розходяться, особливо наказ № 234/2015 щодо КІ. ' +
        'Це підказка лише на рівні раси, а не висновок: за крилом не виміряти хоботок, тергіти й воскове дзеркальце, які наказ № 234/2015 теж вимагає, тому потрібні не менше 20 бджіл і ці ознаки, а за потреби ДНК. Інші раси можливі. <a href="' + PUB('criteria') + '">Усі параметри і джерела</a>.') + '</p></div>';
  }
  /* Розгорнутий рядок: малюнок з точками й відрізками, довжини a і b, координати 19 точок (y від низу, як у CSV/TPS). */
  function detailRow(it) {
    var r = it.r, k = parseFloat(Q.ppm), u = k ? L(' мм', ' mm') : L(' пікс', ' px'), Ln = function (v) { return fmt(k ? v / k : v, k ? 3 : 1); };
    return '<tr class="q-det"><td colspan="' + 7 + '"><div class="q-det-in"><canvas class="q-fig" data-t="' + it.id + '" title="' + L('Збільшити', 'Enlarge') + '"></canvas><div>' +
      '<p class="small" style="margin-top:0">' + L('Жилка a (2–4) ', 'Vein a (2–4) ') + Ln(r.ci_a) + u + L(' · жилка b (1–2) ', ' · vein b (1–2) ') + Ln(r.ci_b) + u +
      (r.centroid_mm ? L(' · розмір центроїда ', ' · centroid size ') + fmt(r.centroid_mm, 3) + L(' мм', ' mm') : '') + '</p>' +
      '<div class="q-coords">' + mL(it).map(function (p, i) { return '<span><b>' + (i + 1) + '</b> ' + (p ? (+p[0]).toFixed(2) + '; ' + (mH(it) - p[1]).toFixed(2) : 'поза кадром') + '</span>'; }).join('') + '</div>' +
      '<p class="small muted">' + L('Координати в пікселях, y від низу зображення, як у CSV і TPS.', 'Coordinates in pixels, y from the image bottom, as in CSV and TPS.') + '</p>' +
      '<p class="small">' + qBadge(qual(it)) + ' ' + esc(qual(it).text || '') + '</p>' + chkHtml(qual(it)) +
      '<div class="btns"><button class="btn sm" data-z="' + it.id + '">' + L('Збільшити і зберегти PNG', 'Enlarge and save PNG') + '</button><button class="btn sm" data-q="' + it.id + '">' + L('Виправити точки', 'Correct points') + '</button></div>' +
      '</div></div></td></tr>';
  }
  function stdCell(list) {
    if (list.length && list.every(function (x) { return x.atyp; })) return '<td><span class="muted">не визначаємо (незвична форма)</span></td>';
    var E = normEval(list); if (!E || !E.rows.length) return '<td></td>';
    var h = E.hits.map(function (o) { return raceUk(o.rc).toLowerCase(); });
    return '<td>' + (h.length ? esc(h.length > 3 ? h.slice(0, 3).join(', ') + ' та ще ' + (h.length - 3) : h.join(', ')) : '<span class="muted">жодній</span>') + '</td>';
  }
  function plainCells(c) {
    if (!c) return '<td></td><td></td>';
    var t = c.subspecies[0], low = sure(t.p).k === 'low' || c.lineage[0].name !== SSP_LIN[t.name];
    return '<td>' + esc(ukName(t.name)) + (low ? ' <span class="warn-t" title="Низька впевненість">?</span>' : '') + '</td><td class="num">' + fmt(t.p * 100, 0) + '</td>';
  }
  /* ── 1.40.0: скельце з багатьма крилами ──
     Стан крила - лише значок: ✓ виміряно, ? сумнівне (розмите, ненадійний КІ, незвична форма), ✗ не виміряно. Причина - за натиском. */
  // 1.40.0: ✗ - точок немає або людина відкинула; ? - автоматично відкладене (форма, навскоси, сумнівне) чи незвичне; ✓ - виміряно.
  // Позначка «дрібні крила» (ciWeak) не робить крило сумнівним: вона стосується всього скельця.
  /* 1.50.14: проста причина замість «не опрацьовано»: задрібне / розмите / відблиск / жилок не видно. */
  function whyShort(x) {
    var t = String(x.reason || '') + ' ' + String((x.info || {}).note || ''), c = x.cand || {}, L0 = c.lengthPx || 0;
    if (/відблиск|пересвіт|glare/i.test(t)) return 'відблиск';
    if (/розмит|нечітк|blur/i.test(t) || (x.info && x.info.unclear)) return 'розмите';
    if ((L0 && L0 < 200) || /дрібн|small/i.test(t)) return 'задрібне' + (L0 ? ' (' + Math.round(L0) + ' пікс.)' : '');
    return 'жилок не видно';
  }
  function wSt(x) { if (!x.landmarks || (x.excl && !AUTO_EX[x.excl])) return 'no'; if (x.excl || rough(x) || x.atyp) return 'dbt'; return 'ok'; }
  var WST = { ok: ['✓', 'виміряно'], dbt: ['?', 'сумнівне'], no: ['✗', 'не виміряно'] };
  function slideGroups() {
    var g = {}, ord = [];
    Q.items.forEach(function (x) { if (!x.manyOf) return; if (!g[x.manyOf]) { g[x.manyOf] = []; ord.push(x.manyOf); } g[x.manyOf].push(x); });
    return ord.map(function (id) {
      var L = g[id], st = { ok: 0, dbt: 0, no: 0 }; L.forEach(function (x) { st[wSt(x)]++; });
      var m = L.filter(function (x) { return wSt(x) !== 'no' && x.r && x.r.ci_goetze != null; });
      var ds = m.filter(function (x) { return x.r.ds_sign != null; });
      return { id: id, L: L, st: st, fix: st.dbt + st.no, file: String(L[0].file).split(' · ')[0], hive: hiveOf(L[0]) || '',
        ci: m.length ? stats(m.map(function (x) { return x.r.ci_goetze; })).mean : null, pos: ds.length ? 100 * ds.filter(function (x) { return x.r.ds_sign > 0; }).length / ds.length : null,
        share: L.length ? (st.ok + st.dbt) / L.length : 0, quick: L.some(smallQ) };
    });
  }
  function slideRows(nc) {
    var G = slideGroups(); if (!G.length) return '';
    var k = Q.gSort || 'fix', cmp = {
      fix: function (a, b) { return (b.fix > 0) - (a.fix > 0) || b.fix - a.fix || String(a.hive).localeCompare(String(b.hive), 'uk', { numeric: true }); },
      hive: function (a, b) { return String(a.hive || '~').localeCompare(String(b.hive || '~'), 'uk', { numeric: true }) || a.file.localeCompare(b.file); },
      ci: function (a, b) { return (a.ci == null) - (b.ci == null) || a.ci - b.ci; },
      share: function (a, b) { return a.share - b.share; } }[k];
    G.sort(cmp);
    var th = function (key, t) { return '<button type="button" class="slh' + (k === key ? ' on' : '') + '" data-gsort="' + key + '">' + t + (k === key ? ' ▾' : '') + '</button>'; };
    var h = '<tr class="q-slh"><td colspan="' + (nc + 2) + '"><span class="small muted">Скелець: ' + G.length + '. Сортувати: </span>' + th('fix', 'до правки') + th('hive', 'вулик') + th('ci', 'індекс') + th('share', 'розпізнано') + '</td></tr>';
    return h + G.map(function (g) {
      var open = Q.openSl === g.id, ic = g.st.no + g.st.dbt === 0 ? '<i class="sls ok" title="усі крила виміряно">✓</i>' : '<i class="sls dbt" title="до правки: ' + g.fix + '">' + g.fix + '</i>';
      var row = '<tr class="q-sl' + (open ? ' open' : '') + '" data-sl="' + g.id + '"><td>' + ic + '</td><th>' + esc(g.file) + (g.hive ? ' <span class="small muted">вулик ' + esc(g.hive) + '</span>' : '') + '</th>' +
        '<td colspan="' + (nc - 1 - (DS_ON ? 1 : 0)) + '"><b>' + (g.st.ok + g.st.dbt) + '</b> / ' + g.L.length + ' крил' + (g.st.dbt ? ' <span class="muted">(' + g.st.dbt + ' ?)</span>' : '') + '</td>' +
        '<td class="num">' + (g.ci != null ? fmt(g.ci, 2) : '–') + '</td>' + (DS_ON ? '<td class="num">' + (g.pos != null ? '+' + Math.round(g.pos) + ' %' : '–') + '</td>' : '') + '</tr>';
      return row + (open ? '<tr class="q-slp"><td colspan="' + (nc + 2) + '">' + slidePanel(g) + '</td></tr>' : '');
    }).join('');
  }
  function slidePanel(g) {
    var f = Q.gFilt || 'all', L = g.L.slice().sort(function (a, b) { var o = { no: 0, dbt: 1, ok: 2 }; return o[wSt(a)] - o[wSt(b)] || (parseInt(String(a.wlabel).replace(/\D/g, ''), 10) - parseInt(String(b.wlabel).replace(/\D/g, ''), 10)); });
    if (f === 'fix') L = L.filter(function (x) { return wSt(x) !== 'ok'; });
    var cells = L.map(function (x) { var st = wSt(x), r = x.r;
      return '<button type="button" class="slc ' + st + '" data-q="' + x.id + '" title="' + esc(x.wlabel + ': ' + WST[st][1] + (st === 'no' ? ' - ' + whyShort(x) : '')) + '">' +
        '<canvas class="slc-cv" data-c="' + x.id + '"></canvas><span class="slc-b"><b>' + esc(String(x.wlabel || '').replace(/^крило\s*/i, 'К')) + '</b> ' + (r && r.ci_goetze != null && st !== 'no' ? fmt(r.ci_goetze, 2) : '') + '<i>' + WST[st][0] + '</i></span></button>'; }).join('');
    return '<div class="slp"><div class="slp-map"><canvas class="q-map" data-m="' + g.id + '"></canvas>' +
      (g.quick ? '<p class="small muted">Крила дрібні, точки орієнтовні <button type="button" class="hd-i" data-hdi="qk" aria-label="Чому">i</button></p>' : '') + '</div>' +
      '<div class="slp-side"><div class="slp-f"><button type="button" class="slh' + (f === 'all' ? ' on' : '') + '" data-gf="all">усі ' + g.L.length + '</button><button type="button" class="slh' + (f === 'fix' ? ' on' : '') + '" data-gf="fix">до правки ' + g.fix + '</button>' +
        '<button type="button" class="btn sm primary slp-ck" data-ck="' + g.id + '">Перевірити скельце</button>' +
      '<span class="small muted slp-lg"><i class="ok">✓</i> виміряно <i class="dbt">?</i> сумнівне <i class="no">✗</i> ні</span></div>' +
      '<div class="slp-grid">' + (cells || '<p class="small muted">Усі крила виміряно.</p>') + '</div></div></div>';
  }
  /* Вирізка крила з оригіналу фото: збільшена, вирівняна (точка 19 ліворуч, 18 праворуч), сіра й притемнена, точки - світлі проколи. */
  function drawCrop(cv, it) {
    var W = +cv.getAttribute('data-w') || 150, H = +cv.getAttribute('data-h') || 84, d = window.devicePixelRatio || 1; cv.width = W * d; cv.height = H * d;
    loadImage(it.src).then(function (img) {
      var P = (it.landmarks || it.approx || []), c = it.cand || {}, pts = P.filter(Boolean);
      var cx = c.cx, cy = c.cy, ang = 0, Ln = c.lengthPx || 120;
      if (pts.length >= 3) { cx = 0; cy = 0; pts.forEach(function (p) { cx += p[0]; cy += p[1]; }); cx /= pts.length; cy /= pts.length;
        var xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; }); Ln = Math.max(Ln, Math.hypot(Math.max.apply(null, xs) - Math.min.apply(null, xs), Math.max.apply(null, ys) - Math.min.apply(null, ys)) * 1.1); }
      if (P[18] && P[17]) ang = Math.atan2(P[17][1] - P[18][1], P[17][0] - P[18][0]);
      if (cx == null) return;
      var x = cv.getContext('2d'), s = (W * d * 0.95) / Ln;
      x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#222'; x.fillRect(0, 0, cv.width, cv.height);
      x.translate(cv.width / 2, cv.height / 2); x.rotate(-ang); x.scale(s, s); x.translate(-cx, -cy);
      x.filter = 'grayscale(1) brightness(0.6) contrast(1.15)'; x.drawImage(img, 0, 0); x.filter = 'none';
      // 1.40.2: точки - круглі проколи, як на великому крилі (білі; червоні - підозрілі). Малюємо в пікселях екрана, з урахуванням щільності (devicePixelRatio).
      if (it.landmarks) { var T = x.getTransform(); x.setTransform(1, 0, 0, 1, 0, 0);
        var bd = (it.iss && it.st !== 'fixed') ? it.iss.pts || [] : [], r = (W > 200 ? 1.5 : 1.1) * d;
        it.landmarks.forEach(function (p, i) { if (!p) return; var q = T.transformPoint(new DOMPoint(p[0], p[1])), bad = bd.indexOf(i) >= 0;
          window.BMDot(x, q.x, q.y, r, i, bad); }); }
    }).catch(function () {});
  }
  /* 1.40.0: одне фото з одним крилом - без таблиці, карти й номерів: вирізане крило з проколами (натиск - правка) і показники поруч. */
  function oneMode() { var L0 = Q.items.filter(function (x) { return !x.demo; }); return L0.length === 1 && !L0[0].manyOf && !L0[0].multi && ['run', 'wait', 'manyq'].indexOf(L0[0].st) < 0; }
  /* 1.50.12 (Євген, ескіз 31.12): числа - великі плитки поруч із фото; «Експорт» для всіх; один напис про стан точок. */
  function tile(name, val, sub) { return '<div class="q1-t"><small>' + name + '</small><b>' + val + '</b>' + (sub ? ' <i>' + sub + '</i>' : '') + '</div>'; }
  /* 1.50.15: «Експорт» для всіх - одразу Excel, без меню; вибір формату (CSV, TPS, картинка) - лише в Pro. Повернути меню всім: EXP_MENU_ALL = true. */
  var EXP_MENU_ALL = false;
  function expMenuOK() { return EXP_MENU_ALL || proOK('export'); }
  function expBtn() { if (!expMenuOK()) return '<button type="button" class="btn sm exp-go" data-exp="1">⤓ Експорт</button>';
    return '<span class="exp-split"><button type="button" class="btn sm exp-go" data-exp="1">⤓ Експорт</button><button type="button" class="btn sm exp-m" data-expm="1" aria-label="Формат експорту" aria-expanded="false">▾</button></span>'; }
  function oneCard() {
    var it = Q.items.filter(function (x) { return !x.demo; })[0], r = it.r, m = stMsgs(it);
    var race = !it.landmarks ? '' : it.atyp ? 'не визначаємо: незвична форма крила' : it.noRace ? 'не визначаємо за цим крилом' : rough(it) ? 'лише припущення: одне крило, точки орієнтовні' : 'див. висновок вище';
    var ds = DS_ON && r && r.ds_sign != null ? (r.ds_angle != null && r.ds_sign !== 0 ? [fmt(Math.abs(r.ds_angle), 1) + '°', r.ds_sign > 0 ? 'вправо' : 'вліво'] : [r.ds_sign > 0 ? 'вправо' : r.ds_sign < 0 ? 'вліво' : '0°', '']) : null;
    var stat = it.landmarks ? (it.conf ? '<span class="ok-t small">✓ точки підтверджено</span>' : stTxt(it)) : '';
    return '<div class="card q1">' +
      (it.landmarks ? '<button type="button" class="q1-cv" data-q="' + it.id + '" title="Виправити точки"><canvas class="slc-cv" data-c="' + it.id + '" data-w="400" data-h="200"></canvas><span>✎ Виправити точки</span></button>' :
        '<img class="q1-cv" src="' + esc(it.src) + '" alt="">') +
      '<div class="q1-b"><div class="q1-h"><b>' + esc(it.file) + '</b> ' + stat + ' <button type="button" class="hd-i" data-hdi="' + (m.length ? 'why' : 'pts') + '"' + (m.length ? ' data-t="' + esc(m.join(' ')) + '"' : '') + ' aria-label="' + (m.length ? 'Що не так із фото' : 'Що означають точки') + '">i</button></div>' +   // 1.50.15: пояснення - лише під ⓘ
      (r && it.landmarks ? '<div class="q1-tiles">' + tile('Кубітальний індекс', r.ci_goetze != null ? fmt(r.ci_goetze, 2) : '–', r.ci_goetze != null && pctOn() ? fmt(r.ci_alpatov != null ? r.ci_alpatov : 100 / r.ci_goetze, 1) + ' %' : '') +
          (hantel(it) != null ? tile('Гантельний індекс', fmt(hantel(it), 2)) : '') + (ds ? tile('Дискоїдальне зміщення', ds[0], ds[1]) : '') + '</div>' +
        (single() ? '' : '<div class="q1-r"><span>Раса</span><b>' + esc(race) + '</b></div>') : '<p class="bad-t">✗ ' + esc(failWhy(it).t || 'Крило не розпізнано') + '</p>') +

      '<div class="btns q1-acts">' + (r && it.landmarks ? expBtn() + (!S.me ? '<button type="button" class="btn sm" data-gsave="1">Зберегти</button>' : '') : '') + (it.landmarks && !it.conf ? '<button type="button" class="btn sm primary" data-ck="' + it.id + '">Перевірити точки</button>' : '') +
      (single() ? '' : '<button type="button" class="btn sm q-del" data-del="' + it.id + '">Видалити</button>') + '</div>' +
      (r && it.landmarks ? '<details class="q-coords-d"><summary>Координати 19 точок</summary>' + coordTable([it]) + '</details>' : '') + '</div></div>';
  }
  /* 1.50.13: таблиця крил згорнута («Крила (30) · 2 перевірити»), щоб сторінка вкладалась у півтора екрана. */
  function wingsBox(done) {
    var all = Q.items.filter(function (x) { return !x.demo; }), bad = all.filter(function (x) { return x.bad || x.st === 'need' || (x.landmarks && !x.conf) || rough(x); }).length;
    if (all.length < 6 || !done.length) return resTable(done);   // 1.50.14: нічого не пораховано - фото скельця з К1…К5 видно одразу
    return '<details class="card q-wings"' + (Q.wOpen ? ' open' : '') + '><summary><b>Крила (' + all.length + ')</b>' + (bad ? ' <span class="warn-t small">· ' + bad + ' перевірити</span>' : ' <span class="ok-t small">· усі підтверджено</span>') + '</summary>' + resTable(done) + '</details>';
  }
  document.addEventListener('toggle', function (e) { if (e.target.classList && e.target.classList.contains('q-wings')) Q.wOpen = e.target.open; }, true);
  function shortWhy(t) { t = String(t || 'Не виміряно'); var k = t.search(/[.:(]/); t = k > 8 ? t.slice(0, k) : t; return t.length > 70 ? t.slice(0, 68) + '…' : t; }
  function resTable(done) {
    var full = false, nc = (full ? 12 : 4) - (DS_ON ? 0 : 1), cells = full ? clsCells : function (c, it) { return stdCell(it ? [it] : done); };
    var head = !full ? '<tr><th></th><th>Файл</th><th>Відповідає нормам</th><th>КІ a/b</th>' + (DS_ON ? '<th>' + L('ДЗ, °', 'DS, °') + '</th>' : '') + '<th>' + L('Статус', 'Status') + '</th></tr>' : '<tr><th></th><th>' + L('Файл', 'File') + '</th><th>' + L('Лінія', 'Lineage') + '</th><th>%</th><th>' + L('Підвид', 'Subspecies') + ' 1</th><th>%</th><th>' + L('Підвид', 'Subspecies') + ' 2</th><th>%</th><th>' + L('Підвид', 'Subspecies') + ' 3</th><th>%</th>' +
      '<th>' + L('КІ a/b (90 % межі)', 'CI a/b (90 % range)') + '</th>' + (pctOn() ? '<th>' + L('Алпатов, %', 'Alpatov, %') + '</th>' : '') + (DS_ON ? '<th>' + L('ДЗ, °', 'DS, °') + '</th>' : '') + '<th>' + L('Статус', 'Status') + '</th></tr>';
    var dsv = function (a) { return a == null ? '' : (a > 0.05 ? '+' : a < -0.05 ? '−' : '') + fmt(Math.abs(a), 1); };
    var one = function (it) {
      var r = it.r;
      if (it.st === 'run') return '<tr><td><canvas class="q-mini" data-t="' + it.id + '"></canvas></td><th>' + esc(it.file) + '</th><td colspan="' + nc + '">' +
        '<div class="q-bar sm"><i id="pb-' + it.id + '" style="width:' + Math.round(it.pct || 0) + '%"></i></div><span class="small" id="ps-' + it.id + '">' + (STAGES[it.stage] ? STAGES[it.stage][0] : '') + '</span>' +
        (it.manyRun ? ' <button type="button" class="btn xs" id="q-many-skip" hidden>Пропустити крило</button> <button type="button" class="btn xs" id="q-many-stop">Скасувати</button>' : '') + '</td></tr>';
      if (it.bad || it.st === 'need') { var fw = it.bad ? { t: 'Не вдалося відкрити фото: файл пошкоджений або це не JPG/PNG.', a: '' } : failWhy(it);
        // 1.40.0: один рядок зі знаком ✕ і коротким «чому»; повне пояснення за «i» (раніше - червоний абзац на пів екрана).
        return '<tr class="q-fail q-f1"><td><canvas class="q-mini sm" data-t="' + it.id + '"></canvas></td><th>' + esc(it.file) + '</th><td colspan="' + nc + '"><span class="q-x">✕</span> ' + esc(shortWhy(fw.t)) +
          ' <button type="button" class="hd-i" data-hdi="why" data-t="' + esc(fw.t + (fw.a ? ' ' + fw.a : '') + ' Не входить у результат.') + '" aria-label="Чому">i</button> ' +
          (it.manyOf && it.cand ? '<button type="button" class="btn xs" data-q="' + it.id + '">Поставити точки</button> ' : '') + '<button type="button" class="btn xs q-del" data-del="' + it.id + '" aria-label="Видалити">✕</button></td></tr>' +
        // auto.js 4.1: на фото кілька схожих на крило ділянок (скельце з крилами) - пропонуємо шукати всі крила окремо.
        (!it.bad && !it.manyOf && !single() && window.BMAuto && window.BMAuto.detectMany && ((it.info || {}).wingLike || 0) >= 2 ? msgRow('info', '<b>На фото, схоже, кілька крил.</b> <button type="button" class="btn sm primary" data-many="' + it.id + '">Шукати кожне крило окремо</button> ' +
          '<span class="small muted">Може тривати до 1–2 хвилин, сторінкою можна користуватись.</span>', nc + 2) : ''); }
      if (r && rough(it)) return '<tr class="q-fail q-f1"><td><canvas class="q-mini sm" data-t="' + it.id + '"></canvas></td><th>' + esc(it.file) + '</th><td colspan="' + nc + '"><span class="q-x dbt">?</span> дуже розмите' +
        ' <button type="button" class="hd-i" data-hdi="why" data-t="' + esc('Фото дуже розмите: крило знайдено, точки поставлено приблизно. Расу й кубітальний індекс за ним не рахуємо, бо за такими точками вони часто хибні. Виправте точки або зніміть фото чіткіше.') + '" aria-label="Чому">i</button> ' +
        '<button type="button" class="btn xs" data-q="' + it.id + '">Виправити точки</button> <button type="button" class="btn xs q-del" data-del="' + it.id + '" aria-label="Видалити">✕</button></td></tr>';
      if (!r) return '<tr><td><canvas class="q-mini" data-t="' + it.id + '"></canvas></td><th>' + esc(it.file) + '</th><td colspan="' + (nc - 1) + '"></td><td class="' + (it.st === 'need' || it.bad ? 'bad-t' : 'muted') + '">' +
        (it.bad ? L('не вдалося відкрити фото', 'could not open the photo') : it.st === 'need' ? '✗ ' + esc(reasonTxt(it.reason) || NOWING) :
          it.st === 'run' ? '<div class="q-bar sm"><i id="pb-' + it.id + '" style="width:' + Math.round(it.pct || 0) + '%"></i></div><span class="small" id="ps-' + it.id + '">' + (STAGES[it.stage] ? STAGES[it.stage][0] : '') + '</span>' +
            (it.manyRun ? '<canvas class="pin-cv q-live" id="lv-' + it.id + '"' + (it.w && it.h ? ' style="aspect-ratio:' + (it.w / it.h).toFixed(4) + '"' : '') + '></canvas>' : '') :
          it.st === 'manyq' ? 'скельце' + (it.planN ? ' (~' + it.planN + ' крил)' : '') + ': у черзі на розбір усіх крил' :
          AUTO_ST[it.st] ? AUTO_ST[it.st][0] : '') + '</td></tr>';
      return '<tr class="q-row' + (Q.open[it.id] ? ' open' : '') + '" data-row="' + it.id + '" title="' + L('Натисніть, щоб побачити точки й виміри', 'Click to see landmarks and measurements') + '"><td><canvas class="q-mini" data-t="' + it.id + '" title="' + L('Збільшити', 'Enlarge') + '"></canvas></td><th>' + esc(it.file) + '</th>' + cells(it.cls, it) + '<td class="num">' + (full ? ciTxt(it) + '</td><td class="num">' + fmt(r.ci_alpatov, 1) : fmt(r.ci_goetze, 2)) +
        '</td>' + (DS_ON ? '<td class="num">' + dsv(r.ds_angle) + '</td>' : '') + '<td>' + stTxt(it) + (!smallQ(it) && (stMsgs(it).length || qual(it).lv === 'quick') ? ' <button type="button" class="hd-i q-chki" data-chk="' + it.id + '" title="Чому лише швидка перевірка" aria-label="Вимоги до фото">!</button>' : '') + (it.demo ? '' : ' <button type="button" class="btn xs q-fixb" data-q="' + it.id + '" title="Пересунути точки вручну, якщо котрась стоїть не на перетині жилок">✎ Виправити точки</button>') + '</td></tr>' +
        (it.multi && !it.demo && !it.manyOf && !single() ? msgRow('info', '<b>На фото, схоже, кілька крил</b>, а пораховано одне. <button type="button" class="btn sm primary" data-many="' + it.id + '">Розпізнати всі крила</button> ' +
          '<span class="small muted">Приблизно 5 секунд на крило, сторінкою можна користуватись. Крила, що торкаються одне одного, рахуються як одне: розкладіть їх окремо.</span>', nc + 2) : '') +
        (Q.open[it.id] ? detailRow(it) : '');
    };
    // 1.40.0: скельця - компактна таблиця, один рядок на скельце; відкрите лише одне - фото з рамками й сітка вирізок крил.
    // 1.40.0: однакові причини для кількох фото - один рядок із кількістю (наприклад, «Це фото хоботків: 7 фото»).
    var top = Q.items.filter(function (it) { return !it.manyOf; }), fg = {}, fo = [];
    top.forEach(function (it) { if (!(it.bad || it.st === 'need')) return; var fw = it.bad ? { t: 'Не вдалося відкрити фото: файл пошкоджений або це не JPG/PNG.', a: '' } : failWhy(it), k = String(shortWhy(fw.t)).trim().replace(/[\s.:]+$/, '');
      if (!fg[k]) { fg[k] = { k: k, fw: fw, L: [] }; fo.push(k); } fg[k].L.push(it); });
    var grouped = {}; fo.forEach(function (k) { if (fg[k].L.length >= 2) fg[k].L.forEach(function (it) { grouped[it.id] = 1; }); });
    var rows = fo.filter(function (k) { return fg[k].L.length >= 2; }).map(function (k) { var g = fg[k];
        return '<tr class="q-fail q-f1"><td><span class="q-x">✕</span></td><th>' + esc(k) + ': ' + g.L.length + ' фото</th><td colspan="' + nc + '">' +
          '<button type="button" class="hd-i" data-hdi="why" data-t="' + esc(g.fw.t + (g.fw.a ? ' ' + g.fw.a : '') + ' Файли: ' + g.L.map(function (x) { return x.file; }).join(', ') + '. Не входять у результат.') + '" aria-label="Чому">i</button> ' +
          '<button type="button" class="btn xs" data-delmany="' + g.L.map(function (x) { return x.id; }).join(',') + '">✕ Прибрати всі</button></td></tr>'; }).join('') +
      top.filter(function (it) { return !grouped[it.id]; }).map(one).join('') + slideRows(nc);
    if (done.length > 1 && !mixedHives()) {
      var mean = function (k) { return stats(done.map(function (x) { return x.r[k]; })).mean; };
      rows += '<tr class="avg"><td></td><th>' + L('СЕРЕДНЄ', 'AVERAGE') + ' (' + done.length + ')</th>' + cells(classifyLm(done.map(mL))) +
        '<td class="num">' + fmt(mean('ci_goetze'), 2) + '</td>' + (full ? '<td class="num">' + fmt(mean('ci_alpatov'), 1) + '</td>' : '') + (DS_ON ? '<td class="num">' + dsv(mean('ds_angle')) + '</td>' : '') + '<td></td></tr>';
    }
    // Довгий список прокручується всередині свого блока, сторінка не довшає (до півтора екрана).
    return '<div class="tbl-wrap' + ((rows.match(/<tr class="(q-sl|q-row|q-fail|q-sl open)[" ]/g) || []).length > 10 ? ' q-scroll' : '') + '"><table class="tbl restbl' + (full ? '' : ' compact') + '"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div>' +
      failHelp();
  }
  /* Чому фото не розпізнано: проста причина з відповіді розпізнавання (info.reason) і порада.
     Причину не вигадуємо: якщо вона невідома, failHelp() дає перелік найчастіших. */
  /* Коди причин, які передає auto.js (info.reasonCode). Відома причина - показуємо лише її одну з порадою. */
  var FAIL_CODE = {
    too_dark: ['Фото надто темне: жилок крила не видно.', 'Зніміть при яскравішому рівному світлі або підсвітіть крило знизу.'],
    overexposed: ['Фото пересвічене: жилки крила зливаються з тлом.', 'Зменште світло або яскравість, не знімайте проти лампи чи зі спалахом.'],
    too_small: ['Крило на фото надто дрібне.', 'Підійдіть ближче або візьміть макролінзу: крило має займати хоча б третину ширини кадру. Не використовуйте цифрове збільшення.'],
    cropped: ['Крило в кадрі не повністю: частина крила за краєм фото.', 'Зсуньте крило до центру кадру так, щоб було видно і основу, і верхівку. Під мікроскопом зменште збільшення.'],
    blurry: ['Фото розмите: жилки крила нечіткі.', 'Зніміть ще раз при кращому світлі, тримайте телефон нерухомо й наведіть різкість на крило.'],
    small: ['Крило на фото надто дрібне.', 'Підійдіть ближче або візьміть макролінзу: крило має займати хоча б третину ширини кадру. Не використовуйте цифровий зум.'],
    hind: ['Схоже, це заднє крило.', 'Для вимірів потрібне праве переднє крило, більше з двох.'],
    overlap: ['Крила накладаються одне на одне або крило складене.', 'Розкладіть крило окремо й рівно, без складок.'],
    glare: ['На крилі тінь або відблиск.', 'Зніміть при рівному розсіяному світлі, без спалаху.'],
    not_bee: ['Сайт не впізнав на фото переднє крило медоносної бджоли.', 'Якщо це справді переднє крило робочої бджоли, найчастіше заважає стиснуте фото (через месенджер), мала роздільність, тінь чи складка. Додайте оригінал фото файлом або зніміть ближче.'],
    unclear_wing: ['Схоже на крило, але точки розпізнати не вдалося.', 'Жилки нечіткі, з відблисками, або крило зігнуте. Покладіть крило рівно, світло знизу на просвіт, і перезніміть.'],
    no_wing: ['Сайт не знайшов на фото крила.', 'Перевірте, що крило різке й займає хоча б третину кадру. Фото з месенджера стиснуте: краще додати оригінал файлом.']
  };
  function failWhy(it) {
    var inf = it.info || {}, r = it.reason || '';
    if (it.prob) return { k: 'proboscis', known: true, t: 'Це фото хоботків (знайдено ' + it.prob.n + '), крил тут не шукаємо.', a: locked('traits') ? 'Довжину хоботків міряє версія Pro.' : 'Довжину хоботків міряє сторінка «Хоботок».' };
    // auto.js 4.1: крило є, але виміряти не вдалося. Текст модуля точніший (у ньому розмір крила в пікселях), порада - наша.
    if (inf.code === 'not_measurable') { var fc = FAIL_CODE[inf.reasonCode] || FAIL_CODE.unclear_wing; return { k: inf.reasonCode || 'unclear_wing', known: true, t: inf.reasonText || inf.reason || fc[0], a: (inf.reasonText || inf.reason) ? '' : fc[1] }; }
    // auto.js 2.0: info.code (not_found, not_apis, no_veins, blurry); старіше поле reasonCode теж приймаємо.
    // auto.js 2.1: одна виміряна причина info.reasonCode (unknown = причину не виміряно).
    if (inf.reasonCode && inf.reasonCode !== 'unknown') {
      if (FAIL_CODE[inf.reasonCode]) return { k: inf.reasonCode, known: true, t: FAIL_CODE[inf.reasonCode][0], a: FAIL_CODE[inf.reasonCode][1] };
      if (inf.reasonText) return { k: inf.reasonCode, known: true, t: inf.reasonText, a: '' };
    }
    var code = { no_veins: 'no_wing', not_apis: 'not_bee', not_found: 'no_wing', blurry: 'blurry' }[inf.code];
    if (code && FAIL_CODE[code]) return { k: code, known: inf.code !== 'not_found', t: FAIL_CODE[code][0], a: FAIL_CODE[code][1] };
    if (inf.reasonCode && FAIL_CODE[inf.reasonCode]) return { k: inf.reasonCode, known: true, t: FAIL_CODE[inf.reasonCode][0], a: FAIL_CODE[inf.reasonCode][1] };
    // Неповне крило: auto.js 2.0 повертає info.partial = {found:[…], missing:[…]} простими словами.
    if (inf.partial) return { k: 'partial', t: 'Крило в кадрі не повністю.',
      a: 'Порахували: ' + ((inf.partial.found || []).join(', ') || 'нічого') + '. Не вистачає: ' + ((inf.partial.missing || []).join(', ') || 'частини крила') + '. Зніміть крило цілком, від основи до верхівки.', known: true };
    if (/^На фото не знайдено жилкування/.test(r)) return { k: 'veins', t: 'Сайт не розгледів на фото жилок крила.',
      a: 'Перевірте, що на фото саме крило, воно різке і займає хоча б третину кадру.', known: true };
    if (/^Знайдено щось схоже на крило/.test(r)) return { k: 'shape', t: 'Крило знайдено, але не вдалося знайти всі 19 точок.',
      a: 'Найчастіше частина крила (верхівка чи основа) за краєм кадру, крило розмите або дрібне, або це заднє крило.' };
    if (/^На фото не знайдено переднього крила/.test(r)) return { k: 'none', t: 'Сайт не знайшов на фото переднього крила бджоли.', a: '' };
    return { k: 'unknown', t: 'Сайт не зміг розпізнати крило на цьому фото.', a: '' };
  }
  function failHelp() {
    var fails = Q.items.filter(function (x) { return x.st === 'need' && !x.bad && !x.manyOf && !x.prob; });   // дрібні крила скельця без точок - не «фото не розпізнано»
    if (!fails.length) return '';
    var W = fails.map(failWhy), allKnown = W.every(function (w) { return w.known; }), why = {};
    W.forEach(function (w) { if (w.known) why[w.t + ' ' + w.a] = 1; });
    var tips = [];   // 1.26.0: відому причину вже видно в рядку фото, тут її не повторюємо
    return '<div class="q-help"><h4>' + (fails.length === 1 ? 'Сайт не зміг розпізнати одне фото' : 'Сайт не зміг розпізнати фото: ' + fails.length) + '. Ось що зазвичай допомагає.</h4>' +
      (tips.length ? '<ul>' + tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '') +
      (allKnown ? '' : '<p><b>' + (tips.length ? 'Для інших фото причину точно визначити не вдалося. ' : 'Причину точно визначити не вдалося. ') + 'Найчастіше це:</b></p><ul>' +
      '<li>Крило не вміщається в кадр: обрізана верхівка або основа. Під мікроскопом зменште збільшення.</li>' +
      '<li>Фото розмите або крило дрібне (менше третини ширини кадру).</li>' +
      '<li>Фото стиснуте месенджером: додайте оригінал файлом.</li>' +
      '<li>Тінь, відблиск, складка, крила накладаються одне на одне.</li>' +
      '<li>Це заднє крило або крило іншої комахи.</li></ul>') +
      '<figure class="q-good"><img src="' + BMApi.base + 'assets/demo/good_wing.webp" width="900" height="378" loading="lazy" alt="Приклад правильного фото крила"><figcaption>Так правильно: крило цілком у кадрі, від основи до верхівки, різке, на світлому тлі.</figcaption></figure>' +
      '<p class="small muted">Сфотографуйте крило ще раз і додайте фото знову. Або видаліть це фото: на результат інших крил воно не впливає.</p></div>';
  }
  /* Таблиця координат 19 точок (y від низу, як у CSV/TPS) з мініатюрою крила. */
  function coordTable(done) {
    if (!done.length) return '';
    var h = '<tr><th>Файл</th><th>Ширина, px</th><th>Висота, px</th>';
    for (var i = 1; i <= BMWing.N; i++) h += '<th>x' + i + '</th><th>y' + i + '</th>';
    var ppm = parseFloat(Q.ppm) || null;
    return '<div class="q-xyhead"><p class="small">Первинні дані проби: координати 19 точок кожного крила. З них можна перерахувати будь-яку ознаку: кубітальний індекс, дискоїдальне зміщення, форму крила. ' +
      'Одиниці: пікселі оригінального фото, x зліва направо, y від нижнього краю (як у CSV бази Oleksa et al. 2023 та IdentiFly). Масштаб: ' + (ppm ? '<b>' + fmt(ppm, 3) + ' пікс/мм</b>' : '<b>не задано</b> (задайте в «Масштаб і код», щоб отримати міліметри)') + '.</p>' +
      '<button type="button" class="btn sm" id="q-xycopy">Копіювати таблицю</button></div>' +
      '<div class="tbl-wrap"><table class="tbl coordtbl"><thead>' + h + '</tr></thead><tbody>' +
      done.map(function (it) {
        return '<tr><th>' + esc(it.file) + '</th><td class="num">' + it.w + '</td><td class="num">' + it.h + '</td>' +
          mL(it).map(function (p) { return p ? '<td class="num">' + (+p[0]).toFixed(2) + '</td><td class="num">' + (mH(it) - p[1]).toFixed(2) + '</td>' : '<td></td><td></td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  /* Підсумок проби, як прийнято в морфометрії крил (IdentiFly, DeepWings, Nawrocka 2018, Oleksa 2023):
     короткий висновок і вкладки: ймовірності, діаграма канонічних змінних, кубітальний індекс, координати, норми. */
  var SSP_LIN = { adami: 'O', adansonii: 'A', anatoliaca: 'O', armeniaca: 'O', capensis: 'A', carnica: 'C', caucasia: 'O', cecropia: 'C', cypria: 'O',
    iberiensis: 'M', intermissa: 'A', jemenitica: 'A', lamarckii: 'A', ligustica: 'C', litorea: 'A', macedonica: 'C', major: 'A', meda: 'O', mellifera: 'M',
    monticola: 'A', ruttneri: 'A', sahariensis: 'A', scutellata: 'A', syriaca: 'O', unicolor: 'A' }; // лінія підвиду: найближча за класифікатором ліній моделі
  var LIN_COL = { A: '#d97706', C: '#2563eb', M: '#16a34a', O: '#9333ea' };
  /* Зрозумілі назви для пасічника; латинська назва лишається поруч і в експортах. */
  var SSP_UK = { carnica: 'карніка', ligustica: 'італійська (лігустика)', macedonica: 'македонська', mellifera: 'темна лісова', caucasia: 'сіра гірська кавказька',
    iberiensis: 'іберійська', cecropia: 'грецька', anatoliaca: 'анатолійська', armeniaca: 'вірменська', meda: 'перська', adami: 'критська', cypria: 'кіпрська',
    syriaca: 'сирійська', intermissa: 'північноафриканська (телліанська)', sahariensis: 'сахарська', lamarckii: 'єгипетська', jemenitica: 'єменська',
    scutellata: 'африканська савана', adansonii: 'західноафриканська', capensis: 'капська (Південна Африка)', monticola: 'африканська гірська',
    litorea: 'африканська прибережна', siciliana: 'сицилійська', major: 'марокканська гірська', ruttneri: 'мальтійська', unicolor: 'мадагаскарська' };
  var LIN_UK = { A: 'африканські', C: 'південно-східноєвропейські', M: 'темні європейські', O: 'кавказькі й близькосхідні' };
  function ukName(n) { var u = SSP_UK[n]; return u ? u.charAt(0).toUpperCase() + u.slice(1) : sspName(n); }
  /* Словесна оцінка: відсоток - це схожість форми крила з еталоном, а не «частка крові». */
  function sure(p) { return p >= 0.9 ? { k: 'ok', t: 'Висока впевненість' } : p >= 0.7 ? { k: 'mid', t: 'Середня впевненість' } : { k: 'low', t: 'Низька впевненість' }; }
  var TABS = [['std', 'Шкали норм'], ['ci', 'Кубітальний індекс'], ['prob', 'Для фахівців: форма крила'], ['cv', 'Діаграма CV']];
  function summary(done, tf) {
    // Дрібні крила зі скельця без точок (1.35.0): не відмова, а місце для «Швидкої перевірки» по всьому зразку.
    // Оцінку за орієнтовними точками auto.js 4.4.0 покажемо тут, коли перевірять, чи їй можна вірити.
    if (!done.length) { var qw = Q.items.filter(function (x) { return x.r && !x.demo; }).filter(function (x) {   // 1.50.15: і крило з noRace - графік без назви раси
       return !x.excl && !unclear(x) && (smallQ(x) || (x.landmarks && x.st !== 'fixed' && (x.info || {}).quality === 'quick')) && (!tf || tf(x)); });   // 1.47.1: гість - одне крило, вирізане зі скельця, теж «Швидка перевірка»
      // Швидка перевірка за орієнтовними точками: раса лише «попередньо», певність низька, у висновок не йде.
      if (qw.length) { var cbq = compareBox(qw.map(function (x) { return Object.assign({}, x, { ciWeak: false }); }), '', '<p class="small muted cg-lin">Орієнтовно: фото нижчої якості.</p>'); if (cbq) return cbq; }   // 1.50.15: графік і для «швидкої перевірки»
      if (false && qw.length) { var qh = hdBox(qw.map(function (x) { return Object.assign({}, x, { ciWeak: false }); }), { quick: true }); /* КІ дрібних крил орієнтовний - саме це й показуємо */ if (qh) return '<div class="card q-sum">' + qh + '</div>'; }
      // 1.44.0: усі крила нечіткі - чесно пишемо, що висновку немає і як перезняти.
      var un = qDone().filter(function (x) { return !x.excl && unclear(x) && (!tf || tf(x)); }).length;
      if (un) return '<div class="card q-sum"><div class="hd hd-mid"><div class="hd-top"><h3>Крила нечіткі</h3><span class="hd-bd">висновку немає</span></div>' +
        '<p class="small hd-sub">Усі ' + un + ' ' + plural(un, 'крило', 'крила', 'крил') + ' на фото нечіткі (дрібні або розмиті), тож у середнє й висновок не входять. Перезніміть ближче або з макролінзою, торкніться екрана на крилах для фокуса, підсвічуйте рівним білим світлом. ' +
        'Якщо на якомусь крилі точки все ж на перетинах жилок, відкрийте перевірку й натисніть «Точки видно, врахувати».</p></div></div>';
      var sm = Q.items.filter(function (x) { return x.manyOf && !x.landmarks; }).length;
      if (sm) return '';   // 1.50.14: замість картки «Швидка перевірка · готується» - вікно «Це фото не підходить» (nextStep)
      return sm ? '<div class="card q-sum"><div class="hd hd-mid"><div class="hd-top"><h3>Швидка перевірка</h3><span class="hd-bd">готується</span></div>' +
        '<p class="small hd-sub">Знайдено ' + sm + ' ' + plural(sm, 'крило', 'крила', 'крил') + ' на скельцях, але вони дрібні: точок на них немає або вони лише орієнтовні, тож у висновок не входять. ' +
        'Приблизну оцінку по всьому зразку додамо, щойно перевіримо її точність. Зараз точки можна поставити чи виправити вручну: кнопка біля крила в таблиці.</p></div></div>' : ''; }
    var c = classifyLm(done.map(mL));
    // Вкладки «Детальніше» згорнуті, доки людина сама не відкриє одну: перший екран - лише висновок і схема по расах.
    var tab = Q.tab && TABS.some(function (t) { return t[0] === Q.tab; }) ? Q.tab : null, n = done.length;
    // 1.35.0: згори короткий підсумок (hdBox); старий висновок, перевірки по расах і показники - у «Подробицях».
    var hd = hdBox(done), old = stdVerdict(done), ib = single() && oneMode() ? '' : indicesBox(done);   // 1.50.4: в одному крилі показники - у картці крила
    old = old.indexOf('<div class="q-races">') >= 0 ? old.replace('<div class="q-races">', ib + '<div class="q-races">') : old + ib;
    var head = hd ? hd + '<details class="hd-more"' + (Q.more ? ' open' : '') + '><summary>Перевірка по расах і подробиці</summary>' + old : old;
    var body = tab === 'cv' ? cvPlot(done, c) : tab === 'ci' ? ciHist(done) : tab === 'prob' ? probBars(c, n, n > 1 ? Q.col : null) + uaHint(done) : tab === 'std' ? stdScheme(done) : '';
    if (single()) { var cb = compareBox(done, '<details class="hd-more q-cmp-more"' + (Q.more ? ' open' : '') + '><summary>Шкали норм і форма крила</summary>' + (hd || old) + '</details>');
      return cb || '<div class="card q-sum">' + head + (hd ? '</details>' : '') + '</div>'; }
    // 1.50.13 (Євген): той самий вигляд, що в гостя - плитки, графік рас, висновок лише з рас графіка («Найближче до…»);
    // великий заголовок «Лінія… Може бути…», плитки «За нормами / За формою» й «певність» прибрано. Лінія - малим рядком.
    var lin = c && c.lineage && c.lineage[0];
    return sumTiles(done) + compareBox(done, '', lin ? '<p class="small muted cg-lin">Форма крила: лінія ' + esc(lin.name) + '.</p>' : '') +
      '<details class="card q-sum q-spec"><summary>Подробиці для фахівців</summary>' + familyBox(done) +
      '<details class="q-coords-d"><summary>Координати 19 точок</summary>' + coordTable(done) + '</details>' + meanWingBox(done) +
      '<p class="small muted" style="margin:.8rem 0 0">Детальніше (для фахівців):</p><nav class="tabs q-tabs">' + TABS.map(function (t) { return '<a role="button" tabindex="0" data-tab="' + t[0] + '"' + (t[0] === tab ? ' class="on"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav>' +
      (body ? '<div class="q-panel">' + body + '</div>' : '') + '</details>';
  }
  /* 1.50.13 (ескіз багатьох крил): під висновком - ті самі три плитки, але середні по крилах, і «Експорт». */
  function sumTiles(done) {
    var w = done.filter(function (x) { return x.r && x.r.ci_goetze != null && !x.atyp && ciOk(x); }); if (w.length < 2) return '';
    var ci = stats(w.map(function (x) { return x.r.ci_goetze; })), hs = stats(w.map(hantel)), wd = w.filter(function (x) { return x.r.ds_sign != null; }), pos = wd.filter(function (x) { return x.r.ds_sign > 0; }).length;
    return '<div class="card q1 q1-sum"><div class="q1-b"><div class="q1-h"><b>Середні за ' + w.length + ' ' + plural(w.length, 'крилом', 'крилами', 'крилами') + '</b>' + (done.length > w.length ? ' <span class="small muted">з ' + done.length + '</span>' : '') + '</div><div class="q1-tiles">' +
      tile('Кубітальний індекс, середній', fmt(ci.mean, 2), ci.sd != null ? '±' + fmt(ci.sd, 2) : '') + (hs.mean != null ? tile('Гантельний індекс, середній', fmt(hs.mean, 2)) : '') +
      (DS_ON && wd.length ? tile('Дискоїдальне зміщення', Math.round(100 * pos / wd.length) + ' %', 'вправо') : '') + '</div><div class="btns q1-acts">' + expBtn() + '</div></div></div>';
  }
  document.addEventListener('toggle', function (e) { if (e.target.classList && e.target.classList.contains('hd-more') && e.target.closest('#q-out')) Q.more = e.target.open; }, true);

  /* Висновок по сімʼї: скільки крил, застереження, коли менше 10, розкид КІ і крила, що випадають з решти.
     Крила, що випадають, фото навскоси, помісь і незвичну форму визначає модуль розпізнавання (BMAuto.colony, auto.js 2.2). */
  var FAM_MIN = 10, FAM_OK = 20;
  function plural(n, one, few, many) { var a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; }
  /* Показники компактно: значення (для кількох крил - середнє ± розкид) і де воно щодо норм рас. */
  /* Гантельний індекс = відстань між точками 1 і 4 / між 3 і 6 (19 точок; збігається зі шкалою Galatyuk 2023,
     звіт 13). Лише показуємо з позначкою «попередньо»: у висновок про расу не входить. */
  function hantel(it) {
    var L = mL(it), d = function (a, b) { return L[a] && L[b] ? Math.hypot(L[a][0] - L[b][0], L[a][1] - L[b][1]) : null; };
    var p = d(0, 3), q = d(2, 5);
    return p && q ? p / q : null;
  }
  /* 1.50.4 (Євген: «порівнюєш - давай в окремому»; «3 найближчих, залежно від того, де людина»): окремий блок.
     Рахуємо з усією базою норм; країна (налаштування «Країна», без визначення місця) лише обирає, з яких рас брати три найближчі.
     Для України - українські раси й сусідні (карніка, македонська, темна лісова). Якщо раса з іншого регіону помітно ближча - один рядок. */
  /* 1.50.12 (Євген): порівняння графіком - смуга норми кожної раси, лінія «Ваше крило», слово «у межах / трохи вище / далеко».
     Раси - ті, що поширені в країні (для України: українська, карпатська, поліська, карніка; македонської немає - це схожість
     української бджоли, а не чужа раса). Числа норм - лише в Pro; базова й гість бачать смуги без чисел. */
  var CTRY_RACES = { UA: ['steppe', 'carp', 'polis', 'carnica'] };
  /* 1.51.0: раси країни з бази (адмінка «Раси країн»; пріоритет показу, не обмеження) і власний список Pro. Поки в базі порожньо - вбудований список. */
  var CR_ON = false;   // вмикається з 1.51.0 (таблиці country_races, user_races на сервері)
  var CR = { by: {}, asked: {}, mine: null };
  function crLoad(cc) {
    if (!CR_ON || !cc || CR.asked[cc]) return; CR.asked[cc] = 1;
    BMApi.get('/races?cc=' + encodeURIComponent(cc)).then(function (d) { var ch = false;
      if (d && d.races && d.races.length) { CR.by[cc] = d.races; ch = true; }
      if (d && d.mine && d.mine.length) { CR.mine = d.mine; ch = true; }
      if (ch && qs('.q-cmp')) render(); }, function () {});
  }
  /* Редактор списку рас: Pro - власний (додати, прибрати, порядок кнопками, «Типовий список»); адмін - раси країни. */
  function raceNm(rc) { return (rc.group || 'ua') !== 'intl' ? rc.name.charAt(0).toUpperCase() + rc.name.slice(1) : ukName((rc.near || [])[0]); }
  function raceEditor(mode, cc) {
    var all = (normsOf().races || []).filter(function (r) { return r.id; }), byId = {}; all.forEach(function (r) { byId[r.id] = r; });
    var cur = (mode === 'mine' ? (CR.mine && CR.mine.length ? CR.mine : (CR.by[cc] || CTRY_RACES[cc] || [])) : (CR.by[cc] || CTRY_RACES[cc] || [])).filter(function (id) { return byId[id]; }).slice();
    var box = document.createElement('div'); box.className = 're-box'; var hold = document.createElement('div'); hold.hidden = true; hold.appendChild(box); document.body.appendChild(hold);
    var draw = function () {
      box.innerHTML = '<ol class="re-l">' + cur.map(function (id, i) { return '<li><span>' + esc(raceNm(byId[id])) + '</span>' +
        '<button type="button" class="btn sm" data-re="up" data-i="' + i + '" aria-label="Вище: ' + esc(raceNm(byId[id])) + '"' + (i ? '' : ' disabled') + '>↑</button>' +
        '<button type="button" class="btn sm" data-re="dn" data-i="' + i + '" aria-label="Нижче: ' + esc(raceNm(byId[id])) + '"' + (i < cur.length - 1 ? '' : ' disabled') + '>↓</button>' +
        '<button type="button" class="btn sm" data-re="rm" data-i="' + i + '" aria-label="Прибрати: ' + esc(raceNm(byId[id])) + '">✕</button></li>'; }).join('') + '</ol>' +
        '<label class="small" for="re-add">Додати расу</label> <select id="re-add"><option value="">…</option>' + all.filter(function (r) { return cur.indexOf(r.id) < 0; }).map(function (r) { return '<option value="' + esc(r.id) + '">' + esc(raceNm(r)) + '</option>'; }).join('') + '</select>' +
        '<div class="btns"><button type="button" class="btn primary" data-re="save">Зберегти</button>' + (mode === 'mine' ? '<button type="button" class="btn sm" data-re="def">Типовий список</button>' : '') + '</div>';
    };
    draw();
    box.addEventListener('change', function (e) { if (e.target.id === 're-add' && e.target.value) { cur.push(e.target.value); draw(); } });
    box.addEventListener('click', function (e) { var b = e.target.closest('[data-re]'); if (!b) return; var a = b.getAttribute('data-re'), i = +b.getAttribute('data-i');
      if (a === 'up') { cur.splice(i - 1, 0, cur.splice(i, 1)[0]); draw(); }
      else if (a === 'dn') { cur.splice(i + 1, 0, cur.splice(i, 1)[0]); draw(); }
      else if (a === 'rm') { cur.splice(i, 1); draw(); }
      else if (a === 'save' || a === 'def') { var send = a === 'def' ? [] : cur;
        (mode === 'mine' ? BMApi.post('/me/races', { races: send }) : BMApi.post('/admin/country-races', { cc: cc, races: send })).then(function (d) {
          if (mode === 'mine') CR.mine = d.mine && d.mine.length ? d.mine : null; else CR.by[cc] = d.races;
          var dl = qs('dialog.op-dlg[open]'); if (dl) dl.close(); toast('Збережено.'); render(); }, function (er) { toast(er.message); }); } });
    opPop(mode === 'mine' ? 'Мої раси для порівняння' : 'Раси країни ' + cc, box);
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-raced]'); if (!b) return; e.preventDefault(); raceEditor(b.getAttribute('data-raced'), b.getAttribute('data-cc') || country()); });
  function proOK(f) { return !!(S.me && S.tier && S.tier.locked.indexOf(f) < 0); }
  function ciBand(o) { var r = ciMain(o)[0], g = r.g, lo = g.ci_min, hi = g.ci_max;
    if (r.scale !== 'goe') { var l2 = hi != null ? 100 / hi : null, h2 = lo != null ? 100 / lo : null; lo = l2; hi = h2; }
    return { lo: lo, hi: hi, g: g, scale: r.scale }; }
  function compareBox(done, more, tail) {
    var E = normEval(done); if (!E) return '';
    var v = E.goe.mean, wings = done.filter(function (x) { return x.r && x.r.ci_goetze != null && !x.atyp && ciOk(x); }).map(function (x) { return x.r.ci_goetze; });
    var all = E.races.filter(function (o) { return ciMain(o).length; }).map(function (o) { var b = ciBand(o); o.cb = b;
      o.cd = (b.lo == null || v >= b.lo) && (b.hi == null || v <= b.hi) ? -1 + Math.abs(v - ((b.lo != null ? b.lo : b.hi) + (b.hi != null ? b.hi : b.lo)) / 2) / 10 : Math.min(b.lo != null ? Math.abs(v - b.lo) : 9, b.hi != null ? Math.abs(v - b.hi) : 9);
      return o; }).sort(function (a, b) { return a.cd - b.cd; });
    if (!all.length) return '';
    var cc = country(); crLoad(cc);
    var mine = CR.mine && CR.mine.length ? CR.mine : null, list = mine || (CR.by[cc] && CR.by[cc].length ? CR.by[cc] : CTRY_RACES[cc]), loc = function (o) { return list ? list.indexOf(o.rc.id) >= 0 : true; };
    /* 1.50.14 (Євген): раси країни згори вниз за збігом - 1) більша частка крил у межах норми; 2) ближче до середини смуги
       (відстань ділимо на пів ширини смуги, щоб широка смуга не вигравала шириною); 3) пріоритет країни. Без відсотка ймовірності. */
    var wv = done.filter(function (x) { return x.r && x.r.ci_goetze != null && !x.atyp && ciOk(x); }).map(function (x) { return x.r.ci_goetze; }); if (!wv.length) wv = [v];
    var fr = function (o) { var b = o.cb; return wv.filter(function (x) { return (b.lo == null || x >= b.lo) && (b.hi == null || x <= b.hi); }).length / wv.length; };
    var dn = function (o) { var b = o.cb, lo = b.lo != null ? b.lo : b.hi - 0.3, hi = b.hi != null ? b.hi : b.lo + 0.3; return Math.abs(v - (lo + hi) / 2) / ((hi - lo) / 2 || 0.15); };
    var pri = function (o) { var i = list ? list.indexOf(o.rc.id) : -1; return i < 0 ? 99 : i; };
    var pick = all.filter(loc).sort(function (a, b) { return (fr(b) - fr(a)) || (dn(a) - dn(b)) || (pri(a) - pri(b)); }).slice(0, list ? 6 : 3);
    var nm = function (o) { return (o.rc.group || 'ua') !== 'intl' ? o.rc.name.charAt(0).toUpperCase() + o.rc.name.slice(1) : ukName((o.rc.near || [])[0]); };
    // Євген 31.12: «Українська (A. m. sossimai*)», зірочка - назва уточнюється. Змінюється тут.
    var SUBN = { steppe: 'A. m. sossimai<button type="button" class="cg-ast" data-hdi="why" data-t="Наукова назва уточнюється: чи це окремий підвид, науковці ще не дійшли згоди. Джерела - у «Довідці»." aria-label="Примітка: наукова назва уточнюється">*</button>' };
    var sub = function (o) { return (o.rc.group || 'ua') === 'intl' ? esc(o.rc.name) : SUBN[o.rc.id] || ''; };
    var far = list && all[0] && !loc(all[0]) && all[0].cd < 0 && pick[0] && pick[0].cd >= 0 && !(cc === 'UA' && all[0].rc.id === 'macedonica') ? all[0] : null;
    var pro = proOK('norms'), A = 9, B = 0;
    pick.concat(far ? [far] : []).forEach(function (o) { if (o.cb.lo != null) A = Math.min(A, o.cb.lo); if (o.cb.hi != null) B = Math.max(B, o.cb.hi); });
    wings.concat([v]).forEach(function (w) { A = Math.min(A, w); B = Math.max(B, w); });
    A = Math.max(1, Math.floor((A - 0.15) * 5) / 5); B = Math.min(4, Math.ceil((B + 0.15) * 5) / 5);
    var X = function (w) { return Math.max(0, Math.min(100, (w - A) / (B - A) * 100)).toFixed(2); };
    var word = function (o) { var b = o.cb, wd = (b.lo != null && b.hi != null ? b.hi - b.lo : 0.3) || 0.3;
      if ((b.lo == null || v >= b.lo) && (b.hi == null || v <= b.hi)) return ['in', E.n > 1 ? 'середнє в межах' : 'у межах'];
      var out = b.lo != null && v < b.lo ? b.lo - v : v - b.hi, dir = b.lo != null && v < b.lo ? 'нижче' : 'вище';
      return out <= wd * 0.5 ? ['near', 'трохи ' + dir] : out <= wd * 1.5 ? ['near', dir] : ['far', 'далеко']; };
    var inB = function (b, x) { return (b.lo == null || x >= b.lo) && (b.hi == null || x <= b.hi); };
    var cnt = function (o) { return wings.filter(function (x) { return inB(o.cb, x); }).length; };
    // Висновок - лише від 10 крил і лише з рас графіка; показуємо картину, не стверджуємо.
    var vrd = '';
    if (wings.length >= 10) { var inn = pick.filter(function (o) { return inB(o.cb, v); });
      vrd = '<p class="cg-vrd"><b>Найближче до:</b> ' + (inn.length ? inn.map(function (o) { return nm(o).toLowerCase() + ' <span class="muted">(' + cnt(o) + ' з ' + wings.length + ' крил у межах)</span>'; }).join(', ')
        : nm(pick[0]).toLowerCase() + ', але середнє поза межами') + '</p>'; }
    var row = function (o, tag, k) { var b = o.cb, w = word(o), l = b.lo != null ? +X(b.lo) : 0, h = b.hi != null ? +X(b.hi) : 100, side = v >= (b.lo != null ? b.lo : A) ? 'l' : 'r';
      return '<div class="cg-r"><div class="cg-n" data-nm="' + esc(nm(o).toLowerCase()) + '">' + (k ? '<span class="cg-k">' + k + '</span>' : '') + nm(o) + (tag || sub(o) ? '<small>' + (tag || sub(o)) + '</small>' : '') + '</div>' +
        '<div class="cg-t"><i class="cg-b ' + w[0] + '" style="left:' + l + '%;width:' + Math.max(1, h - l).toFixed(2) + '%">' +
        (pro ? '<em class="' + side + '">' + rangeTxt(b.g, 'ci', b.scale) + '</em>' : '') + '</i></div><div class="cg-w ' + w[0] + '">' + w[1] + (wings.length > 1 ? '<small>' + cnt(o) + ' з ' + wings.length + '</small>' : '') + '</div></div>'; };
    var cn = (COUNTRIES.filter(function (c) { return c[0] === cc; })[0] || [cc, 'Країна'])[1];
    var ticks = ''; if (pro) for (var t = Math.ceil(A * 5) / 5; t <= B + 1e-9; t += 0.2) ticks += '<span style="left:' + X(t) + '%">' + fmt(t, 1) + '</span>';
    // 1.50.13 (Євген: тексту мінімум, показуємо й підштовхуємо): над графіком лише назва й країна, пояснення - під ⓘ.
    var why = 'Крило показує схожість, а не точну расу. Смуга - норма кубітального індексу раси' + (list ? ' з тих, що поширені в країні' : '') + '. Згори - раса, з якою збіг найбільший (1, 2, 3…). ' +
      (E.n > 1 ? 'Риска - одне крило, лінія - середнє. ' : '') + 'Найближчі раси називаємо від 10 крил.';
    return '<div class="card q-cmp"><div class="cg-h"><h4>Порівняння</h4> <a class="cg-c" href="#/settings" aria-label="Країна: ' + esc(cn) + '. Змінити">' + esc(cn) + ' ▾</a> <button type="button" class="hd-i" data-hdi="why" data-t="' + esc(why) + '" aria-label="Що показує графік">i</button></div>' + vrd +
      '<div class="cg" style="--v:' + X(v) + '"><div class="cg-v"><span>' + (E.n === 1 ? 'Ваше крило ' : 'Середнє ') + fmt(v, 2) + '</span></div>' + pick.map(function (o, i) { return row(o, '', i + 1); }).join('') +
      (wings.length > 1 ? '<div class="cg-r cg-ws"><div class="cg-n"><small>Ваші крила</small></div><div class="cg-t">' + wings.map(function (w) { return '<i style="left:' + X(w) + '%"></i>'; }).join('') + '</div><div></div></div>' : '') +
      '<div class="cg-ax">' + (pro ? ticks : '<span style="left:0">← менший</span><span style="right:0">більший →</span>') + '</div></div>' +
      (far ? '<p class="small">Схожа також на: <b>' + nm(far) + '</b> (не місцева)' + (pro ? ', ' + rangeTxt(far.cb.g, 'ci', far.cb.scale) : '') + '.</p>' : '') +
      '<div class="cg-f">' + (pro ? (CR_ON ? '<button type="button" class="btn sm" data-raced="mine">Мої раси</button>' : '') : '<button type="button" class="btn sm" data-pro="norms" aria-label="Додати расу й числа норм - у Pro">+ раса' + proTag() + '</button>') + '</div>' +
      (tail || '') + (more && pro ? more : '') + '</div>';
  }
  function indicesBox(done) {
    var all = done.filter(function (x) { return x.r && x.r.ci_goetze != null; });
    if (!all.length) return '';
    // Ті самі крила, що й у висновку про расу: крила незвичної форми не входять, якщо є інші.
    var typ = all.filter(function (x) { return !x.atyp; }), w = typ.length ? typ : all, skip = all.length - w.length;
    var good = w.filter(ciOk), weak = w.length - good.length; if (good.length) w = good;
    var n = w.length, pm = function (k, d, u) { var s = stats(w.map(function (x) { return x.r[k]; })); if (s.mean == null) return '–';
      return fmt(s.mean, d) + (n > 1 && s.sd != null ? ' ± ' + fmt(s.sd, d) : '') + (u || ''); };
    var E = normEval(done), ciWhere = '';
    if (w.every(function (x) { return x.atyp; })) ciWhere = '<span class="muted">расу не визначаємо (незвична форма)</span>';
    else if (weak && !good.length) ciWhere = '<span class="bad-t">орієнтовно, для раси не береться</span>';
    else if (E) { var ok = E.races.filter(function (o) { return o.ok; }).map(function (o) { return raceUk(o.rc).toLowerCase(); });
      ciWhere = ''; }   // 1.50.4: де значення щодо рас - у блоці «Порівняння з расами»
    var wd = w.filter(function (x) { return x.r.ds_sign != null; }), dsShare = '';
    if (wd.length) { var pos = wd.filter(function (x) { return x.r.ds_sign > 0; }).length, neg = wd.filter(function (x) { return x.r.ds_sign < 0; }).length;
      dsShare = n === 1 ? (pos ? 'вправо (+)' : neg ? 'вліво (−)' : 'не зміщене') : '+ у ' + Math.round(100 * pos / wd.length) + ' %, − у ' + Math.round(100 * neg / wd.length) + ' % крил'; }
    var hs = stats(w.map(hantel)), hiTxt = hs.mean == null ? '–' : fmt(hs.mean, 2) + (n > 1 && hs.sd != null ? ' ± ' + fmt(hs.sd, 2) : '');
    // 1.50.4 (Євген: «готовий результат, конкретний: такі індекси, такі координати»; «не як у темної - позорище»): лише числа, без норм і заперечень.
    var row = function (name, val) { return '<tr><th>' + name + '</th><td class="num">' + val + '</td></tr>'; };
    var dsV = wd.length ? (n === 1 ? dsHuman(wd[0].r) : pm('ds_angle', 1, '°') + ', ' + esc(dsShare)) : '–';
    return '<div class="q-ind"><h4>Показники ' + (n === 1 ? 'крила' : 'сімʼї (' + n + ' ' + plural(n, 'крило', 'крила', 'крил') + ')') + '</h4><table class="q-ind-t">' +
      row('Кубітальний індекс', pm('ci_goetze', 2) + (ciWhere.indexOf('bad-t') >= 0 || ciWhere.indexOf('muted') >= 0 ? ' <span class="small">' + ciWhere + '</span>' : '')) +
      (pctOn() ? row('Кубітальний індекс за Алпатовим', pm('ci_alpatov', 1, ' %')) : '') +
      row('Гантельний індекс', hiTxt) +
      (DS_ON ? row('Дискоїдальне зміщення', dsV) : '') +
      '</table><p class="small muted q-ind-n">Гантельний індекс і дискоїдальне зміщення попередні: формули звіряємо з методикою.</p>' +
      '' + (skip ? '<p class="small muted">Без ' + skip + ' ' + plural(skip, 'крила', 'крил', 'крил') + ' незвичної форми (див. нижче).</p>' : '') +
      (weak && good.length ? '<p class="small bad-t">Без ' + weak + ' ' + plural(weak, 'крила', 'крил', 'крил') + ' з ненадійним кубітальним індексом (точку 1, 2 або 4 розпізнано погано, див. нижче).</p>' :
        '') + '</div>';
  }
  /* Що каже модуль про сімʼю за формою крил. Расу називаємо лише тоді, коли модуль її назвав (lineage / subspecies не null). */
  function colonyTxt(col) {
    var h = '', fl = col.flags || [], note = function (k) { var t = { possible_hybrid: /^Можлива помісь/, atypical: /^Форма крил/ }[k]; return (col.notes || []).filter(function (s) { return t.test(s); })[0] || ''; };
    if (fl.indexOf('possible_hybrid') >= 0) h += '<p class="q-fam-warn">⚠ ' + esc(note('possible_hybrid')) + ' Расу сімʼї за формою крил не називаємо.</p>';
    if (fl.indexOf('duplicates') >= 0) h += '<p class="q-fam-warn">⚠ ' + esc((col.notes || []).filter(function (s) { return /^Однакових крил/.test(s); })[0] || 'Є однакові крила.') + '</p>';
    if (fl.indexOf('atypical') >= 0) h += '<p class="q-fam-warn">⚠ ' + esc(note('atypical')) + '</p>';
    var lin = col.lineage, ssp = col.subspecies;
    if (ssp && specialist()) h += '<p class="small">Форма крил сімʼї: <b>' + sspName(ssp) + '</b> (' + esc(SSP_UK[ssp] || '') + '), гілка ' + esc(lin) + '.</p>';
    else if (lin) h += '<p class="small">Форма крил сімʼї: гілка <b>' + esc(lin) + '</b> (' + esc(LIN_UK[lin] || '') + ' бджоли). Расу всередині гілки за формою крил не визначаємо' +
      (col.used < 10 ? ': для цього потрібно щонайменше 10 крил' : '') + '.</p>';
    else if (fl.indexOf('possible_hybrid') < 0 && fl.indexOf('atypical') < 0) h += '<p class="small">Форма крил сімʼї: гілку визначити не вдалося, схожість недостатня.</p>';
    return h;
  }
  /* Різні крила: те саме фото (ті самі точки) кілька разів рахуємо як одне, як і BMAuto.colony (flag 'duplicates'). */
  function distinctN(list) {
    var seen = {}, n = 0;
    list.forEach(function (x) { var k = mL(x).map(function (p) { return p ? Math.round(p[0] * 10) + ',' + Math.round(p[1] * 10) : '-'; }).join(';'); if (!seen[k]) { seen[k] = 1; n++; } });
    return n;
  }
  function familyBox(done) {
    var n = distinctN(done.filter(function (x) { return x.r && x.r.ci_goetze != null; }));
    var ex = Q.items.filter(function (x) { return x.excl; });
    if (n < 2 && !ex.length) return '';
    var cw = done.filter(function (x) { return x.r && x.r.ci_goetze != null && ciOk(x); }), cv = cw.map(function (x) { return x.r.ci_goetze; });
    var s = stats(cv), col = Q.col, nWeak = done.filter(function (x) { return x.r && x.r.ci_goetze != null && !ciOk(x); }).length;
    var pct = Math.min(100, Math.round(100 * n / FAM_OK));
    var h = '<div class="q-fam"><h4>Висновок по сімʼї: ' + n + ' ' + plural(n, 'крило', 'крила', 'крил') + '</h4>' +
      '<div class="q-fam-bar" aria-hidden="true"><i style="width:' + pct + '%"></i><span style="left:' + (100 * FAM_MIN / FAM_OK) + '%"></span></div>' +
      '<p class="small muted">Потрібно ' + FAM_MIN + '–' + FAM_OK + ' крил бджіл з одного вулика, тоді висновок стосується сімʼї, а не окремої бджоли.</p>';
    if (n < FAM_MIN) h += '<p class="q-fam-warn">⚠ Поки ' + n + ' ' + plural(n, 'крило', 'крила', 'крил') + ': це ще не висновок по сімʼї. Додайте ще ' + (FAM_MIN - n) + ' ' + plural(FAM_MIN - n, 'фото', 'фото', 'фото') +
      ' крил з цього вулика. <label for="q-file" class="btn xs">+ Додати фото</label></p>';
    if (col) h += colonyTxt(col);
    if (s.n > 1) h += '<p class="small">Кубітальний індекс по сімʼї: середній <b>' + fmt(s.mean, 2) + '</b>, розкид ± ' + fmt(s.sd, 2) + ' (від ' +
      fmt(Math.min.apply(null, cv), 2) + ' до ' + fmt(Math.max.apply(null, cv), 2) + ')' + (nWeak ? ', без ' + nWeak + ' ' + plural(nWeak, 'крила', 'крил', 'крил') + ' з ненадійним індексом' : '') + '.</p>';
    if (s.n >= 5) h += '<details class="q-fam-hist"' + (s.n >= FAM_MIN ? ' open' : '') + '><summary class="small">Як розподілився кубітальний індекс по крилах</summary>' + ((ciHist(cw).match(/<svg[\s\S]*<\/svg>/) || [''])[0]) +
      '<p class="small muted">Кожен стовпчик - крила з таким індексом, червона лінія - середнє по сімʼї. Окремий стовпчик далеко від решти - крило, яке варто перевірити.</p></details>';
    var aex = ex.filter(function (x) { return AUTO_EX[x.excl]; }), mex = ex.filter(function (x) { return !AUTO_EX[x.excl]; });
    if (aex.length) h += '<p class="q-fam-warn">⚠ Не враховано автоматично: ' + aex.map(function (x) {
      return esc(x.file) + ' (' + (x.excl === 'tilted' ? 'знято навскоси' : 'відрізняється від решти') + ') <button type="button" class="linkbtn" data-incl="' + x.id + '">все ж врахувати</button>';
    }).join(', ') + '. Перевірте точки на цих крилах: можливо, точка стала не на свій перетин, крило лежало нерівно, або це бджола з іншої сімʼї.</p>';
    if (mex.length) h += '<p class="small muted">Не враховано: ' + mex.map(function (x) {
      return esc(x.file) + ' <button type="button" class="linkbtn" data-incl="' + x.id + '">повернути</button>'; }).join(', ') + '.</p>';
    return h + verTag() + '</div>';
  }
  function probBars(c, n, col) {
    n = n || 1;
    if (!c) return '<p class="muted">Класифікація недоступна.</p>';
    var bar = function (name, p, col) {
      return '<div class="pbar"><span>' + esc(name) + '</span><i><b style="width:' + Math.max(0.5, p * 100).toFixed(1) + '%;background:' + col + '"></b></i><em>' + fmt(p * 100, 1) + ' %</em></div>';
    };
    var rest = c.subspecies.slice(3).reduce(function (a, x) { return a + x.p; }, 0), t0 = c.subspecies[0];
    var l0 = c.lineage[0], thS = sspTh(n), thL = linTh(n), many = n >= 10;
    var lead = t0.p >= thS && t0.name !== 'macedonica' && SSP_LIN[t0.name] === l0.name
      ? '<p>Форма крила відповідає еталону <i>' + sspName(t0.name) + '</i> (' + esc(SSP_UK[t0.name]) + '): схожість ' + fmt(t0.p * 100, 0) + ' %.</p>'
      : l0.p >= thL ? '<p><b>Підвид не визначено, визначено лише гілку:</b> ' + esc(l0.name) + ' - ' + esc(LIN_UK[l0.name]) + ' бджоли (схожість ' + fmt(l0.p * 100, 0) + ' %). ' +
          'Для назви підвиду потрібна схожість від ' + fmt(thS * 100, 0) + ' %' + (many ? '' : ' для одного крила або від 70 % для середнього з 10 і більше крил') + '.</p>'
      : '<p><b>Расу за формою крила визначити не вдалося.</b> Найбільша схожість ' + fmt(t0.p * 100, 0) + ' %, а надійною на еталонних крилах виявилась відповідь від ' + fmt(thS * 100, 0) + ' % для підвиду і від ' + fmt(thL * 100, 0) + ' % для гілки.</p>';
    // Сімʼя (кілька крил): назву дає модуль розпізнавання (BMAuto.colony) з перевіркою на помісь і незвичну форму.
    if (col) lead = col.subspecies ? '<p>Форма крил сімʼї відповідає еталону <i>' + sspName(col.subspecies) + '</i> (' + esc(SSP_UK[col.subspecies] || '') + ').</p>'
      : col.lineage ? '<p><b>Підвид не визначено, визначено лише гілку:</b> ' + esc(col.lineage) + ' - ' + esc(LIN_UK[col.lineage] || '') + ' бджоли.</p>'
      : '<p><b>Расу за формою крил сімʼї не називаємо.</b> ' + esc((col.notes || []).filter(function (t) { return /^(Можлива помісь|Форма крил)/.test(t); }).join(' ') || 'Схожість з жодною гілкою недостатня.') + '</p>';
    lead += '<p class="small muted">Пороги перевірено на 1 832 еталонних крилах зі 187 сімей: вище порогу ' + (many ? 'підвид для середнього по сімʼї правильний у 98 % випадків' : 'підвид для одного крила правильний у 96 % випадків') + '. Нижче наведено лише, з якими еталонами форма крила схожа найбільше.</p>';
    return '<h4>Схожість форми крила з еталонними підвидами</h4>' + lead + c.subspecies.slice(0, 3).map(function (x) { return bar(sspName(x.name) + ' (' + SSP_UK[x.name] + ')', x.p, LIN_COL[SSP_LIN[x.name]] || '#888'); }).join('') +
      (rest >= 0.005 ? bar('Усі інші разом', rest, '#9ca3af') : '') +
      '<p class="small muted">Відсоток - це схожість форми крила з еталонними крилами 25 підвидів світу (Nawrocka et al. 2018), а не ймовірність раси, не «частка крові» і не чистопородність. Українських рас в еталоні немає.</p>' +
      '<details class="q-pro"><summary class="small">Для фахівців: еволюційні лінії та метод</summary>' +
      c.lineage.map(function (x) { return bar(x.name + ' - ' + LIN_UK[x.name], x.p, LIN_COL[x.name]); }).join('') +
      '<p class="small muted">Форма крила за 19 точками, лінійний дискримінантний аналіз на еталоні Nawrocka et al. 2018 (1832 крила, 187 сімей, 25 підвидів), з урахуванням похибки точок. ' +
      'Лінії рахуються окремо від підвидів, тому за низької впевненості вони можуть не збігатися. ' +
      'Карпатської, української й поліської бджіл в еталоні немає, тому для них це найближчі підвиди, а не висновок. <a href="' + PUB('criteria') + '">Параметри і джерела</a></p></details>';
  }
  /* Канонічні змінні: у просторі класифікатора (ознаки після PCA) відбілюємо внутрішньогрупову мінливість
     (Wi = R·Rᵀ, Холецький) і беремо дві головні осі міжгрупової мінливості середніх 25 підвидів. У цих осях
     внутрішньогрупова мінливість одинична, тож коло радіусом 2,45 - приблизно 95 % крил підвиду. */
  var CV = null;
  function cvModel() {
    if (CV) return CV;
    var M = window.BMAuto && window.BMAuto.classifier && window.BMAuto.classifier(); if (!M) return null;
    var m = M.subspecies, k = m.P.length, i, j, t;
    var A = m.Wi.map(function (r) { return r.slice(); }), Rm = [];
    for (i = 0; i < k; i++) Rm.push(new Array(k).fill(0));
    for (j = 0; j < k; j++) { // Холецький: Wi = Rm·Rmᵀ
      var d = A[j][j]; for (t = 0; t < j; t++) d -= Rm[j][t] * Rm[j][t];
      Rm[j][j] = Math.sqrt(Math.max(d, 1e-12));
      for (i = j + 1; i < k; i++) { var v = A[i][j]; for (t = 0; t < j; t++) v -= Rm[i][t] * Rm[j][t]; Rm[i][j] = v / Rm[j][j]; }
    }
    var white = function (z) { var o = new Array(k).fill(0); for (var a = 0; a < k; a++) for (var b = a; b < k; b++) o[a] += Rm[b][a] * z[b]; return o; }; // Rmᵀ·z
    var W = m.means.map(white), g = m.means.length, mu = new Array(k).fill(0);
    W.forEach(function (w) { for (var a = 0; a < k; a++) mu[a] += w[a] / g; });
    var B = []; for (i = 0; i < k; i++) { B.push(new Array(k).fill(0)); }
    W.forEach(function (w) { for (var a = 0; a < k; a++) for (var b = 0; b < k; b++) B[a][b] += (w[a] - mu[a]) * (w[b] - mu[b]) / (g - 1); });
    var V = []; for (i = 0; i < k; i++) { V.push(new Array(k).fill(0)); V[i][i] = 1; }
    for (var sweep = 0; sweep < 60; sweep++) { // Якобі
      var off = 0; for (i = 0; i < k; i++) for (j = i + 1; j < k; j++) off += B[i][j] * B[i][j];
      if (off < 1e-18) break;
      for (var p = 0; p < k; p++) for (var q = p + 1; q < k; q++) {
        if (Math.abs(B[p][q]) < 1e-15) continue;
        var th = (B[q][q] - B[p][p]) / (2 * B[p][q]), tt = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), cs = 1 / Math.sqrt(tt * tt + 1), sn = tt * cs;
        for (var r = 0; r < k; r++) { var bp = B[r][p], bq = B[r][q]; B[r][p] = cs * bp - sn * bq; B[r][q] = sn * bp + cs * bq; }
        for (r = 0; r < k; r++) { var pp = B[p][r], qq = B[q][r]; B[p][r] = cs * pp - sn * qq; B[q][r] = sn * pp + cs * qq; }
        for (r = 0; r < k; r++) { var vp = V[r][p], vq = V[r][q]; V[r][p] = cs * vp - sn * vq; V[r][q] = sn * vp + cs * vq; }
      }
    }
    var ord = []; for (i = 0; i < k; i++) ord.push(i); ord.sort(function (a, b) { return B[b][b] - B[a][a]; });
    var tot = ord.reduce(function (s2, a) { return s2 + Math.max(0, B[a][a]); }, 0);
    var ax = ord.slice(0, 2).map(function (a) { var v2 = []; for (var r = 0; r < k; r++) v2.push(V[r][a]); return v2; });
    var proj = function (z) { var w = white(z); return ax.map(function (v2) { var s2 = 0; for (var a = 0; a < k; a++) s2 += v2[a] * (w[a] - mu[a]); return s2; }); };
    CV = { m: m, k: k, proj: proj, pct: ord.slice(0, 2).map(function (a) { return 100 * B[a][a] / tot; }),
      means: m.means.map(function (z, c2) { return { name: m.classes[c2], xy: proj(z) }; }) };
    return CV;
  }
  function cvPlot(done, c) {
    var md = cvModel(); if (!md || !window.BMAuto.features) return '<p class="muted">Діаграма недоступна.</p>';
    var zOf = function (x) { var m = md.m, z = []; for (var i = 0; i < md.k; i++) { var s2 = 0; for (var j = 0; j < 38; j++) s2 += m.P[i][j] * (x[j] - m.mu0[j]); z.push(s2); } return md.proj(z); };
    var F = window.BMAuto.features(done.map(mL)), pts = F.map(zOf);
    var mean = [0, 0]; pts.forEach(function (p) { mean[0] += p[0] / pts.length; mean[1] += p[1] / pts.length; });
    var all = md.means.map(function (x) { return x.xy; }).concat(pts), R95 = 2.45;
    var x0 = Math.min.apply(null, all.map(function (p) { return p[0]; })) - R95, x1 = Math.max.apply(null, all.map(function (p) { return p[0]; })) + R95;
    var y0 = Math.min.apply(null, all.map(function (p) { return p[1]; })) - R95, y1 = Math.max.apply(null, all.map(function (p) { return p[1]; })) + R95;
    var Wd = 640, Hd = 440, pad = 34, sc = Math.min((Wd - 2 * pad) / (x1 - x0), (Hd - 2 * pad) / (y1 - y0));
    var X = function (v) { return pad + (v - x0) * sc; }, Y = function (v) { return Hd - pad - (v - y0) * sc; };
    var top = c ? c.subspecies.slice(0, 3).map(function (x) { return x.name; }) : [];
    var g = '';
    md.means.forEach(function (o) { var col = LIN_COL[SSP_LIN[o.name]] || '#888'; if (top.indexOf(o.name) < 0) return;
      g += '<circle cx="' + X(o.xy[0]).toFixed(1) + '" cy="' + Y(o.xy[1]).toFixed(1) + '" r="' + (R95 * sc).toFixed(1) + '" fill="' + col + '" fill-opacity=".08" stroke="' + col + '" stroke-opacity=".7" stroke-dasharray="4 3"/>'; });
    md.means.forEach(function (o) { var col = LIN_COL[SSP_LIN[o.name]] || '#888', hi = top.indexOf(o.name) >= 0;
      g += '<circle cx="' + X(o.xy[0]).toFixed(1) + '" cy="' + Y(o.xy[1]).toFixed(1) + '" r="3" fill="' + col + '"/><text x="' + (X(o.xy[0]) + 5).toFixed(1) + '" y="' + (Y(o.xy[1]) - 4).toFixed(1) + '" class="' + (hi ? 'cv-hi' : 'cv-lb') + '" fill="' + col + '">' + o.name + '</text>'; });
    pts.forEach(function (p) { g += '<circle cx="' + X(p[0]).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="3.5" fill="#111" fill-opacity=".55"/>'; });
    g += '<path d="M' + (X(mean[0]) - 9) + ' ' + Y(mean[1]) + 'h18M' + X(mean[0]) + ' ' + (Y(mean[1]) - 9) + 'v18" stroke="#e11d48" stroke-width="3"/>' +
      '<circle cx="' + X(mean[0]) + '" cy="' + Y(mean[1]) + '" r="6" fill="none" stroke="#e11d48" stroke-width="2.5"/>';
    return '<div class="cv-wrap"><svg viewBox="0 0 ' + Wd + ' ' + Hd + '" class="cv-svg" role="img" aria-label="Діаграма канонічних змінних">' +
      '<rect x="' + pad + '" y="' + pad / 2 + '" width="' + (Wd - 2 * pad) + '" height="' + (Hd - 1.5 * pad) + '" fill="none" stroke="currentColor" stroke-opacity=".15"/>' + g +
      '<text x="' + Wd / 2 + '" y="' + (Hd - 8) + '" class="cv-ax" text-anchor="middle">CV1 (' + fmt(md.pct[0], 0) + ' %)</text>' +
      '<text x="12" y="' + Hd / 2 + '" class="cv-ax" text-anchor="middle" transform="rotate(-90 12 ' + Hd / 2 + ')">CV2 (' + fmt(md.pct[1], 0) + ' %)</text></svg>' +
      '<div class="cv-leg small">' + ['A', 'C', 'M', 'O'].map(function (l) { return '<span><i style="background:' + LIN_COL[l] + '"></i>' + esc(LINEAGE[l]) + '</span>'; }).join('') +
      '<span><i style="background:#e11d48"></i>ваша проба' + (pts.length > 1 ? ' (середнє; сірі точки - окремі крила)' : '') + '</span></div>' +
      '<p class="small muted">Перші дві канонічні змінні 25 підвидів еталону Nawrocka et al. 2018. Кольорові точки - середні форми підвидів; пунктирні кола навколо трьох найближчих - область, куди потрапляє близько 95 % крил підвиду. ' +
      'Дві осі показують ' + fmt(md.pct[0] + md.pct[1], 0) + ' % відмінностей між підвидами, тому точна відповідь - у вкладці «Ймовірності» (усі осі).</p></div>';
  }
  function ciHist(done) {
    var v = done.map(function (x) { return x.r.ci_goetze; }).filter(function (x) { return x > 0; }), st = stats(v);
    if (!v.length) return '';
    var lo = 1.4, hi = 3.6, bw = 0.1, nb = Math.round((hi - lo) / bw), cnt = new Array(nb).fill(0);
    v.forEach(function (x) { cnt[Math.max(0, Math.min(nb - 1, Math.floor((x - lo) / bw)))]++; });
    var mx = Math.max.apply(null, cnt), Wd = 640, Hd = 220, pad = 30, cw = (Wd - 2 * pad) / nb, X = function (x) { return pad + (x - lo) / (hi - lo) * (Wd - 2 * pad); };
    var g = cnt.map(function (n2, i) { var h = n2 ? (Hd - 2 * pad) * n2 / mx : 0; return n2 ? '<rect x="' + (pad + i * cw + 1).toFixed(1) + '" y="' + (Hd - pad - h).toFixed(1) + '" width="' + (cw - 2).toFixed(1) + '" height="' + h.toFixed(1) + '" fill="#2563eb" fill-opacity=".75"/>' : ''; }).join('');
    for (var t = 1.5; t <= 3.5 + 1e-9; t += 0.5) g += '<line x1="' + X(t) + '" x2="' + X(t) + '" y1="' + (Hd - pad) + '" y2="' + (Hd - pad + 4) + '" stroke="currentColor"/><text x="' + X(t) + '" y="' + (Hd - pad + 16) + '" class="cv-ax" text-anchor="middle">' + fmt(t, 1) + '</text>';
    g += '<line x1="' + X(st.mean) + '" x2="' + X(st.mean) + '" y1="' + pad / 2 + '" y2="' + (Hd - pad) + '" stroke="#e11d48" stroke-width="2"/>';
    if (st.sd) g += '<rect x="' + X(st.mean - st.sd) + '" y="' + pad / 2 + '" width="' + (X(st.mean + st.sd) - X(st.mean - st.sd)) + '" height="' + (Hd - 1.5 * pad) + '" fill="#e11d48" fill-opacity=".08"/>';
    return '<svg viewBox="0 0 ' + Wd + ' ' + Hd + '" class="cv-svg ci-svg"><line x1="' + pad + '" x2="' + (Wd - pad) + '" y1="' + (Hd - pad) + '" y2="' + (Hd - pad) + '" stroke="currentColor" stroke-opacity=".4"/>' + g + '</svg>' +
      '<p>Кубітальний індекс за Гетце (a/b): <b>' + fmt(st.mean, 2) + (st.sd ? ' ± ' + fmt(st.sd, 2) : '') + '</b>, n = ' + st.n +
      (pctOn() ? ' · за Алпатовим ' + fmt(stats(done.map(function (x) { return x.r.ci_alpatov; })).mean, 1) + ' %' : '') +
      (DS_ON ? ' · ДЗ позитивне ' + fmt(100 * done.filter(function (x) { return x.r.ds_sign > 0; }).length / done.length, 0) + ' %, негативне ' + fmt(100 * done.filter(function (x) { return x.r.ds_sign < 0; }).length / done.length, 0) + ' %' : '') + '</p>' +
      '<p class="small muted">' + (st.n < 10 ? 'Для висновку за кубітальним індексом потрібно 20–30 крил з сімʼї; за ' + st.n + ' крил гістограма лише орієнтовна. ' : '') +
      'Червона лінія - середнє, смуга - ± одне стандартне відхилення.</p>';
  }
  /* Прогрес для великої папки: «Аналіз: 12 з 40» і «Зупинити»; зупинені фото можна дорахувати. */
  // Рахуємо фото, а не рядки: скельце після розбору - це багато рядків-крил одного фото.
  function qPhotos() {
    var g = {}, n = 0, busy = 0, stopped = 0;
    Q.items.forEach(function (x) { if (x.manyOf) { g[x.manyOf] = 1; return; } n++; if (x.st === 'wait' || x.st === 'run' || x.st === 'manyq') busy++; else if (x.st === 'stop') stopped++; });
    return { n: n + Object.keys(g).length, busy: busy, stopped: stopped };
  }
  function progress() {
    var pc = qPhotos(), n = pc.n, busy = pc.busy, stopped = pc.stopped;
    if (busy) return '<div class="card q-prog"><div><b>' + L('Оброблено ', 'Done ') + '<span id="pn-all">' + (n - busy - stopped) + '</span>' + L(' з ', ' of ') + (n - stopped) + L(' фото', ' photos') + '</b> <span class="small muted">' + L('готові результати зʼявляються одразу; уже пораховане лишається, навіть якщо зупинити', 'results appear as they are ready; stopping keeps what is done') + '</span></div>' +
      '<div class="q-bar"><i id="pb-all" style="width:' + Math.round(100 * (n - busy - stopped) / Math.max(1, n - stopped)) + '%"></i></div><b class="small" id="ps-all"></b>' +
      '<button class="btn" id="q-stop">' + L('Зупинити', 'Stop') + '</button></div>';
    if (oneMode()) return '';   // 1.40.0: одне фото - усе потрібне в його картці
    var bad = Q.items.filter(function (x) { return x.bad || x.st === 'need'; }).length;
    var qs3 = { reliable: 0, quick: 0, none: 0 }; Q.items.forEach(function (x) { if (x.st !== 'stop' && !x.demo) qs3[qual(x).lv]++; });
    var sum = n && !busy && !stopped ? '<div class="q-qsum small">' + ['reliable', 'quick', 'none'].map(function (k) { return qBadge({ lv: k }) + ' ' + qs3[k]; }).join(' &nbsp; ') + '</div>' : '';
    // Одна згода на все завантаження: фото, що не пройшли чек, дають лише ознайомчий результат.
    var ack = qs3.quick && !busy && !stopped ? (Q.ack ? '<p class="small muted">Ви підтвердили: результат за фото зі «Швидкою перевіркою» лише ознайомчий.</p>'
      : '<div class="q-ack q-ack1"><p class="small"><b>Швидка перевірка: ' + qs3.quick + '.</b> Фото не відповідають вимогам, тож результат лише ознайомчий.</p><button class="btn sm primary" type="button" id="q-ack">Розумію</button></div>') : '';
    if (!bad && (sum || ack)) return '<div class="card q-prog q-prog1"><span>' + (qs3.quick ? '<b>Швидка перевірка:</b> ' + qs3.quick + ', результат ознайомчий' : '<b>Надійно:</b> ' + qs3.reliable) +
      ' <button type="button" class="hd-i" data-hdi="why" data-t="' + esc('Надійно: ' + qs3.reliable + ', швидка перевірка: ' + qs3.quick + ', не виміряно: ' + qs3.none + '. ' + (qs3.quick ? 'Швидка перевірка: фото не відповідають вимогам (крило дрібне чи розмите), тож результат лише ознайомчий.' : '')) + '" aria-label="Подробиці">i</button></span>' +
      (qs3.quick && !Q.ack ? '<button class="btn sm primary" type="button" id="q-ack">Розумію</button>' : '') + '</div>';
    // 1.38.0: скельце дає багато рядків-крил з одного фото, тож рахуємо крила, а не фото (було «Пораховано -12 з 1 фото»).
    var hasMany = Q.items.some(function (x) { return x.manyOf; }), tot = hasMany ? Q.items.filter(function (x) { return x.st !== 'stop'; }).length : n;
    // 1.41.0: один короткий рядок замість великої картки; подробиці (надійно / швидка перевірка / не виміряно) - за «i».
    if (bad) return '<div class="card q-prog q-prog1"><span><b>Пораховано ' + Math.max(0, tot - bad) + ' з ' + tot + ' ' + (hasMany ? plural(tot, 'крила', 'крил', 'крил') : 'фото') + '</b>, <span class="bad-t">' + bad + ' ' + (hasMany ? plural(bad, 'крило неякісне', 'крила неякісні', 'крил неякісні') : plural(bad, 'фото неякісне', 'фото неякісні', 'фото неякісні')) + ', пропущено</span>' +
      (qs3.quick ? ' · швидка перевірка, результат ознайомчий' : '') +
      ' <button type="button" class="hd-i" data-hdi="why" data-t="' + esc('Надійно: ' + qs3.reliable + ', швидка перевірка: ' + qs3.quick + ', не виміряно: ' + qs3.none + '. Нерозпізнані крила в результат і середнє не входять. ' + (qs3.quick ? 'Швидка перевірка: фото не відповідають вимогам (крило дрібне чи розмите), тож результат лише ознайомчий.' : '')) + '" aria-label="Подробиці">i</button></span>' +
      (qs3.quick && !Q.ack ? '<button class="btn sm primary" type="button" id="q-ack">Розумію</button>' : '') +
      '<button class="btn sm" id="q-delbad">Прибрати нерозпізнані (' + bad + ')</button></div>';
    if (stopped) return '<div class="card q-prog"><div><b>' + L('Зупинено.', 'Stopped.') + '</b> ' + L('Не пораховано ', 'Not analysed: ') + stopped + L(' з ', ' of ') + n + L(' фото.', ' photos.') + '</div><button class="btn primary" id="q-go">' + L('Продовжити', 'Continue') + '</button></div>';
    return '';
  }
  /* Автозбереження «Крила» (1.25.0): фото й результати лежать на пристрої, після F5, «Назад» чи закритої вкладки
     сторінка пропонує «Продовжити / Почати заново». Зберігаємо не частіше, ніж раз на 1,5 с. */
  var QKEEP = ['id', 'file', 'rel', 'blob', 'hash', 'st', 'landmarks', 'w', 'h', 'asp', 'info', 'warn', 'atyp', 'ciWeak', 'ciNote', 'raceNote', 'noRace', 'excl', 'keepFam', 'bad', 'wlabel', 'cand', 'manyOf', 'multi', 'approx', 'shrunk', 'prob', 'conf', 'lmAuto'];
  var qSaveT = null;
  /* 1.44.1 (Євген, 29.12: «як саме зберегти?»): стан «збережено / не збережено» - за відбитком крил (прийнято, не враховано,
     точки, вулик). Після будь-якої зміни відбиток інший - знову «Не збережено». */
  function qSig(items, hive) {
    hive = hive || {};
    return (items || []).filter(function (x) { return !x.demo && x.landmarks; }).map(function (x) {
      var L = x.landmarks || [], p = L[0] && L[18] ? Math.round(L[0][0]) + ',' + Math.round(L[18][1]) : '';
      return x.id + ':' + (x.conf ? (x.conf.skip ? 's' : 'a') : '') + (x.excl || '') + x.st + p + '@' + (hive[x.hash] || ''); }).join('|');
  }
  function qUnsaved() { return Q.items.some(function (x) { return !x.demo && x.landmarks; }) && qSig(Q.items, Q.hive) !== Q.savedSig; }
  function qMarkSaved() { Q.savedSig = qSig(Q.items, Q.hive); Q.savedAt = Date.now(); qSave(); render(); }
  function saveBar() {
    if (!S.me || single() || !Q.items.some(function (x) { return !x.demo && x.landmarks; })) return '';
    var un = qUnsaved(), t = Q.savedAt ? new Date(Q.savedAt) : null;
    return '<div class="card q-savebar"><span class="small">' + (un ? '<b class="bad-t">Не збережено</b>' + (Q.savedAt ? ' <span class="muted">(є зміни після ' + String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0') + ')</span>' : '') :
      '✓ Збережено о ' + String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0')) + '</span><button type="button" class="btn ' + (un ? 'primary' : 'sm') + '" id="q-save">Зберегти в кабінет</button></div>';
  }
  /* Вікно «Зберегти»: вулик (для одного фото - тут же), куди (своя пасіка / лабораторне дослідження), підтвердження. Останній вибір памʼятаємо. */
  function openSave() {
    if (!S.me || single()) return;
    if (Q.savedSig && !qUnsaved() && !window.confirm('Ці результати вже збережено. Зберегти ще раз? Буде створено другу пробу.')) return;
    var photos = [], seen = {}; Q.items.forEach(function (it) { if (it.demo || seen[it.hash] || !it.blob) return; seen[it.hash] = 1; photos.push(it); });
    if (!photos.length) return;
    var key = 'bm-saveto-' + S.me.id; try { if (!Q.saveTo) Q.saveTo = localStorage.getItem(key) || 'own'; } catch (e) {}
    if (!labUser()) Q.saveTo = 'own';
    var d = document.createElement('div'); d.className = 'q-svd';
    var draw = function () {
      var hs = hiveList(), none = photos.filter(function (p) { return !hiveOf(p); }).length, one = photos.length === 1, p0 = photos[0];
      var aps = Q.aps || [], ap = Q.ap || (aps.length === 1 ? aps[0].id : '');
      d.innerHTML = (one ? '<div class="field"><label for="sv-h">Номер вулика</label><input id="sv-h" inputmode="numeric" maxlength="20" value="' + esc(hiveOf(p0) || p0.hiveGuess || '') + '" placeholder="№ на склі">' +
          (p0.hiveGuess && !hiveOf(p0) ? '<div class="help small muted">Прочитано з фото, звірте.</div>' : '') + '</div>' :
        '<p class="small">' + (hs.length ? 'Вулики: <b>' + hs.map(esc).join(', ') + '</b>. ' : '') + (none ? '<span class="bad-t">Без номера вулика: ' + none + ' фото</span> - вони не збережуться. <button type="button" class="linkbtn" id="sv-hv">Вписати номери</button>' : 'Номери вуликів вписано на всіх фото.') + '</p>') +
        (labUser() ? '<div class="field"><label class="check"><input type="radio" name="sv-to" value="own"' + (Q.saveTo !== 'lab' ? ' checked' : '') + '> Моя пасіка</label> <label class="check"><input type="radio" name="sv-to" value="lab"' + (Q.saveTo === 'lab' ? ' checked' : '') + '> Лабораторне дослідження</label></div>' : '') +
        (Q.saveTo === 'lab' ? '<div class="field"><label for="sv-for">Для кого</label><input id="sv-for" maxlength="190" value="' + esc(Q.labFor || '') + '" placeholder="Кафедра бджільництва"><div class="help small muted">У дослідження йдуть лише крила з підтвердженими точками.</div></div>' :
          '<div class="field"><label for="sv-ap">Пасіка</label>' + (Q.aps ? (aps.length ? '<select id="sv-ap">' + (aps.length !== 1 ? '<option value="">Оберіть пасіку</option>' : '') + aps.map(function (a) { return '<option value="' + a.id + '"' + (String(a.id) === String(ap) ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') + '</select>' :
            '<input id="sv-apn" maxlength="100" value="Моя пасіка"><div class="help small muted">Пасіки ще немає: створимо з цією назвою.</div>') : '<p class="small muted">Завантаження…</p>') + '</div>') +
        '<p class="sv-act"><button type="button" class="btn primary" id="sv-go">Зберегти в кабінет</button> <button type="button" class="btn" id="sv-no">Не зберігати</button></p><p class="small muted" id="sv-st"></p>';
      var toHv = function () { if (OP_DLG) OP_DLG.close(); Q.hvOpen = true; render(); var h = qs('#hv'); if (h) { h.open = true; h.scrollIntoView({ block: 'start' }); } };
      [qs('#sv-hv', d), qs('#sv-hv2', d)].forEach(function (b) { if (b) b.addEventListener('click', toHv); });
      qsa('input[name="sv-to"]', d).forEach(function (r) { r.addEventListener('change', function () { Q.saveTo = r.value; try { localStorage.setItem(key, r.value); } catch (e) {} draw(); }); });
      // 1.45.1 (Євген, 30.12): явна кнопка «Не зберігати» замість хрестика. Для цього самого стану вікно саме вже не вискакує.
      qs('#sv-no', d).addEventListener('click', function () { Q.noSave = qSig(Q.items, Q.hive); if (OP_DLG) OP_DLG.close(); toast('Не збережено. Результат лишається на цьому пристрої, поки не натиснете «Очистити».'); });
      qs('#sv-go', d).addEventListener('click', function () {
        var st = qs('#sv-st', d), btn = this, say = function (t) { st.textContent = t; };
        if (one) { var v = String((qs('#sv-h', d) || {}).value || '').trim(); if (!v) return say('Впишіть номер вулика.'); Q.hive = Q.hive || {}; Q.hive[p0.hash] = v; }
        if (!hiveList().length) return say('Впишіть номер вулика хоча б одному фото.');
        try { localStorage.setItem(key, Q.saveTo); } catch (e) {}
        btn.disabled = true;
        var pr;
        if (Q.saveTo === 'lab') { Q.labFor = String((qs('#sv-for', d) || {}).value || '').trim(); if (Q.labFor.length < 2) { btn.disabled = false; return say('Впишіть, для кого дослідження.'); } pr = labSave(st); }
        else { var sel = qs('#sv-ap', d), apn = qs('#sv-apn', d); Q.ap = sel ? sel.value : Q.ap;
          // 1.50.8: пасіки ще немає - створюємо тут же, без переходу (раніше «Створити пасіку» закривало вікно й перекидало вниз сторінки).
          if (!Q.ap && apn) { var nm = String(apn.value || '').trim() || 'Моя пасіка'; say('Створюю пасіку…');
            pr = BMApi.post('/apiaries', { name: nm }).then(function (r) { Q.aps = (Q.aps || []).concat([r.item]); Q.ap = String(r.item.id); Q.apCols = []; return hiveCols(); }).then(function () { return hiveSave(st); }); }
          else { if (!Q.ap) { btn.disabled = false; return say('Оберіть пасіку.'); } pr = hiveCols().then(function () { return hiveSave(st); }); } }
        pr.then(function () { btn.disabled = false; if (/Збережено/.test(st.textContent)) { var msg = st.textContent; Q.svDone = null; if (OP_DLG) OP_DLG.close(); qMarkSaved(); toast(msg); } }, function (e) { btn.disabled = false; if (authErr(e)) return reauth(st, function () { btn.click(); }); fail(e); });   // 1.50.8: одне натискання - вікно закривається, людина лишається на результаті
      });
    };
    draw(); document.body.appendChild(d); d.hidden = true; opPop('Зберегти в кабінет', d);
    if (!Q.aps && !Q.apsLoading) { Q.apsLoading = true; BMApi.get('/apiaries').then(function (r) { Q.aps = r.items || []; Q.apsLoading = false; if (!Q.ap && Q.aps.length === 1) Q.ap = Q.aps[0].id; draw(); }).catch(function () { Q.apsLoading = false; Q.aps = []; draw(); }); }
  }
  function qSave() {
    if (qSaveT) return;
    qSaveT = setTimeout(function () {
      qSaveT = null;
      var items = Q.items.filter(function (x) { return !x.demo && x.blob; });
      if (!items.length) return;   // порожній список не стирає збережене: його стирають «Очистити» і «Почати заново»
      // Дуже велика папка (понад 400 МБ фото) на пристрій не копіюється: браузер може відмовити або стерти все сховище.
      if (items.reduce(function (a, x) { return a + (x.blob.size || 0); }, 0) > 400 * 1048576) return;
      var maps = {}; Object.keys(Q.maps || {}).forEach(function (k) { var m = Q.maps[k]; maps[k] = { blob: m.blob, file: m.file, w: m.w, h: m.h, cands: m.cands, rule: m.rule }; });
      BMApi.workPut('quick', { at: Date.now(), savedSig: Q.savedSig || null, savedAt: Q.savedAt || null, ppm: Q.ppm, sample: Q.sample, seq: Q.seq, ack: !!Q.ack, maps: maps, hive: Q.hive || {}, hq: Q.hq || {},
        items: items.map(function (x) { var o = {}; QKEEP.forEach(function (k) { if (x[k] !== undefined) o[k] = x[k]; }); if (o.st === 'run') o.st = 'wait'; return o; }) });
    }, 1500);
  }
  /* 1.42.0 (розпізнавання 6.0.0, MAJOR: КІ дрібних крил змінюється). Збережена робота могла бути розпізнана старішою версією.
     Старі й нові виміри в одне середнє не змішуємо: пропонуємо перерахувати фото новою версією. Фото, де людина
     підтвердила чи виправила точки, не чіпаємо. */
  function autoMaj(it) { var f = it.info || {}, v = (f.versions || {}).auto || f.version; return v ? parseInt(v, 10) : null; }
  function autoVerOf(it) { var f = it.info || {}; return (f.versions || {}).auto || f.version || ''; }
  function curMaj() { return window.BMAuto && BMAuto.version ? parseInt(BMAuto.version, 10) : null; }
  function humanIt(it) { return !!(it.conf && !it.conf.skip) || it.st === 'fixed' || !!it.manual; }
  function oldAuto(items) { var c = curMaj(); if (!c) return [];
    var hum = {}; items.forEach(function (x) { if (humanIt(x)) hum[x.hash] = 1; });   // фото, де людина вже підтвердила чи виправила точки, лишаємо як є
    return items.filter(function (x) { var m = autoMaj(x); return x.landmarks && m != null && m < c && !hum[x.hash]; }); }
  function qRecompute() {
    var old = oldAuto(Q.items), hs = {}; old.forEach(function (x) { hs[x.hash] = 1; });
    Q.items.forEach(function (x) { if (hs[x.hash] && humanIt(x)) delete hs[x.hash]; });   // на фото є підтверджені людиною крила - фото лишаємо як є
    var fresh = [];
    Q.items = Q.items.filter(function (x) {
      if (!hs[x.hash]) return true;
      if (x.manyOf && Q.maps) delete Q.maps[x.manyOf];
      if (hs[x.hash] === 1) { hs[x.hash] = 2; fresh.push({ id: ++Q.seq, file: String(x.file).split(' · ')[0], rel: x.rel || '', src: x.src, blob: x.blob, st: 'wait', hash: x.hash }); }
      return false; });
    fresh.forEach(function (it) { it.pct = 0; Q.items.push(it); });
    Q.run = null; Q.statSig = null; qSave(); render(); run();
    toast('Перераховую ' + fresh.length + ' ' + plural(fresh.length, 'фото', 'фото', 'фото') + ' новою версією');
  }
  function qRestore(w) {
    Q.hive = w.hive || {}; Q.hq = w.hq || {}; Q.ckShut = true;   // 1.44.0: відновлена робота - вікно перевірки не вискакує саме, є картка «Перевірте точки»
    Q.savedSig = w.savedSig || null; Q.savedAt = w.savedAt || null;
    Q.ppm = w.ppm || Q.ppm; Q.sample = w.sample || Q.sample; Q.seq = Math.max(Q.seq || 0, w.seq || 0); Q.ack = !!w.ack;
    Q.maps = {}; Object.keys(w.maps || {}).forEach(function (k) { var m = w.maps[k]; Q.maps[k] = Object.assign({}, m, { src: m.blob ? URL.createObjectURL(m.blob) : '' }); });
    var urls = {};
    Q.items = (w.items || []).map(function (o) {
      var it = Object.assign({}, o); it.src = urls[it.hash] || (urls[it.hash] = URL.createObjectURL(it.blob)); it.pct = it.st === 'wait' ? 0 : 100;
      if (it.landmarks) calc(it); return it;
    });
  }
  /* Пачка фото по вуликах (1.35.0). Номер вулика - на фото (на склі знизу по центру): поки його вписує людина,
     модуль читання номера (BMHive.read, якщо підключено) лише пропонує. Номер тримаємо за фото (hash), тож усі крила
     одного скельця йдуть в один вулик. Нічого не пишемо на сервер, доки людина не натисне «Зберегти дані». */
  function hiveOf(it) { return (Q.hive && Q.hive[it.hash]) || ''; }
  function hiveNorm(v) { return String(v || '').toLowerCase().replace(/[\s№#-]+/g, ''); }
  /* 1.36.0: сімʼї поруч, за чистотою: частка крил у межах норми КІ найближчої раси і ознаки помісі. Рядок відкриває вкладку вулика. */
  function hiveCompare(done) {
    var hs = hiveList(); if (hs.length < 2) return '';
    var rows = hs.map(function (h) {
      var it = done.filter(function (x) { return hiveOf(x) === h; }), quick = false;
      if (!it.length) { it = qDone().filter(function (x) { return !x.excl && !unclear(x) && smallQ(x) && hiveOf(x) === h; }).map(function (x) { return Object.assign({}, x, { ciWeak: false }); }); quick = true; }
      var H = it.length ? hdEval(it, { quick: quick }) : null;
      if (!H) return { h: h, p: -1, html: '<td colspan="4" class="muted">немає крил з точками</td>' };
      var hy = quick ? null : H.hyb, mix = !hy || hy.k === 'na' ? '—' : hy.k === 'ok' ? 'немає' : /^Сильна/.test(hy.t) ? 'сильна' : String(hy.s || '').split(/[ ,(]/)[0] || 'є';
      var p = H.inN != null && H.n ? H.inN / H.n : -1, cert = quick ? 'низька, орієнтовно' : H.n >= 30 ? 'висока' : H.n >= 10 ? 'середня' : 'низька';
      return { h: h, p: p, html: '<td><b>' + esc(raceUk(H.best.rc)) + '</b>' + (quick ? ' <span class="small muted">попередньо</span>' : '') + '</td><td class="num">' + (p >= 0 ? H.inN + ' з ' + H.n + ' <span class="small muted">(' + Math.round(100 * p) + ' %)</span>' : '—') + '</td>' +
        '<td' + (hy && hy.k !== 'ok' && hy.k !== 'na' ? ' class="warn-t"' : '') + '>' + mix + '</td><td class="small muted">' + cert + '</td>' };
    }).sort(function (a, b) { return b.p - a.p; });
    return '<div class="card hv-cmp"><h3>Сімʼї поруч</h3><div class="tbl-wrap"><table class="tbl compact"><thead><tr><th>Вулик</th><th>Найближча раса</th><th>Крил у нормі КІ</th><th>Помісь</th><th>Певність</th></tr></thead><tbody>' +
      rows.map(function (r) { return '<tr class="hv-cr" data-hsel="' + esc(r.h) + '"><th>' + esc(r.h) + '</th>' + r.html + '</tr>'; }).join('') +
      '</tbody></table></div><p class="small muted">Упорядковано за часткою крил у межах норми кубітального індексу. За крилом, без ДНК; натисніть рядок, щоб відкрити вулик.</p></div>';
  }
  function hiveList() { var s = {}; Q.items.forEach(function (it) { var h = hiveOf(it); if (h) s[h] = 1; });
    return Object.keys(s).sort(function (a, b) { return (parseFloat(a) || 0) - (parseFloat(b) || 0) || (a < b ? -1 : 1); }); }
  /* 1.40.0: скельця різних вуликів в одну расу не зводимо. Кілька вуликів - висновок окремо за кожним (таблиця вище, вкладки);
     кілька скелець без номерів - просимо вписати номери. */
  /* 1.41.0: хмельницький тип української (звіт 17, п. 3-5): чи не суперечать числа крила (КІ 2,18-2,62, ДЗ додатне 70-96 %).
     95 % інтервал КІ сімʼї має перетинатися з діапазоном типу. Не пишемо «хмельницька» і без відсотків: крило цей тип від інших не відрізняє. */
  function khmRow(E, pos) {
    var g = E && E.goe; if (!g || g.mean == null) return '';
    var h = g.n >= 2 && g.sd != null ? 1.96 * g.sd / Math.sqrt(g.n) : 0, lo = g.mean - h, hi = g.mean + h;
    var pr = pos == null ? null : Math.round(pos), ok = hi >= 2.18 && lo <= 2.62 && (pr == null || (pr >= 70 && pr <= 96));
    var why = 'Хмельницький тип української бджоли (наказ № 804/144 від 15.11.2007, за методичкою): КІ 2,18–2,62, дискоїдальне зміщення додатне у 70–96 % крил. ' +
      'У цієї проби КІ ' + fmt(g.mean, 2) + (h ? ' (95 % інтервал ' + fmt(lo, 2) + '–' + fmt(hi, 2) + ')' : '') + (pos != null ? ', ДЗ додатне у ' + Math.round(pos) + ' % крил' : '') + '. ' +
      'Крило не відрізняє цей тип від інших бджіл української: межі типу збігаються з нормою раси. Припущення лише для довідки; походження матки важить більше.';
    return '<div class="hd-r hd-ty"><span class="hd-ic">◇</span><span class="hd-k">Хмельницький тип <small class="muted">українська, КІ 2,18–2,62</small></span><span class="hd-sp"></span><b class="hd-rv">' +
      (ok ? 'числа не суперечать' : 'числа не схожі') + '</b><button type="button" class="hd-i" data-hdi="why" data-t="' + esc(why) + '" aria-label="Пояснення">i</button></div>';
  }
  function mixedHives() {
    var hs = hiveList(), sel = hs.indexOf(Q.hsel) >= 0;
    if (hs.length >= 2) return !sel;
    var sl = {}; Q.items.forEach(function (x) { if (x.manyOf) sl[x.manyOf] = sl[x.manyOf] || !!hiveOf(x); });
    var ids = Object.keys(sl); return ids.length >= 2 && ids.some(function (k) { return !sl[k]; }) && !sel;
  }
  function mixedNote() {
    var hs = hiveList();
    return '<div class="card q-mixed"><b>' + (hs.length >= 2 ? 'Висновок окремо за кожним вуликом' : 'Скельця з різних вуликів в одну расу не зводимо.') + '</b> <span class="small muted">' +
      (hs.length >= 2 ? 'Таблиця вище, подробиці на вкладці вулика.' : 'Впишіть номери вуликів у «Вулики й збереження»: висновок буде окремо за кожним.') + '</span></div>';
  }
  /* 1.41.0: результат за кожною «одиницею»: вулик (скельця з тим самим номером разом) або окреме скельце без номера.
     Без номерів вуликів результат не ховаємо: кожне скельце має свій повний висновок; номер потрібен лише, щоб обʼєднати скельця одного вулика. */
  function mixNote() {
    var o = oldAuto(Q.items); if (!o.length) return '';
    return '<div class="card callout q-mix"><p class="small"><b>' + o.length + ' ' + plural(o.length, 'крило', 'крила', 'крил') + '</b> розпізнано попередньою версією (' + esc(autoVerOf(o[0])) + '), решту - новою ' + esc(BMAuto.version) + '. Щоб не змішувати їх в одному середньому, перерахуйте. <button class="btn sm primary" type="button" id="q-recomp">Перерахувати</button></p></div>';
  }
  function unitsAll() {
    var U = hiveList().map(function (h) { return { key: 'h:' + h, label: 'Вулик ' + h, t: function (x) { return hiveOf(x) === h; } }; }), seen = {}, lone = false;
    Q.items.forEach(function (x) { if (x.demo || hiveOf(x)) return;
      if (x.manyOf) { if (seen[x.manyOf]) return; seen[x.manyOf] = 1; var id = x.manyOf; U.push({ key: 's:' + id, label: String(x.file).split(' · ')[0], hash: x.hash, t: function (y) { return y.manyOf === id && !hiveOf(y); } }); }
      else lone = true; });
    if (lone) U.push({ key: 'p', label: 'Окремі фото без номера вулика', t: function (y) { return !y.manyOf && !hiveOf(y); } });
    return U;
  }
  function unitCur(U) { var k = Q.usel; if (!U.some(function (u) { return u.key === k; })) k = Q.hsel && U.some(function (u) { return u.key === 'h:' + Q.hsel; }) ? 'h:' + Q.hsel : U[0].key; return U.filter(function (u) { return u.key === k; })[0]; }
  function unitEval(u, done) {
    var it = done.filter(u.t), quick = false;
    if (!it.length) { it = qDone().filter(function (x) { return !x.excl && !unclear(x) && smallQ(x) && u.t(x); }).map(function (x) { return Object.assign({}, x, { ciWeak: false }); }); quick = true; }
    return { n: it.length, H: it.length ? hdEval(it, { quick: quick }) : null, quick: quick, ci: stats(it.map(function (x) { return x.r && x.r.ci_goetze; })).mean };
  }
  function unitsBlock(done) {
    var U = unitsAll();
    if (U.length < 2) return hiveTabs() + summary(hiveFilter(done));
    var cu = unitCur(U);
    var rows = U.map(function (u) { var e = unitEval(u, done), H = e.H, c = H && H.c, lin = c && c.lineage[0];
      var race = !H ? '<span class="muted">' + (e.n ? 'раса не визначена' : 'немає крил з точками') + '</span>' : H.unk ? 'українським нормам не відповідає' : esc(H.hits.length > 1 ? H.hits.map(function (o) { return raceUk(o.rc); }).join(' або ') : raceUk(H.best.rc));
      return '<tr class="u-row' + (u === cu ? ' on' : '') + '" data-usel="' + esc(u.key) + '"><th>' + esc(u.label) +
        (u.hash ? ' <label class="u-hv small" onclick="event.stopPropagation()">вулик <input class="u-hvin" data-hh="' + esc(u.hash) + '" inputmode="numeric" maxlength="20" placeholder="№"></label>' : '') + '</th>' +
        '<td class="num">' + e.n + '</td><td class="num">' + (e.ci != null ? fmt(e.ci, 2) : '–') + '</td>' +   // 1.50.13: раси тут не називаємо - лише на графіку нижче

        '<td class="small">' + (lin ? 'лінія ' + esc(lin.name) : '–') + '</td></tr>'; }).join('');
    return '<div class="card u-card"><div class="tbl-wrap"><table class="tbl compact u-tbl"><thead><tr><th>Скельце / вулик</th><th>Крил</th><th>КІ</th><th>Форма</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="small muted">Натисніть рядок, щоб побачити висновок нижче. Скельця без номера вулика рахуються окремо; щоб обʼєднати скельця одного вулика, впишіть однаковий номер.</p></div>' +
      summary(done.filter(cu.t), cu.t);
  }
  function hiveFilter(done) { var h = Q.hsel; if (!h || hiveList().indexOf(h) < 0) return done; return done.filter(function (x) { return hiveOf(x) === h; }); }
  function hiveTabs() {
    var hs = hiveList(); if (!hs.length) return '';
    var cur = hs.indexOf(Q.hsel) >= 0 ? Q.hsel : '';
    return '<div class="op-tabs hv-tabs" role="tablist"><button type="button" class="ob-tab' + (!cur ? ' on' : '') + '" data-hsel="">Усі фото</button>' +
      hs.map(function (h) { return '<button type="button" class="ob-tab' + (cur === h ? ' on' : '') + '" data-hsel="' + esc(h) + '">Вулик ' + esc(h) + '</button>'; }).join('') + '</div>';
  }
  function hivePanel() {
    if (single() || !S.me) return '';
    var photos = [], seen = {};
    Q.items.forEach(function (it) { if (it.demo || seen[it.hash]) return; seen[it.hash] = 1; photos.push(it); });
    if (!photos.length) return '';
    var wn = function (h) { return Q.items.filter(function (x) { return x.hash === h && x.landmarks && !x.excl; }).length; };
    var hs = hiveList(), aps = Q.aps || null, ap = Q.ap || (aps && aps.length === 1 ? aps[0].id : '');
    var cols = Q.apCols || [], match = function (h) { return cols.filter(function (c) { return hiveNorm(c.code) === hiveNorm(h); })[0]; };
    var grp = hs.map(function (h) { var ph = photos.filter(function (p) { return hiveOf(p) === h; }), c = ap ? match(h) : null;
      return '<tr><th>Вулик ' + esc(h) + '</th><td>' + ph.length + ' фото, ' + ph.reduce(function (a, p) { return a + wn(p.hash); }, 0) + ' крил</td><td>' +
        (!ap ? '' : c ? 'сімʼя № ' + esc(c.code) + ' на пасіці' : '<span class="badge warn">нова сімʼя</span>') + '</td><td>' +
        (ap && !c ? '<input class="hv-q" data-hq="' + esc(h) + '" placeholder="Матка, необовʼязково" maxlength="120" value="' + esc((Q.hq || {})[h] || '') + '">' : '') + '</td></tr>'; }).join('');
    var none = photos.filter(function (p) { return !hiveOf(p); }).length;
    var HV_SAVE = function () { return (labUser() ? '<div class="hv-mode small"><label><input type="radio" name="hv-to" value="own"' + (Q.saveTo !== 'lab' ? ' checked' : '') + '> Моя пасіка</label> <label><input type="radio" name="hv-to" value="lab"' + (Q.saveTo === 'lab' ? ' checked' : '') + '> Лабораторне дослідження</label></div>' : '') +
      (labUser() && Q.saveTo === 'lab' ? '<div class="hv-save"><div class="g3"><div class="field"><label for="hv-cn">Для кого</label><input id="hv-cn" maxlength="190" value="' + esc(Q.labFor || '') + '" placeholder="Кафедра бджільництва"></div>' +
        '<div class="field"><label for="hv-cc">Телефон <span class="muted">(необовʼязково, бачить лише лабораторія)</span></label><input id="hv-cc" maxlength="190" value="' + esc(Q.labTel || '') + '" inputmode="tel"></div></div>' +
        '<p class="small muted">Кожен вулик стане зразком нового лабораторного замовлення. Пасіка для цього не потрібна.</p>' +
        '<button type="button" class="btn primary" id="hv-lab">Зберегти як лабораторне дослідження</button> <span class="small muted" id="hv-st"></span></div>' :
      '<div class="hv-save"><label class="small">Пасіка <select id="hv-ap">' + (aps ? (aps.length !== 1 ? '<option value="">Оберіть пасіку</option>' : '') +
          aps.map(function (a) { return '<option value="' + a.id + '"' + (String(a.id) === String(ap) ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') : '<option value="">Завантаження…</option>') + '</select></label>' +
        ' <button type="button" class="btn sm" id="hv-apadd">+ Додати пасіку</button>' +
        (Q.apAdd ? '<span class="hv-apf"><input id="hv-apn" maxlength="190" placeholder="Назва пасіки" aria-label="Назва нової пасіки"> <button type="button" class="btn sm primary" id="hv-apok">Створити</button></span>' : '') +
        (grp ? '<div class="tbl-wrap"><table class="tbl hv-g"><tbody>' + grp + '</tbody></table></div>' : '') +
        // 1.36.0: матки для всієї пачки одним списком «вулик - матка» (необовʼязково; для нових сімей).
        (ap ? '<details class="hv-ql"><summary class="small">Вставити список «вулик - матка»</summary><textarea id="hv-ql" rows="4" placeholder="12 - Карніка Тройзек, 2025&#10;14 - українська"></textarea>' +
          '<button type="button" class="btn sm" id="hv-qa">Заповнити</button> <span class="small muted" id="hv-qs">По рядку на вулик: номер, тире або двокрапка, матка. Наявним сімʼям матку змінюють у їхній картці.</span></details>' : '') +
        '<button type="button" class="btn primary" id="hv-go"' + (ap && hs.length ? '' : ' disabled') + '>Зберегти дані</button> <span class="small muted" id="hv-st">' + (hs.length ? '' : 'Щоб зберегти, впишіть номер вулика хоча б одному фото.') + '</span></div>'); };
    // 1.40.0: одне фото - один рядок: номер вулика і збереження поруч, без таблиці фото.
    var one = oneMode() && photos.length === 1;
    if (one) return '<div class="card hv hv1" id="hv"><b>Зберегти</b> <label class="small">вулик <input class="hv-in" data-hh="' + esc(photos[0].hash) + '" inputmode="numeric" maxlength="20" value="' + esc(hiveOf(photos[0])) + '" placeholder="№"></label>' +
      (hs.length ? HV_SAVE() : ' <span class="small muted">впишіть номер вулика, щоб зберегти</span>') + '</div>';
    return '<details class="card hv"' + (Q.hvOpen || hs.length ? ' open' : '') + ' id="hv"><summary><b>Вулики й збереження</b> <span class="small muted">' +
      (hs.length ? hs.length + ' ' + plural(hs.length, 'вулик', 'вулики', 'вуликів') : 'розкласти фото по вуликах') + (none ? ', без номера: ' + none + ' фото' : '') + '</span></summary>' +
      '<p class="small muted">Впишіть номер вулика біля фото (той, що на склі). Крила одного фото йдуть в один вулик. Поки не збережете, нічого не записується.</p>' +
      HV_SAVE() +
      '<div class="tbl-wrap hv-ph"><table class="tbl"><thead><tr><th><input type="checkbox" id="hv-sa" aria-label="Вибрати всі"></th><th>Фото</th><th>Крил</th><th>Вулик</th></tr></thead><tbody>' +
      photos.map(function (p) { var base = String(p.file).split(' · ')[0];
        var g = p.hiveGuess && !hiveOf(p);
        return '<tr><td><input type="checkbox" class="hv-sel" data-hh="' + esc(p.hash) + '" aria-label="Вибрати"></td><td>' + esc(base) + '</td><td class="num">' + wn(p.hash) + '</td><td class="hv-c"><input class="hv-in" data-hh="' + esc(p.hash) + '" inputmode="numeric" maxlength="20" value="' + esc(hiveOf(p)) + '" placeholder="№">' +
          (g ? ' <canvas class="hv-crop" data-hc="' + esc(p.hash) + '"></canvas><button type="button" class="btn xs" data-hok="' + esc(p.hash) + '">' + esc(p.hiveGuess) + (p.hiveSure ? '' : '?') + ' ✓</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<p class="small hv-bulk">Вибраним фото: вулик <input id="hv-bn" inputmode="numeric" maxlength="20" placeholder="№"> <button type="button" class="btn sm" id="hv-bok">Вписати</button> <span class="muted">Номера на склі немає (старі зразки)? Впишіть вручну.</span></p>' +
      (photos.some(function (p) { return p.hiveGuess && !hiveOf(p); }) ? '<p class="small"><button type="button" class="btn sm" id="hv-all">Підтвердити всі запропоновані номери</button> <span class="muted">Номер прочитано з фото; звірте з вирізаним підписом.</span></p>' : '') +
      '</details>';
  }
  function hiveBind(host) {
    var hv = qs('#hv', host); if (!hv) return;
    hv.addEventListener('toggle', function () { Q.hvOpen = hv.open; });
    var sa = qs('#hv-sa', hv); if (sa) sa.addEventListener('change', function () { qsa('.hv-sel', hv).forEach(function (c) { c.checked = sa.checked; }); });
    var bok = qs('#hv-bok', hv); if (bok) bok.addEventListener('click', function () { var v = String(qs('#hv-bn', hv).value || '').trim(), L = qsa('.hv-sel', hv).filter(function (c) { return c.checked; });
      if (!v || !L.length) return toast(!v ? 'Впишіть номер вулика' : 'Позначте фото', true); Q.hive = Q.hive || {}; L.forEach(function (c) { Q.hive[c.getAttribute('data-hh')] = v; }); qSave(); render(); toast('Вулик ' + v + ': ' + L.length + ' фото'); });
    if (!Q.aps && !Q.apsLoading) { Q.apsLoading = true; BMApi.get('/apiaries').then(function (d) { Q.aps = d.items || []; Q.apsLoading = false;
      if (!Q.ap && Q.aps.length === 1) Q.ap = Q.aps[0].id; hiveCols().then(render); }).catch(function () { Q.apsLoading = false; Q.aps = []; }); }
    qsa('.hv-in', hv).forEach(function (x) { x.addEventListener('change', function () { Q.hive = Q.hive || {}; var v = x.value.trim(); if (v) Q.hive[x.getAttribute('data-hh')] = v; else delete Q.hive[x.getAttribute('data-hh')]; qSave(); render(); }); });
    var setH = function (h, v) { Q.hive = Q.hive || {}; Q.hive[h] = v; };
    qsa('[data-hok]', hv).forEach(function (x) { var h = x.getAttribute('data-hok'), it = Q.items.filter(function (q) { return q.hash === h; })[0]; x.addEventListener('click', function () { setH(h, it.hiveGuess); qSave(); render(); }); });
    qsa('canvas[data-hc]', hv).forEach(function (c) { var it = Q.items.filter(function (q) { return q.hash === c.getAttribute('data-hc'); })[0]; if (it) hiveCrop(c, it); });
    var ha = qs('#hv-all', hv); if (ha) ha.addEventListener('click', function () { Q.items.forEach(function (q) { if (q.hiveGuess && !hiveOf(q)) setH(q.hash, q.hiveGuess); }); qSave(); render(); });
    setTimeout(hiveRead, 300);
    qsa('.hv-q', hv).forEach(function (x) { x.addEventListener('input', function () { Q.hq = Q.hq || {}; Q.hq[x.getAttribute('data-hq')] = x.value; }); });
    var qa = qs('#hv-qa', hv); if (qa) qa.addEventListener('click', function () {
      var hsN = {}; hiveList().forEach(function (h) { hsN[hiveNorm(h)] = h; }); var ok = 0, miss = [];
      String(qs('#hv-ql', hv).value || '').split(/\r?\n/).forEach(function (ln) { var m = ln.match(/^\s*([^\s\-–—:;,\t]+)\s*[\-–—:;,\t]\s*(.+?)\s*$/); if (!m) return;
        var h = hsN[hiveNorm(m[1])]; if (!h) { miss.push(m[1]); return; } Q.hq = Q.hq || {}; Q.hq[h] = m[2].slice(0, 120); ok++; });
      qSave(); render(); toast('Заповнено маток: ' + ok + (miss.length ? '. Немає таких вуликів: ' + miss.join(', ') : ''), !!miss.length && !ok); });
    var sel = qs('#hv-ap', hv); if (sel) sel.addEventListener('change', function () { Q.ap = sel.value; hiveCols().then(render); });
    // 1.40.0: куди зберігати - своя пасіка або лабораторне дослідження (для когось, без пасіки).
    qsa('input[name="hv-to"]', hv).forEach(function (r) { r.addEventListener('change', function () { Q.saveTo = r.value; Q.hvOpen = true; render(); }); });
    var cn = qs('#hv-cn', hv); if (cn) cn.addEventListener('input', function () { Q.labFor = cn.value; });
    var cc = qs('#hv-cc', hv); if (cc) cc.addEventListener('input', function () { Q.labTel = cc.value; });
    var lb = qs('#hv-lab', hv); if (lb) lb.addEventListener('click', function () { lb.disabled = true; labSave(qs('#hv-st', hv)).then(function () { lb.disabled = false; }, function (e) { lb.disabled = false; fail(e); }); });
    var aa = qs('#hv-apadd', hv); if (aa) aa.addEventListener('click', function () { Q.apAdd = !Q.apAdd; Q.hvOpen = true; render(); var n = qs('#hv-apn'); if (n) n.focus(); });
    var ao = qs('#hv-apok', hv); if (ao) ao.addEventListener('click', function () { var nm = String((qs('#hv-apn', hv) || {}).value || '').trim(); if (!nm) return toast('Впишіть назву пасіки', true);
      ao.disabled = true; BMApi.post('/apiaries', { name: nm }).then(function (r) { Q.aps = (Q.aps || []).concat([r.item]); Q.ap = String(r.item.id); Q.apAdd = false; Q.apCols = []; toast('Пасіку створено й вибрано'); return hiveCols(); }).then(render, function (e) { ao.disabled = false; fail(e); }); });
    var go = qs('#hv-go', hv); if (go) go.addEventListener('click', function () { go.disabled = true; hiveSave(qs('#hv-st', hv)).then(function () { go.disabled = false; }, function (e) { go.disabled = false; fail(e); }); });
  }
  /* Номер вулика з фото (number.js 0.1.0 у фоновому потоці): раз на фото, коли решта обробки вже закінчилась.
     known - номери сімей вибраної пасіки й уже вписані номери. Номер лише пропонуємо; підтверджує людина. */
  var NUMW = null;
  function hiveRead() {
    if (Q.numBusy || !S.me || single() || !window.Worker) return;
    if (Q.items.some(function (x) { return x.st === 'run' || x.st === 'wait' || x.st === 'manyq'; })) return;
    var seen = {}, todo = Q.items.filter(function (x) { if (x.demo || x.bad || !x.blob || seen[x.hash] || x.numTried) return false; seen[x.hash] = 1; return !hiveOf(x); })[0];
    if (!todo) return;
    var b = document.body, wu = b.getAttribute('data-numworker'), mu = b.getAttribute('data-number'); if (!wu || !mu) return;
    Q.numBusy = true;
    var known = (Q.apCols || []).map(function (c) { return String(c.code); }).concat(hiveList()).filter(function (v, i, a) { return v && a.indexOf(v) === i; });
    var done = function (r) { Q.numBusy = false; Q.items.forEach(function (x) { if (x.hash !== todo.hash) return; x.numTried = true;
        var l = r && r.labels && r.labels[0]; if (l) { x.hiveGuess = String(l.number); x.hiveSure = !!l.read; x.hiveBox = l.box; } });
      render(); setTimeout(hiveRead, 50); };
    loadImage(todo.src).then(function (img) {
      // number.js 0.1.1: досить 2560 пікс. по довшій стороні (оригінали 8160×4592 інакше займають ~150 МБ); box перераховуємо назад.
      var nk = Math.min(1, 2560 / Math.max(img.naturalWidth, img.naturalHeight));
      var c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * nk); c.height = Math.round(img.naturalHeight * nk); var g = c.getContext('2d'); g.drawImage(img, 0, 0, c.width, c.height);
      var id = g.getImageData(0, 0, c.width, c.height); c.width = c.height = 1;
      if (nk < 1) { var d0 = done; done = function (r) { if (r && r.labels) r.labels.forEach(function (l) { if (l.box) l.box = l.box.map(function (v) { return v / nk; }); }); d0(r); }; }
      if (!NUMW) NUMW = new Worker(wu);
      var t = setTimeout(function () { NUMW.terminate(); NUMW = null; done(null); }, 15000);
      NUMW.onmessage = function (e) { clearTimeout(t); done(e.data && e.data.result); };
      NUMW.onerror = function () { clearTimeout(t); NUMW = null; done(null); };
      NUMW.postMessage({ id: todo.id, url: new URL(mu, location.href).href, image: id, known: known }, [id.data.buffer]);
    }).catch(function () { done(null); });
  }
  /* Вирізаний підпис (box) поруч із запропонованим номером, щоб людина порівняла очима. */
  function hiveCrop(cv, it) {
    loadImage(it.src).then(function (img) { var b = it.hiveBox; if (!b) return; var pd = 6, x0 = Math.max(0, b[0] - pd), y0 = Math.max(0, b[1] - pd), w = Math.min(img.naturalWidth, b[2] + pd) - x0, h = Math.min(img.naturalHeight, b[3] + pd) - y0;
      var k = Math.min(1, 34 / h, 90 / w); cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k)); cv.getContext('2d').drawImage(img, x0, y0, w, h, 0, 0, cv.width, cv.height); });
  }
  function hiveCols() { if (!Q.ap) { Q.apCols = []; return Promise.resolve(); }
    return BMApi.get('/apiaries/' + Q.ap + '/colonies').then(function (d) { Q.apCols = d.items || []; }, function () { Q.apCols = []; }); }
  /* Мініатюра крила для сервера: для крила зі скельця - рамка навколо 19 точок (або навколо знайденої ділянки), інакше все фото. */
  function hiveThumb(it) {
    return loadImage(it.src).then(function (img) {
      var W = img.naturalWidth, H = img.naturalHeight, box = null;
      if (it.manyOf) {
        var P = (it.landmarks || []).filter(Boolean);
        if (P.length >= 3) { var xs = P.map(function (p) { return p[0]; }), ys = P.map(function (p) { return p[1]; }); box = [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)]; }
        else if (it.cand && it.cand.lengthPx) { var L = it.cand.lengthPx; box = [it.cand.cx - 0.6 * L, it.cand.cy - 0.35 * L, it.cand.cx + 0.6 * L, it.cand.cy + 0.35 * L]; }
        if (box) { var pd = 0.12 * Math.max(box[2] - box[0], box[3] - box[1]); box = [Math.max(0, box[0] - pd), Math.max(0, box[1] - pd), Math.min(W, box[2] + pd), Math.min(H, box[3] + pd)].map(function (v) { return Math.round(v * 10) / 10; }); }
      }
      var b = box || [0, 0, W, H], cw = b[2] - b[0], ch = b[3] - b[1], k = Math.min(1, 480 / Math.max(cw, ch));
      var cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(cw * k)); cv.height = Math.max(1, Math.round(ch * k));
      cv.getContext('2d').drawImage(img, b[0], b[1], cw, ch, 0, 0, cv.width, cv.height);
      return new Promise(function (r) { cv.toBlob(r, 'image/webp', 0.82); }).then(function (t) { return { thumb: t, box: box, W: W, H: H }; });
    });
  }
  /* 1.50.10: вхід закінчився або токен сторінки застарів, а фото й точки вже на сторінці. Не перезавантажуємо і нічого не губимо:
     спершу тихо беремо новий токен; якщо вхід справді закінчився - «Увійти через Google» у новій вкладці, а тут чекаємо й повторюємо самі. */
  function authErr(e) { return e && (e.status === 401 || (e.status === 403 && e.code === 'csrf')); }
  function reauth(st, retry) {
    var uid = S.me && +S.me.id, alive = function () { return BMApi.get('/me').then(function (d) { return !!(d && d.user && (!uid || +d.user.id === uid)); }, function () { return false; }); };
    return alive().then(function (ok) {
      if (ok) return retry();
      if (!st) return toast('Вхід закінчився. Увійдіть ще раз - фото й точки на сторінці не зникнуть.');
      st.innerHTML = '<span class="warn-t">Вхід закінчився, тому ще не збережено.</span> Фото й точки на місці. <a class="btn sm" target="_blank" rel="opener" href="' + BMApi.base + 'auth/google?back=tab">Увійти через Google</a> <span class="muted">у новій вкладці; після входу збережемо самі.</span>';
      var t0 = Date.now(), tick = function () {
        if (!st.isConnected || Date.now() - t0 > 900000) return;
        alive().then(function (ok) { if (ok) { st.textContent = 'Вхід поновлено, зберігаю…'; retry(); } else setTimeout(tick, 3000); });
      }; setTimeout(tick, 3000);
    });
  }
  function hiveSave(st) {
    var groups = {}, say = function (t) { if (st) st.textContent = t; };
    Q.items.forEach(function (it) { var h = hiveOf(it); if (!h || it.bad || it.demo || it.excl) return; if (!it.landmarks && !it.manyOf) return; (groups[h] = groups[h] || []).push(it); });
    var hs = Object.keys(groups); if (!hs.length) return Promise.resolve(say('Немає крил із номером вулика.'));
    // 1.50.10: повтор після повторного входу не дублює вже збережені вулики.
    var done0 = Q.svDone = Q.svDone || {}, made = Object.keys(done0).map(function (h) { return done0[h]; }), day = localDay(), skip = 0;
    hs = hs.filter(function (h) { return !done0[h]; });
    return hs.reduce(function (pr, h, gi) {
      return pr.then(function () {
        var c = (Q.apCols || []).filter(function (x) { return hiveNorm(x.code) === hiveNorm(h); })[0];
        say('Вулик ' + h + ' (' + (gi + 1) + ' з ' + hs.length + ')…');
        var colP = c ? Promise.resolve(c) : BMApi.post('/colonies', { apiary_id: Q.ap, code: h, queen: (Q.hq || {})[h] || '', allow_same_code: 1 }).then(function (r) { Q.apCols.push(r.item); return r.item; });
        return colP.then(function (col) {
          return BMApi.post('/samples', { colony_id: col.id, purpose: 'O', date: day, code: 'UA-' + day.replace(/-/g, '') + '-' + String(h).replace(/\W+/g, '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase() });
        }).then(function (r) {
          var sid = r.item ? r.item.id : r.id; made.push({ h: h, id: sid, n: 0 });
          var m = made[made.length - 1]; return wingsUp(sid, groups[h], h, say, m, function () { skip++; }).then(function () { done0[h] = m; });
        });
      });
    }, Promise.resolve()).then(function () {
      say('Збережено: ' + made.map(function (m) { return 'вулик ' + m.h + ' (' + m.n + ' крил)'; }).join(', ') + (skip ? '; не вдалося: ' + skip : '') + '.');
      st.insertAdjacentHTML('afterend', '<p class="small">' + made.map(function (m) { return '<a href="#/sample/' + m.id + '/result">Вулик ' + esc(m.h) + '</a>'; }).join(' · ') + '</p>');
      toast('Дані збережено в кабінет'); setTimeout(qMarkSaved, 0);
    });
  }
  function labUser() { return ['scientist', 'expert', 'admin'].indexOf(role()) >= 0; }
  function hiveGroups() { var groups = {}; Q.items.forEach(function (it) { var h = hiveOf(it); if (!h || it.bad || it.demo || it.excl) return; if (!it.landmarks && !it.manyOf) return; (groups[h] = groups[h] || []).push(it); }); return groups; }
  /* 1.40.0: «Лабораторне дослідження» - нове замовлення лабораторії (як «Замовлення → + Нове»), зразок на вулик, крила - у зразки. */
  function labSave(st) {
    var say = function (t) { if (st) st.textContent = t; }, groups = hiveGroups(), hs = Object.keys(groups), made = [], skip = 0;
    var nm = String(Q.labFor || '').trim(); if (nm.length < 2) { say('Впишіть, для кого дослідження.'); return Promise.resolve(); }
    if (!hs.length) { say('Немає крил із номером вулика.'); return Promise.resolve(); }
    // 1.41.0: у лабораторне дослідження йдуть лише крила з підтвердженими точками.
    var unc = 0; hs.forEach(function (h) { var L = groups[h].filter(function (x) { return x.conf && !x.conf.skip; }); unc += groups[h].length - L.length; groups[h] = L; });
    hs = hs.filter(function (h) { return groups[h].length; });
    if (!hs.length) { say('Спершу перевірте точки: кнопка «Перевірити» вгорі. У лабораторне дослідження йдуть лише підтверджені крила.'); return Promise.resolve(); }
    if (unc) toast('Не підтверджено ' + unc + ' ' + plural(unc, 'крило', 'крила', 'крил') + ': їх не додано');
    say('Створюю замовлення…');
    return BMApi.post('/orders/lab', { client_name: nm, client_contact: String(Q.labTel || '').trim(), purpose: 'O', how: 'brought', samples: hs.map(function (h) { return { mark: h }; }) }).then(function (r) {
      // Фото крил у зразок замовлення додає виконавець: беремо дослідження собі (те саме, що «Взяти собі»).
      return BMApi.post('/orders/' + r.id + '/assign', { scientist_id: S.me.id }).then(function () { return BMApi.get('/orders/' + r.id); }).then(function (d) {
        var fams = (d.order && d.order.families) || d.families || [];
        return hs.reduce(function (pr, h, gi) { return pr.then(function () {
          var f = fams.filter(function (x) { return String(x.colony || (x.received && x.received.hive) || '') === String(h); })[0] || fams[gi];
          var sid = f && (f.sample_id || f.id); if (!sid) { skip += groups[h].length; return; }
          made.push({ h: h, id: sid, n: 0 }); say('Вулик ' + h + ' (' + (gi + 1) + ' з ' + hs.length + ')…');
          return wingsUp(sid, groups[h], h, say, made[made.length - 1], function () { skip++; });
        }); }, Promise.resolve()).then(function () {
          say('Збережено в замовлення ' + (r.code || '') + ': ' + made.map(function (m) { return 'вулик ' + m.h + ' (' + m.n + ' крил)'; }).join(', ') + (skip ? '; не вдалося: ' + skip : '') + '.');
          st.insertAdjacentHTML('afterend', '<p class="small"><a href="#/orders/' + r.id + '">Відкрити замовлення ' + esc(r.code || '') + '</a></p>');
          toast('Лабораторне дослідження збережено'); setTimeout(qMarkSaved, 0);
        });
      });
    });
  }
  function wingsUp(sid, list, h, say, m, bad) {
          return list.reduce(function (p2, it, k) {
            return p2.then(function () {
              say('Вулик ' + h + ': крило ' + (k + 1) + ' з ' + list.length);
              return hiveThumb(it).then(function (t) {
                var fd = new FormData(), base = String(it.file).split(' · ')[0];
                fd.append('thumb', t.thumb, 'thumb.webp'); fd.append('sha256', it.hash); fd.append('width', t.W); fd.append('height', t.H); fd.append('mime', (it.blob && it.blob.type) || 'image/jpeg');
                fd.append('orig_name', base); fd.append('rel_path', it.rel || ''); fd.append('side', 'R'); fd.append('px_per_mm', Q.ppm || '');
                if (it.manyOf && t.box) fd.append('frame', JSON.stringify({ n: parseInt(String(it.wlabel || '').replace(/\D+/g, ''), 10) || (k + 1), box: t.box }));
                if (it.landmarks) { fd.append('landmarks', JSON.stringify(it.landmarks.map(function (p) { return p ? [+(+p[0]).toFixed(2), +(+p[1]).toFixed(2)] : null; })));
                  fd.append('lm_source', it.st === 'check' ? 'check' : 'auto'); var asp = BMWing.aspStr(it.asp); if (asp) fd.append('aspect_fix', asp); }
                return BMApi.upload('/samples/' + sid + '/wings', fd).then(function () { m.n++; }, bad);
              });
            });
          }, Promise.resolve());
  }
  /* 1.42.1: помилка в показі результату не має зупиняти розпізнавання й екран (так було з фото 1000033017):
     ловимо її, пишемо коротко, а обробка йде далі. */
  function render() {
    // 1.44.0 (Євген, телефон: «постійно перекидає наліво»): перемальовування таблиць скидало прокрутку вбік до лівого краю.
    // Запамʼятовуємо прокрутку кожного блоку, що прокручується вбік, і сторінки, та повертаємо після перемальовування.
    var host0 = qs('#q-out'), keep = [], sx = window.scrollX, sy = window.scrollY;
    if (host0) qsa('*', host0).forEach(function (el) { if (el.scrollLeft > 0) keep.push([el.className + '|' + (el.getAttribute('data-sl') || el.id || ''), el.scrollLeft]); });
    try { renderQ(); } catch (e) {
      try { console.error('render', e); var host = qs('#q-out'); if (host && !qs('.q-rerr', host)) host.insertAdjacentHTML('afterbegin', '<div class="card callout warn q-rerr"><p class="small">Не вдалося показати частину результату. Розпізнавання триває; оновіть сторінку, щоб побачити все.</p></div>'); } catch (e2) {}
    }
    if (keep.length && host0) { var seen = {}; qsa('*', host0).forEach(function (el) { var k = el.className + '|' + (el.getAttribute('data-sl') || el.id || ''); keep.forEach(function (kv) { if (kv[0] === k && !seen[k]) { seen[k] = 1; el.scrollLeft = kv[1]; } }); }); }
    if (window.scrollX !== sx || Math.abs(window.scrollY - sy) > 2) window.scrollTo(sx, sy);
  }
  function renderQ() {
    var host = qs('#q-out');
    if (!host) return;
    qSave();
    var st = qs('#q-start'); if (st) st.hidden = !!Q.items.length; // після першого фото велика зона ховається
    if (!Q.items.length) { host.innerHTML = ''; return; }
    colonySync();
    var done = qUsed(), gate = ckGate(), busyQ = Q.items.some(function (x) { return x.st === 'run' || x.st === 'wait'; });
    // 1.50.14 (Євген: скельце «0 з 5», «сиджу, чекаю»): нічого не пораховано - фото скельця з К1…К5 видно одразу, без розкривання рядка.
    if (!done.length && !busyQ && Q.openSl == null) { var G0 = slideGroups(); if (G0.length) Q.openSl = G0[0].id; }
    host.innerHTML =
      '<div class="q-head"><h2>' + L('Результат', 'Results') + '</h2><div class="q-add">' +
      (single() ? '<label for="q-file" class="btn sm primary">Інше фото</label>' :
      '<label for="q-file" class="btn sm primary">' + L('+ Додати фото', '+ Add photos') + '</label><label for="q-dir" class="btn sm">' + L('+ Папка', '+ Folder') + '</label>') +
      '<button class="btn sm danger" id="q-clear">' + L('Очистити', 'Clear') + '</button></div></div>' +
      (gate ? progress() + gateCard(gate) + hivePanel() + mapsBlock() :
      progress() + mixNote() + (single() && oneMode() ? (ckList().some(function (x) { return !x.conf; }) ? checkBar() : '') + oneCard() + unitsBlock(done) : saveBar() + checkBar() + (oneMode() ? oneCard() : '') + unitsBlock(done) + (done.length ? hivePanel() : '') + (oneMode() ? '' : wingsBox(done))) + mapsBlock() + qWhen(done) + statsBox()) +
      // 1.46.0: примітка для гостя вже є вгорі сторінки - тут не повторюємо.

      (done.length && !single() && !gate ? '<div class="card q-exp"><span class="q1-acts" style="display:inline-flex">' + expBtn() + '</span> <b>' + L('Також:', 'Also:') + '</b> ' +
        '<button class="btn sm primary" id="q-xlsx">' + L('Excel за методикою', 'Excel (methodology template)') + '</button>' +
        '<button class="btn sm" id="q-csv">' + L('Координати CSV', 'Coordinates CSV') + '</button><button class="btn sm" id="q-tps">' + L('Координати TPS', 'Coordinates TPS') + '</button>' +
        '<span class="small muted">' + L('Excel: аркуші шаблону методики 09 і класифікація. CSV: формат бази крил Європи (Oleksa 2023). TPS: IdentiFly, tpsDig, MorphoJ.',
          'Excel: sheets of the BeeMorf methodology 09 template plus classification. CSV: format of the European wing database (Oleksa et al. 2023). TPS: IdentiFly, tpsDig, MorphoJ.') + '</span></div>' : '');
    qsa('canvas.q-map', host).forEach(drawMap);
    if (!busyQ && !done.length && !gate) setTimeout(nextStep, 0);   // 1.50.15: і для гостя
    // 1.40.0: таблиця скелець - одне відкрите; рамка на фото або вирізка - одразу правка цього крила.
    qsa('[data-sl]', host).forEach(function (t) { t.addEventListener('click', function () { var id = +t.getAttribute('data-sl'); Q.openSl = Q.openSl === id ? null : id; render(); }); });
    qsa('[data-gsort]', host).forEach(function (t) { t.addEventListener('click', function () { Q.gSort = t.getAttribute('data-gsort'); render(); }); });
    qsa('[data-gf]', host).forEach(function (t) { t.addEventListener('click', function () { Q.gFilt = t.getAttribute('data-gf'); render(); }); });
    qsa('canvas.slc-cv', host).forEach(function (c) { var it = Q.items.filter(function (x) { return x.id === +c.getAttribute('data-c'); })[0]; if (it) drawCrop(c, it); });
    qsa('.slp-map canvas.q-map', host).forEach(function (cv) { cv.addEventListener('click', function (e) {
      var r = cv.getBoundingClientRect(), px = (e.clientX - r.left) * cv.width / r.width, py = (e.clientY - r.top) * cv.height / r.height;
      var hit = (cv._hit || []).filter(function (h) { var P = h.poly, inside = false; for (var i = 0, j = P.length - 1; i < P.length; j = i++) { if ((P[i][1] > py) !== (P[j][1] > py) && px < (P[j][0] - P[i][0]) * (py - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) inside = !inside; } return inside; })[0];
      if (hit) openFix(hit.id); }); });
    hiveBind(host);
    // 1.36.0: чек вимог до фото - за іконкою «!» біля статусу, а не рядком під кожним фото.
    qsa('[data-chk]', host).forEach(function (t) { t.addEventListener('click', function (e) { e.stopPropagation(); var it = Q.items.filter(function (x) { return String(x.id) === t.getAttribute('data-chk'); })[0]; if (!it) return;
      var q = qual(it), ms = stMsgs(it);
      alertBox('Вимоги до фото: ' + it.file, '<p><b>Швидка перевірка:</b> у середнє й висновок про расу це крило не входить.</p>' + (q.text && !ms.length ? '<p>' + esc(q.text) + '</p>' : msgList(ms)) +
        (q.checks && q.checks.length ? '<ul class="q-chkl">' + q.checks.map(function (c) { return '<li class="' + (c.pass ? 'ok-t' : 'bad-t') + '">' + esc(chkLine(c)) + '</li>'; }).join('') + '</ul>' : '') +
        '<p class="small muted">Можна поправити точки кнопкою «Виправити точки» або сфотографувати крило ще раз.</p>'); }); });
    qsa('[data-grp]', host).forEach(function (t) { t.addEventListener('click', function (e) { e.stopPropagation(); var k = t.getAttribute('data-grp'); var was = gOpen(+k); Q.openG = Q.openG || {}; Q.openG[k] = !was; render(); }); });
    qsa('[data-usel]', host).forEach(function (t) { t.addEventListener('click', function () { Q.usel = t.getAttribute('data-usel'); render(); }); });
    qsa('.u-hvin', host).forEach(function (x) { x.addEventListener('click', function (e) { e.stopPropagation(); }); x.addEventListener('change', function () { var v = x.value.trim(); if (!v) return; Q.hive = Q.hive || {}; Q.hive[x.getAttribute('data-hh')] = v; Q.usel = 'h:' + v; qSave(); render(); }); });
    qsa('[data-hsel]', host).forEach(function (t) { t.addEventListener('click', function () { Q.hsel = t.getAttribute('data-hsel'); render(); }); });
    Q.items.forEach(function (it) {
      var m = qs('canvas.q-mini[data-t="' + it.id + '"]', host); if (m) figure(m, it, 96);
      var f = qs('canvas.q-fig[data-t="' + it.id + '"]', host); if (f) figure(f, it, 420);
    });
    var byId = function (id) { return Q.items.filter(function (x) { return x.id === +id; })[0]; };
    qsa('[data-excl]', host).forEach(function (a) { a.addEventListener('click', function () { var it = Q.items.filter(function (x) { return x.id === +a.getAttribute('data-excl'); })[0]; if (it) { it.excl = 'other'; render(); } }); });
    qsa('[data-incl]', host).forEach(function (a) { a.addEventListener('click', function () { var it = Q.items.filter(function (x) { return x.id === +a.getAttribute('data-incl'); })[0]; if (it) { if (AUTO_EX[it.excl]) it.keepFam = true; it.excl = null; render(); } }); });
    qsa('[data-many]', host).forEach(function (a) { a.addEventListener('click', function (e) { e.stopPropagation(); runMany(byId(a.getAttribute('data-many'))); }); });
    var ms = qs('#q-many-stop', host); if (ms) ms.addEventListener('click', function (e) { e.stopPropagation(); if (manyCancel) manyCancel(); });
    var mk2 = qs('#q-many-skip', host); if (mk2) mk2.addEventListener('click', function (e) { e.stopPropagation(); if (manySkip) { manySkip(); mk2.hidden = true; } });
    qsa('[data-q]', host).forEach(function (a) { a.addEventListener('click', function (e) { e.stopPropagation(); openFix(+a.getAttribute('data-q')); }); });
    qsa('[data-z]', host).forEach(function (a) { a.addEventListener('click', function (e) { e.stopPropagation(); zoomFig(byId(a.getAttribute('data-z'))); }); });
    qsa('canvas[data-t]', host).forEach(function (c) { c.addEventListener('click', function (e) { e.stopPropagation(); var it = byId(c.getAttribute('data-t')); if (it && it.landmarks) zoomFig(it); }); });
    qsa('tr[data-row]', host).forEach(function (tr) { tr.addEventListener('click', function () { var id = tr.getAttribute('data-row'); Q.open[id] = !Q.open[id]; render(); }); });
    b0('q-xycopy', function () {
      var used = qUsed(), hd = ['file', 'image_width_px', 'image_height_px', 'scale_px_per_mm'];
      for (var i = 1; i <= BMWing.N; i++) hd.push('x' + i, 'y' + i);
      var rows = [hd.join('\t')].concat(used.map(function (x) { var o = xyCols(x); return [x.file, o.image_width_px, o.image_height_px, o.scale_px_per_mm].concat(x.landmarks.map(function (p, i) { return o['x' + (i + 1)] + '\t' + o['y' + (i + 1)]; })).join('\t'); }));
      navigator.clipboard.writeText(rows.join('\n')).then(function () { toast('Скопійовано: вставте в Excel'); }, function () { toast('Не вдалося скопіювати'); });
    });
    qsa('[data-tab]', host).forEach(function (t) { t.addEventListener('click', function (e) { e.preventDefault(); var k = t.getAttribute('data-tab'); Q.tab = Q.tab === k ? null : k; render(); }); });
    function b0(id, fn) { var el = qs('#' + id, host); if (el) el.addEventListener('click', fn); }
    function b(id, fn) { var el = qs('#' + id, host); if (el) el.addEventListener('click', fn); }
    b('q-full', function () { Q.full = !Q.full; render(); });
    b('q-ack', function () { Q.ack = true; render(); });
    b('q-recomp', function () { qRecompute(); });
    b('q-nostat', function () { lsSet('bm-nostats', statOff() ? null : '1'); Q.statSig = null; render(); });
    statsKick();
    var base = function () { return (Q.sample || 'beemorf').replace(/[^\w.-]+/g, '_'); };
    b('q-xlsx', function () { download(base() + '.xlsx', '', BMXlsx.build(methodSheets())); });
    b('q-tps', function () {
      download(base() + '.tps', 'text/plain', BMWing.toTps(qUsed().map(function (x) { return { landmarks: mL(x), height: mH(x), file: x.file, pxPerMm: parseFloat(Q.ppm) || null }; })));
    });
    b('q-csv', function () { download(base() + '-raw-coordinates.csv', 'text/csv', BMWing.toCsv(qUsed().map(function (x) { return { landmarks: mL(x), height: mH(x), file: x.file }; }))); });
    b('q-stop', function () { Q.items.forEach(function (x) { if (x.st === 'wait') x.st = 'stop'; }); render(); });
    b('q-go', function () { Q.items.forEach(function (x) { if (x.st === 'stop') x.st = 'wait'; }); render(); run(); });
    var drop = function (pred) {
      var gone = Q.items.filter(pred);
      Q.items = Q.items.filter(function (x) { return !pred(x); });
      // Кілька крил одного скельця мають спільне фото: звільняємо його, лише коли воно більше нікому не потрібне.
      gone.forEach(function (x) { delete Q.open[x.id]; if (!x.demo && !Q.items.some(function (y) { return y.src === x.src; })) URL.revokeObjectURL(x.src); });
      if (!Q.items.length) BMApi.workDel('quick');
      render();
    };
    qsa('[data-delmany]').forEach(function (el) { el.addEventListener('click', function (e) { e.stopPropagation(); var ids = el.getAttribute('data-delmany').split(','); drop(function (x) { return ids.indexOf(String(x.id)) >= 0; }); }); });
    qsa('[data-del]').forEach(function (el) { el.addEventListener('click', function (e) { e.stopPropagation(); var id = el.getAttribute('data-del'); drop(function (x) { return String(x.id) === id; }); }); });
    b('q-delbad', function () { drop(function (x) { return x.bad || x.st === 'need'; }); });
    qsa('[data-ck]', host).forEach(function (el) { el.addEventListener('click', function (e) { e.stopPropagation(); var v = el.getAttribute('data-ck'); openCheck(v ? +v : null); }); });
    b('q-save', openSave);
    b('q-clear', function () {
      // 1.44.1: з кількістю й тим, що фото зберігались лише на цьому пристрої.
      var nPh = {}; Q.items.forEach(function (x) { if (!x.demo) nPh[x.hash || x.file] = 1; }); var np = Object.keys(nPh).length;
      if (!window.confirm(L((qUnsaved() ? 'Результати НЕ збережено (кнопка «Зберегти»). ' : 'Результати збережено в кабінет. ') + 'Стерти ' + np + ' ' + plural(np, 'фото', 'фото', 'фото') + ' і ' + Q.items.length + ' ' + plural(Q.items.length, 'крило', 'крила', 'крил') + ' з цього пристрою? Фото зберігаються лише тут, повернути їх не вийде.', 'Erase all photos and wings from this device?'))) return;
      Q.items.forEach(function (x) { if (!x.demo) URL.revokeObjectURL(x.src); });
      Q.items = []; Q.maps = {}; Q.hive = {}; Q.hsel = ''; Q.hq = {}; BMApi.workDel('quick'); Q.run = null; Q.statSig = null; Q.at = null; qs('#q-edit').innerHTML = ''; render();
    });
  }

  /*
   * Малюнок крила з тим, що виміряно: 19 пронумерованих точок, жилки a (2–4) і b (1–2)
   * кубітального індексу, побудова дискоїдального зміщення (лінія 19–7, перпендикуляр через 3, точка 5).
   * Той самий малюнок зберігається в PNG з підписом значень.
   */
  var imgCache = {};
  /* Для мініатюр тримаємо зменшену копію (до 400 px), а не повне фото: 200 фото по 6 Мп у пам'яті - це гігабайти.
     Повне фото відкривається лише для великого перегляду й PNG. */
  function withImg(src, fn, full) {
    var wrap = function (im, c) { return { c: c || im, src: src, naturalWidth: im.naturalWidth, naturalHeight: im.naturalHeight }; };
    if (full) return loadImage(src).then(function (img) { fn(wrap(img)); }).catch(function () {});
    if (imgCache[src]) return fn(imgCache[src]);
    loadImage(src).then(function (img) {
      var s = Math.min(1, THUMB / img.naturalWidth), c = img;
      if (s < 1) { c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); }
      imgCache[src] = wrap(img, c); fn(imgCache[src]);
    }).catch(function () {});
  }
  function withFull(src, fn) { return withImg(src, fn, true); }
  var THUMB = 400; // ширина зменшеної копії: мініатюри в списку 96 px (192 на екрані з подвійною щільністю)
  function figure(c, it, cssW, legend) {
    (cssW * Math.min(window.devicePixelRatio || 1, 2) > THUMB ? withFull : withImg)(it.src, function (img) {
      var dpr = Math.min(window.devicePixelRatio || 1, 2), W = img.naturalWidth, H = img.naturalHeight;
      var s = Math.min(1, cssW * dpr / W), leg = legend ? Math.round(64 * Math.max(1, s * W / 900)) : 0;
      c.width = Math.round(W * s); c.height = Math.round(H * s) + leg;
      var x = c.getContext('2d'), k = Math.max(1, c.width / 600);
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height);
      // 1.40.0: мініатюра - як затверджено в 1.38.0: фото під легким сірим фільтром, точки - білі проколи, без ліній і номерів.
      if (!legend && it.landmarks) x.filter = 'grayscale(1) brightness(0.72) contrast(1.1)';
      x.drawImage(img.c, 0, 0, W * s, H * s); x.filter = 'none';
      var LM = it.landmarks, r = it.r; // не L: L() - переклад
      if (!LM) return;
      if (!legend) { var bd = (it.iss && it.st !== 'fixed' && !it.demo) ? it.iss.pts : [], rr = 1.3 * k;
        LM.forEach(function (p, i) { if (p) window.BMDot(x, p[0] * s, p[1] * s, rr, i, bd.indexOf(i) >= 0); });
        return; }
      var rd = it.asp ? BMWing.compute(LM) : r; // побудову ДЗ малюємо в координатах фото
      var P = function (i) { return LM[i - 1] ? [LM[i - 1][0] * s, LM[i - 1][1] * s] : null; };
      function line(p, q, color, w, dash) { if (!p || !q) return; x.save(); x.strokeStyle = color; x.lineWidth = w * k; x.setLineDash(dash ? dash.map(function (d) { return d * k; }) : []); x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); x.stroke(); x.restore(); }
      if (DS_ON && rd && rd._ds) {
        var f = [rd._ds.from[0] * s, rd._ds.from[1] * s], t = [rd._ds.to[0] * s, rd._ds.to[1] * s], u = rd._ds.u, p3 = P(3), ext = 0.25;
        var dx = t[0] - f[0], dy = t[1] - f[1];
        line([f[0] - dx * ext, f[1] - dy * ext], [t[0] + dx * ext, t[1] + dy * ext], 'rgba(120,120,128,.9)', 1.2, [5, 4]);
        var n = [-u[1], u[0]], len = Math.hypot(dx, dy) * 0.45;
        line([p3[0] - n[0] * len, p3[1] - n[1] * len], [p3[0] + n[0] * len, p3[1] + n[1] * len], 'rgba(255,59,48,.9)', 1.2, [5, 4]);
      }
      line(P(2), P(4), '#ff9f0a', legend ? 2 : 1.6); // a
      line(P(1), P(2), '#0a84ff', legend ? 2 : 1.6); // b
      var fs = Math.round(10 * k);
      x.font = '600 ' + fs + 'px -apple-system, Segoe UI, Roboto, sans-serif'; x.textBaseline = 'middle';
      var bad = (it.iss && it.st !== 'fixed' && !it.demo) ? it.iss.pts : [];
      // Дрібні контрастні точки (жовта з темним обідком видна і на світлому, і на темному фото); сумнівні - червоні з кільцем.
      // Номери лише в збереженому PNG (legend): на маленьких мініатюрах вони накладались і закривали жилки.
      // 1.41.0: точки - проколи, як скрізь (BMPin); сумнівні - лише червоним кольором, не розміром.
      LM.forEach(function (p, i) { if (p) BMPin(x, p[0] * s, p[1] * s, bad.indexOf(i) >= 0, k, i); });
      if (legend) labelsCanvas(x, LM.map(function (p) { return p ? [p[0] * s, p[1] * s] : null; }), fs, k);
      // підписи a і b біля середини жилок
      function tag(p, q, t, color) { if (!p || !q) return; var m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; x.lineWidth = 3 * k; x.strokeStyle = '#fff'; x.strokeText(t, m[0] + 4 * k, m[1] + 8 * k); x.fillStyle = color; x.fillText(t, m[0] + 4 * k, m[1] + 8 * k); }
      if (legend) { tag(P(2), P(4), 'a', '#c45f00'); tag(P(1), P(2), 'b', '#0060df'); }
      if (legend && r) {
        var y0 = H * s + leg / 2, fz = Math.round(leg / 4);
        x.fillStyle = '#1d1d1f'; x.font = '500 ' + fz + 'px -apple-system, Segoe UI, Roboto, sans-serif';
        var ppm = parseFloat(Q.ppm), u2 = ppm ? L(' мм', ' mm') : L(' пікс', ' px'), v = function (px) { return px == null ? '–' : ppm ? (px / ppm).toFixed(3) : px.toFixed(1); };
        x.fillText(it.file + '   a (2–4) = ' + v(r.ci_a) + u2 + '   b (1–2) = ' + v(r.ci_b) + u2, 10, y0 - fz * 0.7);
        x.fillText(L('КІ', 'CI') + ' a/b = ' + (r.ci_goetze != null ? r.ci_goetze.toFixed(3) : '–') + '   100·b/a = ' + (r.ci_alpatov != null ? r.ci_alpatov.toFixed(2) : '–') + ' %' + (DS_ON ? '   ' + L('ДЗ', 'DS') + ' ' + dsTxt(r) + ' ' + Math.abs(r.ds_angle || 0).toFixed(1) + '°' : '') +
          (it.cls ? '   ' + clsShort(it.cls) : ''), 10, y0 + fz * 0.7);
      }
    });
  }
  /* Розкласти номери точок так, щоб вони не накладались один на одний і на точки.
     pts - [x, y] у пікселях екрана (null - точки немає); повертає для кожної точки [x, y] верхнього лівого кута підпису. */
  function placeLabels(pts, h, wOf, gap) {
    var boxes = [], out = [];
    pts.forEach(function (p) { if (p) boxes.push([p[0] - gap, p[1] - gap, p[0] + gap, p[1] + gap]); });
    var hit = function (b) { var n = 0; boxes.forEach(function (o) { var w = Math.min(b[2], o[2]) - Math.max(b[0], o[0]), t = Math.min(b[3], o[3]) - Math.max(b[1], o[1]); if (w > 0 && t > 0) n += w * t; }); return n; };
    pts.forEach(function (p, i) {
      if (!p) { out.push(null); return; }
      var w = wOf(i), d = gap + 2, best = null, bs = Infinity;
      [[d, -h - d / 2], [d, d / 2], [-w - d, -h - d / 2], [-w - d, d / 2], [-w / 2, -h - d - 2], [-w / 2, d + 2], [d + 3, -h / 2], [-w - d - 3, -h / 2],
       [2 * d, -h - 2 * d], [-w - 2 * d, h], [2 * d, h], [-w - 2 * d, -h - 2 * d]].some(function (o) {
        var b = [p[0] + o[0], p[1] + o[1], p[0] + o[0] + w, p[1] + o[1] + h], sc = hit(b);
        if (sc < bs) { bs = sc; best = b; }
        return sc === 0;
      });
      boxes.push(best); out.push([best[0], best[1]]);
    });
    return out;
  }
  function labelsCanvas(x, pts, fs, k) {
    var h = fs * 1.15, lab = placeLabels(pts, h, function (i) { return x.measureText(String(i + 1)).width + 4 * k; }, 3.5 * k);
    x.textBaseline = 'top';
    lab.forEach(function (b, i) {
      if (!b) return; var t = String(i + 1), w = x.measureText(t).width + 4 * k;
      x.fillStyle = 'rgba(255,255,255,.85)'; x.fillRect(b[0], b[1], w, h);
      x.fillStyle = '#111'; x.fillText(t, b[0] + 2 * k, b[1] + h * 0.08);
    });
    x.textBaseline = 'middle';
  }

  /* Перегляд крила: велике фото з наближенням (кнопки, коліщатко, два пальці), дрібні точки, які не ростуть при наближенні,
     номери окремим перемикачем без накладання, таблиця координат з підсвіткою точки. Координати й розрахунки не змінюються. */
  function zoomFig(it) {
    if (!it || !it.landmarks) return;
    var LM = it.landmarks, XY = mL(it), H = mH(it);
    var bad = (it.iss && it.st !== 'fixed' && !it.demo) ? it.iss.pts : [];
    var d = document.createElement('dialog'); d.className = 'wv-dlg';
    var rows = XY.map(function (p, i) {
      return '<tr data-i="' + i + '"' + (bad.indexOf(i) >= 0 ? ' class="bad"' : '') + '><td class="num"><b>' + (i + 1) + '</b></td><td class="num">' + (p ? fmt(p[0], 1) : '–') + '</td><td class="num">' + (p ? fmt(H - p[1], 1) : '–') + '</td></tr>';
    }).join('');
    d.innerHTML = '<div class="wv">' +
      '<div class="wv-bar"><b class="wv-t">' + esc(it.file) + '</b><span class="wv-tools">' +
      '<button class="btn sm" data-zo aria-label="Зменшити">−</button><button class="btn sm" data-zi aria-label="Збільшити">+</button>' +
      '<button class="btn sm" data-fit>Усе крило</button><label class="wv-chk"><input type="checkbox" data-num> Номери</label></span></div>' +
      '<div class="wv-body"><div class="wv-stage"><div class="wv-inner"><img alt="Крило з 19 точками"><svg class="wv-svg" preserveAspectRatio="none"></svg><div class="wv-pts"></div></div></div>' +
      '<details class="wv-side"' + (window.innerWidth >= 900 ? ' open' : '') + '><summary>Координати точок</summary>' +
      '<table class="tbl wv-tbl"><thead><tr><th>№</th><th class="num">X</th><th class="num">Y</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="small muted">Пікселі фото, Y від нижнього краю, як у CSV і TPS. Натисніть рядок, щоб побачити точку.</p></details></div>' +
      '<p class="small muted wv-leg">Жовті точки: 19 точок методики' + (bad.length ? ', <b style="color:#d70015">червоні: сумнівні, перевірте їх</b>' : '') +
      '. Помаранчева лінія: жилка a (2–4), синя: жилка b (1–2), кубітальний індекс = a/b. Наближайте кнопками «+», коліщатком миші або двома пальцями.</p>' +
      verTag() +
      '<div class="dlg-foot"><button class="btn" data-png>Зберегти PNG</button><button class="btn primary" data-close>Закрити</button></div></div>';
    document.body.appendChild(d);
    var stage = qs('.wv-stage', d), inner = qs('.wv-inner', d), img = qs('img', d), svg = qs('svg', d), pl = qs('.wv-pts', d), num = qs('[data-num]', d);
    var W = 1, Hh = 1, z = 1, base = 1, sel = -1;
    num.checked = localStorage.getItem('bm_wv_num') === '1';
    d.showModal(); // спершу показати: розмір вікна потрібен, щоб вписати фото
    function fitBase() { var w = stage.clientWidth, h = stage.clientHeight || w; base = Math.max(120, Math.min(w, h * W / Hh)); }
    function setZ(nz, cx, cy) {
      nz = Math.max(1, Math.min(16, nz));
      var r = stage.getBoundingClientRect(); if (cx == null) { cx = r.width / 2; cy = r.height / 2; }
      var ox = (stage.scrollLeft + cx) / inner.offsetWidth, oy = (stage.scrollTop + cy) / inner.offsetHeight;
      z = nz; inner.style.width = Math.round(base * z) + 'px';
      stage.scrollLeft = ox * inner.offsetWidth - cx; stage.scrollTop = oy * inner.offsetHeight - cy;
      place();
    }
    function place() {
      var iw = inner.offsetWidth, ih = inner.offsetHeight, k = iw / W;
      var px = LM.map(function (p) { return p ? [p[0] * k, p[1] * k] : null; });
      qsa('.wv-p', pl).forEach(function (m) { var p = px[+m.getAttribute('data-i')]; m.style.left = p[0] + 'px'; m.style.top = p[1] + 'px'; });
      var labs = qsa('.wv-n', pl);
      if (!num.checked) { labs.forEach(function (e) { e.style.display = 'none'; }); return; }
      var pos = placeLabels(px, 14, function (i) { return String(i + 1).length * 7 + 6; }, 5);
      labs.forEach(function (e) { var i = +e.getAttribute('data-i'), b = pos[i]; if (!b) return; e.style.display = ''; e.style.left = b[0] + 'px'; e.style.top = b[1] + 'px'; });
      void ih;
    }
    function pick(i, fromRow) {
      sel = sel === i && !fromRow ? -1 : i;
      qsa('.wv-p', pl).forEach(function (m) { m.classList.toggle('sel', +m.getAttribute('data-i') === sel); });
      qsa('tr[data-i]', d).forEach(function (t) { t.classList.toggle('sel', +t.getAttribute('data-i') === sel); });
      if (sel < 0 || !LM[sel]) return;
      if (fromRow) {
        if (z < 3) setZ(3);
        var k = inner.offsetWidth / W, p = [LM[sel][0] * k, LM[sel][1] * k];
        stage.scrollLeft = p[0] - stage.clientWidth / 2; stage.scrollTop = p[1] - stage.clientHeight / 2;
      } else { var tr = qs('tr[data-i="' + sel + '"]', d); var side = qs('.wv-side', d); if (tr && side.open) tr.scrollIntoView({ block: 'nearest' }); }
    }
    withImg(it.src, function (im) {
      W = im.naturalWidth; Hh = im.naturalHeight; img.src = im.src;
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Hh);
      var ln = function (a, b, c) { return LM[a] && LM[b] ? '<line x1="' + LM[a][0] + '" y1="' + LM[a][1] + '" x2="' + LM[b][0] + '" y2="' + LM[b][1] + '" stroke="' + c + '" stroke-width="2" stroke-opacity=".85" vector-effect="non-scaling-stroke"/>' : ''; };
      svg.innerHTML = ln(1, 3, '#ff9f0a') + ln(0, 1, '#0a84ff');
      pl.innerHTML = LM.map(function (p, i) {
        if (!p) return '';
        return '<i class="wv-p' + (bad.indexOf(i) >= 0 ? ' bad' : '') + '" data-i="' + i + '" title="Точка ' + (i + 1) + '"></i><span class="wv-n" data-i="' + i + '">' + (i + 1) + '</span>';
      }).join('');
      qsa('.wv-p', pl).forEach(function (m) { m.addEventListener('click', function (e) { e.stopPropagation(); pick(+m.getAttribute('data-i')); }); });
      if (img.complete) { fitBase(); setZ(1); } else img.onload = function () { fitBase(); setZ(1); };
    });
    qs('[data-zi]', d).addEventListener('click', function () { setZ(z * 1.6); });
    qs('[data-zo]', d).addEventListener('click', function () { setZ(z / 1.6); });
    qs('[data-fit]', d).addEventListener('click', function () { fitBase(); setZ(1); });
    num.addEventListener('change', function () { localStorage.setItem('bm_wv_num', num.checked ? '1' : '0'); place(); });
    qsa('tr[data-i]', d).forEach(function (t) { t.addEventListener('click', function () { pick(+t.getAttribute('data-i'), true); }); });
    stage.addEventListener('wheel', function (e) { e.preventDefault(); var r = stage.getBoundingClientRect(); setZ(z * (e.deltaY < 0 ? 1.25 : 0.8), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    stage.addEventListener('dblclick', function (e) { var r = stage.getBoundingClientRect(); setZ(z * 2, e.clientX - r.left, e.clientY - r.top); });
    var t0 = null;
    var tdist = function (t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); };
    stage.addEventListener('touchstart', function (e) { if (e.touches.length === 2) t0 = { d: tdist(e.touches), z: z }; }, { passive: true });
    stage.addEventListener('touchmove', function (e) {
      if (!t0 || e.touches.length !== 2) return; e.preventDefault();
      var r = stage.getBoundingClientRect(), mx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, my = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
      setZ(t0.z * tdist(e.touches) / t0.d, mx, my);
    }, { passive: false });
    stage.addEventListener('touchend', function (e) { if (e.touches.length < 2) t0 = null; });
    var onRs = function () { var oz = z; fitBase(); setZ(oz); };
    window.addEventListener('resize', onRs);
    qs('[data-close]', d).addEventListener('click', function () { d.close(); });
    d.addEventListener('close', function () { window.removeEventListener('resize', onRs); d.remove(); });
    qs('[data-png]', d).addEventListener('click', function () {
      var c = document.createElement('canvas');
      figure(c, it, 1800, true);
      setTimeout(function () { c.toBlob(function (blob) { download(it.file.replace(/\.[^.]+$/, '') + '-landmarks.png', 'image/png', blob); }, 'image/png'); }, 50);
    });
  }

  /* Середнє крило сімʼї: узагальнений прокрустів аналіз (GPA) повних крил однієї проби - суміщення за положенням,
     поворотом і розміром (одиничний розмір центроїда), дзеркала не дозволяємо (усі крила праві). y догори, як у TPS.
     Повертає середню форму, розкид кожної точки (корінь із середнього квадрата відстані до середньої) і відстань кожного крила. */
  function gpaMean(sets) {
    var n = sets[0].length;
    var norm = function (S) {
      var mx = 0, my = 0; S.forEach(function (p) { mx += p[0] / n; my += p[1] / n; });
      var a = S.map(function (p) { return [p[0] - mx, p[1] - my]; }), ss = 0; a.forEach(function (p) { ss += p[0] * p[0] + p[1] * p[1]; }); ss = Math.sqrt(ss);
      return { a: a.map(function (p) { return [p[0] / ss, p[1] / ss]; }), cs: ss };
    };
    var rotTo = function (a, ref) {
      var p = 0, q = 0; a.forEach(function (v, k) { p += v[0] * ref[k][0] + v[1] * ref[k][1]; q += v[0] * ref[k][1] - v[1] * ref[k][0]; });
      var t = Math.atan2(q, p), c = Math.cos(t), s = Math.sin(t);
      return a.map(function (v) { return [c * v[0] - s * v[1], s * v[0] + c * v[1]]; });
    };
    var mean = function (A) { var m = []; for (var q = 0; q < n; q++) { var x = 0, y = 0; A.forEach(function (a) { x += a[q][0]; y += a[q][1]; }); m.push([x / A.length, y / A.length]); } return m; };
    var N = sets.map(norm), A = N.map(function (o) { return o.a; }), ref = A[0];
    for (var it = 0; it < 50; it++) {
      A = A.map(function (a) { return rotTo(a, ref); });
      var m = norm(mean(A)).a, dd = 0; m.forEach(function (p, q) { dd += Math.pow(p[0] - ref[q][0], 2) + Math.pow(p[1] - ref[q][1], 2); });
      ref = rotTo(m, ref); if (dd < 1e-14) break;
    }
    A = A.map(function (a) { return rotTo(a, ref); });
    var sd = ref.map(function (p, q) { var s2 = 0; A.forEach(function (a) { s2 += Math.pow(a[q][0] - p[0], 2) + Math.pow(a[q][1] - p[1], 2); }); return Math.sqrt(s2 / A.length); });
    var dist = A.map(function (a) { var s2 = 0; a.forEach(function (p, q) { s2 += Math.pow(p[0] - ref[q][0], 2) + Math.pow(p[1] - ref[q][1], 2); }); return Math.sqrt(s2); });
    return { mean: ref, aligned: A, sd: sd, dist: dist, cs: N.map(function (o) { return o.cs; }) };
  }
  /* «Усі крила разом» (1.29.0): крила суміщено прокрустовим аналізом; на темному чорно-білому крилі-тлі (власне демо-крило,
     припасоване до середньої форми) маленькі напівпрозорі світлі точки всіх крил. Де точки збігаються, там яскравіше,
     тож видно розкид кожної з 19 точок. Середня форма - тонкі кільця. Нетипові крила (далі за звичайне) - помаранчеві.
     Торкання вибирає найближче крило й показує, яке воно. items: [{L: 19 точок у координатах вимірів (y донизу), label, href}]. */
  var WC = {}, wcN = 0;
  function wingCloud(items, opts) {
    opts = opts || {};
    var g = gpaMean(items.map(function (it) { return it.L.map(function (p) { return [p[0], -p[1]]; }); }));
    var A = g.aligned.map(function (a) { return a.map(function (p) { return [p[0], -p[1]]; }); }), M = g.mean.map(function (p) { return [p[0], -p[1]]; });
    var xs = [], ys = []; A.forEach(function (a) { a.forEach(function (p) { xs.push(p[0]); ys.push(p[1]); }); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var VW = 640, pad = 34, sc = (VW - 2 * pad) / (x1 - x0), VH = Math.round((y1 - y0) * sc + 2 * pad);
    var X = function (v) { return pad + (v - x0) * sc; }, Y = function (v) { return pad + (v - y0) * sc; }, f = function (v) { return v.toFixed(1); };
    // Демо-крило на тлі: подібність (зсув, поворот, розмір) його 19 точок до середньої форми, комплексним методом найменших квадратів.
    var D = BMWing.DEMO, dl = D.landmarks, dm = [0, 0], mm = [0, 0];
    dl.forEach(function (p, k) { dm[0] += p[0] / 19; dm[1] += p[1] / 19; mm[0] += M[k][0] / 19; mm[1] += M[k][1] / 19; });
    var nr = 0, ni = 0, dd = 0;
    dl.forEach(function (p, k) { var a = p[0] - dm[0], b = p[1] - dm[1], c = M[k][0] - mm[0], d = M[k][1] - mm[1]; nr += c * a + d * b; ni += d * a - c * b; dd += a * a + b * b; });
    var ar = nr / dd * sc, ai = ni / dd * sc, tx = X(mm[0]) - (ar * dm[0] - ai * dm[1]), ty = Y(mm[1]) - (ai * dm[0] + ar * dm[1]);
    var dist = g.dist, ds = stats(dist), lim = items.length >= 5 && ds.sd != null ? ds.mean + 2 * ds.sd : Infinity;
    var id = 'wc' + (++wcN), out = dist.map(function (v) { return v > lim; });
    var svg = '<svg class="wc-svg" id="' + id + '" viewBox="0 0 ' + VW + ' ' + VH + '" role="img" aria-label="Усі крила разом: точки ' + items.length + ' крил на середньому крилі">' +
      '<rect width="' + VW + '" height="' + VH + '" fill="#1b1b1a"/>' +
      '<image href="' + BMApi.base + 'assets/demo/' + D.file + '" width="' + D.width + '" height="' + D.height + '" transform="matrix(' + [ar, ai, -ai, ar, tx, ty].map(function (v) { return v.toFixed(4); }).join(' ') + ')" style="filter:grayscale(1) brightness(.38) contrast(1.2)"/>' +
      // Точки як проколи голкою проти світла (1.35.0): дрібні, зі світінням.
      '<defs><filter id="' + id + 'g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>' +
      '<g class="wc-pts" filter="url(#' + id + 'g)">';
    A.forEach(function (a, i) { if (out[i]) return; a.forEach(function (p) { svg += '<circle cx="' + f(X(p[0])) + '" cy="' + f(Y(p[1])) + '" r="1.5"/>'; }); });
    svg += '</g><g class="wc-out">';
    A.forEach(function (a, i) { if (!out[i]) return; a.forEach(function (p) { svg += '<circle cx="' + f(X(p[0])) + '" cy="' + f(Y(p[1])) + '" r="2"/>'; }); });
    svg += '</g><g class="wc-mean">';
    M.forEach(function (p, q) { svg += '<circle cx="' + f(X(p[0])) + '" cy="' + f(Y(p[1])) + '" r="' + f(Math.max(4, 2 * g.sd[q] * sc)) + '"/>'; });
    svg += '</g><g class="wc-num">';
    var lab = placeLabels(M.map(function (p) { return [X(p[0]), Y(p[1])]; }), 13, function (i) { return String(i + 1).length * 7 + 4; }, 7);
    lab.forEach(function (b, i) { svg += '<text x="' + f(b[0] + 2) + '" y="' + f(b[1] + 10) + '">' + (i + 1) + '</text>'; });
    svg += '</g><g class="wc-sel"></g></svg>';
    WC[id] = { A: A, X: X, Y: Y, items: items, dist: dist, mean: ds.mean };
    var nOut = out.filter(Boolean).length;
    return '<div class="wc">' + svg +
      '<p class="small wc-cap" aria-live="polite">Торкніться точки, щоб побачити, з якого вона крила.</p>' +
      '<p class="small muted">Кожна світла точка - одна з 19 точок одного крила. Де точки зливаються в яскраву пляму, крила однакові; розмита хмарка - розкид. ' +
      'Кільця - середня форма, розмір кільця - розкид (2 стандартні відхилення).' + (nOut ? ' <span class="wc-o">Помаранчеві</span> - ' + nOut + ' ' + plural(nOut, 'крило', 'крила', 'крил') + ' помітно далі від середнього: варто глянути точки.' : '') + '</p></div>';
  }
  document.addEventListener('click', function (e) {
    var sv = e.target.closest && e.target.closest('.wc-svg'); if (!sv || !WC[sv.id]) return;
    var W = WC[sv.id], pt = sv.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    var m = sv.getScreenCTM(); if (!m) return; var q = pt.matrixTransform(m.inverse()), best = -1, bd = 1e9;
    W.A.forEach(function (a, i) { a.forEach(function (p) { var d = Math.hypot(W.X(p[0]) - q.x, W.Y(p[1]) - q.y); if (d < bd) { bd = d; best = i; } }); });
    var gS = sv.querySelector('.wc-sel'), cap = sv.parentNode.querySelector('.wc-cap');
    if (best < 0 || bd > 24) { gS.innerHTML = ''; cap.textContent = 'Торкніться точки, щоб побачити, з якого вона крила.'; return; }
    var a = W.A[best], it = W.items[best], h = '';
    a.forEach(function (p) { h += '<circle cx="' + W.X(p[0]).toFixed(1) + '" cy="' + W.Y(p[1]).toFixed(1) + '" r="2"/>'; });
    gS.innerHTML = h;
    var k = W.mean ? W.dist[best] / W.mean : 1;
    cap.innerHTML = '<b>' + esc(it.label) + '</b>: ' + (k > 1.5 ? 'далеко від середнього (у ' + fmt(k, 1) + ' раза далі за звичайне)' : k < 0.8 ? 'дуже близько до середнього' : 'звичайне відхилення від середнього') +
      (it.href ? '. <a href="' + esc(it.href) + '">Відкрити крило</a>' : '');
  });
  // Сторінка проби: «Усі крила разом» з повних, не виключених крил; малюється, лише коли розгорнули.
  function wingCloudBox(wings) {
    var w = wings.filter(function (x) { var L = x.landmarks; return L && L.length === 19 && L.every(Boolean) && !+x.excluded; });
    if (w.length < 3) return '';
    var key = 'wcb' + (++wcN); WC[key] = w;
    return '<details class="card wc-box" data-wcb="' + key + '"><summary><b>Усі крила разом</b> <span class="small muted">' + w.length + ' ' + plural(w.length, 'крило', 'крила', 'крил') + ', видно розкид точок</span></summary><div class="wc-host"></div></details>';
  }
  document.addEventListener('toggle', function (e) {
    var d = e.target; if (!d.open || !d.getAttribute || !d.getAttribute('data-wcb')) return;
    var h = d.querySelector('.wc-host'); if (h.firstChild) return;
    h.innerHTML = wingCloud(WC[d.getAttribute('data-wcb')].map(function (x) { return { L: BMWing.toMeasure(x.landmarks, x.aspect_fix), label: 'Бджола ' + x.bee_no + (wingFrame(x) ? ' (' + wingFrame(x).l + ')' : ''), href: '#/wing/' + x.id }; }));
  }, true);
  function meanWingBox(done) {
    // Лише повні (усі 19 точок), типові, з надійним кубітальним індексом крила, без однакових копій.
    var seen = {}, w = done.filter(function (x) {
      var L0 = x.landmarks && mL(x); if (!L0 || L0.some(function (p) { return !p; }) || x.atyp || !ciOk(x)) return false;
      var key = L0.map(function (p) { return Math.round(p[0] * 10) + ',' + Math.round(p[1] * 10); }).join(';'); if (seen[key]) return false; seen[key] = 1; return true;
    });
    if (w.length < 3) return '';
    var g = gpaMean(w.map(function (x) { return mL(x).map(function (p) { return [p[0], -p[1]]; }); }));
    var svg = wingCloud(w.map(function (x) { return { L: mL(x), label: x.file }; }));
    var ppm = parseFloat(Q.ppm), cs = stats(g.cs);
    var far = g.dist.map(function (v, k) { return [v, k]; }).sort(function (a, b) { return b[0] - a[0]; })[0];
    var rows = g.mean.map(function (p, q) { return '<tr><td class="num"><b>' + (q + 1) + '</b></td><td class="num">' + fmt(p[0], 4) + '</td><td class="num">' + fmt(p[1], 4) + '</td><td class="num">' + fmt(g.sd[q], 4) + '</td></tr>'; }).join('');
    return '<details class="q-coords-d mw"><summary>Середнє крило сімʼї (' + w.length + ' ' + plural(w.length, 'крило', 'крила', 'крил') + ', для фахівців)</summary>' +
      '<p class="small muted">Крила суміщено за положенням, поворотом і розміром (прокрустів аналіз), тому кадрування й масштаб фото не впливають. ' +
      'Не враховано неповні, незвичні, з ненадійним кубітальним індексом і однакові крила.</p>' + svg +
      '<p class="small">Розмір центроїда, середнє: <b>' + (ppm ? fmt(cs.mean / ppm, 3) + ' мм' : fmt(cs.mean, 1) + ' пікс') + '</b>' + (cs.sd != null ? ' ± ' + (ppm ? fmt(cs.sd / ppm, 3) : fmt(cs.sd, 1)) : '') +
      '. Найдалі від середнього: ' + esc(w[far[1]].file) + ' (відстань ' + fmt(far[0], 4) + ').</p>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>№</th><th>X</th><th>Y</th><th>Розкид</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="small muted">Координати середньої форми в одиницях розміру центроїда (сума квадратів = 1), Y догори, як у TPS.</p></details>';
  }

  /* Вивантаження за шаблоном даних методики: ті самі аркуші, ключі колонок і порядок. */
  function sheetRows(key, objs) {
    var sh = S.forms && S.forms.sheets[key];
    var cols = sh ? sh.fields.map(function (f) { return f.key; }) : Object.keys(objs[0] || {});
    return { name: sh ? sh.sheet : key, rows: [cols].concat(objs.map(function (o) { return cols.map(function (c) { var v = o[c]; return typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : (v == null ? '' : v); }); })) };
  }
  /* Координати 19 точок (первинні дані, методика 09): пікселі оригінального фото, y від нижнього краю, як у CSV бази Oleksa;
     разом із розміром зображення і масштабом, щоб будь-яку ознаку можна було перерахувати. */
  function xyCols(x) {
    var o = {}, ppm = parseFloat(Q.ppm) || '';
    var H = mH(x); // точки й розмір кадру - після виправлення пропорцій, якщо воно було
    mL(x).forEach(function (p, i) { o['x' + (i + 1)] = p ? +p[0].toFixed(2) : ''; o['y' + (i + 1)] = p ? +(H - p[1]).toFixed(2) : ''; }); // точка поза кадром: порожньо
    o.image_width_px = mW(x); o.image_height_px = H; o.scale_px_per_mm = ppm; o.coord_units = 'px; y від нижнього краю';
    return o;
  }
  function methodSheets() {
    var ppm = parseFloat(Q.ppm) || null, smp = Q.sample || '', all = qDone(), used = qUsed();
    var sgn = function (r) { return r.ds_sign == null ? '' : r.ds_sign > 0 ? '+' : r.ds_sign < 0 ? '-' : '0'; };
    var body = all.map(function (x, i) {
      return { sample: smp, bee: i + 1, instrument: '', scale: ppm ? ppm + ' пікс/мм' : '', wing_file: x.file, orig_file: x.file, orig_path: x.rel || '', wing_side: 'R',
        ci_a: x.r.ci_a, ci_b: x.r.ci_b, ci_goetze: x.r.ci_goetze, ci_alpatov: x.r.ci_alpatov, ds_sign: DS_ON ? sgn(x.r) : '', ds_angle: DS_ON ? x.r.ds_angle : '',
        excluded: x.excl ? 'yes' : 'no', notes: (x.excl ? 'брак: ' + REJECT[x.excl] + '; ' : '') + 'точки: BeeMorf автоматично' + (x.st === 'fixed' ? ', відредаговано' : x.st === 'check' ? ', перевірити точки' : '') };
    }).map(function (o, i) { return Object.assign(o, xyCols(all[i])); }); // первинні дані: координати 19 точок у тому самому рядку
    if (!ppm) body.forEach(function (o) { o.scale = 'не задано: a, b у пікселях'; });
    var wdata = used.map(function (x) { return { file: x.file, sample: smp, resolution: ppm ? Math.round(ppm * 1000) : '', notes: '' }; });
    var coords = all.map(function (x) { return Object.assign({ file: x.file }, xyCols(x)); });
    var col = function (k) { return stats(used.map(function (x) { return x.r[k]; })).mean; };
    var share = function (f) { return used.length ? 100 * used.filter(f).length / used.length : null; };
    var c = classifyLm(used.map(mL));
    var concl = [{ sample: smp, n_bees: used.length, n_wings: used.length, ci_a_mean: col('ci_a'), ci_b_mean: col('ci_b'),
      ci_alpatov_mean: col('ci_alpatov'), ci_goetze_mean: col('ci_goetze'),
      ds_pos_share: DS_ON ? share(function (x) { return x.r.ds_sign > 0; }) : '', ds_neg_share: DS_ON ? share(function (x) { return x.r.ds_sign < 0; }) : '',
      lineage: c ? c.lineage[0].name : '', breed_best: c ? sspName(c.subspecies[0].name) : '', p_best: c ? c.subspecies[0].p : '',
      date: localDay(), sampled_on: localDay(), analyzed_at: (Q.at || new Date()).toISOString().slice(0, 16).replace('T', ' '),
      algo_ver: S.algoVer || '', norms_ver: S.normsVer || '', notes: 'ci_a, ci_b у пікселях' + (ppm ? ' (масштаб ' + ppm + ' пікс/мм)' : '') + '; лінія й підвид: LDA BeeMorf на еталоні Nawrocka et al. 2018' }];
    // Додатковий аркуш: імовірності для кожного крила і для сімʼї за середньою формою.
    var cls = [];
    used.concat([null]).forEach(function (x) {
      var k = x ? x.cls : c; if (!k) return;
      var o = { file: x ? x.file : 'MEAN (' + used.length + ')' };
      k.lineage.slice().sort(function (p, q) { return p.name < q.name ? -1 : 1; }).forEach(function (l) { o['p_' + l.name] = l.p; });
      o.lineage = k.lineage[0].name;
      for (var i = 0; i < 3; i++) { o['subspecies_' + (i + 1)] = sspName(k.subspecies[i].name); o['p_subspecies_' + (i + 1)] = k.subspecies[i].p; }
      o.ci_goetze = x ? x.r.ci_goetze : col('ci_goetze');
      o.ci_lo = x && x.ind && x.st !== 'fixed' ? x.ind.ci_lo : '';
      o.ci_hi = x && x.ind && x.st !== 'fixed' ? x.ind.ci_hi : '';
      o.point_sd_px = x && x.ind && x.st !== 'fixed' ? x.ind.point_sd_px : '';
      o.status = x ? (x.st === 'fixed' ? 'виправлено вручну' : x.st === 'ok' ? 'авто' : 'перевірити точки') : '';
      o.method = k.method || 'LDA';
      cls.push(o);
    });
    var out = [sheetRows('body', body), sheetRows('wings_data', wdata), sheetRows('wings_coords', coords), sheetRows('conclusion', concl)];
    if (cls.length) out.push(sheetRows('7_класифікація', cls));
    // Якість кожного фото (і невиміряних): рівень, причина й чек вимог тими самими словами, що на екрані.
    var qrows = Q.items.filter(function (x) { return !x.demo && x.st !== 'stop'; }).map(function (x) { var q = qual(x);
      return { 'файл': x.file, 'номер на фото': x.wlabel || '', 'якість': QLV[q.lv][0], 'quality': q.lv, 'чому': q.text || '',
        'у середнє й висновок': q.lv === 'reliable' && !x.excl ? 'так' : 'ні', 'чек фото': (q.checks || []).map(chkLine).join('; ') }; });
    if (qrows.length) out.push(sheetRows('8_якість', qrows));
    return out;
  }
  /* 1.41.0: перевірка точок людиною (рішення Євгена, 29.12): кожне крило підтверджують або правлять у спливаючому вікні,
     без прокручування: крило на чорному тлі, точки - уколи голкою; «Підтвердити» - і одразу наступне. Стан (it.conf) лежить
     на пристрої разом із роботою, тож після F5 перевірка продовжується. Автоматичні точки до правки зберігаються в it.lmAuto. */
  function ckList(only) { if (only && only.list) return only.list.slice(); var L = Q.items.filter(function (x) { return !x.demo && x.landmarks && (!x.excl || AUTO_EX[x.excl]) && (!only || (typeof only === 'object' ? x.id === only.id : x.manyOf === only || x.id === only)); });
    // 1.44.0: спершу чіткі, нечіткі - окремо в кінці.
    var o = { dbt: 0, no: 1, ok: 2 }, u = function (x) { return x.st !== 'fixed' && x.info && x.info.unclear ? 1 : 0; };
    return L.sort(function (a, b) { return u(a) - u(b) || o[wSt(a)] - o[wSt(b)]; }); }
  function ckCrop(it) {
    if (!it.manyOf) return Promise.resolve(null); if (it._crop) return Promise.resolve(it._crop);
    var P = it.landmarks.filter(Boolean), xs = P.map(function (p) { return p[0]; }), ys = P.map(function (p) { return p[1]; });
    var bx = [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)], pd = 0.35 * Math.max((it.cand || {}).lengthPx || 120, bx[2] - bx[0]);
    return loadImage(it.src).then(function (img) {
      var x0 = Math.max(0, Math.floor(bx[0] - pd)), y0 = Math.max(0, Math.floor(bx[1] - pd)), x1 = Math.min(img.naturalWidth, Math.ceil(bx[2] + pd)), y1 = Math.min(img.naturalHeight, Math.ceil(bx[3] + pd));
      var cv = document.createElement('canvas'); cv.width = x1 - x0; cv.height = y1 - y0; cv.getContext('2d').drawImage(img, x0, y0, cv.width, cv.height, 0, 0, cv.width, cv.height);
      it._crop = { x: x0, y: y0, src: cv.toDataURL('image/png') }; return it._crop; });
  }
  /* 1.44.0 (рішення Євгена 29.12): вікно перевірки на весь екран, по одному крилу. «Прийняти» - і одразу наступне;
     «Редагувати» - лише тоді точки рухаються (торкнутися біля точки, потім тягнути або торкнутися потрібного місця);
     «Не враховувати» - лише це крило, з «Повернути». Збільшення: два пальці, коліщатко, + і −, «Усе крило».
     Нові крила, готові під час перевірки, додаються в кінець черги. */
  /* 1.50.14 (Євген): жодного екрана без видимої наступної дії. Нічого не пораховано після розпізнавання:
     є орієнтовні точки - одразу вікно підтвердження (по одному, «1 з N»); немає жодних - велике повідомлення «Це фото не підходить». */
  function nextStep() {
    if (qs('.ck-ov') || qs('dialog[open]') || Q.items.some(function (x) { return x.st === 'run' || x.st === 'wait'; }) || qUsed().length) return;
    var key = Q.items.map(function (x) { return x.id; }).join(','); if (Q.nsKey === key) return; Q.nsKey = key;
    var cand = Q.items.filter(function (x) { return !x.demo && x.landmarks && x.st !== 'fixed' && !(x.conf && !x.conf.skip); });
    if (cand.length) { openCheck(null); return; }
    if (Q.items.some(function (x) { return !x.demo && x.landmarks; })) return;   // точки є (орієнтовні, підтверджені) - це не «неякісне фото»
    var L0 = Q.items.filter(function (x) { return !x.demo && x.st !== 'stop'; }), why = {}; L0.forEach(function (x) { var w = whyShort(x).replace(/ \(.*/, ''); why[w] = (why[w] || 0) + 1; });
    var top = Object.keys(why).sort(function (a, b) { return why[b] - why[a]; })[0] || 'жилок не видно';
    var msg = { 'задрібне': 'крила задрібні на фото', 'розмите': 'фото розмите', 'відблиск': 'на крилах відблиск', 'жилок не видно': 'жилок не видно' }[top];
    var box = document.createElement('div'); box.className = 'nf-box';
    // Євген 31.12: програма не поставила жодної точки - розставляти з нуля не даємо нікому; лише «Додати інше фото».
    box.innerHTML = '<p class="nf-t"><b>Фото неякісне. Додайте, будь ласка, інше.</b> <button type="button" class="hd-i nf-how" aria-label="Чому й як зняти">i</button></p>' +
      '<p class="small muted nf-why" hidden>' + (L0.length > 1 ? 'Знайдено крил: ' + L0.length + ', пораховано 0. ' : '') + 'Причина: ' + esc(msg) + '. Знімайте ближче, зі світлом знизу.</p>' +
      '<div class="btns"><label for="q-file" class="btn primary nf-new">Додати інше фото</label>' + '</div>';
    var host = document.createElement('div'); host.hidden = true; host.appendChild(box); document.body.appendChild(host);
    opPop('Результату немає', box);
    var close = function () { var d = qs('dialog.op-dlg[open]'); if (d) d.close(); };
    box.querySelector('.nf-new').addEventListener('click', close);
    box.querySelector('.nf-how').addEventListener('click', function () { var w = box.querySelector('.nf-why'); w.hidden = !w.hidden; });
  }
  function openCheck(only) {
    var L = ckList(only), todo = L.filter(function (x) { return !x.conf; }), i = 0, ed = null, cur = null, orig = null, moved = false, edit = false, bulk = null;
    if (!L.length) return toast('Немає крил із точками');
    if (!todo.length) todo = L.slice();
    var ov = document.createElement('div'); ov.className = 'ck-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    ov.innerHTML = '<div class="ck-h"><b id="ck-t"></b><span class="ck-n" id="ck-n"></span><button type="button" class="ck-all" id="ck-all" hidden>Не враховувати все фото</button><button type="button" class="ck-x" id="ck-x" aria-label="Закрити">✕</button></div>' +
      '<div class="ck-ed" id="ck-ed"><div class="ck-z"><button type="button" id="ck-zi" aria-label="Збільшити">+</button><button type="button" id="ck-zo" aria-label="Зменшити">−</button><button type="button" id="ck-zf" aria-label="Усе крило">⤢</button></div></div>' +
      '<p class="ck-hint" id="ck-hint"></p>' +
      '<div class="ck-f" id="ck-fv"><button type="button" class="btn" id="ck-prev" aria-label="Попереднє">←</button><button type="button" class="btn" id="ck-skip">Не враховувати</button>' +
      '<button type="button" class="btn" id="ck-edit">Редагувати</button><button type="button" class="btn primary ck-ok" id="ck-ok">✓ Прийняти</button></div>' +
      '<div class="ck-f" id="ck-fw" hidden><span class="ck-why">Чому не враховувати?</span><button type="button" class="btn" data-why="blur">Нечітко</button><button type="button" class="btn" data-why="wrong">Не розпізнано</button>' +
      '<button type="button" class="btn" data-why="damaged">Пошкоджене</button><span class="ck-sec"><button type="button" class="linkbtn" id="ck-whyx">Назад</button></span></div>' +
      // 1.45.1 (Євген, 30.12): чотири явні дії редагування - як розпізнало, крок назад, крок вперед, зберегти.
      '<div class="ck-f ck-fe" id="ck-fe" hidden><button type="button" class="btn sm" id="ck-reset" title="Повернути туди, куди поставила програма: вибрану точку або всі">⟲ Скинути</button>' +
      '<button type="button" class="btn sm" id="ck-undo" aria-label="Крок назад">↶ Назад</button><button type="button" class="btn sm" id="ck-redo" aria-label="Крок вперед">↷ Вперед</button>' +
      '<button type="button" class="btn sm" id="ck-pin" hidden>✓ Закріпити</button>' +
      '<button type="button" class="btn primary ck-ok" id="ck-done">Зберегти й вийти</button>' +
      '</div>';   // 1.50.9: «Скасувати зміни» прибрано - це робить хрестик («Не зберігати»)
    document.body.appendChild(ov); document.body.classList.add('ck-open');
    var $ = function (id) { return qs('#' + id, ov); }, zEl = qs('.ck-z', ov);
    var done = function () { return L.filter(function (x) { return x.conf; }).length; };
    var more = function () { ckList(only).forEach(function (x) { if (L.indexOf(x) < 0) { L.push(x); if (!x.conf) todo.push(x); } }); };
    var close = function (user) { if (ed) ed.destroy(); document.removeEventListener('keydown', key); window.removeEventListener('hashchange', close); ov.remove(); document.body.classList.remove('ck-open'); if (user === true) Q.ckShut = true; qSave(); render(); };
    var hint = function (t) { $('ck-hint').innerHTML = t; };
    // 1.50.9: підказку редагування показуємо лише перші три рази.
    var ckHintN = function () { var n = 0; try { n = +localStorage.getItem('bm-ck-hint') || 0; localStorage.setItem('bm-ck-hint', n + 1); } catch (e) {} return n < 3; };
    var mode = function (on) { edit = on; $('ck-fv').hidden = on; $('ck-fe').hidden = !on; $('ck-fw').hidden = true; if (ed) ed.setEditable(on);
      hint(on ? (ckHintN() ? 'Перетягніть точку на її місце. «Закріпити» або дотик у порожнє фіксує її; щоб зрушити знову, спершу торкніться.' : '') + (cur && cur.iss && cur.iss.pts && cur.iss.pts.length ? ' Червоні - сумнівні.' : '') : bulk ? bulk : 'Проколи на місці перетинів жилок? «Прийняти». Збільшуйте двома пальцями або коліщатком.');
      if (on && ed && cur.iss && cur.iss.pts && cur.iss.pts.length && cur.st !== 'fixed') ed.select(cur.iss.pts[0]); };
    var show = function () {
      if (ed && ed.ready && ed.fitScale) Q.ckZoom = ed.scale / ed.fitScale;
      if (i >= todo.length) { more(); }
      if (i >= todo.length && only && only.onDone) { close(); only.onDone(L); return; }   // 1.50.15: збережене крило з кабінету
      if (i >= todo.length) {
        var busy = Q.items.some(function (x) { return x.st === 'wait' || x.st === 'run' || x.st === 'manyq'; });
        var inc = L.filter(function (x) { return x.conf && !x.conf.skip; }).length, bl = L.filter(function (x) { return x.excl === 'blur' || unclear(x); }).length;
        if (!busy && S.me && !single() && qUnsaved() && Q.noSave !== qSig(Q.items, Q.hive)) setTimeout(openSave, 400);
        close(); toast(busy ? 'Перевірено ' + done() + '. Решта крил ще рахується: вікно відкриється, коли вони будуть готові.' :
          'Враховано ' + inc + ' з ' + L.length + (bl ? ', нечітких ' + bl : '') + (inc < 20 && L.length >= 20 ? '. Для норми потрібно 20–30 чітких крил: краще перезняти нечіткі.' : '')); return;
      }
      cur = todo[i]; orig = cur.landmarks.slice(); moved = false;
      $('ck-t').textContent = (cur.manyOf ? String(cur.wlabel || '').replace(/^крило\s*/i, 'К') + ' · ' + String(cur.file).split(' · ')[0] : cur.file);
      var sk = cur.conf && cur.conf.skip;
      var unc = cur.st !== 'fixed' && cur.info && cur.info.unclear;
      $('ck-n').textContent = done() + ' з ' + L.length + (sk ? ' · не враховано' + (REJECT[cur.excl] && cur.excl !== 'other' ? ': ' + REJECT[cur.excl] : '') : cur.conf ? ' · прийнято' : '') + (unc && !cur.conf ? ' · нечітко' : wSt(cur) === 'dbt' && !cur.conf ? ' · сумнівне' : '');
      $('ck-skip').textContent = sk ? 'Повернути' : 'Не враховувати';
      // Нечітке: головна дія - «Не враховувати», врахувати - лише якщо точки справді видно.
      $('ck-ok').textContent = unc && !cur.conf ? 'Точки видно, врахувати' : '✓ Прийняти';
      $('ck-ok').classList.toggle('primary', !(unc && !cur.conf)); $('ck-skip').classList.toggle('primary', !!(unc && !cur.conf));
      $('ck-all').hidden = !cur.manyOf; $('ck-prev').disabled = i === 0;
      bulk = null; mode(!!(only && only.edit)); $('ck-done').textContent = i < todo.length - 1 ? 'Зберегти й далі' : 'Зберегти й вийти';
      if (unc && !cur.conf && cur.info.unclearNote) hint(esc(cur.info.unclearNote) + ' <b>Як перезняти:</b> ближче, щоб крило займало більшу частину кадру, рівне світло без відблисків, фокус на жилках. Якщо точки все ж на перетинах - «Точки видно, врахувати».');
      ckCrop(cur).then(function (cr) {
        var toC = function (P) { return cr ? P.map(function (p) { return p ? [p[0] - cr.x, p[1] - cr.y] : null; }) : P.map(function (p) { return p ? p.slice() : null; }); };
        if (ed) ed.destroy();
        var host = $('ck-ed'); ed = new window.BMEditor(host, { src: cr ? cr.src : cur.src, points: toC(cur.landmarks), pin: true, fitPts: true, showNums: false, editable: false,
          bad: (cur.iss && cur.st !== 'fixed') ? cur.iss.pts || [] : [],
          onSelChange: function (k) { var b = $('ck-pin'); if (b) b.hidden = !(edit && k >= 0); var r = $('ck-reset'); if (r) r.title = edit && k >= 0 ? 'Повернути вибрану точку туди, куди поставила програма' : 'Повернути всі точки туди, куди поставила програма'; },
          onChange: function (pts) { if (!ed || !ed.ready || !edit) return; ckBtns(); var P = cr ? pts.map(function (p) { return p ? [p[0] + cr.x, p[1] + cr.y] : null; }) : pts;
            var dif = P.length === BMWing.N && P.some(function (p, k) { var q = cur.landmarks[k]; return !p !== !q || (p && (Math.abs(p[0] - q[0]) > 0.05 || Math.abs(p[1] - q[1]) > 0.05)); });
            if (dif) { moved = true; cur.landmarks = P; } } });
        host.appendChild(zEl);   // кнопки збільшення лишаються поверх крила
        if (window.BMT) window.BMT.ed = ed;   // лише для наскрізного тесту (?bmtest)
        // 1.44.0: обране збільшення переходить на наступне крило, крило - по центру.
        if (Q.ckZoom && Q.ckZoom > 1.01) { var e1 = ed, t0 = Date.now(), zt = setInterval(function () { if (e1 !== ed || Date.now() - t0 > 4000) return clearInterval(zt); if (e1.ready && e1.fitScale) { clearInterval(zt); e1.zoom(Q.ckZoom); } }, 50); }
      });
    };
    var accept = function () {
      if (moved) { if (!cur.lmAuto) cur.lmAuto = orig; cur.st = 'fixed'; calc(cur); }
      cur.conf = { at: Date.now(), by: S.me ? S.me.id : null, ed: !!(cur.lmAuto) };
      if (cur.excl && AUTO_EX[cur.excl]) delete cur.excl;   // людина подивилась і прийняла: крило рахується
      calc(cur);   // 1.47.0: перерахувати підказки («КІ ненадійний» зникає після підтвердження)
      i++; qSave(); show();
    };
    var key = function (e) { if (e.key === 'Escape') { if (ov.querySelector('.ck-ask')) return; return $('ck-x').click(); } if (e.key === 'Enter' && !/INPUT|BUTTON/.test((e.target || {}).tagName)) { e.preventDefault(); if (edit) { mode(false); accept(); } else accept(); } };
    var cancelEd = function () { cur.landmarks = orig.slice(); moved = false; mode(false); if (ed) ed.setPoints(ckCropPts(cur)); };
    document.addEventListener('keydown', key); window.addEventListener('hashchange', close);
    // 1.50.8: хрестик - вийти, нічого не змінивши: невідпрацьовані зсуви точок відкидаємо (раніше вони тихо лишались у крилі).
    $('ck-x').addEventListener('click', function () {
      if (!(edit && moved && cur)) return close(true);
      // 1.50.8: точки рухали - коротко питаємо, щоб робота не зникла випадково.
      var d = document.createElement('div'); d.className = 'ck-ask'; d.innerHTML = '<p>Зберегти зміни точок?</p><div class="btns"><button type="button" class="btn primary" data-a="y">Зберегти</button><button type="button" class="btn" data-a="n">Не зберігати</button><button type="button" class="linkbtn" data-a="c">Назад до точок</button></div>';
      ov.appendChild(d);
      d.addEventListener('click', function (e) { var a = e.target.getAttribute && e.target.getAttribute('data-a'); if (!a) return; d.remove();
        if (a === 'y') { mode(false); accept(); if (ov.isConnected) close(true); } else if (a === 'n') { cur.landmarks = orig.slice(); moved = false; close(true); } });
    });
    $('ck-ok').addEventListener('click', accept);
    $('ck-edit').addEventListener('click', function () { mode(true); setTimeout(ckBtns, 0); });
    $('ck-done').addEventListener('click', function () { mode(false); accept(); });
    // Назад / Вперед сірі, коли кроку немає.
    var ckBtns = function () { if (!ed) return; $('ck-undo').disabled = !ed.canUndo(); $('ck-redo').disabled = !ed.canRedo(); };
    $('ck-undo').addEventListener('click', function () { if (ed) { ed.undo(); ckBtns(); } });
    $('ck-redo').addEventListener('click', function () { if (ed) { ed.redo(); ckBtns(); } });
    // «Скинути все» - до автоматичних точок (або до тих, що були на початку), одним кроком, який теж можна скасувати.
    $('ck-reset').addEventListener('click', function () { if (!ed) return; var base = cur.lmAuto || orig, cr = cur._crop && cur.manyOf ? cur._crop : null, B = cr ? base.map(function (p) { return p ? [p[0] - cr.x, p[1] - cr.y] : null; }) : base;
      if (ed.sel >= 0) ed.resetOne(ed.sel, B[ed.sel]); else ed.resetTo(B); ckBtns(); });
    $('ck-pin').addEventListener('click', function () { if (ed) ed.pinSel(); });
    $('ck-zi').addEventListener('click', function () { if (ed) ed.zoom(1.4); });
    $('ck-zo').addEventListener('click', function () { if (ed) ed.zoom(1 / 1.4); });
    $('ck-zf').addEventListener('click', function () { if (ed) ed.fit(); });
    $('ck-prev').addEventListener('click', function () { if (i > 0) { i--; show(); } });
    $('ck-skip').addEventListener('click', function () {
      if (cur.conf && cur.conf.skip) { delete cur.conf; if (cur.excl && !AUTO_EX[cur.excl]) delete cur.excl; calc(cur); qSave(); show(); return; }   // «Повернути»
      $('ck-fv').hidden = true; $('ck-fw').hidden = false; });   // 1.44.0: спершу швидкий вибір причини
    qsa('[data-why]', ov).forEach(function (b) { b.addEventListener('click', function () {
      cur.excl = b.getAttribute('data-why'); cur.conf = { at: Date.now(), by: S.me ? S.me.id : null, skip: true, why: cur.excl }; calc(cur); i++; qSave(); show(); }); });
    $('ck-whyx').addEventListener('click', function () { mode(false); });
    // Усе фото (скельце) не враховувати - з можливістю повернути, фото й точки не стираються.
    $('ck-all').addEventListener('click', function () {
      var g = cur.manyOf, W = Q.items.filter(function (x) { return x.manyOf === g && x.landmarks; }), was = W.map(function (x) { return { x: x, excl: x.excl, conf: x.conf }; });
      W.forEach(function (x) { x.excl = 'other'; x.conf = { at: Date.now(), by: S.me ? S.me.id : null, skip: true }; calc(x); }); qSave();
      var nx = todo.findIndex(function (x, k) { return k > i && x.manyOf !== g; });
      toast('Усе фото не враховано: ' + W.length + ' крил.');
      ov._undoAll = function () { was.forEach(function (o) { o.x.excl = o.excl; if (o.conf) o.x.conf = o.conf; else delete o.x.conf; calc(o.x); }); qSave(); show(); };
      i = nx < 0 ? todo.length : nx; show();
      bulk = 'Попереднє фото не враховано. <button type="button" class="linkbtn" id="ck-uall">Повернути</button>'; hint(bulk);
      var u = $('ck-uall'); if (u) u.addEventListener('click', function () { var f = ov._undoAll; ov._undoAll = null; i = Math.max(0, todo.indexOf(W[0])); if (f) f(); });
    });
    show();
  }
  function ckCropPts(it) { var cr = it._crop && it.manyOf ? it._crop : null; return cr ? it.landmarks.map(function (p) { return p ? [p[0] - cr.x, p[1] - cr.y] : null; }) : it.landmarks.map(function (p) { return p ? p.slice() : null; }); }
  /* 1.44.0: результат лише після перевірки точок, якщо людина не обрала «Хочу швидкий автоматичний результат». */
  function quickPref() { try { return localStorage.getItem('bm-quick' + (S.me ? '-' + S.me.id : '')) === '1'; } catch (e) { return false; } }
  function setQuickPref(v) { try { localStorage.setItem('bm-quick' + (S.me ? '-' + S.me.id : ''), v ? '1' : '0'); } catch (e) {} }
  function ckGate() { if (quickPref()) return null; var Lc = ckList(), n = Lc.filter(function (x) { return x.conf; }).length; return Lc.length && n < Lc.length ? { n: n, all: Lc.length } : null; }
  function gateCard(g) {
    var busy = Q.items.some(function (x) { return x.st === 'wait' || x.st === 'run' || x.st === 'manyq'; });
    return '<div class="card q-ck q-gate"><div><b>Перевірте точки: ' + g.n + ' з ' + g.all + '.</b> <span class="small muted">Результат зʼявиться, коли всі крила буде прийнято або не враховано' + (busy ? '; готові можна перевіряти вже зараз' : '') + '.</span></div>' +
      '<button type="button" class="btn primary" data-ck="">Перевірити ' + (g.all - g.n) + ' ' + plural(g.all - g.n, 'крило', 'крила', 'крил') + '</button>' +
      (!S.me ? '' : '<p class="small muted" style="margin:.4rem 0 0">Хочете бачити результат одразу, без перевірки? Увімкніть це в <a href="#/settings">Налаштуваннях</a>.</p>') + '</div>';
  }
  function autoCheck() {
    if (quickPref() || Q.ckShut || qs('.ck-ov') || location.hash.indexOf('quick') < 0 && location.pathname.indexOf('quick') < 0) return;
    if (Q.items.some(function (x) { return x.st === 'wait' || x.st === 'run' || x.st === 'manyq'; })) return;
    if (ckGate()) openCheck();
  }
  function checkBar() {
    if (Q.items.some(function (x) { return x.st === 'wait' || x.st === 'run' || x.st === 'manyq'; })) return '';
    var L = ckList(), n = L.filter(function (x) { return x.conf; }).length; if (!L.length) return '';
    if (n >= L.length) return '<div class="card q-ck ok"><b class="ok-t">✓ Точки підтверджено' + (L.length > 1 ? ' на всіх ' + L.length + ' ' + plural(L.length, 'крилі', 'крилах', 'крилах') : '') + '.</b> <button type="button" class="btn sm" data-ck="">Переглянути ще раз</button></div>';
    return '<div class="card q-ck"><div><b>Перевірте точки:</b> підтверджено ' + n + ' з ' + L.length + '. <span class="small muted">Результат автоматичний, точки не перевірено.</span></div>' +
      '<button type="button" class="btn primary" data-ck="">Перевірити ' + (L.length - n) + ' ' + plural(L.length - n, 'крило', 'крила', 'крил') + '</button></div>';
  }
  function openFix(id) {
    var it = Q.items.filter(function (x) { return x.id === id; })[0];
    // 1.50.15 (Євген: «Виправити» відкривало старий редактор): скрізь одне нове вікно точок, із збереженими точками.
    // Без жодної точки - не відкриваємо: ставити точки з нуля не даємо (Євген, 31.12).
    if (it && it.landmarks && !it.demo) return openCheck({ id: it.id, edit: true });
    if (it && !it.landmarks) return toast('Фото неякісне: точок немає. Додайте, будь ласка, інше фото.');
    if (!it || (!it.landmarks && !(it.manyOf && it.cand))) return;
    // Крило зі скельця (1.35.0): у редакторі лише його ділянка, збільшена; точки переводимо назад у координати фото.
    if (it.manyOf && !it._crop) {
      var P = (it.landmarks || it.approx || []).filter(Boolean), c = it.cand || {}, L = c.lengthPx || 120, bx;
      if (P.length >= 3) { var xs = P.map(function (p) { return p[0]; }), ys = P.map(function (p) { return p[1]; }); bx = [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)]; L = Math.max(L, bx[2] - bx[0]); }
      else bx = [c.cx - 0.5 * L, c.cy - 0.3 * L, c.cx + 0.5 * L, c.cy + 0.3 * L];
      var pd = 0.35 * L;
      return loadImage(it.src).then(function (img) {
        var x0 = Math.max(0, Math.floor(bx[0] - pd)), y0 = Math.max(0, Math.floor(bx[1] - pd)), x1 = Math.min(img.naturalWidth, Math.ceil(bx[2] + pd)), y1 = Math.min(img.naturalHeight, Math.ceil(bx[3] + pd));
        var cv = document.createElement('canvas'); cv.width = x1 - x0; cv.height = y1 - y0; cv.getContext('2d').drawImage(img, x0, y0, cv.width, cv.height, 0, 0, cv.width, cv.height);
        it._crop = { x: x0, y: y0, src: cv.toDataURL('image/png') }; openFix(id);
      });
    }
    var host = qs('#q-edit'), cr = it._crop && it.manyOf ? it._crop : null;
    var toC = function (L) { return cr && L ? L.map(function (p) { return p ? [p[0] - cr.x, p[1] - cr.y] : null; }) : L; };
    var fromC = function (L) { return cr && L ? L.map(function (p) { return p ? [p[0] + cr.x, p[1] + cr.y] : null; }) : L; };
    var orig = { landmarks: it.landmarks ? it.landmarks.slice() : null, st: it.st };
    host.innerHTML = '<h2>Виправлення: ' + esc(it.file) + '</h2><p class="small muted" id="q-ed-live">Результат перераховується сам, щойно ви пересунете точку. <button type="button" class="hd-i" data-hdi="pts" aria-label="Що означають точки" title="Що означають точки">i</button></p><div id="q-ed"></div><div class="btns"><button class="btn primary" id="q-ed-done">Готово</button>' + (it.manyOf ? '<button class="btn" type="button" id="q-ed-notwing">Це не крило</button>' : '') + '<button class="btn" id="q-ed-cancel">Скасувати</button></div>';
    editorUi(qs('#q-ed', host), { src: cr ? cr.src : it.src, file: it.file, points: it.landmarks ? toC(it.landmarks.slice()) : it.approx ? toC(it.approx.slice()) : [], pxPerMm: parseFloat(Q.ppm) || null, asp: cr ? null : it.asp, local: true, fixOnly: true,
      bad: (it.iss && it.st !== 'fixed' && !it.demo) ? it.iss.pts : [],
      onPoints: function (pts, changed) {
        if (!changed) return;
        if (pts.length === BMWing.N) { it.landmarks = fromC(pts.slice()); it.st = 'fixed'; }
        calc(it); render();
        // Показуємо, що перераховано: точки 5 і 19 на КІ не впливають, тож КІ може лишитись тим самим.
        var lv = qs('#q-ed-live', host), r = it.r;
        if (lv && r) lv.innerHTML = '<b class="ok-t">✓ Перераховано автоматично.</b> Кубітальний індекс ' + fmt(r.ci_goetze, 2) + ' (рахується з точок 1, 2 і 4)' +
          (DS_ON ? ', дискоїдальне зміщення ' + (r.ds_sign == null ? '–' : dsTxt(r) + fmt(Math.abs(r.ds_angle), 1) + '°') + ' (з точок 3, 5, 7 і 19)' : '') + '. Висновок угорі вже оновлено.';
      } });
    qs('#q-ed-cancel', host).addEventListener('click', function () {
      it.landmarks = orig.landmarks; it.st = orig.st; calc(it); render();
      host.innerHTML = ''; if (S.editor) { S.editor.destroy(); S.editor = null; } qs('#q-out').scrollIntoView({ behavior: 'smooth' });
    });
    // 1.40.0: після «Готово» на скельці - одразу наступне крило, що потребує правки.
    var nextFix = function () { if (!it.manyOf) return null; var L = Q.items.filter(function (x) { return x.manyOf === it.manyOf && x.id !== it.id && wSt(x) !== 'ok' && (x.landmarks || x.cand); });
      return L.filter(function (x) { return x.id > it.id; })[0] || L[0] || null; };
    var closeEd = function () { host.innerHTML = ''; if (S.editor) { S.editor.destroy(); S.editor = null; } };
    qs('#q-ed-done', host).addEventListener('click', function () { if (it.st === 'fixed') toast('Збережено й перераховано'); closeEd(); render(); var nx = nextFix(); if (nx) openFix(nx.id); else qs('#q-out').scrollIntoView({ behavior: 'smooth' }); });
    var nw = qs('#q-ed-notwing', host); if (nw) nw.addEventListener('click', function () { var nx = nextFix(); it.excl = 'notwing'; it.landmarks = null; it.st = 'need'; it.reason = 'not_wing'; calc(it); closeEd(); render(); toast('Позначено: це не крило'); if (nx) openFix(nx.id); });
    host.scrollIntoView({ behavior: 'smooth' });
  }

  // ───────────────────────────────────────────── редактор ───
  /*
   * opts: src, file, points, pxPerMm, local (без сервера), wing (рядок із бази), canEdit, onSave
   */
  function editorUi(host, opts) {
    var editable = opts.local || opts.canEdit;
    host.innerHTML =
      '<div class="ed-page">' +
      (opts.caption ? '<p class="small muted pad" style="margin:0">' + esc(opts.caption) + '</p>' : '') +
      '<div class="ed-bar"><canvas class="ed-ref" id="ed-ref" width="150" height="52" title="Де ставити наступну точку"></canvas>' +
      '<div class="ed-hint" id="ed-hint"></div></div>' +
      '<div class="ed-layout"><div><div id="ed-host" class="ed"></div>' +
      '<div class="ed-tools">' +
      (editable ? '<button class="btn" id="ed-undo" title="Скасувати (Ctrl+Z)">↶ Назад</button>' +
                  '<button class="btn" id="ed-last" title="Прибрати останню точку">− точка</button>' : '') +
      '<button class="btn" id="ed-zin" aria-label="Збільшити">＋</button><button class="btn" id="ed-zout" aria-label="Зменшити">－</button>' +
      '<button class="btn" id="ed-fit">Вписати</button>' +
      '<label class="wv-chk ed-num"><input type="checkbox" id="ed-num"> Номери</label>' +
      '<label class="wv-chk"><input type="checkbox" id="ed-gray"> Чорно-біле</label>' +
      '<label class="wv-chk"><input type="checkbox" id="ed-hide"> Сховати точки</label>' +
      (editable ? '<button class="btn" id="ed-cal">Масштаб</button><button class="btn danger" id="ed-clear">Очистити</button>' : '') +
      (opts.local ? '' : (editable ? '<button class="btn primary" id="ed-save">Зберегти</button><button class="btn" id="ed-cancel" title="Вийти з редагування без збереження">Скасувати</button>' : '')) +
      '</div></div>' +
      '<div class="results" id="ed-res"></div></div>' +
      '<div class="pad no-print"' + (opts.fixOnly ? ' hidden' : '') + '><div class="field" style="max-width:22rem"><label>Масштаб <span class="unit">пікселів на мм</span></label>' +
      '<input type="number" step="0.001" min="0" id="ed-ppm" value="' + esc(opts.pxPerMm || '') + '"' + (editable ? '' : ' disabled') + '>' +
      '<div class="help">З роздільності сканера (1200 dpi = 47,244 пікс/мм) або кнопкою «Масштаб» по лінійці на фото. Потрібен для розміру крила в мм; індекси від масштабу не залежать.</div></div>' +
      (opts.local && !opts.fixOnly ? '<div class="btns"><button class="btn" id="ed-tps">Завантажити TPS</button><button class="btn" id="ed-csv">Завантажити CSV координат</button></div>' : '') +
      '</div></div>';

    var ref = qs('#ed-ref', host), refImg = new Image();
    refImg.src = BMApi.base + 'assets/demo/AT-0001-031-003678-R.png';
    function drawRef(next) {
      var c = ref.getContext('2d'), D = BMWing.DEMO;
      if (!refImg.complete) { refImg.onload = function () { drawRef(next); }; return; }
      var s = Math.min(ref.width / D.width, ref.height / D.height);
      c.fillStyle = '#222'; c.fillRect(0, 0, ref.width, ref.height);
      c.drawImage(refImg, 0, 0, D.width * s, D.height * s);
      D.landmarks.forEach(function (p, i) {
        BMPin(c, p[0] * s, p[1] * s, i === next, 1, i);
        if (i === next) { c.strokeStyle = '#4fc3ff'; c.lineWidth = 1.2; c.beginPath(); c.arc(p[0] * s, p[1] * s, 7, 0, 7); c.stroke(); }
      });
    }

    var ppmInput = qs('#ed-ppm', host);
    var ed = new BMEditor(qs('#ed-host', host), {
      src: opts.src, points: opts.points || [], editable: editable, pxPerMm: opts.pxPerMm,
      // Номери: за замовчуванням увімкнені, поки точки ставлять вручну (видно, яка наступна), далі - як вибрала людина.
      showNums: (opts.points || []).length < BMWing.N || localStorage.getItem('bm_ed_num') === '1', bad: opts.bad || [], ds: DS_ON,
      onError: function () { toast('Не вдалося відкрити фото.', true); },
      onChange: function (pts) { update(pts); }
    });
    S.editor = ed;
    var dirty = false, first = true;
    S.editorDirty = false;

    function update(pts) {
      if (!first) dirty = true;
      first = false;
      S.editorDirty = dirty && !opts.local;
      var n = pts.length;
      qs('#ed-hint', host).innerHTML = n < BMWing.N
        ? 'Поставте точку <b>' + (n + 1) + '</b> з 19 <span class="muted small">(червона на зразку)</span>'
        : (editable ? '19 точок поставлено. Перевірте положення: точку можна перетягнути.' : '19 точок');
      drawRef(n < BMWing.N ? n : -1);
      var ppm = parseFloat(ppmInput.value) || null;
      var r = n === BMWing.N ? BMWing.compute(BMWing.toMeasure(pts, opts.asp), ppm) : null; // виміри - з виправленням пропорцій кадру
      qs('#ed-res', host).innerHTML = r ? resultCards(r, true) : '<div class="muted small">Результати зʼявляться після 19-ї точки.</div>';
      if (opts.onPoints) opts.onPoints(pts.slice(), dirty);
    }
    ppmInput.addEventListener('input', function () { dirty = true; update(ed.points); });

    function b(id, fn) { var el = qs('#' + id, host); if (el) el.addEventListener('click', fn); }
    b('ed-undo', function () { ed.undo(); });
    b('ed-last', function () { ed.removeLast(); });
    b('ed-zin', function () { ed.zoom(1.5); });
    b('ed-zout', function () { ed.zoom(1 / 1.5); });
    b('ed-fit', function () { ed.fit(); });
    var numEl = qs('#ed-num', host); numEl.checked = ed.showNums;
    numEl.addEventListener('change', function () { localStorage.setItem('bm_ed_num', numEl.checked ? '1' : '0'); ed.setNums(numEl.checked); });
    // Чорно-біле - лише вигляд (запамʼятовується); «Сховати точки» - глянути на жилки під точками, щоразу вимкнено.
    var grEl = qs('#ed-gray', host), hdEl = qs('#ed-hide', host);
    grEl.checked = lsGet('bm-gray') === '1'; if (grEl.checked) ed.setGray(true);
    grEl.addEventListener('change', function () { lsSet('bm-gray', grEl.checked ? '1' : null); ed.setGray(grEl.checked); });
    hdEl.addEventListener('change', function () { ed.setHide(hdEl.checked); });
    b('ed-clear', function () { if (window.confirm('Прибрати всі точки?')) ed.clear(); });
    b('ed-cal', function () {
      toast('Торкніться двох поділок лінійки на фото');
      ed.startCalibration(function (px) {
        var mm = parseFloat(String(window.prompt('Відстань між цими точками, мм:', '1') || '').replace(',', '.'));
        if (mm > 0) { ppmInput.value = (px / mm).toFixed(3); dirty = true; update(ed.points); toast('Масштаб: ' + (px / mm).toFixed(2) + ' пікс/мм'); }
      });
    });
    b('ed-tps', function () {
      if (ed.points.length !== 19) return toast('Потрібно 19 точок', true);
      download(opts.file.replace(/\.\w+$/, '') + '.tps', 'text/plain', BMWing.toTps([{ landmarks: BMWing.toMeasure(ed.points, opts.asp), height: BMWing.measureH(ed.img.naturalHeight, opts.asp), file: opts.file, pxPerMm: parseFloat(ppmInput.value) || null }]));
    });
    b('ed-csv', function () {
      if (ed.points.length !== 19) return toast('Потрібно 19 точок', true);
      download(opts.file.replace(/\.\w+$/, '') + '-coordinates.csv', 'text/csv', BMWing.toCsv([{ landmarks: BMWing.toMeasure(ed.points, opts.asp), height: BMWing.measureH(ed.img.naturalHeight, opts.asp), file: opts.file }]));
    });
    b('ed-save', function () {
      var pts = ed.points;
      if (pts.length && pts.length !== 19) return toast('Поставте всі 19 точок або очистіть розмітку.', true);
      var btn = qs('#ed-save', host); btn.disabled = true;
      BMApi.post('/wings/' + opts.wing.id, { landmarks: pts.length ? pts : null, px_per_mm: ppmInput.value || null, aspect_fix: pts.length ? BMWing.aspStr(opts.asp) : null })
        .then(function () { dirty = false; S.editorDirty = false; toast('Збережено'); if (opts.onSave) opts.onSave(); })
        .catch(fail).then(function () { btn.disabled = false; });
    });
    b('ed-cancel', function () {
      if (dirty && !window.confirm('Скасувати всі зміни точок і вийти з редагування?')) return;
      dirty = false; S.editorDirty = false; window.onbeforeunload = null;
      if (opts.onCancel) opts.onCancel(); else history.back();
    });
    window.onbeforeunload = function () { return dirty && !opts.local ? 'Є незбережені зміни' : undefined; };
    return ed;
  }

  function resultCards(r, compact) {
    var dz = r.ds_sign > 0 ? '+' : (r.ds_sign < 0 ? '−' : '0');
    return '' +
      kpi(fmt(r.ci_goetze, 2), 'Кубітальний індекс за Гетце (a/b)') +
      (pctOn() ? kpi(fmt(r.ci_alpatov, 1) + ' %', 'Кубітальний індекс за Алпатовим (b/a·100)') : '') +
      (DS_ON ? kpi(r.ds_sign == null ? '–' : dz + ' ' + fmt(Math.abs(r.ds_angle), 1) + '°', 'Дискоїдальне зміщення' + (r.ds_sign == null ? ' (немає потрібних точок)' : '')) : kpi('…', DS_PREP)) +
      kpi(fmt(r.ci_a, 1) + ' / ' + fmt(r.ci_b, 1), 'Жилки a (2–4) / b (1–2), пікс.') +
      kpi(r.centroid_mm ? fmt(r.centroid_mm, 3) + ' мм' : fmt(r.centroid_px, 0) + ' пікс.', 'Розмір центроїда' + (r.centroid_mm ? '' : ' (немає масштабу)'));
  }
  function kpi(v, label) { return '<div class="kpi"><b>' + v + '</b><span>' + esc(label) + '</span></div>'; }

  /*
   * Орієнтовне пояснення для користувача. Значення з методичних рекомендацій (розд. 2.3, 8.2):
   * темна лісова КІ(Г) ≤ 1,9 і ДЗ ≤ 0 (Thunman); карніка КІ(Г) > 2,5 (DIB 2021);
   * українська й карпатська близько 2,2–2,6 (монографія 2021). Норми наказу
   * № 234/2015 і монографії розходяться (ПИТАННЯ 6), тому це не висновок.
   */
  function explain(ciG, dsPos) {
    if (ciG == null) return '';
    var t = [];
    if (ciG <= 1.9 && (dsPos == null || dsPos < 50)) t.push('Низький індекс і переважно непозитивне зміщення: так виглядають крила темної лісової (поліської) бджоли <i>A. m. mellifera</i>.');
    else if (ciG >= 2.2 && ciG <= 2.6) t.push('Індекс у межах, які монографія «Бджільництво України» (2021) наводить для української і карпатської бджіл (близько 2,2–2,6).');
    else if (ciG > 2.6) t.push('Високий індекс: такі значення типові для карпатської й карніки (для карніки понад 2,5).');
    else t.push('Індекс між типовими значеннями рас: можливе схрещування або мала кількість крил.');
    return '<div class="callout info">' + t.join(' ') + ' <br><span class="small">Це орієнтовна оцінка, а не висновок про расову належність. ' +
      'Для висновку потрібна проба з 20 і більше крил, класичні ознаки за наказом № 234/2015, а для еталонних сімей ще й мтДНК.</span></div>';
  }

  // ───────────────────────────────────────────── кабінет ───
  /* Створене без мережі (1.26.0): запис одразу видно в списках на пристрої з позначкою «не надіслано»,
     а його сторінка відкривається з копії. Справжній номер дасть сервер після надсилання. */
  var PEND_TOAST = 'Збережено на цьому пристрої. Надішлеться, щойно буде звʼязок і вхід.';
  function pendNote(what) { return '<div class="callout warn small">⏳ ' + what + ' ще не надіслано на сервер: вона збережена на цьому пристрої й надішлеться, щойно буде звʼязок і вхід. <a href="#/outbox">Чекає надсилання</a></div>'; }
  function cacheEdit(p, fn) { return BMApi.cached(p).then(function (c) { var d = c ? c.data : null; d = fn(d); if (d) return BMApi.putCache(p, d); }); }
  function offAdd(kind, it, parent, grand) {
    var pend = { _pending: true }, w = [];
    if (kind === 'apiary') {
      w.push(cacheEdit('/apiaries', function (d) { d = d || { ok: true, items: [] }; d.items.push(Object.assign({ n_colonies: 0 }, it, pend)); return d; }));
      w.push(cacheEdit('/apiaries/' + it.id + '/colonies', function () { return { ok: true, apiary: it, items: [] }; }));
    }
    if (kind === 'colony') {
      var ap = parent || { id: it.apiary_id, name: '' };
      w.push(cacheEdit('/apiaries/' + it.apiary_id + '/colonies', function (d) { if (!d) return null; d.items.push(Object.assign({ n_samples: 0 }, it, pend)); return d; }));
      w.push(cacheEdit('/analytics/colonies', function (d) { d = d || { ok: true, items: [], min_bees: 30 }; d.items.push({ id: it.id, code: it.code, apiary: ap.name, size: { k: '', t: 'не надіслано' }, _pending: true }); return d; }));
      w.push(cacheEdit('/colonies/' + it.id + '/samples', function () { return { ok: true, colony: it, apiary: { id: ap.id, name: ap.name }, items: [] }; }));
    }
    if (kind === 'sample') {
      var col = parent || { id: it.colony_id, code: '' }, apx = grand || { id: col.apiary_id, name: '' };
      var s = Object.assign({ status: 'draft', purpose: 'O', created_at: new Date().toISOString().slice(0, 19).replace('T', ' '), passport: null, morph_manual: null }, it, pend);
      w.push(cacheEdit('/colonies/' + it.colony_id + '/samples', function (d) { if (!d) return null; d.items.push(s); return d; }));
      w.push(cacheEdit('/samples/' + it.id, function () { return { ok: true, sample: s, colony: col, apiary: apx, wings: [], traits: [], dna: [], summary: {}, morph: null, can_edit: true, can_wings: true }; }));
    }
    return Promise.all(w);
  }
  /* «Чекає надсилання»: усе, що зберігається на пристрої й ще не потрапило в базу, з причиною. Конфлікт вирішує людина. */
  function outboxPage() {
    set('<h1>Чекає надсилання</h1><p class="muted">Зміни, збережені на цьому пристрої. Вони йдуть у базу по черзі, щойно є звʼязок і вхід; сервер щоразу перевіряє права й не створює дублів.</p><div id="ob"><p class="muted">Завантаження…</p></div>');
    var draw = function () {
      BMApi.outItems().then(function (a) {
        var host = qs('#ob'); if (!host) return;
        if (!a.length) { host.innerHTML = '<div class="empty">Усе надіслано. На пристрої нічого не чекає.</div>'; return; }
        var byTmp = {}; a.forEach(function (x) { if (x.tmp) byTmp[x.tmp] = x; });
        host.innerHTML = '<div class="btns"><button class="btn primary" id="ob-send">Надіслати зараз</button><button class="btn" id="ob-file">Зберегти файлом</button></div><ul class="list ob-list">' + a.map(function (x) {
          var st, act = '';
          if (x.conflict) {
            var ex = x.conflict.existing || {};
            st = '<span class="badge warn">конфлікт</span> ' + esc(x.conflict.error || '');
            if (x.conflict.kind === 'colony_code') act = '<button class="btn sm" data-ob="same" data-id="' + x.id + '">Це та сама сімʼя № ' + esc(ex.code || '') + '</button>';
            act += '<button class="btn sm" data-ob="rename" data-id="' + x.id + '">Змінити ' + (x.conflict.kind === 'colony_code' ? 'номер' : 'код') + '</button>';
          } else if (x.rej) { st = '<span class="badge bad">не прийнято</span> ' + esc(x.rej.error || ''); act = '<button class="btn sm" data-ob="retry" data-id="' + x.id + '">Спробувати ще</button>'; }
          else if (x.missing && x.missing.length) { var p = byTmp[x.missing[0]]; st = '<span class="badge">чекає</span> спершу має надіслатися ' + esc(p ? p.label : 'батьківський запис'); }
          else st = '<span class="badge">у черзі</span>';
          return '<li><div class="grow"><div class="title">' + esc(x.label || x.path) + '</div><div class="small">' + st + '</div><div class="small muted">збережено ' + esc(new Date(x.at).toLocaleString('uk-UA')) + '</div>' +
            (act ? '<div class="btns">' + act + '</div>' : '') + '</div></li>';
        }).join('') + '</ul>';
        qs('#ob-send').addEventListener('click', function () { BMApi.flush().then(draw); });
        qs('#ob-file').addEventListener('click', function () { BMApi.exportOut().then(function (j) { download('beemorf-chekaie-nadsylannia-' + localDay() + '.json', 'application/json', j); }); });
        qsa('[data-ob]', host).forEach(function (b) { b.addEventListener('click', function () {
          var how = b.getAttribute('data-ob'), id = +b.getAttribute('data-id'), val = null;
          if (how === 'rename') { val = window.prompt('Новий номер чи код:'); if (!val || !val.trim()) return; val = val.trim(); }
          if (how === 'same' && !window.confirm('Використати сімʼю, яка вже є на пасіці? Проби й виміри з цього пристрою підуть у неї, другої сімʼї з тим самим номером не буде.')) return;
          BMApi.resolveConflict(id, how, val).then(draw);
        }); });
      });
    };
    draw();
    window.addEventListener('bm-flushed', function h() { if (!qs('#ob')) return window.removeEventListener('bm-flushed', h); draw(); });
  }
  function cabinet() {
    set('<h1>Мої пасіки</h1><div id="fam-pick"></div><div id="list"><p class="muted">Завантаження…</p></div>' +
      // 1.35.0: один вхід для пачки фото: розкласти по вуликах і зберегти в кабінет (сторінка «Крило»).
      '<div class="btns"><a class="btn primary" href="#/quick">+ Додати фото</a><button class="btn" id="add">+ Додати пасіку</button></div><div id="form"></div><div id="ord-mine"></div><div id="fam-all"></div>' +
      (full() ? '' : '<div class="callout info small">Порядок роботи: пасіка → сімʼя → проба → фото крил → точки → результат. ' +
                     'Повний набір полів методики вмикається в <a href="#/settings">Налаштуваннях</a> («Повний»).</div>'));
    famPicker(qs('#fam-pick'), function (c) { location.hash = '#/colony/' + c.id; });
    BMApi.get('/apiaries').then(function (d) {
      qs('#list').innerHTML = d.items.length ? '<ul class="list">' + d.items.map(function (a) {
        return '<li><a href="#/apiary/' + a.id + '"><div class="grow"><div class="title">' + esc(a.name) + '</div><div class="small muted">' +
          esc([a.region, a.locality].filter(Boolean).join(', ') || 'місце не вказано') + ' · сімей: ' + a.n_colonies + '</div></div><span class="chev"></span></a></li>';
      }).join('') + '</ul>' : '<div class="empty">Ще немає жодної пасіки. Додайте першу.</div>';
    }).catch(fail);
    BMApi.get('/analytics/colonies').then(function (d) {
      if (!d.items.length) return;
      var h = qs('#fam-all'); if (!h) return;
      h.innerHTML = '<h2>Мої бджолині сімʼї <button type="button" class="hd-i" data-hdi="note" data-ttl="Мої бджолині сімʼї" data-t="' + esc('Скільки бджіл поточної матки вже виміряно. Для висновку про расу потрібно ' + d.min_bees + ' бджіл однієї сімʼї.') + '" aria-label="Що тут показано">i</button></h2>' +
        '<ul class="list">' + d.items.map(function (c) {
          var cls = c.size.k === 'ok' ? 'ok' : c.size.k === 'low' ? 'warn' : '';
          return '<li><a href="#/colony/' + c.id + '"><div class="grow"><div class="title">Сімʼя № ' + esc(c.code) + ' <span class="small muted">' + esc(c.apiary) + '</span></div>' +
            '<div class="small"><span class="badge ' + cls + '">' + esc(c.size.t) + '</span>' + (c.ci != null ? ' · КІ ' + fmt(c.ci, 2) : '') +
            (c.queen ? ' · матка ' + esc(c.queen) : '') + (c.last_at ? ' · аналіз ' + esc(fmtDay(c.last_at)) : '') + '</div></div><span class="chev"></span></a></li>';
        }).join('') + '</ul>';
    }).catch(function () {});
    BMApi.get('/orders').then(function (d) {
      var mine = d.items.filter(function (o) { return o.role === 'client'; }), h = qs('#ord-mine');
      if (!mine.length || !h) return;
      h.innerHTML = '<h2>Мої замовлення висновку</h2>' + orderFind() + orderList(mine, d.statuses); bindOrderFind();
    }).catch(function () {});
    qs('#add').addEventListener('click', function () { apiaryForm(qs('#form'), {}, function (a) { location.hash = '#/apiary/' + a.id; }); this.remove(); });
  }

  /* Сімʼя за номером: людина вводить номер, сайт підказує з її сімей (номер, пасіка, матка, дата останнього аналізу),
     щоб не сплутати однакові номери на різних пасіках. Без введення: кілька останніх, з якими працювали.
     Якщо такого номера немає: «Додати сімʼю 15» тут же, лише після натискання (мовчки не створюємо). Лише свої сімʼї. */
  function famPicker(host, onPick) {
    if (!host) return;
    host.innerHTML = '<div class="card fam-pick"><label for="fp-q"><b>Сімʼя за номером</b></label>' +
      '<input id="fp-q" type="search" autocomplete="off" placeholder="Введіть номер сімʼї, наприклад 15" aria-describedby="fp-help">' +
      '<div id="fp-list" class="fp-list" role="listbox"></div><p class="sr-only" id="fp-help">Почніть вводити номер. Enter відкриває сімʼю, якщо збіг один.</p></div>';
    var inp = qs('#fp-q', host), list = qs('#fp-list', host), cols = [], aps = [];
    var norm = function (v) { return String(v || '').toLowerCase().replace(/[\s№#-]+/g, ''); };
    var row = function (c) {
      return '<button type="button" class="fp-row" role="option" data-id="' + c.id + '"><b>№ ' + esc(c.code) + '</b><span class="small">' + esc(c.apiary) +
        (c.queen ? ' · матка ' + esc(c.queen) : '') + '</span><span class="small muted">' + (c.last_at ? 'аналіз ' + esc(fmtDay(c.last_at)) : 'аналізів ще немає') + '</span></button>';
    };
    var found = [];
    var draw = function () {
      var q = norm(inp.value);
      if (!q) {
        found = cols.slice().sort(function (a, b) { return String(b.last_at || '').localeCompare(String(a.last_at || '')) || b.id - a.id; }).slice(0, 4);
        list.innerHTML = found.length ? '<p class="small muted fp-cap">Останні:</p>' + found.map(row).join('') : '';
      } else {
        var exact = cols.filter(function (c) { return norm(c.code) === q; });
        found = exact.concat(cols.filter(function (c) { return norm(c.code) !== q && norm(c.code).indexOf(q) === 0; })).slice(0, 8);
        list.innerHTML = found.map(row).join('') + (exact.length ? '' : '<div class="fp-add" id="fp-add"></div>');
        var ad = qs('#fp-add', host);
        if (ad) {
          var code = inp.value.trim();
          if (!aps.length) ad.innerHTML = '<p class="small muted">Сімʼї № ' + esc(code) + ' немає. Щоб її додати, спершу додайте пасіку.</p>';
          else ad.innerHTML = '<p class="small">Сімʼї № ' + esc(code) + ' ще немає.</p>' + (aps.length > 1 ? '<label class="small">На пасіці <select id="fp-ap">' +
            aps.map(function (a) { return '<option value="' + a.id + '">' + esc(a.name) + '</option>'; }).join('') + '</select></label>' : '') +
            '<button type="button" class="btn sm" id="fp-new">+ Додати сімʼю ' + esc(code) + (aps.length === 1 ? ' на пасіку «' + esc(aps[0].name) + '»' : '') + '</button>';
          var nb = qs('#fp-new', host);
          if (nb) nb.addEventListener('click', function () {
            var apId = aps.length > 1 ? +qs('#fp-ap', host).value : aps[0].id;
            nb.disabled = true;
            BMApi.create('/colonies', { apiary_id: apId, code: code }, { kind: 'colony', label: 'сімʼя № ' + code }).then(function (d) {
              (d.queued ? offAdd('colony', d.item, aps.filter(function (a) { return +a.id === +apId; })[0]) : Promise.resolve()).then(function () {
                toast(d.queued ? PEND_TOAST : 'Сімʼю № ' + code + ' додано'); onPick(d.item); }); }).catch(function (e) { nb.disabled = false; fail(e); });
          });
        }
      }
      qsa('.fp-row', list).forEach(function (b) { b.addEventListener('click', function () {
        var id = +b.getAttribute('data-id'); onPick(cols.filter(function (c) { return +c.id === id; })[0]); }); });
    };
    inp.addEventListener('input', draw);
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (found.length === 1 || (found.length && norm(found[0].code) === norm(inp.value))) onPick(found[0]); } });
    Promise.all([BMApi.get('/analytics/colonies'), BMApi.get('/apiaries')]).then(function (rr) {
      cols = rr[0].items || []; aps = rr[1].items || [];
      if (!cols.length && !aps.length) { host.innerHTML = ''; return; }
      draw();
    }).catch(function () { host.innerHTML = ''; });
  }

  function apiaryForm(host, a, done) {
    host.innerHTML = '<form class="card form cols" id="af">' +
      field('name', 'Назва пасіки / власник', a.name, { required: true, full: true }) +
      field('region', 'Область', a.region, { help: 'Для анонімної статистики по областях. Окремо показуємо лише області, де щонайменше 3 пасічники, тож вас за нею не впізнати.' }) + field('locality', 'Населений пункт', a.locality) +
      field('latitude', 'Широта', a.latitude, { type: 'number', step: 'any', unit: 'десяткові градуси, WGS84' }) +
      field('longitude', 'Довгота', a.longitude, { type: 'number', step: 'any' }) +
      '<div class="full btns"><button type="button" class="btn sm" id="gps">📍 Взяти координати з телефона</button></div>' +
      (full() ? field('altitude_m', 'Висота н.р.м.', a.altitude_m, { type: 'number', unit: 'м' }) +
                selectField('migratory', 'Кочова пасіка', a.migratory, { '': '–', yes: 'так', no: 'ні' }) : '') +
      field('notes', 'Примітки', a.notes, { textarea: true, full: true }) +
      '<div class="full btns"><button class="btn primary">Зберегти</button>' + (a.id ? '<button type="button" class="btn danger" id="del">Видалити пасіку</button>' : '') + '</div></form>';
    var f = qs('#af', host);
    qs('#gps', host).addEventListener('click', function () {
      if (!navigator.geolocation) return toast('Геолокація недоступна', true);
      navigator.geolocation.getCurrentPosition(function (p) {
        f.latitude.value = p.coords.latitude.toFixed(5); f.longitude.value = p.coords.longitude.toFixed(5);
        if (f.altitude_m && p.coords.altitude) f.altitude_m.value = Math.round(p.coords.altitude);
      }, function () { toast('Не вдалося отримати координати', true); }, { enableHighAccuracy: true, timeout: 15000 });
    });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (a.id < 0) return toast('Пасіку ще не надіслано на сервер: змінити її можна після надсилання.', true);
      if (a.id) return BMApi.post('/apiaries/' + a.id, formData(f)).then(function (d) { toast('Збережено'); done(d.item); }).catch(fail);
      var body = formData(f);
      BMApi.create('/apiaries', body, { kind: 'apiary', label: 'пасіка «' + body.name + '»' }).then(function (d) {
        (d.queued ? offAdd('apiary', d.item) : Promise.resolve()).then(function () { toast(d.queued ? PEND_TOAST : 'Збережено'); done(d.item); }); }).catch(fail);
    });
    var del = qs('#del', host);
    if (del) del.addEventListener('click', function () {
      if (!window.confirm('Видалити пасіку разом з усіма сімʼями, пробами й фото крил?')) return;
      BMApi.post('/apiaries/' + a.id + '/delete').then(function () { location.hash = '#/cabinet'; }).catch(fail);
    });
  }

  function field(name, label, value, o) {
    o = o || {};
    var input = o.textarea
      ? '<textarea name="' + name + '" id="f-' + name + '">' + esc(value) + '</textarea>'
      : '<input name="' + name + '" id="f-' + name + '" type="' + (o.type || 'text') + '"' + (o.step ? ' step="' + o.step + '"' : '') +
        (o.required ? ' required' : '') + (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : '') + (o.inputmode ? ' inputmode="' + o.inputmode + '"' : '') +
        ' value="' + esc(value) + '">';
    return '<div class="field' + (o.full ? ' full' : '') + '"><label for="f-' + name + '">' + esc(label) +
      (o.unit ? ' <span class="unit">' + esc(o.unit) + '</span>' : '') + '</label>' + input +
      (o.help ? '<div class="help">' + esc(o.help) + '</div>' : '') + '</div>';
  }
  function selectField(name, label, value, options, o) {
    o = o || {};
    return '<div class="field' + (o.full ? ' full' : '') + '"><label for="f-' + name + '">' + esc(label) + '</label><select name="' + name + '" id="f-' + name + '">' +
      Object.keys(options).map(function (k) { return '<option value="' + esc(k) + '"' + (String(value == null ? '' : value) === k ? ' selected' : '') + '>' + esc(options[k]) + '</option>'; }).join('') +
      '</select>' + (o.help ? '<div class="help">' + esc(o.help) + '</div>' : '') + '</div>';
  }

  /* Поле зі словника методики (forms.json). */
  function dictField(f, value, prefix) {
    var name = (prefix || '') + f.key;
    var label = f.label + (f.required ? ' *' : '');
    var help = [f.note, f.example ? 'приклад: ' + f.example : ''].filter(Boolean).join('; ');
    if (f.type === 'enum') {
      var opts = { '': '–' };
      f.options.forEach(function (o) { opts[o] = (f.option_labels && f.option_labels[o]) || o; });
      return selectField(name, label, value, opts, { help: help });
    }
    var unit = /^(текст|ціле|РРРР-ММ-ДД)$/.test(f.unit || '') ? '' : f.unit;
    return field(name, label, value, {
      type: f.type === 'date' ? 'date' : (f.type === 'num' || f.type === 'int' ? 'number' : 'text'),
      step: f.type === 'int' ? '1' : 'any', unit: unit, help: help, inputmode: f.type === 'num' ? 'decimal' : null
    });
  }
  function dictFields(sheet, store, values, opts) {
    opts = opts || {};
    return S.forms.sheets[sheet].fields.filter(function (f) {
      return f.store === store && (full() || f.basic || opts.all) && (opts.skip || []).indexOf(f.key) < 0;
    }).map(function (f) { return dictField(f, values ? values[f.key] : '', opts.prefix); }).join('');
  }

  function apiary(id) {
    set('<p class="muted">Завантаження…</p>');
    BMApi.get('/apiaries/' + id + '/colonies').then(function (d) {
      var a = d.apiary;
      set('<div class="crumbs"><a href="#/cabinet">Пасіки</a> › ' + esc(a.name) + '</div>' +
        '<h1>' + esc(a.name) + '</h1><p class="muted small">' + esc([a.region, a.locality].filter(Boolean).join(', ')) +
        (a.latitude ? ' · ' + fmt(a.latitude, 5) + ', ' + fmt(a.longitude, 5) : '') + '</p>' +
        '<h2>Сімʼї</h2>' + (d.items.length ? '<ul class="list">' + d.items.map(function (c) {
          return '<li><a href="#/colony/' + c.id + '"><div class="grow"><div class="title">Сімʼя № ' + esc(c.code) + '</div><div class="small muted">' +
            esc(c.breed_declared || 'раса не вказана') + ' · проб: ' + c.n_samples + '</div></div><span class="chev"></span></a></li>';
        }).join('') + '</ul>' : '<div class="empty">Ще немає сімей.</div>') +
        '<div class="btns"><button class="btn primary" id="addc">+ Додати сімʼю</button><button class="btn" id="edit">Змінити пасіку</button></div><div id="form"></div>');
      qs('#addc').addEventListener('click', function () { colonyForm(qs('#form'), { apiary_id: +id, _apiary: a }, function (c) { location.hash = '#/colony/' + c.id; }); });
      qs('#edit').addEventListener('click', function () { apiaryForm(qs('#form'), a, function () { apiary(id); }); });
      if (+id < 0) qs('#form').insertAdjacentHTML('beforebegin', pendNote('Пасіку'));
    }).catch(fail);
  }

  /* Матка: одне поле «імʼя або номер». Номер BeeBreed (країна і 4 числа, останнє рік) сайт розпізнає сам, і всередині тексту,
     і пише дрібно під полем, що розпізнав. Це підказка: позначку можна прибрати, тоді все піде в імʼя. Розбирає сервер (queenIn). */
  var BB_RE = /(^|[^A-Za-z])([A-Za-z]{2})[-\s\/]+(\d{1,4})[-\s\/]+(\d{1,5})[-\s\/]+(\d{1,6})[-\s\/]+((?:19|20)\d{2})(?!\d)/;
  function queenFields(c) {
    var val = [c.queen_name, c.queen_beebreed].filter(Boolean).join(' ');
    return '<p class="full small muted" style="margin:.4rem 0 0">Матка цієї сімʼї. Результати рахуємо окремо для кожної матки: після заміни рахунок бджіл починається заново.</p>' +
      '<div class="field"><label for="f-queen">Матка: імʼя або номер</label><input name="queen" id="f-queen" value="' + esc(val) + '" placeholder="наприклад, К-17 від Петренка" autocomplete="off">' +
      '<input type="hidden" name="queen_bb_off" value=""><div class="help q-bb" aria-live="polite"></div></div>' +
      field('queen_year', 'Рік виведення матки', c.queen_year, { type: 'number' }) +
      field('queen_since', 'Дата підсадки', c.queen_since, { type: 'date' });
  }
  function bindQueen(form) {
    var inp = qs('#f-queen', form); if (!inp) return;
    var off = qs('[name=queen_bb_off]', form), hint = qs('.q-bb', form), yr = qs('[name=queen_year]', form);
    var show = function () {
      var m = BB_RE.exec(inp.value);
      if (!m || off.value) { hint.innerHTML = off.value && m ? 'Не вважаємо номером BeeBreed. <button type="button" class="linkish" data-bb="on">Це номер</button>' : ''; bind(); return; }
      var y = m[6], cy = yr && yr.value;
      hint.innerHTML = 'Номер BeeBreed: ' + esc(countryName(m[2].toUpperCase())) + ', рік народження ' + y + '. ' +
        (yr && !cy ? '<button type="button" class="linkish" data-bb="year">Вписати рік ' + y + '</button> · ' : '') +
        (cy && cy !== y ? '<span class="bad-t">Рік нижче інший (' + esc(cy) + ').</span> ' : '') +
        '<button type="button" class="linkish" data-bb="off">Це не номер</button>';
      bind();
    };
    var bind = function () {
      qsa('[data-bb]', hint).forEach(function (b) { b.addEventListener('click', function () {
        var k = b.getAttribute('data-bb');
        if (k === 'off') off.value = '1'; else if (k === 'on') off.value = ''; else if (k === 'year') yr.value = BB_RE.exec(inp.value)[6];
        show();
      }); });
    };
    inp.addEventListener('input', show); if (yr) yr.addEventListener('input', show); show();
  }

  function queenText(q) {
    var t = [q.beebreed_id || q.queen_beebreed, q.name || q.queen_name].filter(Boolean).join(' · ');
    var y = q.year || q.queen_year;
    return (t || 'матка без назви') + (y ? ', ' + y + ' р.' : '');
  }
  /* Аналітика сімʼї: усі бджоли поточної матки разом, норми рас і зміни в часі. */
  function familyBlock(host, colonyId) {
    BMApi.get('/colonies/' + colonyId + '/analytics').then(function (d) {
      var min = d.min_bees, c = d.colony;
      var rn = function (r) { var rc = normsOf().races.filter(function (x) { return x.id === r.id; })[0]; return raceUk(rc || { name: r.name }); };
      host.innerHTML = d.periods.map(function (p, i) {
        var t = p.total, cur = p.current;
        var when = cur ? (p.since ? 'з ' + fmtDay(p.since) : 'дата підсадки не вказана') : (p.since ? fmtDay(p.since) : '…') + ' – ' + fmtDay(p.until);
        if (!cur && !p.samples.length) return '';
        var szCls = t.size.k === 'ok' ? 'ok' : t.size.k === 'low' ? 'warn' : 'muted';
        var verdict = '';
        if (t.n_bees) {
          var list = t.races.filter(function (r) { return r.total > 0; }).map(function (r) {
            var on = r.met === r.total;
            return '<li class="' + (on ? 'on' : '') + '">' + (on ? '● ' : '○ ') + esc(rn(r)) + ' <span class="muted">' + r.met + ' з ' + r.total + '</span></li>';
          }).join('');
          verdict = t.n_bees >= min
            ? (t.fit.length ? '<p><b>Відповідає нормам:</b> ' + esc(t.races.filter(function (r) { return t.fit.indexOf(r.name) >= 0; }).map(rn).join(', ')) + '</p>' : '<p><b>Не відповідає повністю нормам жодної раси</b>, які ми маємо.</p>')
            : '<p class="small">Висновок про расу буде, коли наберете ' + min + ' бджіл. Поки що збігаються норми: ' + (t.fit_prelim.length ? esc(t.races.filter(function (r) { return t.fit_prelim.indexOf(r.name) >= 0; }).map(rn).join(', ')) : 'жодної раси') + ' (попередньо).</p>';
          verdict += '<details class="small"><summary>Скільки норм кожної раси збігається</summary><ul class="fam-races">' + list + '</ul>' +
            '<p class="muted">Лише міжнародні норми кубітального індексу. Норми наказу № 234/2015 у висновок не входять.</p></details>';
        }
        var pts = p.samples.filter(function (s) { return s.ci != null; });
        return '<div class="card fam' + (cur ? '' : ' old') + '"><div class="fam-h"><b>' + (cur ? 'Поточна матка: ' : 'Попередня матка: ') + esc(queenText(p)) + '</b> <span class="small muted">' + esc(when) + '</span></div>' +
          '<div class="fam-k"><div><span class="badge ' + szCls + '">Бджіл в аналізі: ' + esc(t.size.t) + '</span></div>' +
          (t.ci != null ? '<div>Кубітальний індекс: <b>' + fmt(t.ci, 2) + '</b>' + (t.ci_sd != null && t.n_wings > 1 ? ' <span class="muted small">± ' + fmt(t.ci_sd, 2) + '</span>' : '') + '</div>' : '') +
          (t.ds_pos != null ? '<div>Дискоїдальне зміщення: + ' + fmt(t.ds_pos, 0) + ' %, − ' + fmt(t.ds_neg, 0) + ' %</div>' : '') + '</div>' +
          verdict + (pts.length >= 2 ? famChart(pts) : '') +
          (p.samples.length ? '<div class="tbl-wrap"><table class="tbl fam-t"><thead><tr><th>Відбір</th><th>Проба</th><th>Бджіл</th><th>КІ</th><th>Аналіз</th></tr></thead><tbody>' +
            p.samples.slice().reverse().map(function (s) {
              return '<tr><td>' + esc(fmtDay(s.day)) + '</td><td><a href="#/sample/' + s.id + '">' + esc(s.code) + '</a></td><td class="num">' + s.n_bees + '</td><td class="num">' + (s.ci != null ? fmt(s.ci, 2) : '') + '</td><td>' + esc(s.analyzed_at ? fmtDay(s.analyzed_at) : '') + '</td></tr>';
            }).join('') + '</tbody></table></div>' : '<p class="small muted">Проб цієї матки ще немає.</p>') +
          (cur ? '<div class="btns"><button class="btn sm" id="q-new">Замінили матку</button></div><div id="q-form"></div>' : '') + '</div>';
      }).join('');
      var nb = qs('#q-new', host);
      if (nb) nb.addEventListener('click', function () {
        var h = qs('#q-form', host);
        h.innerHTML = '<form class="form cols" id="qf"><p class="full small">Поточну матку збережемо в історії, а нова почне свій рахунок бджіл з дати підсадки. Проби з датою відбору до цього дня лишаться за попередньою маткою.</p>' +
          queenFields({ queen_since: localDay() }) + dictField(S.forms.sheets.passport.fields.filter(function (f) { return f.key === 'queen_origin'; })[0], '') +
          '<div class="full btns"><button class="btn primary">Зберегти нову матку</button></div></form>';
        bindQueen(qs('#qf', h));
        qs('#qf', h).addEventListener('submit', function (e) {
          e.preventDefault();
          BMApi.post('/colonies/' + colonyId + '/queen', formData(this)).then(function () { toast('Нову матку збережено'); colony(colonyId); }).catch(fail);
        });
        this.remove();
      });
    }).catch(function (e) { host.innerHTML = '<p class="small muted">' + esc(e.message) + '</p>'; });
  }
  /* Кубітальний індекс у часі: точка на кожну пробу (за датою відбору). */
  function famChart(pts) {
    var W = 320, H = 110, P = 26;
    var xs = pts.map(function (s) { return new Date(s.day + 'T12:00:00').getTime(); }), ys = pts.map(function (s) { return s.ci; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys) - 0.1, y1 = Math.max.apply(null, ys) + 0.1;
    var X = function (v) { return P + (x1 > x0 ? (v - x0) / (x1 - x0) : 0.5) * (W - 2 * P); }, Y = function (v) { return H - 18 - (v - y0) / (y1 - y0) * (H - 30); };
    var path = pts.map(function (s, i) { return (i ? 'L' : 'M') + X(xs[i]).toFixed(1) + ' ' + Y(ys[i]).toFixed(1); }).join(' ');
    return '<figure class="fam-chart"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Кубітальний індекс у часі">' +
      '<path d="' + path + '" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".6"/>' +
      pts.map(function (s, i) { return '<circle cx="' + X(xs[i]).toFixed(1) + '" cy="' + Y(ys[i]).toFixed(1) + '" r="3.5"><title>' + esc(fmtDay(s.day) + ': КІ ' + fmt(s.ci, 2) + ', бджіл ' + s.n_bees) + '</title></circle>' +
        '<text x="' + X(xs[i]).toFixed(1) + '" y="' + (Y(ys[i]) - 7).toFixed(1) + '" text-anchor="middle">' + fmt(s.ci, 2) + '</text>'; }).join('') +
      '<text x="' + P + '" y="' + (H - 3) + '">' + esc(fmtDay(pts[0].day)) + '</text><text x="' + (W - P) + '" y="' + (H - 3) + '" text-anchor="end">' + esc(fmtDay(pts[pts.length - 1].day)) + '</text>' +
      '</svg><figcaption class="small muted">Кубітальний індекс за пробами в часі</figcaption></figure>';
  }

  function colonyForm(host, c, done) {
    var P = S.forms.sheets.passport.fields, byKey = {};
    P.forEach(function (f) { byKey[f.key] = f; });
    host.innerHTML = '<form class="card form cols" id="cf">' +
      field('code', 'Номер сімʼї на пасіці', c.code, { required: true }) +
      field('breed_declared', 'Раса за документами', c.breed_declared, { placeholder: 'наприклад, карпатська' }) +
      (full() ? field('breed_type', byKey.breed_type.label, c.breed_type, { help: byKey.breed_type.note }) +
                field('breed_type_doc', byKey.breed_type_doc.label, c.breed_type_doc, { help: byKey.breed_type_doc.note }) +
                dictField(byKey.queen_origin, c.queen_origin) +
                '' : '') +
      queenFields(c) +
      field('notes', 'Примітки', c.notes, { textarea: true, full: true }) +
      '<div class="full btns"><button class="btn primary">Зберегти</button>' + (c.id ? '<button type="button" class="btn danger" id="del">Видалити сімʼю</button>' : '') + '</div></form>';
    var f = qs('#cf', host);
    bindQueen(f);
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var body = formData(f); body.apiary_id = c.apiary_id;
      if (c.id < 0) return toast('Сімʼю ще не надіслано на сервер: змінити її можна після надсилання.', true);
      if (c.id) return BMApi.post('/colonies/' + c.id, body).then(function (d) { toast('Збережено'); done(d.item); }).catch(fail);
      BMApi.create('/colonies', body, { kind: 'colony', label: 'сімʼя № ' + body.code }).then(function (d) {
        (d.queued ? offAdd('colony', d.item, c._apiary) : Promise.resolve()).then(function () { toast(d.queued ? PEND_TOAST : 'Збережено'); done(d.item); }); }).catch(fail);
    });
    var del = qs('#del', host);
    if (del) del.addEventListener('click', function () {
      if (!window.confirm('Видалити сімʼю разом з пробами й фото?')) return;
      BMApi.post('/colonies/' + c.id + '/delete').then(function () { location.hash = '#/apiary/' + c.apiary_id; }).catch(fail);
    });
  }

  function colony(id) {
    BMApi.get('/colonies/' + id + '/samples').then(function (d) {
      var c = d.colony;
      set('<div class="crumbs"><a href="#/cabinet">Пасіки</a> › <a href="#/apiary/' + d.apiary.id + '">' + esc(d.apiary.name) + '</a> › сімʼя № ' + esc(c.code) + '</div>' +
        '<h1>Сімʼя № ' + esc(c.code) + '</h1><p class="muted small">' + esc([c.breed_declared, c.breed_type].filter(Boolean).join(' · ')) + '</p>' +
        '<h2>Аналітика сімʼї</h2><div id="fam"><p class="muted small">Завантаження…</p></div>' +
        '<h2>Проби</h2>' + (d.items.length ? '<ul class="list">' + d.items.map(function (s) {
          return '<li><a href="#/sample/' + s.id + '"><div class="grow"><div class="title">' + esc(s.code) + ' <span class="badge ' + (s.purpose === 'P' ? 'p' : '') + '">' + s.purpose + '</span> ' +
            badge(STATUS, s.status) + '</div><div class="small muted">відбір ' + esc(s.date ? fmtDay(s.date) : fmtDay(String(s.created_at).slice(0, 10))) + (s.analyzed_at ? ' · аналіз ' + esc(fmtDay(s.analyzed_at)) : '') + ' · крил: ' + s.n_wings + '</div></div><span class="chev"></span></a></li>';
        }).join('') + '</ul>' : '<div class="empty">Ще немає проб.</div>') +
        '<div class="btns"><button class="btn primary" id="adds">+ Нова проба</button><button class="btn" id="edit">Змінити сімʼю</button></div><div id="form"></div>');
      if (+id < 0) qs('#form').insertAdjacentHTML('beforebegin', pendNote('Сімʼю'));
      qs('#adds').addEventListener('click', function () {
        var year = new Date().getFullYear();
        sampleForm(qs('#form'), { colony_id: +id, _colony: c, _apiary: d.apiary, purpose: 'O', date: localDay(),
          code: 'UA-' + year + '-' + String(c.code).replace(/\W+/g, '') + '-' + (d.items.length + 1) }, function (s) { location.hash = '#/sample/' + s.id; });
      });
      qs('#edit').addEventListener('click', function () { colonyForm(qs('#form'), c, function () { colony(id); }); });
      if (+id < 0) qs('#fam').innerHTML = '<p class="muted small">Аналітика зʼявиться, коли сімʼю буде надіслано.</p>'; else familyBlock(qs('#fam'), id);
    }).catch(fail);
  }

  function sampleForm(host, s, done) {
    var P = S.forms.sheets.passport.fields, byKey = {};
    P.forEach(function (f) { byKey[f.key] = f; });
    var passport = s.passport || {};
    var pFilled = Object.keys(passport).filter(function (k) { return passport[k] != null && passport[k] !== ''; }).length;
    var simple = !specialist() && !full();   // 1.45.1: пасічникові - без підказок формату коду, розміру проби й посилань на методику
    host.innerHTML = '<form class="form" id="sf"><fieldset><legend>Проба</legend><div class="form cols cols3">' +
      field('code', byKey.sample.label, s.code, { required: true, help: simple ? '' : byKey.sample.note }) +
      (isPro() ? selectField('purpose', byKey.purpose.label, s.purpose, { O: 'O - ознайомче (орієнтовна оцінка)', P: 'P - племінне (наказ 234, серпень, 50 бджіл)' },
                   { help: 'Дані P і O не змішуються (методика 4.4, 9.8).' })
               : '<input type="hidden" name="purpose" value="O">') +
      field('date', 'Дата відбору бджіл', s.date, { type: 'date', help: 'Коли бджіл зібрали з вулика. Якщо не вказати, буде дата створення проби. Порівняння сімʼї в часі йде за цією датою.' }) +
      (simple ? '' : field('n_bees', byKey.n_bees.label, s.n_bees, { type: 'number', help: 'P: ' + (S.limits.p_min_bees || 50) + ' бджіл; O: не менше 30.' })) +
      (full() ? dictField(byKey.caste, s.caste) + dictField(byKey.source_frame, s.source_frame) + dictField(byKey.fixation, s.fixation) +
                field('collector', 'Хто відібрав', s.collector) : '') +
      field('notes', 'Примітки', s.notes, { textarea: true, full: true }) + '</div></fieldset>' +
      '<details class="fs-d"' + (s.id ? '' : ' open') + '><summary><b>Стан сімʼї й оцінки пасічника</b> <span class="small muted">заповнено ' + pFilled + (simple ? '' : ' · аркуш «Паспорт проби», п. 8.14 (COLOSS BEEBOOK)') + '</span></summary><div class="form cols cols3">' +
      dictFields('passport', 'passport', passport, { prefix: 'p_' }) + '</div></details>' +
      '<div class="btns"><button class="btn primary">Зберегти</button>' + (s.id ? '<button type="button" class="btn danger" id="del">Видалити пробу</button>' : '') + '</div></form>';
    var f = qs('#sf', host);
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var all = formData(f), body = { passport: Object.assign({}, passport) };
      Object.keys(all).forEach(function (k) { if (k.indexOf('p_') === 0) body.passport[k.slice(2)] = all[k]; else body[k] = all[k]; });
      body.colony_id = s.colony_id;
      if (s.id < 0) return toast('Пробу ще не надіслано на сервер: змінити її можна після надсилання.', true);
      if (s.id) return BMApi.post('/samples/' + s.id, body).then(function (d) { toast('Збережено'); done(d.item); }).catch(fail);
      BMApi.create('/samples', body, { kind: 'sample', label: 'проба ' + body.code }).then(function (d) {
        (d.queued ? offAdd('sample', d.item, s._colony, s._apiary) : Promise.resolve()).then(function () { toast(d.queued ? PEND_TOAST : 'Збережено'); done(d.item); }); }).catch(fail);
    });
    var del = qs('#del', host);
    if (del) del.addEventListener('click', function () {
      if (!window.confirm('Видалити пробу разом з фото крил?')) return;
      BMApi.post('/samples/' + s.id + '/delete').then(function () { location.hash = '#/colony/' + s.colony_id; }).catch(fail);
    });
  }

  // ───────────────────────────────────────────── проба ───
  /* Дата відбору, дата аналізу (останні точки) і версії, з якими пораховано: щоб порівнювати сімʼю в часі чесно. */
  function sampleDates(d) {
    var s = d.sample, last = null, algos = {};
    (d.wings || []).forEach(function (w) {
      if (w.lm_at && (!last || w.lm_at > last)) last = w.lm_at;
      if (w.landmarks) algos[w.algo_ver ? verShort(w.algo_ver) : (w.lm_source ? 'до 22.12.2026' : 'вручну')] = 1;
    });
    var parts = ['Відбір бджіл: <b>' + esc(s.date ? fmtDay(s.date) : fmtDay(String(s.created_at).slice(0, 10)) + ' (дата створення)') + '</b>'];
    if (last) parts.push('аналіз: <b>' + esc(fmtWhen(last)) + '</b>');
    // 1.36.0: аналіз раніше за відбір - майже завжди помилка в даті відбору.
    if (last && s.date && String(last).slice(0, 10) < String(s.date).slice(0, 10)) parts.push('<span class="warn-t">аналіз раніший за відбір: перевірте дату відбору</span>');
    var a = Object.keys(algos);
    /* Розпізнавання 3.0 уточнює точки 1, 2, 4 за фото, тож кубітальний індекс старих автоматичних точок (2.x) не перерахувати
       без знімка, а фото на сервері немає. 4.0 уточнює точку 3 (віддзеркалені скани): КІ той самий, але від точки 3 залежить раса.
       Кажемо людині, скільки таких крил і що зробити. */
    var curM = parseInt(S.algoVer || '0', 10), autoW = (d.wings || []).filter(function (w) {
      return w.landmarks && (w.lm_source === 'auto' || w.lm_source === 'check'); });
    var mj = function (w) { return w.algo_ver ? parseInt(w.algo_ver, 10) : 0; };
    var old2 = curM >= 3 ? autoW.filter(function (w) { return mj(w) < 3; }) : [];
    var old3 = curM >= 4 ? autoW.filter(function (w) { return mj(w) === 3; }) : [];
    var cnt = function (n) { return n + ' ' + plural(n, 'крило', 'крила', 'крил'); };
    var oldTxt = (old2.length ? '<p class="small bad-t">⚠ ' + cnt(old2.length) + ' розпізнано версією, старішою за 3.0: ' +
      'кубітальний індекс у них може відрізнятися на кілька відсотків, зазвичай трохи завищений. Щоб перерахувати точніше, завантажте ці фото ще раз (фото на сервері не зберігаються).</p>' : '') +
      (old3.length ? '<p class="small muted">ℹ ' + cnt(old3.length) + ' розпізнано версією 3: кубітальний індекс у них той самий, що дала б нова версія. ' +
      'Нова версія точніше ставить точку 3 на частині сканів, тож визначення раси може трохи відрізнятися. Щоб уточнити, завантажте ці фото ще раз.</p>' : '');
    var ver = (a.length ? 'розпізнавання ' + a.join(', ') : '') + (d.morph && d.morph.norms_ver ? (a.length ? '; ' : '') + 'норми ' + d.morph.norms_ver : '');
    if (!specialist() && !full()) ver = '';   // 1.45.1: версії розпізнавання й норм - для лабораторії, пасічникові зайве
    return '<div class="small muted s-dates">' + parts.join(' · ') + (ver ? ' <details class="ver-tag"><summary>версії</summary>' + esc(ver) + '. Якщо сайт оновить розпізнавання чи норми, буде видно, що змінились бджоли, а не сайт.</details>' : '') + '</div>' + oldTxt;
  }

  function sample(id, tab) {
    tab = tab || 'wings';
    BMApi.get('/samples/' + id).then(function (d) {
      var s = d.sample, sum = d.summary, edit = d.can_edit;
      var tabs = [['wings', 'Крила'], ['result', 'Результат']];
      if (isPro()) tabs.push(['body', 'Ознаки тіла']); else if (locked('traits')) tabs.push(['pro:traits', 'Ознаки тіла' + proTag()]);   // 1.45.2: Користувачу вкладку не показуємо, внесені дані лишаються
      tabs.push(['passport', 'Паспорт']);
      if (full()) { tabs.push(['conclusion', 'Висновок']); tabs.push(['dna', 'ДНК']); }
      tabs.push(['export', 'Друк і вивантаження']);
      // Проба, створена без мережі: поки її не надіслано, лише фото крил і ознаки тіла (обидва стають у чергу).
      if (+id < 0) { tabs = [['wings', 'Крила'], ['body', 'Ознаки тіла']]; if (tab !== 'body') tab = 'wings'; }
      // Зразок лабораторії (1.27.0) без пасіки й сімʼї: лише фото крил, решта вимірів - на сторінці замовлення.
      var labS = !d.colony;
      if (labS) { tabs = [['wings', 'Крила']]; tab = 'wings'; }
      set((labS ? '<div class="crumbs"><a href="#/orders">Замовлення</a> › ' + (s.order_id ? '<a href="#/order/' + s.order_id + '">замовлення зразка</a>' : 'зразок') + '</div>'
        : '<div class="crumbs"><a href="#/cabinet">Пасіки</a> › <a href="#/apiary/' + d.apiary.id + '">' + esc(d.apiary.name) + '</a> › ' +
        '<a href="#/colony/' + d.colony.id + '">сімʼя № ' + esc(d.colony.code) + '</a></div>') +
        '<h1 class="smp-h">Проба ' + esc(s.code) + ' <span class="badge ' + (s.purpose === 'P' ? 'p' : '') + '">' + (s.purpose === 'P' ? 'P племінне' : 'O ознайомче') + '</span> ' + badge(STATUS, s.status) + '</h1>' + sampleDates(d) +
        '<nav class="tabs">' + tabs.map(function (t) { return t[0].indexOf('pro:') === 0 ? '<a href="#" data-pro="' + t[0].slice(4) + '">' + t[1] + '</a>' : '<a href="#/sample/' + id + '/' + t[0] + '"' + (t[0] === tab ? ' class="on"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav>' +
        '<div id="tab"></div>');
      var host = qs('#tab');
      if (+id < 0) host.insertAdjacentHTML('beforebegin', pendNote('Пробу'));
      // Науковець, якому доручено дослідження, додає фото крил у пробу клієнта (лише вкладка «Крила»).
      if (d.can_wings && !edit && (tab === 'wings' || !tab)) { edit = true; host.insertAdjacentHTML('beforebegin', '<p class="small muted">Ви досліджуєте цю пробу за замовленням: можна додавати фото крил і виправляти точки. Номер бджоли на фото = номер у вимірах.</p>'); }
      ({ wings: tabWings, result: tabResult, body: tabBody, passport: tabPassport, conclusion: tabConclusion, dna: tabDna, export: tabExport }[tab] || tabWings)(host, d, id, edit);
    }).catch(fail);
  }

  /* Фото крила обробляється лише на цьому пристрої: SHA-256 файлу, розміри, 19 точок і мініатюра WebP
     (480 пікс., як превʼю в Медоїжці). Оригінал на сервер не надсилається. Файл тримаємо в памʼяті вкладки,
     щоб у цій сесії можна було одразу виправити точки. */
  var LOCAL = {};
  function sha256(file) {
    if (!window.crypto || !crypto.subtle) return Promise.reject(new Error('Браузер не вміє рахувати SHA-256 (потрібен https).'));
    return file.arrayBuffer().then(function (b) { return crypto.subtle.digest('SHA-256', b); }).then(function (h) {
      return Array.prototype.map.call(new Uint8Array(h), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    });
  }
  function makeThumb(img, side) {
    var k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    var x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height);
    return new Promise(function (res, rej) { c.toBlob(function (b) { b ? res(b) : rej(new Error('Не вдалося зробити мініатюру.')); }, 'image/webp', 0.82); });
  }
  function wingFromFile(f, onProg) {
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return Promise.reject(new Error('Потрібне фото JPG, PNG або WebP.'));
    var url = URL.createObjectURL(f), out = { mime: f.type };
    return sha256(f).then(function (h) { out.sha256 = h; return loadImage(url); }).then(function (img) {
      out.width = img.naturalWidth; out.height = img.naturalHeight;
      return Promise.all([makeThumb(img, 480), autoAvailable() ? autoDetect(img, onProg) : Promise.resolve(null)]);
    }).then(function (r) {
      URL.revokeObjectURL(url);
      out.thumb = r[0];
      out.wingLike = r[1] ? ((r[1].info || {}).wingLike || 0) : 0;
      if (r[1] && r[1].landmarks) { out.landmarks = r[1].landmarks; out.asp = BMWing.aspStr((r[1].info || {}).aspectFix); out.reliable = r[1].reliable; out.raceOk = r[1].raceOk; out.atyp = r[1].atyp; }
      LOCAL[out.sha256] = f;
      return out;
    }, function (e) { URL.revokeObjectURL(url); throw e; });
  }
  /* Скельце: кілька крил на одному фото (auto.js detectMany). Кожне виміряне крило - окрема бджола проби з номером К
     і рамкою на фото (wings.frame), мініатюра - вирізка навколо крила. Точки - у пікселях усього фото, тож виправлення
     точок працює як для звичайного фото. Невиміряні крила не зберігаються, їх показуємо з причиною. */
  function wingFrame(w) { var f = w && w.frame; if (typeof f === 'string') try { f = JSON.parse(f); } catch (e) { f = null; } return f && f.box ? f : null; }
  function slideWings(f, sampleId, opts, onProg) {
    opts = opts || {};
    var url = URL.createObjectURL(f), out = { saved: [], skipped: [], dup: 0, rough: 0, queued: 0 }, img, sha;
    return sha256(f).then(function (h) { sha = h; return loadImage(url); }).then(function (im) {
      img = im;
      var c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
      var dd = x.getImageData(0, 0, c.width, c.height); c.width = c.height = 0;
      return detectManyData(dd, function (stage, fr, i, n) { if (onProg && stage === 'wing' && n) onProg(fr || 0, 'Крило ' + Math.min(i, n) + ' з ' + n); });
    }).then(function (res) {
      var ws = ((res && res.wings) || []).filter(function (w) { return w.landmarks; }), mi = (res && res.info) || {};
      var cands = (mi.candidates || []).filter(function (c) { return c.kind === 'wing' && c.status !== 'other'; });
      out.cands = cands; out.width = img.naturalWidth; out.height = img.naturalHeight; out.sha = sha;
      cands.filter(function (c) { return c.status === 'not_measurable'; }).forEach(function (c) { out.skipped.push({ label: c.label, why: c.reasonText || 'не вдалося виміряти' }); });
      // Звичайний режим: менше двох крил - це не скельце. Режим «скельце» без жодного виміряного крила: показуємо невиміряні з причинами.
      if (ws.length < 2 && !opts.force) { out.single = true; return out; }
      if (!ws.length && !out.skipped.length) { out.single = true; return out; }
      // 1.34.0: невиміряні крила скельця теж зберігаємо (номер К, рамка, мініатюра), щоб точки можна було поставити вручну.
      if (opts.force) { var have = {}; ws.forEach(function (w) { have[w.label] = 1; });
        cands.filter(function (c) { return c.status === 'not_measurable' && !have[c.label] && c.poly && c.poly.length; }).forEach(function (c) { ws.push({ label: c.label, n: parseInt(String(c.label).replace(/\D+/g, ''), 10) || 1e8, landmarks: null, info: {} }); });
        out.skipped = []; }
      ws.sort(function (a, b) { return (a.n || 1e9) - (b.n || 1e9); });
      LOCAL[sha] = f;
      var W = img.naturalWidth, H = img.naturalHeight;
      return ws.reduce(function (pr, w, k) {
        return pr.then(function () {
          var lab = w.label || ('К' + (k + 1)), n = parseInt(lab.replace(/\D+/g, ''), 10) || (k + 1);
          var cd = cands.filter(function (c) { return c.label === lab; })[0], P = cd && cd.poly ? cd.poly : (w.landmarks || []).filter(Boolean);
          var xs = P.map(function (p) { return p[0]; }), ys = P.map(function (p) { return p[1]; });
          var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys), pd = 0.08 * Math.max(x1 - x0, y1 - y0);
          var box = [Math.max(0, x0 - pd), Math.max(0, y0 - pd), Math.min(W, x1 + pd), Math.min(H, y1 + pd)].map(function (v) { return Math.round(v * 10) / 10; });
          var cw = box[2] - box[0], ch = box[3] - box[1], kk = Math.min(1, 480 / Math.max(cw, ch));
          var cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(cw * kk)); cv.height = Math.max(1, Math.round(ch * kk));
          var cx = cv.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.drawImage(img, box[0], box[1], cw, ch, 0, 0, cv.width, cv.height);
          return new Promise(function (r2) { cv.toBlob(r2, 'image/webp', 0.82); }).then(function (thumb) {
            var lm = w.landmarks ? w.landmarks.map(function (p) { return p ? [+(+p[0]).toFixed(2), +(+p[1]).toFixed(2)] : null; }) : null, info = w.info || {};
            var atyp = (info.issues || []).indexOf('atypical') >= 0, ok = !!lm && (w.raceOk !== false || atyp);
            var fd = new FormData();
            fd.append('thumb', thumb, 'thumb.webp'); fd.append('sha256', sha); fd.append('width', W); fd.append('height', H); fd.append('mime', f.type);
            fd.append('orig_name', f.name); fd.append('rel_path', f.webkitRelativePath || ''); fd.append('side', opts.side || 'R'); fd.append('px_per_mm', opts.ppm || '');
            fd.append('frame', JSON.stringify({ n: n, box: box }));
            if (opts.arch) fd.append('archive_path', opts.arch);
            if (ok) { fd.append('landmarks', JSON.stringify(lm)); fd.append('lm_source', w.reliable ? 'auto' : 'check'); var asp = BMWing.aspStr(info.aspectFix); if (asp) fd.append('aspect_fix', asp); }
            else out.rough++;
            return BMApi.upload('/samples/' + sampleId + '/wings', fd, null, { queue: true, label: 'крило ' + lab + ' з фото ' + f.name }).then(function (r) {
              if (r && r.queued) out.queued++;
              out.saved.push({ label: lab, id: r && r.id, ok: ok });
            }, function (e) { if (/вже є в пробі/.test(e.message)) out.dup++; else out.skipped.push({ label: lab, why: e.message }); });
          });
        });
      }, Promise.resolve()).then(function () { return out; });
    }).then(function (o) { URL.revokeObjectURL(url); return o; }, function (e) { URL.revokeObjectURL(url); throw e; });
  }
  /* Мініатюра з точками для крила, оригінал якого не на сервері. */
  function thumbWithPoints(host, w) {
    loadImage(BMApi.url('/wings/' + w.id + '/thumb')).then(function (img) {
      var c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.className = 'thumb-pts';
      var fr = wingFrame(w), o0 = fr ? fr.box : [0, 0, w.width, w.height];   // мініатюра крила скельця - вирізка з рамки
      var x = c.getContext('2d'), k = img.naturalWidth / (o0[2] - o0[0]); x.drawImage(img, 0, 0);
      (w.landmarks || []).forEach(function (p, i) {
        if (!p) return;
        var px = (p[0] - o0[0]) * k, py = (p[1] - o0[1]) * k;
        BMPin(x, px, py, false, Math.max(1, x.canvas.width / 600), i);
      });
      host.innerHTML = ''; host.appendChild(c);
    }).catch(function () {
      // Мініатюри немає (наприклад, демо-крило чи фото з іншого компʼютера без мініатюри): показуємо самі 19 точок, без порожньої рамки.
      var L = (w.landmarks || []).filter(Boolean); if (!L.length) { host.innerHTML = '<p class="small muted">Мініатюри й точок немає.</p>'; return; }
      var xs = L.map(function (p) { return p[0]; }), ys = L.map(function (p) { return p[1]; });
      var x0 = Math.min.apply(null, xs) - 30, y0 = Math.min.apply(null, ys) - 30, ww = Math.max.apply(null, xs) + 30 - x0, hh = Math.max.apply(null, ys) + 30 - y0, k = 440 / ww;
      var c = document.createElement('canvas'); c.width = 440; c.height = Math.round(hh * k); c.className = 'thumb-pts';
      var x = c.getContext('2d'); x.fillStyle = '#f7f5f0'; x.fillRect(0, 0, c.width, c.height);
      (w.landmarks || []).forEach(function (p, i) { if (!p) return;
        x.fillStyle = '#1d1d1f'; x.beginPath(); x.arc((p[0] - x0) * k, (p[1] - y0) * k, 1.6, 0, 7); x.fill(); });
      host.innerHTML = '<p class="small muted">Мініатюри на сервері немає, показано лише 19 точок.</p>'; host.appendChild(c);
    });
  }

  function tabWings(host, d, id, edit) {
    var s = d.sample, labS = !d.colony, minW = labS ? 30 : s.purpose === 'P' ? S.limits.p_min_wings : S.limits.o_min_wings;
    var marked = d.wings.filter(function (w) { return w.landmarks && !+w.excluded; }).length;
    var relW = d.wings.filter(function (w) { return w.landmarks && !+w.excluded && (w.lm_source !== 'check' || w.status === 'checked'); }).length;
    host.innerHTML =
      (labS ? '<p>Виміряно крил: <b>' + relW + '</b></p>'
        : '<p>Розпізнано <b>' + marked + '</b> з ' + d.wings.length + ' крил' + (minW ? ' · для оцінки потрібно не менше ' + minW : '') + '</p>') +
      (function () { var sk = []; try { sk = JSON.parse(sessionStorage.getItem('bm-slideskip-' + id) || '[]'); } catch (e) {}
        return sk.length ? '<details class="callout small"><summary>Зі скельця не виміряно крил: ' + sk.length + '</summary><ul>' + sk.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') +
          '</ul><p>Крило має бути ціле й не торкатися інших. Можна сфотографувати його окремо.</p></details>' : ''; })() +
      (edit ? '<div class="drop no-print drop-c"><div class="btns" style="justify-content:center"><label class="btn primary">Додати фото крил<input type="file" accept="image/jpeg,image/png,image/webp" multiple id="up" hidden></label>' +
        '<label class="btn">Папка<input type="file" webkitdirectory multiple id="updir" hidden></label>' +
        '<label class="btn">Зняти камерою<input type="file" accept="image/*" capture="environment" id="cam" hidden></label></div>' +
        '<details class="drop-set"><summary>Налаштування фото: <span id="drop-sum"></span></summary><div class="form cols" style="text-align:left">' +
        selectField('side', 'Крило', 'R', { R: 'праве (стандарт методики)', L: 'ліве' }) +
        selectField('many', 'На фото', lsGet('bm-slide') === '1' ? '1' : '0', { 0: 'одне крило', 1: 'скельце, кілька крил' }) +
        field('ppm', 'Масштаб для всіх фото', '', { type: 'number', step: 'any', unit: 'пікс/мм', help: '1200 dpi = 47,244; 2400 dpi = 94,488. Можна задати пізніше.' }) +
        field('arch', 'Тека з оригіналами в архіві', localStorage.getItem('bm-arch-' + id) || '', { help: 'Необовʼязково. Сайт оригінали фото не зберігає: лише точки, мініатюру й хеш. Вкажіть, де вони лежатимуть (мережева тека чи диск), щоб потім знайти файл.' }) +
        '</div>' +
        '<div class="small muted">Кожне крило = одна бджола, номер присвоюється по порядку. Зі скельця кожне крило отримує номер К1, К2… за місцем на фото. Точки ставляться на цьому пристрої; на сервер іде лише мініатюра, точки і хеш файлу.</div></details><div id="upst"></div></div>' : '') +
      (d.wings.length ? '<div class="wings' + (d.wings.length > 8 ? ' wings-c' : '') + '" style="margin-top:.75rem">' + d.wings.map(function (w) {
        return '<a class="wing" href="#/wing/' + w.id + '"><img loading="lazy" decoding="async" width="480" height="320" src="' + BMApi.url('/wings/' + w.id + '/thumb') + '" alt="Крило, бджола ' + w.bee_no + '">' +
          '<div class="meta"><b>Бджола ' + w.bee_no + '</b> · ' + (w.side === 'R' ? 'праве' : 'ліве') + (wingFrame(w) ? ' · ' + esc(wingFrame(w).l) : '') + '<br>' +
          (+w.excluded ? '<span class="badge bad">виключено</span>' : (w.status === 'marked' && w.lm_source === 'check' ? '<span class="badge warn">перевірити точки</span>'
            : w.status === 'marked' && w.lm_source === 'auto' ? '<span class="badge ok">розпізнано</span>' : badge(WSTATUS, w.status))) +
          (w.ci_goetze ? '<br><span class="small">КІ ' + fmt(w.ci_goetze, 2) + (DS_ON ? ' · ДЗ ' + (w.ds_sign > 0 ? '+' : w.ds_sign < 0 ? '−' : '0') : '') + '</span>' : '') + '</div></a>';
      }).join('') + '</div>' + wingCloudBox(d.wings) : '<div class="empty" style="margin-top:1rem">Ще немає фото крил.</div>');
    var dsum = function () { var e = qs('#drop-sum'); if (!e) return; var sd = qs('#f-side'), mn = qs('#f-many'), pp = qs('#f-ppm');
      e.textContent = (sd.value === 'L' ? 'ліве' : 'праве') + ' крило, ' + (mn.value === '1' ? 'скельце' : 'одне крило на фото') + (pp.value ? ', ' + pp.value + ' пікс/мм' : ''); };
    dsum(); ['#f-side', '#f-many', '#f-ppm'].forEach(function (k) { var e = qs(k); if (e) e.addEventListener('change', dsum); });
    function upload(files) {
      files = Array.prototype.slice.call(files || []);
      if (!files.length) return;
      var st = qs('#upst'), i = 0, okN = 0, qN = 0, dupN = 0, roughN = 0, arch = qs('#f-arch').value.trim();
      var have = {}, frames = {}; d.wings.forEach(function (w) { if (!w.sha256) return; have[w.sha256] = w; if (wingFrame(w)) frames[w.sha256] = (frames[w.sha256] || 0) + 1; });
      var many = qs('#f-many').value === '1', slideN = 0, slideSkip = [];
      localStorage.setItem('bm-arch-' + id, arch); lsSet('bm-slide', many ? '1' : null);
      var archOf = function (f) { return arch ? arch.replace(/[\\/]+$/, '') + (arch.indexOf('\\') >= 0 ? '\\' : '/') + f.name : ''; };
      var prog = function (p, t) { var b = qs('.progress i', st); if (b) b.style.width = Math.round(p * 100) + '%'; if (t) { var e = qs('.up-t', st); if (e) e.textContent = t; } };
      // Скельце: усі крила одного фото. Фото, з якого вже збережено стільки крил, скільки знайшли минулого разу, вдруге не розбираємо (продовження після F5).
      var slide = function (f, h, frc) {
        return slideWings(f, id, { side: qs('#f-side').value, ppm: qs('#f-ppm').value, arch: archOf(f), force: many || !!frc }, prog).then(function (o) {
          if (o.single && many) { slideSkip.push(f.name + ': крил не знайдено'); return 'done'; }
          if (o.single) return 'single';
          okN += o.saved.length; qN += o.queued; dupN += o.dup; roughN += o.rough; slideN++;
          o.skipped.forEach(function (x) { slideSkip.push(f.name + ' ' + x.label + ': ' + x.why); });
          lsSet('bm-slide-' + h, String(o.saved.length + o.dup));
          return 'done';
        });
      };
      function next() {
        if (i >= files.length) {
          toast('Додано: ' + okN + (slideN ? ' (зі скелець: ' + slideN + ')' : '') + (qN ? ', з них чекають надсилання ' + qN : '') + (dupN ? '. Повтори пропущено: ' + dupN : '') + (roughN ? '. Точки вручну: ' + roughN : '') + '.', !!(dupN || roughN) && !okN);
          if (slideSkip.length) sessionStorage.setItem('bm-slideskip-' + id, JSON.stringify(slideSkip.slice(0, 200)));
          sample(id, 'wings'); return;
        }
        var f = files[i++];
        st.innerHTML = '<div class="small">' + i + ' з ' + files.length + ': ' + esc(f.name) + ', <span class="up-t">' + (many ? 'шукаю крила на скельці' : 'розставляю точки') + '…</span></div><div class="progress"><i></i></div>';
        // Те саме фото (за вмістом) у пробі вдруге не розпізнаємо й не надсилаємо. Скельце - доки не збережено всі його крила.
        var sh = '';
        sha256(f).catch(function () { return ''; }).then(function (h) {
          sh = h;
          if (h && have[h] && !(frames[h] && frames[h] < (+lsGet('bm-slide-' + h) || 1e9))) { dupN++; return null; }
          if (h && !frames[h]) have[h] = { sha256: h };
          if (many || frames[h]) return slide(f, h).then(function (r) { return r === 'done' ? null : wingFromFile(f, prog); });
          // 1.34.0: спершу швидкий план; кілька крил на фото - одразу як скельце, без повільного пошуку одного крила.
          var u0 = URL.createObjectURL(f), tried = false;
          return loadImage(u0).then(planCount, function () { return 0; }).then(function (nc) { URL.revokeObjectURL(u0); tried = nc >= 3;
            if (nc >= 3) return slide(f, h, true).then(function (r) { return r === 'done' ? null : wingFromFile(f, prog); });
            return wingFromFile(f, prog); }).then(function (w) {
            // Звичайний режим, але на фото схоже кілька крил: пробуємо як скельце.
            if (w && !tried && (w.wingLike || 0) >= 2 && window.BMAuto && window.BMAuto.detectMany) return slide(f, h).then(function (r) { return r === 'done' ? null : w; });
            return w;
          });
        }).then(function (w) {
          if (!w) return;
          var fd = new FormData();
          fd.append('thumb', w.thumb, 'thumb.webp');
          ['sha256', 'width', 'height', 'mime'].forEach(function (k) { fd.append(k, w[k]); });
          fd.append('orig_name', f.name); fd.append('rel_path', f.webkitRelativePath || ''); fd.append('side', qs('#f-side').value); fd.append('px_per_mm', qs('#f-ppm').value);
          if (arch) fd.append('archive_path', archOf(f));
          if (w.landmarks && (w.raceOk !== false || w.atyp)) { fd.append('landmarks', JSON.stringify(w.landmarks)); fd.append('lm_source', w.reliable ? 'auto' : 'check'); if (w.asp) fd.append('aspect_fix', w.asp); }
          else if (w.landmarks) roughN++;
          return BMApi.upload('/samples/' + id + '/wings', fd, null, { queue: true, label: 'фото крила ' + f.name }).then(function (res) {
            okN++; if (res && res.queued) qN++;
            if (w.landmarks && w.raceOk === false && !w.atyp && res && res.wing && res.wing.id) sessionStorage.setItem('bm-nolm-' + res.wing.id, '1');
          });
        }).catch(function (e) { toast(f.name + ': ' + e.message, true); }).then(next);
      }
      next();
    }
    // Крила без точок (завантажені раніше) розпізнаємо самі, по одному; невдалі не повторюємо в цій сесії.
    var todo = edit && autoAvailable() ? d.wings.filter(function (w) { return !w.landmarks && !+w.excluded && !sessionStorage.getItem('bm-nolm-' + w.id); }) : [];
    if (todo.length) {
      var st0 = qs('#upst');
      (function step(k) {
        if (k >= todo.length) { sample(id, 'wings'); return; }
        var w = todo[k];
        if (st0) st0.innerHTML = '<div class="small">Розпізнаю крила: ' + (k + 1) + ' з ' + todo.length + '…</div>';
        loadImage(BMApi.url('/wings/' + w.id + '/image')).then(autoDetect).then(function (r) {
          if (!r || !r.landmarks || (!r.raceOk && !r.atyp)) { sessionStorage.setItem('bm-nolm-' + w.id, '1'); return; }
          return BMApi.post('/wings/' + w.id, { landmarks: r.landmarks, lm_source: r.reliable ? 'auto' : 'check', aspect_fix: BMWing.aspStr((r.info || {}).aspectFix) });
        }).catch(function () { sessionStorage.setItem('bm-nolm-' + w.id, '1'); }).then(function () { step(k + 1); });
      })(0);
    }
    if (edit) {
      qs('#up').addEventListener('change', function () { upload(this.files); });
      var ud = qs('#updir'); if (ud) ud.addEventListener('change', function () { upload(Array.prototype.filter.call(this.files, function (f) { return /\.(jpe?g|png|webp|tiff?)$/i.test(f.name); })); this.value = ''; });
      qs('#cam').addEventListener('change', function () { upload(this.files); });
    }
  }

  /* Оцінка раси й ознаки проби - вкладками, щоб результат вміщався в екран (1.33.0). */
  function resTabs(a, b) {
    if (!a || !b) return a + b;
    var t = S.resTab === 'st' ? 'st' : 'race';
    setTimeout(function () { qsa('[data-rst]').forEach(function (x) { x.addEventListener('click', function () { S.resTab = x.getAttribute('data-rst');
      qsa('[data-rst]').forEach(function (y) { y.classList.toggle('on', y === x); y.setAttribute('aria-selected', String(y === x)); });
      qsa('[data-rsb]').forEach(function (y) { y.hidden = y.getAttribute('data-rsb') !== S.resTab; }); }); }); }, 0);
    return '<div class="op-tabs rs-tabs" role="tablist"><button type="button" role="tab" class="ob-tab' + (t === 'race' ? ' on' : '') + '" data-rst="race">Оцінка раси</button><button type="button" role="tab" class="ob-tab' + (t === 'st' ? ' on' : '') + '" data-rst="st">Ознаки проби</button></div>' +
      '<div data-rsb="race"' + (t === 'race' ? '' : ' hidden') + '>' + a + '</div><div data-rsb="st"' + (t === 'st' ? '' : ' hidden') + '>' + b + '</div>';
  }
  function tabResult(host, d, id, edit) {
    var s = d.sample, sum = d.summary;
    var minW = s.purpose === 'P' ? S.limits.p_min_wings : S.limits.o_min_wings;
    // 1.35.0: згори короткий підсумок (#hd), усе інше - у «Подробицях».
    var q = d.queen || {}, line = q.line || '', orig = [q.origin, q.breed, d.colony && d.colony.queen_origin, d.colony && d.colony.breed_declared].filter(Boolean).join(' ');
    var hdItems = d.wings.filter(function (w) { return !+w.excluded && w.ci_goetze != null; }).map(function (w) {
      var L = w.landmarks ? BMWing.toMeasure(typeof w.landmarks === 'string' ? JSON.parse(w.landmarks) : w.landmarks, w.aspect_fix) : null;
      if (L && w.side === 'L') { var ww = /^x:/.test(w.aspect_fix || '') ? w.width / parseFloat(w.aspect_fix.slice(2)) : w.width; L = L.map(function (p) { return p ? [ww - p[0], p[1]] : null; }); }
      return { landmarks: L, r: { ci_goetze: +w.ci_goetze, ci_alpatov: w.ci_alpatov == null ? null : +w.ci_alpatov, ds_sign: w.ds_sign == null ? null : +w.ds_sign, ds_angle: w.ds_angle == null ? null : +w.ds_angle },
        file: 'Бджола ' + w.bee_no, href: '#/wing/' + w.id,
        pin: w.has_thumb && w.side !== 'L' && w.landmarks ? (function () { var fr = wingFrame(w), raw = typeof w.landmarks === 'string' ? JSON.parse(w.landmarks) : w.landmarks;
          return { src: BMApi.url('/wings/' + w.id + '/thumb'), box: fr ? fr.box : [0, 0, +w.width, +w.height], pts: raw }; })() : null };
    });
    var hdOpts = { line: line, buck: /бакфаст|buckfast/i.test(orig), lab: !d.colony };
    // 1.38.0: дрібні крила скельця (рамка < 420 пікс., точки малої мережі, не виправлені вручну) - як «Швидка перевірка» на сторінці фото:
    // попередньо, без оцінки помісі. Інакше збережена проба казала «гібрид», а та сама пачка на «Крилі» - «попередньо».
    var nQ = d.wings.filter(function (w) { var fr = wingFrame(w); return !+w.excluded && w.ci_goetze != null && fr && w.lm_source !== 'manual' && Math.max(fr.box[2] - fr.box[0], fr.box[3] - fr.box[1]) < 420; }).length;
    if (hdItems.length && nQ * 2 > hdItems.length) hdOpts.quick = true;
    var drawHd = function () { var el = qs('#hd', host); if (el) el.innerHTML = hdItems.length ? hdBox(hdItems, hdOpts) : ''; };
    host.innerHTML = '<div id="hd"></div><details class="hd-more"' + (S.resMore ? ' open' : '') + '><summary>Подробиці: показники, висновок за нормами, лінія й підвид</summary>' +
      '<div class="grid kpis-c">' +
      kpi(sum.n_wings, 'Крил у розрахунку') +
      kpi(fmt(sum.ci_goetze_mean, 2), 'КІ за Гетце, середнє') +
      (pctOn() ? kpi(fmt(sum.ci_alpatov_mean, 1) + ' %', 'КІ за Алпатовим, середнє') : '') +
      (DS_ON ? kpi(fmt(sum.ds_pos_share, 1) + ' %', 'ДЗ позитивне, частка') + kpi(fmt(sum.ds_neg_share, 1) + ' %', 'ДЗ негативне, частка') : '') +
      (full() ? kpi(fmt(sum.proboscis_mean, 2) + ' мм', 'Хоботок, середнє') + kpi(fmt(sum.t3_transverse_mean, 2) + ' мм', 'T3 поперечна, середнє') +
                kpi(fmt(sum.wm5_curved_share, 1) + ' %', 'Вигнутий край S5') : '') +
      '</div>' +
      (sum.n_wings < (minW || 0) ? '<div class="callout small">Крил менше, ніж потрібно (' + minW + '): середні значення ще ненадійні.</div>' : '') +
      '<div id="cls"></div>' + resTabs(morphVerdict(d.morph, s, id), morphStats(d.morph)) + '</details>' +
      (s.purpose === 'O' ? '<p class="small muted">Ознайомче дослідження: «Орієнтовна оцінка, не є підставою для племінного обліку» (методика 4.4).</p>' : '') +
      (isPro() && edit && (s.status === 'draft' || s.status === 'rejected')
        ? '<div class="card sub-c"><div class="sub-row"><div><h3>Подати пробу в базу BeeMorf</h3><details class="small"><summary>Як це відбувається</summary><ol class="small steps-mini"><li>Ви подаєте пробу.</li><li>Керівник переглядає фото крил і точки на них.</li><li>Проба або входить до еталонної бази BeeMorf, або повертається вам із поясненням, що виправити.</li></ol><p class="small muted">Прийняту пробу змінити вже не можна.</p></details></div>' +
          '<button class="btn primary" id="submit">Подати на рецензію</button></div></div>' : '') +
      (S.ordersOn && edit && ['amateur', 'pro'].indexOf(role()) >= 0 ? orderCard(sum.n_wings > 0) : '') +
      (isExpert() && s.status === 'submitted'
        ? '<div class="card"><h3>Рецензія</h3><div class="btns"><button class="btn primary" id="approve">Затвердити</button><button class="btn danger" id="reject">Повернути на доопрацювання</button></div></div>' : '');
    var lms = d.wings.filter(function (w) { return w.landmarks && !+w.excluded; }).map(function (w) {
      var l = BMWing.toMeasure(typeof w.landmarks === 'string' ? JSON.parse(w.landmarks) : w.landmarks, w.aspect_fix);
      var ww = /^x:/.test(w.aspect_fix || '') ? w.width / parseFloat(w.aspect_fix.slice(2)) : w.width;
      return w.side === 'L' ? l.map(function (p) { return p ? [ww - p[0], p[1]] : null; }) : l; // ліве крило дзеркалимо до правого
    });
    drawHd();
    var hm = qs('details.hd-more', host); if (hm) hm.addEventListener('toggle', function () { S.resMore = hm.open; });
    if (lms.length && autoAvailable() && window.BMAuto.ready) window.BMAuto.ready().then(function () {
      var el = qs('#cls', host); if (el) el.innerHTML = clsBlock(classifyLm(lms));
      drawHd();
    }).catch(function () {});
    bindOrderCard(host, id, s.colony_id);
    var b = qs('#submit');
    if (b) b.addEventListener('click', function () { BMApi.post('/samples/' + id + '/submit').then(function () { toast('Подано'); sample(id, 'result'); }).catch(fail); });
    ['approve', 'reject'].forEach(function (k) {
      var el = qs('#' + k);
      if (el) el.addEventListener('click', function () { BMApi.post('/samples/' + id + '/review', { decision: k }).then(function () { toast('Готово'); sample(id, 'result'); }).catch(fail); });
    });
  }

  /* Висновок за сукупністю ознак (методика 09, 9.4–9.8): для кожного джерела норм - раса, якій проба
     відповідає за найбільшою кількістю ознак, і таблиця «ознака × раса». Рахує сервер (app/Core/Morph.php). */
  function raceScore(r) { return r.n ? r.k / r.n + r.k / 1000 : -1; }
  /* Раси з найкращим збігом; при рівному рахунку - усі. */
  function bestRaces(src) {
    var top = Math.max.apply(null, src.races.map(raceScore));
    return src.races.filter(function (r) { return raceScore(r) === top && r.n; });
  }
  function morphVerdict(m, s, id) {
    if (!m || !m.verdict || !m.verdict.length) return '';
    var oldRule = m.old_rule ? '<p class="small callout">Пораховано за старим правилом (' + esc((m.calc_at || '').slice(0, 10)) + '). Відтоді змінились правила висновку за методичкою 09 (дискоїдальне зміщення, лише язичок, виключені крила). Перерахунок запускає адміністратор.</p>' : '';
    var ua = m.verdict.filter(function (x) { return x.races.some(function (r) { return r.group !== 'intl'; }); });
    var intl = m.verdict.filter(function (x) { return x.races.every(function (r) { return r.group === 'intl'; }); });
    var bad = function (r) { return r.checks.filter(function (c) { return c.ok === false; }).map(function (c) { return c.label; }); };
    var row = function (src) {
      var bs = bestRaces(src), b = bs[0]; if (!b) return '<tr><th>' + esc(src.name) + '</th><td colspan="3" class="muted">ознак з нормами ще немає</td></tr>';
      var out = bad(b), full = b.k === b.n && !b.missing.length;
      return '<tr><th>' + esc(src.name) + '</th><td><b>' + bs.map(function (x) { return esc(x.name); }).join(', ') + '</b>' + (bs.length > 1 ? '<br><span class="small muted">однаково</span>' : '') + '</td>' +
        '<td class="' + (full ? 'ok-t' : '') + '">' + b.k + ' з ' + b.n + (full ? ' ✓' : '') + '</td>' +
        '<td class="small">' + (out.length ? 'поза нормою: ' + esc(out.join(', ')) : '') + (out.length && b.missing.length ? '; ' : '') +
        (b.missing.length ? '<span class="muted">не досліджено: ' + esc(b.missing.join(', ')) + '</span>' : '') + (!out.length && !b.missing.length ? 'усі ознаки в нормі' : '') + '</td></tr>';
    };
    var table = function (src) {
      var races = src.races, traits = [];
      races.forEach(function (r) { r.checks.forEach(function (c) { if (traits.indexOf(c.trait) < 0) traits.push(c.trait); }); });
      return '<h4>' + esc(src.name) + '</h4><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Ознака</th><th>Проба</th>' +
        races.map(function (r) { return '<th>' + esc(r.name) + '<br><span class="muted">' + r.k + ' з ' + r.n + '</span></th>'; }).join('') + '</tr></thead><tbody>' +
        traits.map(function (t) {
          var any = null; races.forEach(function (r) { r.checks.forEach(function (c) { if (c.trait === t) any = c; }); });
          return '<tr><th>' + esc(any.label) + (any.must ? ' <span class="muted" title="обовʼязкова ознака (методика 09, 2.1.2)">*</span>' : '') + '</th><td class="num">' + esc(any.value) + '</td>' +
            races.map(function (r) {
              var c = r.checks.filter(function (x) { return x.trait === t; })[0];
              if (!c) return '<td class="muted">–</td>';
              return '<td class="' + (c.ok === true ? 'ok-t' : c.ok === false ? 'bad-t' : 'muted') + '" style="min-width:0">' + (c.ok === true ? '✓ ' : c.ok === false ? '✗ ' : '') + esc(c.norm) + '</td>';
            }).join('') + '</tr>';
        }).join('') + '</tbody></table></div>';
    };
    // Підсумкове речення: раса, найближча за більшістю українських джерел норм.
    var votes = {}, lines = {};
    ua.forEach(function (src) { var bs = bestRaces(src); if (bs.length !== 1) return; var b = bs[0];
      votes[b.name] = (votes[b.name] || 0) + 1; (lines[b.name] = lines[b.name] || []).push(b.k + ' з ' + b.n + ' ознак за нормами «' + src.name + '»'); });
    var lead = Object.keys(votes).sort(function (a, b) { return votes[b] - votes[a]; })[0];
    var headline = lead ? '<p class="lead-v">Проба найближча до раси <b>' + esc(lead) + '</b>: у нормі ' + esc(lines[lead].join('; ')) + '.</p>' : '';
    var title = s.purpose === 'P' ? 'Висновок про расову належність за класичними ознаками' : 'Орієнтовна оцінка расової належності';
    var must = m.must_missing || [];
    return '<div class="card"><h3>' + title + '</h3>' + oldRule +
      (must.length ? '<div class="callout">Для висновку за методикою бракує обовʼязкових ознак: <b>' + esc(must.join(', ')) + '</b>. ' +
        '<a href="#/sample/' + id + '/body">Внести вимірювання</a> (по бджолах або середнє, SD і n як у бланку).</div>' : '') + headline +
      (ua.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Норми</th><th>Найближча раса</th><th>Ознак у нормі</th><th>Що не так</th></tr></thead><tbody>' +
        ua.map(row).join('') + '</tbody></table></div>' : '') +
      '<details><summary>Таблиця ознак і норм для всіх рас</summary>' + ua.map(table).join('') + '</details>' +
      (intl.length ? '<details><summary>Міжнародні підвиди і стандарти карніки (додаток Е)</summary>' + intl.map(table).join('') + '</details>' : '') +
      '<details class="small muted"><summary>Як робиться висновок</summary><p>Середні значення проби порівнюються з нормами кожного джерела (методика BeeMorf 09, 9.4). Сімʼю відносять до чистої раси, лише коли всі ознаки в нормі. ' +
      'Остаточний висновок роблять за сукупністю: форма крила (вище), класичні ознаки (ця таблиця), ознаки власника пасіки, а для еталонних сімей ще мтДНК; якщо вони суперечать одне одному, сімʼю вважають сумнівною і повторюють пробу або роблять генетичний аналіз (9.6). ' +
      (s.purpose === 'P' ? '' : 'Ознайомче дослідження не є підставою для племінного обліку (9.8). ') +
      '* обовʼязкова ознака. <a href="' + PUB('criteria') + '">Усі норми і джерела</a>.</p></details></div>';
  }
  /* Ознаки проби: середнє, стандартне відхилення, коефіцієнт варіації і n (методика 09, 9.1). */
  var MORPH_ROWS = [['ci_goetze', 'Кубітальний індекс за Гетце', '', 2], ['ci_alpatov', 'Кубітальний індекс за Алпатовим', '%', 1],
    ['ds_pos', 'Дискоїдальне зміщення позитивне', '%', 0, 1], ['ds_neg', 'Дискоїдальне зміщення негативне', '%', 0, 1],
    ['proboscis', 'Довжина хоботка', 'мм', 2], ['t3_transverse', 'Ширина 3-го тергіта', 'мм', 2], ['wm5_curved', 'Вигнутий край дзеркальця S5', '%', 0, 1],
    ['hair_t5', 'Довжина волосків T5', 'мм', 3], ['tomentum_index', 'Індекс томентуму', '', 2], ['body_mass_mg', 'Маса одноденної бджоли', 'мг', 1],
    ['wing_length', 'Довжина переднього крила', 'мм', 3], ['wing_width', 'Ширина крила', 'мм', 3], ['tarsal_index', 'Тарзальний індекс', '%', 1],
    ['t3_longitudinal', 'T3 уздовж тіла', 'мм', 3], ['t4_longitudinal', 'T4 уздовж тіла', 'мм', 3], ['s3_length', 'Довжина S3', 'мм', 3], ['s3_width', 'Ширина S3', 'мм', 3],
    ['pigment_class', 'Пігментація, клас 0–3', '', 1]];
  function morphStats(m) {
    if (!m || !m.stats) return '';
    var st = m.stats, rows = MORPH_ROWS.filter(function (r) { var x = st[r[0]]; return x && (x.mean != null || x.share != null); });
    if (!rows.length) return '';
    return '<div class="card"><h3>Ознаки проби</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Ознака</th><th>n</th><th>Середнє</th><th>SD</th><th>CV, %</th><th>Від–до</th><th>Дані</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var x = st[r[0]], u = r[2] ? ' ' + r[2] : '';
        if (r[4]) return '<tr><th>' + r[1] + '</th><td class="num">' + (x.n || '–') + '</td><td class="num">' + fmt(x.share, 0) + ' %</td><td></td><td></td><td></td><td class="small muted">' + (x.from === 'manual' ? 'підсумок' : 'по бджолах') + '</td></tr>';
        return '<tr><th>' + r[1] + '</th><td class="num">' + (x.n || '–') + '</td><td class="num"><b>' + fmt(x.mean, r[3]) + '</b>' + u + '</td><td class="num">' + fmt(x.sd, r[3]) + '</td>' +
          '<td class="num">' + fmt(x.cv, 1) + '</td><td class="num small">' + (x.min != null ? fmt(x.min, r[3]) + '–' + fmt(x.max, r[3]) : '') + '</td><td class="small muted">' + (x.from === 'manual' ? 'підсумок' : 'по бджолах') + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="small muted">Незвично великий коефіцієнт варіації зазвичай означає помилку запису або одиниць (методика 09, 9.1).</p></div>';
  }
  /* Підсумок проби «як у бланку»: середнє, SD і n, коли по бджолах не записано. Дані по бджолах мають перевагу. */
  var MANUAL_ROWS = [['proboscis', 'Довжина хоботка, мм'], ['t3_transverse', 'Ширина 3-го тергіта, мм'], ['wm5_curved', 'Вигнутий край дзеркальця S5, % бджіл', 1],
    ['hair_t5', 'Довжина волосків T5, мм'], ['tomentum_index', 'Індекс томентуму'], ['body_mass_mg', 'Маса одноденної бджоли, мг'], ['wing_length', 'Довжина переднього крила, мм'],
    ['tarsal_index', 'Тарзальний індекс, %'], ['ci_alpatov', 'КІ за Алпатовим, % (якщо без фото крил)'], ['ci_goetze', 'КІ за Гетце (якщо без фото крил)'],
    ['ds_pos', 'ДЗ позитивне, % (якщо без фото крил)', 1], ['ds_neg', 'ДЗ негативне, % (якщо без фото крил)', 1]];
  function manualForm(d, id, edit) {
    var mm = d.sample.morph_manual || {}, st = (d.morph || {}).stats || {};
    var v = function (k, f) { return mm[k] && mm[k][f] != null ? String(mm[k][f]).replace('.', ',') : ''; };
    return '<div class="card" id="manual"><h3>Підсумок проби (як у бланку)</h3>' +
      '<p class="small muted">Якщо лабораторія записала лише середнє, стандартне відхилення і кількість бджіл, впишіть їх тут. Коли ознаку заповнено по бджолах у таблиці нижче, береться вона.</p>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Ознака</th><th>Середнє або частка</th><th>SD</th><th>n бджіл</th><th></th></tr></thead><tbody>' +
      MANUAL_ROWS.map(function (r) {
        var bees = st[r[0]] && st[r[0]].from === 'bees' && st[r[0]].n > 0;
        var inp = function (f, ph) { return edit ? '<input data-mk="' + r[0] + '" data-mf="' + f + '" inputmode="decimal" value="' + esc(v(r[0], f)) + '" placeholder="' + ph + '" style="max-width:7rem">' : esc(v(r[0], f)); };
        return '<tr><th>' + esc(r[1]) + '</th><td>' + inp(r[2] ? 'share' : 'mean', r[2] ? '%' : '') + '</td><td>' + (r[2] ? '' : inp('sd', '')) + '</td><td>' + inp('n', '') + '</td>' +
          '<td class="small muted">' + (bees ? 'є по бджолах (n = ' + st[r[0]].n + ')' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      (edit ? '<div class="btns"><button class="btn primary" id="m-save">Зберегти підсумок</button></div>' : '') + '</div>';
  }
  function manualBind(host, id) {
    var b = qs('#m-save', host); if (!b) return;
    b.addEventListener('click', function () {
      var out = {};
      qsa('[data-mk]', host).forEach(function (el) {
        var k = el.getAttribute('data-mk'), f = el.getAttribute('data-mf'), val = el.value.trim().replace(',', '.');
        if (val === '') return; out[k] = out[k] || {}; out[k][f] = val;
      });
      BMApi.post('/samples/' + id + '/morph', { manual: out }).then(function () { toast('Збережено'); sample(id, 'body'); }).catch(fail);
    });
  }

  /* Вимірювання тіла: таблиця «бджола × ознака», як у бланку лабораторії. */
  function tabBody(host, d, id, edit) {
    var fields = S.forms.sheets.body.fields.filter(function (f) { return f.store === 'data'; });
    var shown = fields.filter(function (f) { return f.basic || S.query.all; });
    var traits = {};
    d.traits.forEach(function (t) { traits[t.bee_no] = t; });
    var bees = [];
    d.wings.forEach(function (w) { if (bees.indexOf(+w.bee_no) < 0) bees.push(+w.bee_no); });
    Object.keys(traits).forEach(function (b) { if (bees.indexOf(+b) < 0) bees.push(+b); });
    var n = Math.max(bees.length, +d.sample.n_bees || 0);
    for (var i = 1; bees.length < n; i++) if (bees.indexOf(i) < 0) bees.push(i);
    bees.sort(function (a, b) { return a - b; });
    var hasMan = Object.keys(d.sample.morph_manual || {}).length > 0;
    host.innerHTML = '<h3>Вимірювання по бджолах</h3>' +
      '<p class="small muted">Обовʼязковий мінімум методики: хоботок, ширина T3, форма краю воскового дзеркальця S5 (кубітальний індекс і ДЗ беруться з крил). ' +
      'Усі поля необовʼязкові; середнє по пробі рахується саме. Позначка «авто» - значення виміряно програмою за фото препарату. ' +
      (S.query.all ? '<a href="#/sample/' + id + '/body">Лише основні ознаки</a>' : '<a href="#/sample/' + id + '/body?all=1">Показати всі ' + fields.length + ' ознак</a>') + '</p>' +
      '<div class="tbl-wrap"><table class="tbl body-tbl"><thead><tr><th>Бджола</th>' + shown.map(function (f) {
        return '<th title="' + esc(f.note || '') + '">' + esc(f.label) + (f.unit && !/текст|ціле/.test(f.unit) && f.type !== 'enum' ? '<br><span class="muted small">' + esc(f.unit) + '</span>' : '') + '</th>';
      }).join('') + '<th></th></tr></thead><tbody>' + bees.map(function (b) {
        var t = traits[b] || {}, src = t._src || {};
        return '<tr data-bee="' + b + '"><td class="num" data-l="Бджола"><b>' + b + '</b></td>' + shown.map(function (f) {
          var v = t[f.key] == null ? '' : t[f.key], s = src[f.key];
          var lab = ' data-l="' + esc(f.label + (f.unit && f.type === 'num' && !/безрозмір/.test(f.unit) ? ', ' + f.unit : '')) + '"';
          var au = s && s.m === 'auto' ? ' <span class="src-auto" title="' + esc('Виміряно автоматично: модуль ' + s.ver + ', масштаб ' + s.mmpx + ' мм на піксель' + (s.at ? ', ' + s.at : '')) + '">авто</span>' : '';
          if (!edit) return '<td' + lab + '>' + esc(f.option_labels ? (f.option_labels[v] || v) : v) + au + '</td>';
          if (f.type === 'enum') return '<td' + lab + '><select name="' + f.key + '"><option value=""></option>' + f.options.map(function (o) {
            return '<option value="' + esc(o) + '"' + (String(v) === o ? ' selected' : '') + '>' + esc((f.option_labels || {})[o] || o) + '</option>'; }).join('') + '</select>' + au + '</td>';
          var pl = f.plaus ? ' data-lo="' + f.plaus[0] + '" data-hi="' + f.plaus[1] + '" placeholder="' + String(f.plaus[0]).replace('.', ',') + '–' + String(f.plaus[1]).replace('.', ',') + '"' : '';
          return '<td' + lab + '><input name="' + f.key + '" value="' + esc(v) + '"' + pl + ' ' + (f.type === 'num' || f.type === 'int' ? 'inputmode="decimal"' : (f.type === 'date' ? 'type="date"' : '')) + '>' + au + '</td>';
        }).join('') + '<td class="small muted" data-st></td></tr>';
      }).join('') + '</tbody></table></div>' +
      (edit ? '<div class="btns"><button class="btn" id="addbee">+ Рядок бджоли</button><span class="small muted" style="align-self:center">Зберігається автоматично після виходу з поля.</span></div>' : '') +
      // Підсумок «як у бланку» потрібен рідко (лише коли лабораторія дала тільки середнє), тому згорнутий, доки не заповнений.
      '<details class="manual-d"' + (hasMan ? ' open' : '') + '><summary>Є лише середнє по пробі з бланка? Вписати підсумок</summary>' + manualForm(d, id, edit) + '</details>';
    if (!edit) return;
    manualBind(host, id);
    function saveRow(tr) {
      var body = { bee: +tr.getAttribute('data-bee') }, t = traits[body.bee] || {};
      Object.keys(t).forEach(function (k) { if (k !== 'bee_no' && k !== '_src') body[k] = t[k]; }); // як отримано значення, вирішує сервер
      qsa('[name]', tr).forEach(function (el) { body[el.name] = el.value; });
      var st = qs('[data-st]', tr); st.textContent = '…';
      BMApi.post('/samples/' + id + '/traits', body, { queue: true, label: 'ознаки тіла, бджола ' + body.bee }).then(function (r) { traits[body.bee] = body; st.textContent = r.queued ? '⏳' : '✓'; st.title = r.queued ? 'Збережено на пристрої, надішлемо, щойно зʼявиться мережа' : ''; })
        .catch(function (e) { st.textContent = '!'; fail(e); });
    }
    // Межі правдоподібних значень (forms.json, plaus): підсвічуємо одразу, сервер не збереже значення поза ними.
    function plausOk(el) {
      if (!el.hasAttribute('data-lo') || el.value.trim() === '') { el.classList.remove('bad'); return true; }
      var x = parseFloat(el.value.replace(',', '.')), lo = +el.getAttribute('data-lo'), hi = +el.getAttribute('data-hi');
      if (el.name === 'proboscis') { var pp = qs('[name="proboscis_part"]', el.closest('tr')); if (pp && pp.value === 'glossa') lo = 2; }
      var ok = !isNaN(x) && x >= lo && x <= hi;
      el.classList.toggle('bad', !ok); el.title = ok ? '' : 'Правдоподібно від ' + fmt(lo, 2) + ' до ' + fmt(hi, 2) + '. Перевірте число й одиниці.';
      return ok;
    }
    qsa('tr[data-bee]', host).forEach(function (tr) { qsa('[name]', tr).forEach(function (el) {
      el.addEventListener('input', function () { plausOk(el); });
      el.addEventListener('change', function () { if (plausOk(el)) saveRow(tr); else { var st = qs('[data-st]', tr); st.textContent = '!'; toast(el.title); } });
    }); });
    qs('#addbee').addEventListener('click', function () {
      d.sample.n_bees = n + 1; tabBody(host, d, id, edit);
    });
  }

  function tabPassport(host, d, id, edit) {
    if (!edit) {
      host.innerHTML = '<p class="muted">Проба не редагується.</p>';
      return;
    }
    sampleForm(host, d.sample, function () { sample(id, 'passport'); });
  }

  function tabConclusion(host, d, id, edit) {
    var c = d.sample.conclusion || {}, sum = d.summary;
    host.innerHTML = '<div class="kv2">' +
      S.forms.sheets.conclusion.fields.filter(function (f) { return f.store === 'computed'; }).map(function (f) {
        return '<div><span>' + esc(f.label) + '</span><b>' + fmt(sum[f.key]) + '</b></div>';
      }).join('') + '</div>' +
      '<p class="small muted">Обчислено з крил і вимірювань. Нижче поля висновку (аркуш 6, методика розд. 9).</p>' +
      '<form class="form cols cols3 card" id="cf">' + dictFields('conclusion', 'conclusion', c, { all: true }) +
      (edit ? '<div class="full btns"><button class="btn primary">Зберегти висновок</button></div>' : '') + '</form>';
    var f = qs('#cf');
    if (!edit) { qsa('input,select,textarea', f).forEach(function (el) { el.disabled = true; }); return; }
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      BMApi.post('/samples/' + id + '/conclusion', formData(f)).then(function () { toast('Збережено'); }).catch(fail);
    });
  }

  function tabDna(host, d, id, edit) {
    host.innerHTML = '<p class="small muted">Генетичні зразки (аркуш 5). мтДНК обовʼязкова лише для еталонних сімей.</p>' +
      (d.dna.length ? d.dna.map(function (x, i) {
        return '<form class="card form cols" data-i="' + i + '"><h3 class="full">' + esc(x.dna_id) + '</h3><input type="hidden" name="dna_id" value="' + esc(x.dna_id) + '">' +
          dictFields('dna', 'data', x, { all: true }) +
          (edit ? '<div class="full btns"><button class="btn primary">Зберегти</button><button type="button" class="btn danger" data-del="' + esc(x.dna_id) + '">Видалити</button></div>' : '') + '</form>';
      }).join('') : '<div class="empty">Генетичних зразків немає.</div>') +
      (edit ? '<div class="btns"><button class="btn" id="adddna">+ Генетичний зразок</button></div>' : '');
    if (!edit) return;
    qsa('form[data-i]').forEach(function (f) {
      f.addEventListener('submit', function (e) { e.preventDefault(); BMApi.post('/samples/' + id + '/dna', formData(f)).then(function () { toast('Збережено'); }).catch(fail); });
    });
    on('[data-del]', 'click', function () {
      var k = this.getAttribute('data-del');
      if (window.confirm('Видалити ' + k + '?')) BMApi.post('/samples/' + id + '/dna/delete', { dna_id: k }).then(function () { sample(id, 'dna'); }).catch(fail);
    });
    qs('#adddna').addEventListener('click', function () { BMApi.post('/samples/' + id + '/dna', {}).then(function () { sample(id, 'dna'); }).catch(fail); });
  }

  // ───────────────────────────────────────── вивантаження ───
  var SHEET_HELP = {
    passport: 'Паспорт проби: місце, дата, сімʼя, оцінки пасічника.',
    body: 'Вимірювання по бджолах: крило (a, b, індекси, ДЗ) і класичні ознаки.',
    wings_data: 'Список крил у форматі відкритої бази Oleksa et al. 2023 (Zenodo).',
    wings_coords: 'Координати 19 точок, формат XX-raw-coordinates.csv бази Oleksa: читають IdentiFly, MorphoJ, R geomorph.',
    dna: 'Генетичні зразки.',
    conclusion: 'Підсумок по сімʼї й висновок.'
  };
  function tabExport(host, d, id) {
    var sheets = S.forms.sheets;
    if (locked('sheets')) { host.innerHTML = '<h2>Друк і вивантаження</h2><p class="small muted">Звіт для друку, таблиця Excel і файли для міжнародних програм.</p><div class="btns">' +
      proBtn('Друк звіту', 'sheets') + proBtn('Завантажити Excel', 'sheets') + (locked('export') ? proBtn('TPS і CSV координат', 'export') : '') + '</div>'; return; }
    // 1.45.1 (Євген, 30.12): пасічникові в простому режимі - лише друк звіту й одна таблиця Excel; бланки 234, TPS і шаблон методики - для лабораторії.
    var simple = !specialist() && !full();
    host.innerHTML =
      '<h2>Друк</h2><div class="btns"><a class="btn" href="#/print/' + id + '">Друк звіту по пробі</a>' + (simple ? '' : '<a class="btn" href="#/docs">Протоколи й форми наказу 234</a><a class="btn" href="#/blank?n=' + (d.sample.n_bees || 30) + '">Порожній бланк для лабораторії</a>') + '</div>' +
      (simple ? '<h2>Таблиця</h2><p class="small muted">Усі виміри й результати проби одним файлом Excel.</p>' : '') +
      (simple ? '' : '<h2>Для міжнародних програм</h2><div class="btns">' +
      '<a class="btn" href="' + BMApi.url('/samples/' + id + '/export.tps') + '">TPS (IdentiFly, MorphoJ, tpsRelw)</a>' +
      '<a class="btn" href="' + BMApi.url('/samples/' + id + '/coords.csv') + '">CSV координат (база Oleksa / Zenodo)</a></div>' +
      '<h2>Таблиці за шаблоном методики</h2>' +
      '<p class="small muted">Колонки збігаються з файлом BeeMorf_шаблон_даних.xlsx, тому дані різних лабораторій можна обʼєднувати без переробки. ' +
      'Набір колонок краще не скорочувати для наукових даних; вибір колонок нижче для власних звітів.</p>') +
      '<form id="ex"' + (simple ? '' : ' class="card"') + '><div' + (simple ? ' hidden' : '') + '>' + Object.keys(sheets).map(function (k) {
        return '<details><summary class="check"><input type="checkbox" name="sh_' + k + '" checked> <b>' + esc(sheets[k].sheet) + '</b> <span class="small muted">' + esc(SHEET_HELP[k] || '') + '</span></summary>' +
          '<div class="small" style="columns:2 14rem;margin:.4rem 0 .8rem 1.6rem">' + sheets[k].fields.map(function (f) {
            return '<label class="check"><input type="checkbox" name="col_' + k + '_' + f.key + '" checked> ' + esc(f.key) + ' <span class="muted">' + esc(f.label) + '</span></label>';
          }).join('') + '</div></details>';
      }).join('') + '</div>' +
      '<div class="btns"><button class="btn primary" type="button" id="xlsx">' + (simple ? 'Завантажити Excel' : 'Excel (XLSX), усі вибрані аркуші') + '</button>' + (simple ? '' : '<button class="btn" type="button" id="csv">CSV (окремий файл на аркуш)</button>') + '</div></form>';
    function pick() {
      var f = formData(qs('#ex')), out = [];
      Object.keys(sheets).forEach(function (k) {
        if (!f['sh_' + k]) return;
        out.push({ key: k, name: sheets[k].sheet, cols: sheets[k].fields.map(function (x) { return x.key; }).filter(function (c) { return f['col_' + k + '_' + c]; }) });
      });
      return out;
    }
    function withSheets(fn) { BMApi.get('/samples/' + id + '/sheets').then(function (r) { fn(r.sheets); }).catch(fail); }
    qs('#xlsx').addEventListener('click', function () {
      var p = pick();
      withSheets(function (data) {
        download(d.sample.code + '.xlsx', '', BMXlsx.build(p.map(function (s) {
          return { name: s.name, rows: [s.cols].concat(data[s.key].map(function (r) { return s.cols.map(function (c) { return r[c]; }); })) };
        })));
      });
    });
    if (qs('#csv')) qs('#csv').addEventListener('click', function () {
      var p = pick();
      withSheets(function (data) {
        p.forEach(function (s, i) {
          setTimeout(function () {
            download(d.sample.code + '-' + s.name + '.csv', 'text/csv', toCsv([s.cols].concat(data[s.key].map(function (r) { return s.cols.map(function (c) { return r[c]; }); }))));
          }, i * 400);
        });
      });
    });
  }
  function toCsv(rows) {
    return '\ufeff' + rows.map(function (r) {
      return r.map(function (v) {
        v = v == null ? '' : String(v);
        return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      }).join(',');
    }).join('\r\n') + '\r\n';
  }

  /* Звіт для друку: усі аркуші з підписами полів українською. */
  function printPage(id) {
    Promise.all([BMApi.get('/samples/' + id), BMApi.get('/samples/' + id + '/sheets')]).then(function (r) {
      var d = r[0], sh = r[1].sheets, F = S.forms.sheets;
      function kv(key, row) {
        return '<div class="tbl-wrap"><table class="tbl"><tbody>' + F[key].fields.filter(function (f) { return row[f.key] != null && row[f.key] !== ''; }).map(function (f) {
          var v = row[f.key];
          return '<tr><th style="width:45%">' + esc(f.label) + '</th><td>' + esc(f.option_labels ? (f.option_labels[v] || v) : v) + (f.type === 'num' && f.unit && !/безрозмір/.test(f.unit) ? ' ' + esc(f.unit) : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      }
      function table(key, rows, cols) {
        var fs = F[key].fields.filter(function (f) { return !cols || cols.indexOf(f.key) >= 0; });
        fs = fs.filter(function (f) { return rows.some(function (r) { return r[f.key] != null && r[f.key] !== ''; }); });
        return '<div class="tbl-wrap"><table class="tbl"><thead><tr>' + fs.map(function (f) { return '<th>' + esc(f.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          rows.map(function (r) { return '<tr>' + fs.map(function (f) { return '<td>' + esc(r[f.key]) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
      }
      set('<div class="btns no-print"><button class="btn primary" id="pr">Друкувати</button><a class="btn" href="#/sample/' + id + '/export">Назад</a></div>' +
        '<div class="print-sheet"><img class="print-logo" src="' + BMApi.base + 'assets/brand/logo-inline.svg" alt="BeeMorf">' + '<h1>Морфометричне дослідження проби ' + esc(d.sample.code) + '</h1>' +
        '<p class="small">' + (d.sample.purpose === 'P' ? 'Вид дослідження: P - племінне' : 'Вид дослідження: O - ознайомче. Орієнтовна оцінка, не є підставою для племінного обліку.') +
        ' · Сформовано в BeeMorf ' + new Date().toLocaleDateString('uk-UA') + verLine() + '</p>' +
        '<h2>1. Паспорт проби</h2>' + kv('passport', sh.passport[0]) + '</div>' +
        '<div class="print-sheet"><h2>2. Вимірювання бджіл</h2>' + (sh.body.length ? table('body', sh.body) : '<p>Немає даних.</p>') + '</div>' +
        (sh.dna.length ? '<div class="print-sheet"><h2>3. Генетичні зразки</h2>' + table('dna', sh.dna) + '</div>' : '') +
        '<div class="print-sheet"><h2>' + (sh.dna.length ? '4' : '3') + '. Підсумок і висновок</h2>' + kv('conclusion', sh.conclusion[0]) +
        '<p style="margin-top:2rem">Виконавець ____________________ &nbsp; Дата ____________</p></div>');
      qs('#pr').addEventListener('click', function () { window.print(); });
    }).catch(fail);
  }

  /* Порожній бланк вимірювань для роботи за мікроскопом. */
  function blankForm() {
    var n = Math.min(100, Math.max(1, +(S.query.n || 30)));
    var cols = ['bee', 'wing_side', 'ci_a', 'ci_b', 'ds_sign', 'proboscis', 't3_transverse', 'wm5_shape', 'pigment_class', 'notes'];
    var fs = S.forms.sheets.body.fields.filter(function (f) { return cols.indexOf(f.key) >= 0; });
    set('<div class="btns no-print"><button class="btn primary" id="pr">Друкувати</button><a class="btn" href="#/cabinet">До кабінету</a></div>' +
      '<h1>Бланк вимірювань бджіл</h1><p>Проба ____________ &nbsp; Дата ________ &nbsp; Оператор ______________ &nbsp; Прилад, збільшення ______________</p>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr>' + fs.map(function (f) { return '<th>' + esc(f.label) + (f.unit && f.type === 'num' ? ', ' + esc(f.unit) : '') + '</th>'; }).join('') +
      '</tr></thead><tbody>' + Array.apply(null, Array(n)).map(function (_, i) {
        return '<tr>' + fs.map(function (f) { return '<td style="height:1.6em">' + (f.key === 'bee' ? i + 1 : '') + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div><p class="small">a - довга жилка (точки 2–4), b - коротка (1–2), сирі значення в однакових одиницях. ' +
      'ДЗ: +, 0, −. Форма краю S5: прямий / вигнутий. Пігментація: клас 0–3 (п. 8.9).</p>');
    qs('#pr').addEventListener('click', function () { window.print(); });
  }

  function wingPage(id) {
    BMApi.get('/wings/' + id).then(function (d) {
      var w = d.wing;
      set('<div class="crumbs no-print"><a href="#/sample/' + w.sample_id + '">Проба ' + esc(d.sample.code) + '</a> › бджола ' + w.bee_no + '</div>' +
        '<h1 style="font-size:1.1rem">Бджола ' + w.bee_no + ', ' + (w.side === 'R' ? 'праве' : 'ліве') + ' крило ' + badge(WSTATUS, w.status) + '</h1>' +
        '<div id="ed"></div>' +
        '<div class="pad"><div class="btns">' +
        (d.can_check && w.landmarks && w.status !== 'checked' ? '<button class="btn primary" id="chk">Позначити перевіреним</button>' : '') +
        (d.can_edit ? '<button class="btn" id="excl">' + (+w.excluded ? 'Повернути в розрахунок' : 'Виключити з розрахунку') + '</button>' +
                      '<button class="btn danger" id="del">Видалити фото</button>' : '') +
        '<a class="btn" href="#/sample/' + w.sample_id + '">До проби</a></div>' +
        '<p class="small muted">Файл: ' + esc(w.file_name) + (w.orig_name ? ' (у вас: ' + esc(w.orig_name) + ')' : '') + ' · ' + w.width + '×' + w.height + ' пікс. · SHA-256 ' + esc(String(w.sha256).slice(0, 12)) + '…</p>' +
        (d.can_edit ? '<div class="form cols"><div class="field"><label for="w-arch">Де лежить оригінал (архів)</label><input id="w-arch" value="' + esc(w.archive_path || '') + '" placeholder="\\\\NAS\\BeeMorf\\2026\\..."></div></div>'
          : (w.archive_path ? '<p class="small">Оригінал в архіві: <code>' + esc(w.archive_path) + '</code></p>' : '')) + '</div>');
      var arch = qs('#w-arch');
      if (arch) arch.addEventListener('change', function () { BMApi.post('/wings/' + id, { archive_path: arch.value }).then(function () { toast('Збережено'); }).catch(fail); });
      var local = LOCAL[w.sha256], src = w.has_original ? BMApi.url('/wings/' + id + '/image') : local ? URL.createObjectURL(local) : null;
      if (!src) {
        // Оригінал на сервері не зберігається: показуємо мініатюру з точками; для виправлення - файл з диска, перевірений за хешем.
        // Хто лише переглядає (Керівник, Науковець з іншого компʼютера), теж може відкрити файл зі своєї папки й побачити точки на фото.
        qs('#ed').innerHTML = '<div class="pad"><div id="tp"></div><div class="btns"><label class="btn' + (d.can_edit ? ' primary' : '') + '">' +
          (d.can_edit ? 'Відкрити оригінал з диска, щоб виправити точки' : 'Відкрити оригінал з диска, щоб побачити точки на фото') + '<input type="file" accept="image/jpeg,image/png,image/webp,image/tiff" id="w-open" hidden></label></div>' +
          '<p class="small muted">Оригінали фото сайт не зберігає, лише мініатюру з точками. Оригінал: <b>' + esc(w.orig_name || w.file_name) + '</b>' +
          (w.archive_path ? ', лежить тут: ' + esc(w.archive_path) : ', шукайте в папці з фото цього дослідження (посилання на сторінці замовлення) або в архіві власника') +
          '. Сайт перевірить за SHA-256, що це той самий файл.</p></div>';
        thumbWithPoints(qs('#tp'), w);
        var op = qs('#w-open');
        if (op) op.addEventListener('change', function () {
          var f = this.files[0]; if (!f) return;
          sha256(f).then(function (h) {
            if (h !== w.sha256) { toast('Це інший файл: його хеш не збігається з тим, на якому ставили точки.', true); return; }
            LOCAL[h] = f; wingPage(id);
          }).catch(fail);
        });
      } else if (!w.landmarks && d.can_edit && autoAvailable()) {
        qs('#ed').innerHTML = '<div class="empty">Розпізнаю крило…</div>';
        loadImage(src).then(autoDetect).then(function (r) {
          if (!r || !r.landmarks) { qs('#ed').innerHTML = '<div class="empty">' + esc((r && r.reason) || NOWING) + '</div>'; return; }
          // Нечітке фото: приблизні точки не зберігаємо, а відкриваємо в редакторі, щоб людина їх виправила й зберегла сама.
          var asp = (r.info || {}).aspectFix || null;
          if (!r.raceOk && !r.atyp) { toast(r.raceNote || 'Фото нечітке: точки приблизні, виправте їх і збережіть.', true); openEd(r.landmarks, asp); return; }
          return BMApi.post('/wings/' + id, { landmarks: r.landmarks, lm_source: r.reliable ? 'auto' : 'check', aspect_fix: BMWing.aspStr(asp) }).then(function () { wingPage(id); });
        }).catch(fail);
      } else if (w.landmarks && w.landmarks.length) {
        // 1.50.15 (Євген): збережене крило - те саме нове вікно точок, що й на «Крило», із збереженими точками.
        thumbWithPoints && qs('#ed') && (qs('#ed').innerHTML = '<div class="pad"><div id="tp"></div>' + (d.can_edit ? '<div class="btns"><button type="button" class="btn primary" id="w-fix">Виправити точки</button></div>' : '') + '</div>');
        if (qs('#tp')) thumbWithPoints(qs('#tp'), w);
        var wf = qs('#w-fix');
        var go = function () { var it = { id: -w.id, file: w.orig_name || w.file_name, src: src, landmarks: w.landmarks.map(function (p) { return p ? p.slice() : null; }), asp: w.aspect_fix || null, st: 'auto' };
          openCheck({ list: [it], edit: true, onDone: function () { if (it.st !== 'fixed') return;
            BMApi.post('/wings/' + w.id, { landmarks: it.landmarks, px_per_mm: w.px_per_mm || null, aspect_fix: BMWing.aspStr(it.asp) }).then(function () { toast('Збережено й перераховано'); wingPage(id); }).catch(fail); } }); };
        if (wf) wf.addEventListener('click', go);
      } else openEd(w.landmarks || []);
      function openEd(pts, asp) {
      editorUi(qs('#ed'), { src: src, file: w.file_name, points: pts, pxPerMm: w.px_per_mm, asp: asp || w.aspect_fix || null,
        wing: w, canEdit: d.can_edit, onCancel: function () { location.hash = '#/sample/' + w.sample_id; }, onSave: function () { BMApi.get('/samples/' + w.sample_id).then(function (s) {
          var next = s.wings.filter(function (x) { return !x.landmarks && !+x.excluded; })[0];
          if (next && window.confirm('Збережено. Перейти до наступного нерозміченого крила (бджола ' + next.bee_no + ')?')) location.hash = '#/wing/' + next.id;
        }); } });
      }
      var b;
      if ((b = qs('#chk'))) b.addEventListener('click', function () { BMApi.post('/wings/' + id + '/check').then(function () { toast('Перевірено'); wingPage(id); }).catch(fail); });
      if ((b = qs('#excl'))) b.addEventListener('click', function () { BMApi.post('/wings/' + id, { excluded: +w.excluded ? 0 : 1 }).then(function () { wingPage(id); }).catch(fail); });
      if ((b = qs('#del'))) b.addEventListener('click', function () {
        if (window.confirm('Видалити фото крила?')) BMApi.post('/wings/' + id + '/delete').then(function () { location.hash = '#/sample/' + w.sample_id; }).catch(fail);
      });
    }).catch(fail);
  }

  /* Замовлення висновку. Клієнт бачить стан на кожному кроці; Науковець пише висновок; Керівник призначає,
     підтверджує або повертає, видає. Права перевіряє сервер (Orders.php), тут лише показуємо доречні кнопки. */
  var ORD_CLS = { ordered: 'warn', in_work: 'p', review: 'warn', returned: 'bad', approved: 'ok', issued: 'ok', cancelled: '' };
  function orderList(items, st) {
    return '<ul class="list">' + items.map(function (o) {
      return '<li><a href="#/order/' + o.id + '"><div class="grow"><div class="title">' + esc(o.code || ('№ ' + o.id)) + ' <span class="small muted">' + (o.source === 'lab' ? 'лабораторія · зразків: ' + o.n_fam : esc(ORD_KIND[o.kind] || '') + (+o.n_fam > 1 ? ' · сімей: ' + o.n_fam : ' · проба ' + esc(o.sample_code || 'видалено'))) + '</span></div>' +
        '<div class="small"><span class="badge ' + (ORD_CLS[o.status] || '') + '">' + esc(st[o.status] || o.status) + '</span>' +
        (o.client_name ? ' · клієнт ' + esc(o.client_name) : '') + (o.scientist_name && o.role !== 'client' ? ' · виконує ' + esc(o.scientist_name) : '') +
        ' · ' + esc(fmtDay(o.updated_at)) + '</div></div><span class="chev"></span></a></li>';
    }).join('') + '</ul>';
  }
  /* Знайти дослідження за номером. Номер доступу не дає: сайт відкриє лише те, що людина й так бачить. */
  function orderFind() {
    return '<form class="card ord-find" id="ord-find"><label for="ord-q"><b>' + (isStaff() ? 'Знайти зразок або замовлення' : 'Дослідження за номером') + '</b></label><div class="row-inline"><input id="ord-q" placeholder="' + (isStaff() ? 'код з пакетика, напр. 12-7' : 'BM-2026-0001') + '" autocomplete="off" maxlength="40" enterkeyhint="search">' +
      '<button class="btn sm">Знайти</button></div></form>';
  }
  function bindOrderFind() {
    var f = qs('#ord-find'); if (!f) return;
    f.addEventListener('submit', function (e) { e.preventDefault(); var q = qs('#ord-q').value.trim(); if (!q) return;
      // Точний код зразка чи номер - одразу туди; інакше працівник бачить пошук по всіх замовленнях.
      BMApi.get('/orders/find?code=' + encodeURIComponent(q)).then(function (r) { location.hash = r.sample_id ? '#/sample/' + r.sample_id : '#/order/' + r.id; })
        .catch(function (e) { if (isStaff()) { S.arch = { q: q, status: 'all', year: '' }; location.hash = '#/orders/archive'; } else fail(e); }); });
  }
  /* Дошка замовлень для працівників лабораторії (1.30.0): усе на одному екрані. Угорі етапи з кількістю, відкрито один;
     «Мої / Усі»; одне замовлення - низький рядок з однією кнопкою наступної дії. Етап міняється сам від дії.
     Видані й скасовані - в архіві. Клієнт бачить простий список своїх замовлень. */
  var BOARD = [['new', 'Нові', 'Нові'], ['work', 'У роботі', 'Робота'], ['review', 'На підтвердженні', 'Перевірка'], ['issue', 'До видачі', 'Видача']];
  function boardStage(o) {
    return { ordered: 'new', visit_planned: 'new', received: 'new', unfit: 'new', in_work: 'work', returned: 'work', review: 'review', approved: 'issue' }[o.status] || null;
  }
  /* Строк замовлення (1.31.0): робочі години, лише для працівників. Колір і слова разом. */
  function slaHtml(x) {
    if (!x) return '';
    var m = +x.left, h = function (v) { var r = Math.ceil(v / 60); return r + ' год'; };
    if (m < 0) return '<span class="sla sla-late" title="строк ' + x.hours + ' робочих годин">прострочено ' + h(-m) + '</span>';
    return '<span class="sla' + (m <= x.day ? ' warn-t' : '') + '" title="строк ' + x.hours + ' робочих годин">лишилось ' + h(m) + '</span>';
  }
  function planFuture(o) { return o.plan_from && o.plan_from > localDay(); }
  function initials(n) { return String(n || '').trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join(''); }
  function boardAct(o, d) {
    var P = d.perms || [], mine = +o.scientist_id === d.me, st = boardStage(o);
    if (st === 'new' && !o.scientist_id && P.indexOf('orders_take') >= 0 && P.indexOf('orders_execute') >= 0 && o.status !== 'ordered' && o.status !== 'visit_planned') return ['take', 'Взяти'];
    if (st === 'new' && (o.status === 'ordered' || o.status === 'visit_planned') && P.indexOf('orders_receive') >= 0) return ['open', o.kind === 'photo' ? 'Розібрати' : 'Прийняти'];
    if (st === 'new' && P.indexOf('orders_assign') >= 0) return ['open', 'Призначити'];
    if (st === 'work' && mine) return ['open', o.status === 'returned' ? 'Виправити' : 'Продовжити'];
    if (st === 'review' && o.can_ok) return ['open', 'Підтвердити'];
    if (st === 'issue' && P.indexOf('orders_issue') >= 0) return ['open', 'Видати'];
    return ['open', 'Відкрити'];
  }
  function orders() {
    set('<div class="ob-head"><h1>Замовлення</h1>' + (isStaff() ? '<form class="ob-find" id="ord-find" role="search"><input id="ord-q" type="search" placeholder="Код, клієнт, телефон, пасіка" aria-label="Знайти зразок або замовлення" autocomplete="off"><button class="btn sm">Знайти</button></form>' +
      '<a class="btn primary sm" href="#/orders/new">+ Нове</a><a class="btn sm" href="#/orders/archive" title="Видані й скасовані, пошук по всіх">Архів</a>' : '') + '</div>' +
      (isStaff() ? '' : orderFind()) + '<div id="ol"><p class="muted">Завантаження…</p></div>');
    bindOrderFind();
    BMApi.get('/orders').then(function (d) {
      var ol = qs('#ol');
      if (!isStaff()) { ol.innerHTML = d.items.length ? orderList(d.items, d.statuses) : '<div class="empty">Замовлень ще немає.</div>'; return; }
      var B = { tab: lsGet('bm-ob-tab') || '', who: lsGet('bm-ob-who') || 'all', n: 15 };
      var on = d.items.filter(function (o) { return boardStage(o); });
      // У кого скільки (1.31.0): «Усі · Мої · ім'я · Вільні», натиснув - дошка лише його.
      var ppl = {}; on.forEach(function (o) { if (o.scientist_id && +o.scientist_id !== d.me) { var k = String(o.scientist_id); ppl[k] = ppl[k] || { n: 0, name: o.scientist_name || ('№ ' + k) }; ppl[k].n++; } });
      var whoOf = function (w) { return w === 'late' ? function (o) { return o.sla && +o.sla.left < 0; } : w === 'all' ? function () { return true; } : w === 'mine' ? function (o) { return +o.scientist_id === d.me; } : w === 'free' ? function (o) { return !o.scientist_id; } : function (o) { return String(o.scientist_id) === w; }; };
      if (['all', 'mine', 'free', 'late'].indexOf(B.who) < 0 && !ppl[B.who]) B.who = 'all';
      var nLate = on.filter(whoOf('late')).length;
      var draw = function () {
        var pool = on.filter(whoOf(B.who)), cnt = {};
        BOARD.forEach(function (t) { cnt[t[0]] = pool.filter(function (o) { return boardStage(o) === t[0]; }).length; });
        if (!B.tab) { B.tab = (BOARD.filter(function (t) { return cnt[t[0]]; })[0] || BOARD[0])[0]; }
        var rows = pool.filter(function (o) { return boardStage(o) === B.tab; }).sort(function (a, b) {
          var pa = planFuture(a) ? 1 : 0, pb = planFuture(b) ? 1 : 0; if (pa !== pb) return pa - pb;
          if (pa) return a.plan_from < b.plan_from ? -1 : 1;
          var la = a.sla ? +a.sla.left : 1e9, lb = b.sla ? +b.sla.left : 1e9; if (la !== lb) return la - lb;
          return a.created_at === b.created_at ? a.id - b.id : a.created_at < b.created_at ? -1 : 1; });
        var h = '<div class="ob-bar"><div class="ob-tabs" role="tablist">' + BOARD.map(function (t) {
          return '<button type="button" role="tab" class="ob-tab' + (t[0] === B.tab ? ' on' : '') + '" aria-selected="' + (t[0] === B.tab) + '" data-obt="' + t[0] + '"><span class="ob-lg">' + t[1] + '</span><span class="ob-sh" aria-hidden="true">' + t[2] + '</span> <b>' + cnt[t[0]] + '</b></button>'; }).join('') + '</div>' +
          '</div><div class="ob-ppl" role="group" aria-label="У кого замовлення">' + [['all', 'Усі'], ['mine', 'Мої']].concat(Object.keys(ppl).sort(function (a, b) { return ppl[b].n - ppl[a].n; }).map(function (k) { return [k, ppl[k].name.split(/\s+/)[0]]; }), [['free', 'Вільні']], nLate ? [['late', 'Прострочено']] : [])
            .map(function (x) { var n = on.filter(whoOf(x[0])).length; return '<button type="button" data-obw="' + x[0] + '" class="ob-p' + (x[0] === 'late' ? ' late' : '') + (B.who === x[0] ? ' on' : '') + '" aria-pressed="' + (B.who === x[0]) + '">' + esc(x[1]) + ' <b>' + n + '</b></button>'; }).join('') + '</div>';
        if (!rows.length) h += '<div class="empty">' + (B.who === 'mine' ? 'Тут для вас нічого немає.' : 'Порожньо.') + '</div>';
        // кнопка «Мої / Усі» тепер у рядку людей
        else h += '<ul class="ob-list">' + rows.slice(0, B.n).map(function (o) {
          var a = boardAct(o, d);
          return '<li class="ob-row"><a class="ob-main" href="#/order/' + o.id + '"><span class="ob-l1"><b>' + esc(o.code || ('№ ' + o.id)) + '</b> ' + esc(o.client_name || '') + '</span>' +
            '<span class="ob-l2 small">' + (planFuture(o) ? '<span class="muted">з ' + esc(fmtDay(o.plan_from)) + '</span> · ' : o.sla ? slaHtml(o.sla) + ' · ' : '') + (o.n_fam ? '<span title="готові зразки: виміряно 30 крил і більше">готово ' + (+o.n_ready || 0) + ' з ' + o.n_fam + '</span>' : '') +
            (o.scientist_name ? ' · <span class="ob-ex" title="' + esc(o.scientist_name) + '">' + esc(initials(o.scientist_name)) + '</span>' + (o.helpers || []).map(function (n) { return '<span class="ob-ex ob-ex2" title="' + esc(n) + '">' + esc(initials(n)) + '</span>'; }).join('') + ' ' + esc(o.scientist_name.split(/\s+/)[0]) : ' · <span class="muted">без виконавця</span>') +
            (o.status === 'review' && o.can_ok === false ? ' · <span class="muted">чекає іншого</span>' : '') +
            (o.status === 'returned' ? ' · <span class="sla-late">повернуто</span>' : o.status === 'unfit' ? ' · <span class="sla-late">непридатні</span>' : '') +
            (' <span class="ob-dt">· </span><span class="ob-dt" title="створено ' + esc(kyivWhen(o.created_at)) + '; змінено ' + esc(kyivWhen(o.updated_at)) + (o.last_by ? ', ' + esc(o.last_by) : '') + '">від ' + esc(fmtDay(o.created_at)) + (fmtDay(o.updated_at) !== fmtDay(o.created_at) ? ', зм. ' + esc(fmtDay(o.updated_at)) : '') + '</span>') + '</span></a>' +
            '<button type="button" class="btn sm' + (a[0] === 'take' || a[1] !== 'Відкрити' ? ' primary' : '') + '" data-oba="' + a[0] + '" data-id="' + o.id + '">' + a[1] + '</button></li>'; }).join('') + '</ul>' +
          (rows.length > B.n ? '<button type="button" class="btn sm ob-more" id="ob-more">Показати ще ' + Math.min(15, rows.length - B.n) + ' з ' + (rows.length - B.n) + '</button>' : '');
        if (!d.enabled) h += '<p class="small muted">Клієнти поки не бачать кнопки замовлення: її вмикає адміністратор.</p>';
        ol.innerHTML = h;
        qsa('[data-obt]', ol).forEach(function (b) { b.addEventListener('click', function () { B.tab = b.getAttribute('data-obt'); B.n = 15; lsSet('bm-ob-tab', B.tab); draw(); }); });
        qsa('[data-obw]', ol).forEach(function (b) { b.addEventListener('click', function () { B.who = b.getAttribute('data-obw'); B.n = 15; lsSet('bm-ob-who', B.who); draw(); }); });
        var m = qs('#ob-more', ol); if (m) m.addEventListener('click', function () { B.n += 15; draw(); });
        qsa('[data-oba]', ol).forEach(function (b) { b.addEventListener('click', function () {
          var id = +b.getAttribute('data-id');
          if (b.getAttribute('data-oba') !== 'take') { location.hash = '#/order/' + id; return; }
          b.disabled = true;
          BMApi.post('/orders/' + id + '/assign', { scientist_id: d.me }).then(function () { toast('Ви виконавець'); location.hash = '#/order/' + id; }).catch(function (e) { fail(e); orders(); });
        }); });
      };
      draw();
    }).catch(fail);
  }
  var ORD_KIND = { photo: 'лише фото', visit: 'виїзд на пасіку', post: 'поштою' };
  /* Картка замовлення на сторінці проби: як потрапляють бджоли до кафедри. */
  function orderCard(hasWings) {
    var r = function (v, t, sub, dis) { return '<label class="check ord-kind"><input type="radio" name="ord-kind" value="' + v + '"' + (dis ? ' disabled' : '') + '> <span><b>' + t + '</b><br><span class="small muted">' + sub + '</span></span></label>'; };
    return '<div class="card" id="ord-card"><h3>Замовити дослідження кафедри</h3>' +
      '<p class="small">Кафедра досліджує бджіл за методикою: кожну бджолу окремо, усі ознаки. Висновок підтверджує керівник, і він зʼявиться у вашому кабінеті.</p>' +
      '<div class="field"><label>Як бджоли потраплять до кафедри</label>' +
      r('visit', 'Приїдьте на пасіку', 'фахівці кафедри самі відберуть бджіл з вуликів') +
      r('post', 'Надішлю поштою', 'ви відбираєте бджіл і надсилаєте зразки поштою') +
      r('photo', 'Лише фото крил', hasWings ? 'кафедра перевіряє фото, які вже є в цій пробі' : 'спершу додайте в пробу фото крил', !hasWings) + '</div>' +
      '<div id="ord-more"></div>' +
      '<div class="field"><label for="ord-prev">Номер попереднього дослідження, якщо це повтор (необовʼязково)</label><input id="ord-prev" maxlength="40" placeholder="BM-2026-0001" autocomplete="off"><div class="help">У висновку буде порівняння з попереднім.</div></div>' +
      '<div class="field"><label for="ord-note">Що вас цікавить (необовʼязково)</label><textarea id="ord-note" maxlength="1000"></textarea></div>' +
      '<p class="small bad-t">Поки що висновок тестовий, не офіційний документ.</p>' +
      '<button class="btn primary" id="ord-make" disabled>Замовити</button><p class="small muted" id="ord-pick">Спершу оберіть, як бджоли потраплять до кафедри.</p></div>';
  }
  function bindOrderCard(host, sampleId, colonyId) {
    var card = qs('#ord-card', host); if (!card) return;
    var more = qs('#ord-more', card), btn = qs('#ord-make', card), kind = null;
    qsa('[name=ord-kind]', card).forEach(function (x) { x.addEventListener('change', function () {
      kind = x.value; btn.disabled = false; var pk = qs('#ord-pick', card); if (pk) pk.remove();
      more.innerHTML = kind === 'visit'
        ? '<div class="field"><label for="ord-addr">Адреса пасіки</label><input id="ord-addr" maxlength="300" placeholder="село, громада, область або координати"></div>' +
          '<div class="field"><label for="ord-cont">Телефон для звʼязку</label><input id="ord-cont" type="tel" maxlength="200"></div>' +
          '<div class="field"><label for="ord-dates">Коли зручно</label><input id="ord-dates" maxlength="200" placeholder="наприклад, будні після 15 травня"></div>' +
          '<div class="field"><label for="ord-fam">Скільки всього сімей дослідити</label><input id="ord-fam" type="number" min="1" max="500" value="1"></div>' +
          '<div id="ord-cols"></div>'
        : kind === 'post'
        ? '<p class="callout small">' + SAMPLE_TIP_CLIENT + '</p>' +
          '<div class="field"><label for="ord-parcel">Номер поштового відправлення, якщо вже надіслали</label><input id="ord-parcel" maxlength="60"><div class="help">Можна не заповнювати зараз. Як відібрати й запакувати бджіл, кафедра підкаже.</div></div>' +
          '<div class="field"><label for="ord-carrier">Служба доставки</label><input id="ord-carrier" maxlength="60" placeholder="наприклад, Нова пошта"></div><div id="ord-cols"></div>'
        : '';
      // Кілька сімей: кожна сімʼя з кабінету стане окремою пробою в цьому дослідженні.
      var oc = qs('#ord-cols', card);
      if (oc) BMApi.get('/analytics/colonies').then(function (cd) {
        var cs = (cd.items || []).filter(function (c) { return c.id != colonyId; }); if (!cs.length) return;
        oc.innerHTML = '<div class="field"><label>Ще сімʼї в цьому дослідженні (необовʼязково)</label>' + cs.map(function (c) {
          return '<label class="check"><input type="checkbox" name="ord-col" value="' + c.id + '"> № ' + esc(c.code) + ' <span class="small muted">' + esc(c.apiary) + '</span></label>'; }).join('') +
          '<div class="help">Для кожної сімʼї буде окрема проба й окремий рядок у висновку. Цю пробу вже включено.</div></div>';
        qsa('[name=ord-col]', oc).forEach(function (x) { x.addEventListener('change', function () { var f = qs('#ord-fam', card), n = qsa('[name=ord-col]:checked', oc).length + 1; if (f && +f.value < n) f.value = n; }); });
      }).catch(function () {});
    }); });
    btn.addEventListener('click', function () {
      var v = function (s) { var e = qs(s, card); return e ? e.value : ''; };
      btn.disabled = true;
      BMApi.post('/orders', { sample_id: sampleId, kind: kind, note: v('#ord-note'), address: v('#ord-addr'), contact: v('#ord-cont'), dates: v('#ord-dates'),
        families: v('#ord-fam'), parcel: v('#ord-parcel'), carrier: v('#ord-carrier'), prev_code: v('#ord-prev'),
        colony_ids: qsa('[name=ord-col]:checked', card).map(function (x) { return +x.value; }) })
        .then(function (r) { toast('Замовлення прийнято'); location.hash = '#/order/' + r.id; })
        .catch(function (e) { btn.disabled = false; fail(e); });
    });
  }
  /* Скільки бджіл відібрати (Євген, 25.12.2026). Клієнтові - обʼєм, працівникові - кількість. Текст лише тут. */
  var SAMPLE_TIP_CLIENT = 'Насипте не менше половини чарки бджіл (25 мл) з одного вулика й висипте в окремий пакетик.';
  var SAMPLE_TIP_STAFF = 'Від кожного вулика потрібно не менше 30 бджіл, краще 50: частина крил може бути пошкоджена.';
  var ORD_ACT = { compare: 'Раса порівняння', part_approved: 'Підтверджено частину', sample_assigned: 'Виконавець зразка', scheduled: 'Строк або план', released: 'Виконавець відмовився', recode: 'Номер змінено', link: 'Посилання на результат', unlink: 'Посилання відкликано', ordered: 'Замовлено', visit_planned: 'Заплановано виїзд', visit_moved: 'Виїзд перенесено', folder: 'Папка з фото', received: 'Зразок отримано', unfit: 'Зразок непридатний', assigned: 'Призначено виконавця', submitted: 'Надіслано на підтвердження', returned: 'Повернуто на виправлення',
    approved: 'Підтверджено', issued: 'Видано клієнту', revised: 'Розпочато нову версію', cancelled: 'Скасовано' };
  function orderSteps(st, kind) {
    var steps = ['Замовлено'].concat(kind === 'visit' ? ['Виїзд', 'Бджіл відібрано'] : kind === 'post' ? ['Зразки отримано'] : [], ['Дослідження', 'На підтвердженні', 'Підтверджено', S.me && isStaff() ? 'Видано' : 'Видано вам']);
    var pre = kind === 'visit' ? 2 : kind === 'post' ? 1 : 0;
    var cur = { ordered: 0, visit_planned: 1, unfit: pre, received: pre + 1, in_work: pre + 1, returned: pre + 1, review: pre + 2, approved: pre + 3, issued: pre + 4 }[st];
    if (cur == null) return '';
    return '<ol class="ord-steps">' + steps.map(function (x, i) {
      var label = st === 'returned' && i === cur ? 'На виправленні' : st === 'unfit' && i === cur ? 'Зразок непридатний' : x;
      return '<li class="' + (i < cur ? 'done' : i === cur ? (st === 'unfit' ? 'bad' : 'now') : '') + '">' + esc(label) + '</li>'; }).join('') + '</ol>';
  }
  function orderDoc(v, disclaimer, o) {
    var sn = v.snapshot || {};
    var rows = [['Проба', sn.sample], ['Крил виміряно', sn.n_wings], ['Кубітальний індекс (Гетце), середнє', sn.ci_goetze_mean != null ? fmt(sn.ci_goetze_mean, 2) : null],
      ['Кубітальний індекс (Алпатов), середнє', sn.ci_alpatov_mean != null && pctOn() ? fmt(sn.ci_alpatov_mean, 1) + ' %' : null], ['Дата відбору', sn.sampled_on ? fmtDay(sn.sampled_on) : null]].filter(function (r) { return r[1] != null && r[1] !== ''; });
    return '<article class="card ord-doc"><div class="ord-test">' + esc(disclaimer) + '</div><h3>Висновок, дослідження ' + esc(o.code || ('№ ' + o.id)) + ', версія ' + v.ver + '</h3>' +
      '<div class="ord-text">' + esc(v.text).replace(/\n/g, '<br>') + '</div>' +
      (sn.families && sn.families.length > 1 ? sn.families.map(function (f) {
        return '<h4 class="ord-fam-h">Сімʼя № ' + esc(f.colony || '') + ' <span class="small muted">' + esc(f.apiary || '') + ' · проба ' + esc(f.code || '') + (f.received && f.received.hive ? ' · ' + esc(f.received.hive) : '') + '</span></h4>' +
          ordTable(f.table, false, sn.prev && sn.prev.by_colony ? sn.prev.by_colony[f.colony_id] : null, sn.prev && sn.prev.code); }).join('')
        : sn.table ? ordTable(sn.table, false, sn.prev && sn.prev.by_colony && sn.families ? sn.prev.by_colony[sn.families[0].colony_id] : null, sn.prev && sn.prev.code) : rows.length ? '<table class="tbl ord-tbl"><tbody>' + rows.map(function (r) { return '<tr><th>' + esc(r[0]) + '</th><td>' + esc(String(r[1])) + '</td></tr>'; }).join('') + '</tbody></table>' : '') +
      (sn.approver ? '<p class="ord-sign">Підтвердив(ла): <b>' + esc(sn.approver.name || '') + '</b>' + (sn.approver.position ? ', ' + esc(sn.approver.position) : '') + '<br><span class="small muted">' + esc(fmtWhen(v.approved_at)) + '</span></p>' : '') +
      '<p class="small muted">' + (v.author ? 'Підготувала(в): ' + esc(v.author) + '. ' : '') + (v.approver && !sn.approver ? 'Підтвердила(в): ' + esc(v.approver) + ', ' + esc(fmtWhen(v.approved_at)) + '. ' : '') +
      (v.issued_at ? 'Видано ' + esc(fmtWhen(v.issued_at)) + '.' : 'Ще не видано клієнту.') + '</p>' +
      '<div class="btns no-print"><button class="btn sm" data-print>Друкувати</button></div></article>';
  }
  /* Дослідження кожної бджоли (замовлення в роботі). Ознаки й одиниці з forms.json, значення лягають у ту саму пробу.
     На телефоні - одна бджола й одна група ознак на екрані, на компʼютері - таблиця. Кожне значення зберігається одразу
     після введення; якщо звʼязок обірвався, значення лишається в черзі й надсилається, щойно мережа повернеться. */
  /* Хоботки на фото (objects.js 0.x, пробна версія). Фото зменшуємо до 3200 px по довшому боці (модуль усе одно працює
     з 1600 px) і рахуємо у фоновому потоці. Довжину показуємо лише для status 'ok' з lengthMm, завжди з похибкою, до 0,1 мм.
     Рамки крил (kind 'wing') не показуємо: крила підтверджує auto.js на сторінці фото крил. */
  var OBJ_WHY = { touching: 'кілька хоботків торкаються, довжину не міряно', cut: 'обрізаний краєм фото', bent: 'зігнутий, довжину не міряно',
    tip_hidden: 'кінчик закритий іншим хоботком', background: 'строкатий фон, довжину не міряно', range: 'довжина поза звичними межами, перевірте фото', unclear_end: 'не видно, де кінець ложечки чи основа підборіддя' };
  var OBJ_ERR = { tick_required: 'Укажіть ціну однієї поділки шкали й натисніть «Застосувати»', no_ticks: 'На фото не знайдено поділок шкали. Позначте дві риски вручну',
    no_scale: 'Шкалу не знайдено. Позначте дві риски вручну', mm_required: 'Укажіть ціну поділки в міліметрах' };
  /* Ціна поділки окуляра (objects.js 0.5.0): залежить від збільшення, тож памʼятаємо її окремо для кожного «мікроскоп, збільшення». */
  function tickMem() { try { return JSON.parse(localStorage.getItem('bm-ticks') || '{}') || {}; } catch (e) { return {}; } }
  function tickScope() { try { return localStorage.getItem('bm-tick-scope') || ''; } catch (e) { return ''; } }
  function tickFor() { var m = tickMem(), sc = tickScope(); return sc && m[sc] ? m[sc] : undefined; }
  function objScaleHtml(o) {
    var r = o.r, sc = r.scale, h = '';
    if (r.fallback === 'whole') h += '<p class="small warn-t">На фото цілі хоботки, а не препарат нижньої губи. Показано довжину видимої частини, з нормами її не порівнюємо.</p>';
    if (r.scaleWarning) h += '<p class="small warn-t">Окремий знімок шкали не підійшов (інший розмір кадру або не видно поділок), його не враховано. Масштаб шукали на цьому фото.</p>';
    var ppm = sc && sc.pxPerMm ? (sc.manual ? sc.pxPerMm : sc.pxPerMm / (o.k || 1)) : o.scale ? o.scale.pxPerMm / (o.k || 1) : r.ruler && r.ruler.pxPerMm ? r.ruler.pxPerMm / (o.k || 1) : 0;
    if (sc && sc.needTick) {
      h += '<div class="obj-sc"><p><b>Знайдено шкалу' + (sc.divisions ? ', поділок: ' + sc.divisions : '') + '.</b> Скільки міліметрів в одній поділці?</p>' +
        '<div class="row-inline"><div class="field"><label for="osc-mm">Одна поділка, мм</label><input id="osc-mm" inputmode="decimal" placeholder="напр. 0,1" value="' + esc(sc.tickMm ? String(sc.tickMm).replace('.', ',') : '') + '"></div>' +
        '<div class="field"><label for="osc-scope">Мікроскоп і збільшення</label><input id="osc-scope" placeholder="напр. МБС-10, 4×" maxlength="60" value="' + esc(tickScope()) + '"></div></div>' +
        '<p class="small muted">Ціна поділки залежить від збільшення, її визначають один раз за обʼєкт-мікрометром. Сайт запамʼятає її лише для цього мікроскопа й збільшення.</p>' +
        '<div class="btns"><button type="button" class="btn primary sm" data-osc="apply">Застосувати</button><button type="button" class="btn sm" data-osc="pts">Позначити дві риски вручну</button></div></div>';
    } else if (!ppm) {
      h += '<div class="obj-sc"><p><b>Шкалу на фото не знайдено.</b> Хоботки показано, але без масштабу довжини немає. Позначте дві риски на шкалі чи лінійці й укажіть відстань між ними.</p>' +
        '<div class="btns"><button type="button" class="btn primary sm" data-osc="pts">Позначити дві риски</button></div></div>';
    } else {
      var kind = sc && sc.manual ? 'задано вручну' : sc && sc.card ? 'картка-лінійка на фото' : sc && sc.kind === 'ruler' ? 'лінійка на фото, поділка 1 мм' : sc ? 'шкала на фото, поділка ' + fmt(sc.tickMm, 3) + ' мм' : o.scale ? 'окремий знімок шкали' : 'лінійка на фото';
      h += '<p class="small">Масштаб: ' + kind + ', ' + fmt(ppm, 1) + ' пікселів на мм.' + (sc && sc.conf != null && sc.conf < 0.7 ? ' <span class="warn-t">Перевірте синю лінію шкали на фото.</span>' : '') +
        ' <button type="button" class="btn sm" data-osc="pts">Виправити масштаб</button>' + (sc && sc.kind && sc.kind !== 'ruler' && !sc.manual ? ' <button type="button" class="btn sm" data-osc="tick">Інша ціна поділки</button>' : '') + '</p>';
    }
    return h;
  }
  function bindObjScale(host, o, redo) {
    qsa('[data-osc]', host).forEach(function (b) { b.addEventListener('click', function () {
      var a = b.getAttribute('data-osc');
      if (a === 'pts') { objEditor(o, null, 'scale', redo); return; }
      if (a === 'tick') { o.r.scale.needTick = true; redo(o); return; }
      var v = parseFloat(String(qs('#osc-mm', host).value).replace(',', '.')), scope = qs('#osc-scope', host).value.trim();
      if (!(v > 0 && v < 20)) { toast('Укажіть ціну однієї поділки в мм, наприклад 0,1.', true); return; }
      needObjects().then(function (BO) {
        var r2 = BO.setTick(o.r, v);
        if (!r2 || r2.error) { toast((OBJ_ERR[r2 && r2.error] || 'Не вдалося застосувати ціну поділки') + '.', true); return; }
        o.r = r2; objSync(o);
        if (scope) try { var m = tickMem(); m[scope] = v; localStorage.setItem('bm-ticks', JSON.stringify(m)); localStorage.setItem('bm-tick-scope', scope); } catch (e) {}
        redo(o);
      }).catch(function (e) { toast(e.message, true); });
    }); });
  }
  function objLen(p) { var d = p.digits === 2 ? 2 : 1; return fmt(p.lengthMm, d) + ' мм</b> ± ' + fmt(Math.max(d === 2 ? 0.01 : 0.1, p.errMm), d) + ' мм'; }
  function imgData(file, maxSide, maxPx, forceK) {   // ImageData фото; maxSide = 0 - без зменшення по стороні; maxPx - межа пікселів (objects.js 0.6.1: до 16 Мп)
    var url = URL.createObjectURL(file);
    return loadImage(url).then(function (im) {
      URL.revokeObjectURL(url);
      var W0 = im.naturalWidth, H0 = im.naturalHeight, k = maxSide ? Math.min(1, maxSide / Math.max(W0, H0)) : 1;
      if (maxPx && W0 * H0 * k * k > maxPx) k = Math.sqrt(maxPx / (W0 * H0));
      if (forceK) k = forceK;   // шкала препарату зменшується так само, як сам препарат
      var cv = document.createElement('canvas'); cv.width = Math.round(W0 * k); cv.height = Math.round(H0 * k);
      var cx = cv.getContext('2d'); cx.drawImage(im, 0, 0, cv.width, cv.height);
      return { canvas: cv, k: k, id: cx.getImageData(0, 0, cv.width, cv.height) };
    });
  }
  /* opts: {} - цілий ротовий апарат (видима частина); {prep: 'labium', scaleFile, tickMm} - препарат нижньої губи. */
  function objectsDetect(file, opts) {
    opts = opts || {};
    var lab = opts.prep === 'labium';
    return imgData(file, 0, 16e6).then(function (M) { return lab && opts.scaleFile ? imgData(opts.scaleFile, 0, 0, M.k).then(function (S) { return [M, S]; }) : [M, null]; }).then(function (a) {
      var M = a[0], b = document.body, wurl = b.getAttribute('data-objworker'), murl = new URL(b.getAttribute('data-objects'), location.href).href;
      return new Promise(function (res, rej) {
        var w; try { w = new Worker(wurl); } catch (e) { w = null; }
        if (!w) { rej(new Error('Цей браузер не підтримує фонову обробку фото.')); return; }
        w.onmessage = function (e) { w.terminate(); if (e.data.error) rej(new Error(e.data.error)); else res(e.data); };
        w.onerror = function () { w.terminate(); rej(new Error('Модуль хоботків не завантажився.')); };
        w.postMessage({ id: 1, url: murl, image: M.id, prep: lab ? 'labium' : '', scaleImage: a[1] ? a[1].id : null, tickMm: opts.tickMm });
      }).then(function (d) {
        var r = d.result || {};
        /* Сталі номери Х1, Х2… дає модуль (objects.js 0.3: ряди згори вниз, у ряду зліва направо), разом із центром cx, cy.
           Для об'єктів без номера (препарат) рахуємо так само. Координати - у пікселях фото, яке бачить модуль. */
        var P = (r.objects || []).filter(function (o) { return o.kind === 'proboscis'; });
        P.forEach(function (o) {
          if (o.cx == null) { o.cx = (o.box[0] + o.box[2]) / 2; o.cy = (o.box[1] + o.box[3]) / 2; }
          if (o.boxLengthPx == null) o.boxLengthPx = Math.max(o.box[2] - o.box[0], o.box[3] - o.box[1]);
        });
        if (P.some(function (o) { return !o.label; })) {
          var hs = P.map(function (o) { return o.box[3] - o.box[1]; }).sort(function (x, y) { return x - y; }), ht = hs[hs.length >> 1] || 40, rows = [];
          P.slice().sort(function (x, y) { return x.cy - y.cy || x.cx - y.cx; }).forEach(function (o) { var rw = rows[rows.length - 1]; if (rw && o.cy - rw[0].cy < ht / 2) rw.push(o); else rows.push([o]); });
          P = []; rows.forEach(function (rw) { rw.sort(function (x, y) { return x.cx - y.cx; }).forEach(function (o) { P.push(o); }); });
          P.forEach(function (o, i) { o.n = i + 1; o.label = '\u0425' + (i + 1); });
        } else P.sort(function (x, y) { return (x.n || 0) - (y.n || 0); });
        return sha256(file).catch(function () { return ''; }).then(function (h) { return { r: r, P: P, canvas: M.canvas, k: M.k, lab: lab, scale: d.scale, tickMm: opts.tickMm, sha: h.slice(0, 16) }; });
      });
    });
  }
  function objectsPreview(o) {
    var cv = document.createElement('canvas'), c0 = o.canvas, k = Math.min(1, 1400 / c0.width);
    cv.width = Math.round(c0.width * k); cv.height = Math.round(c0.height * k);
    var x = cv.getContext('2d'); x.drawImage(c0, 0, 0, cv.width, cv.height);
    var lw = Math.max(2, cv.width / 400);
    if (o.r.ruler && o.r.ruler.line) { x.strokeStyle = '#1e88e5'; x.lineWidth = lw; x.beginPath(); x.moveTo(o.r.ruler.line[0][0] * k, o.r.ruler.line[0][1] * k); x.lineTo(o.r.ruler.line[1][0] * k, o.r.ruler.line[1][1] * k); x.stroke(); }
    o.prevK = k;
    o.P.forEach(function (p) {
      var ok = p.status === 'ok' && p.lengthMm != null, sel = o.sel && o.sel === p.label, col = sel ? '#1565c0' : ok ? '#2e7d32' : '#e65100', b = p.box || [p.cx - 20, p.cy - 20, p.cx + 20, p.cy + 20];
      x.strokeStyle = col; x.lineWidth = sel ? lw * 2.2 : lw;
      if (p.poly && p.poly.length === 4) { x.beginPath(); p.poly.forEach(function (q, j) { x[j ? 'lineTo' : 'moveTo'](q[0] * k, q[1] * k); }); x.closePath(); x.stroke(); }
      else x.strokeRect(b[0] * k, b[1] * k, (b[2] - b[0]) * k, (b[3] - b[1]) * k);
      var ln = p.manual && p.points && window.BMObjects ? window.BMObjects.curve(p.points) : p.path;
      if (ln && ln.length > 1) { x.beginPath(); ln.forEach(function (q, j) { x[j ? 'lineTo' : 'moveTo'](q[0] * k, q[1] * k); }); x.stroke(); }
      // Номер на білій підкладці біля верхнього лівого кута, щоб читався на будь-якому тлі.
      var fs = Math.max(14, cv.width / 50), tx = b[0] * k, ty = Math.max(fs + 2, b[1] * k - 4), w = x.measureText ? 0 : 0;
      // Номер і довжина просто на фото: видно, який хоботок який, без таблиці.
      var lt = p.label + (ok ? ' ' + fmt(p.lengthMm, p.digits === 2 ? 2 : 1) : '');
      x.font = 'bold ' + fs + 'px sans-serif'; w = x.measureText(lt).width;
      x.fillStyle = 'rgba(255,255,255,.88)'; x.fillRect(tx - 2, ty - fs, w + 4, fs + 4);
      x.fillStyle = col; x.fillText(lt, tx, ty);
    });
    return cv.toDataURL('image/jpeg', 0.85);
  }
  /* Ручна правка точок хоботка (objects.js 0.4.0). Перетягування мишею чи пальцем, лупа під пальцем, стрілки клавіатури.
     Точка 1 - основа підборіддя, 5 - край ложечки; довжина перераховується одразу (BMObjects.edit, без повторного аналізу).
     Масштаб можна задати двома точками на лінійці. Координати - у пікселях фото, яке бачив модуль (o.canvas). */
  var objLib = null;
  function needObjects() {
    if (window.BMObjects && window.BMObjects.edit) return Promise.resolve(window.BMObjects);
    if (objLib) return objLib;
    objLib = new Promise(function (res, rej) {
      var sc = document.createElement('script'); sc.src = document.body.getAttribute('data-objects');
      sc.onload = function () { window.BMObjects && window.BMObjects.edit ? res(window.BMObjects) : rej(new Error('Модуль хоботків застарий.')); };
      sc.onerror = function () { objLib = null; rej(new Error('Модуль хоботків не завантажився.')); }; document.head.appendChild(sc);
    });
    return objLib;
  }
  function objSync(o) {   // список хоботків з відповіді модуля, за номером
    o.P = (o.r.objects || []).filter(function (q) { return q.kind === 'proboscis'; }).sort(function (a, b) { return (a.n || 0) - (b.n || 0); });
    o.P.forEach(function (q) { if (q.cx == null && q.box) { q.cx = (q.box[0] + q.box[2]) / 2; q.cy = (q.box[1] + q.box[3]) / 2; } if (q.boxLengthPx == null && q.box) q.boxLengthPx = Math.max(q.box[2] - q.box[0], q.box[3] - q.box[1]); });
  }
  /* Торкання хоботка на фото відкриває його точки (1.28.0). Хоботок під пальцем - той, чия рамка ближча до точки дотику. */
  function objPickAt(o, img, e) {
    var b = img.getBoundingClientRect(), W = o.canvas.width, H = o.canvas.height;
    var px = (e.clientX - b.left) / b.width * W, py = (e.clientY - b.top) / b.height * H, best = null, bd = 1e9;
    o.P.forEach(function (p) {
      var bx = p.box || [p.cx - 20, p.cy - 20, p.cx + 20, p.cy + 20], pad = Math.max(12, 0.03 * W);
      var dx = Math.max(bx[0] - pad - px, 0, px - bx[2] - pad), dy = Math.max(bx[1] - pad - py, 0, py - bx[3] - pad);
      if (dx || dy) return;
      var d = Math.hypot(p.cx - px, p.cy - py); if (d < bd) { bd = d; best = p; }
    });
    return best;
  }
  function bindObjImg(host, o, redo) {
    var img = qs('.meas-obj-img', host); if (!img) return;
    img.style.cursor = 'pointer';
    img.addEventListener('click', function (e) {
      var p = objPickAt(o, img, e);
      if (!p) { toast('Тут хоботка не знайдено. Щоб додати, натисніть «+ Додати хоботок».'); return; }
      o.sel = p.label; o.img = objectsPreview(o); img.src = o.img;
      qsa('tr[data-pl]', host).forEach(function (tr) { tr.classList.toggle('sel', tr.getAttribute('data-pl') === p.label); });
      objEditor(o, p, 'pts', redo);
    });
  }
  function objPut(o, old, nw) {
    var i = o.r.objects.indexOf(old);
    if (nw && nw.bee == null && old && old.bee != null) nw.bee = old.bee;
    if (i >= 0) { if (nw) o.r.objects[i] = nw; else o.r.objects.splice(i, 1); } else if (nw) o.r.objects.push(nw);
    objSync(o);
  }
  function objLenTxt(q) { return q && q.lengthMm != null && (q.status === 'ok' || q.status === 'range') ? fmt(q.lengthMm, q.digits === 2 ? 2 : 1) + ' мм ± ' + fmt(Math.max(q.digits === 2 ? 0.01 : 0.1, q.errMm || 0), q.digits === 2 ? 2 : 1) + ' мм' : q && q.lengthPx ? 'масштабу немає, ' + Math.round(q.lengthPx) + ' пікс.' : '–'; }
  /* mode: 'pts' (точки хоботка p; p = null - новий хоботок) або 'scale' (дві точки на лінійці). onDone(o) після «Готово». */
  function objEditor(o, p, mode, onDone, sq) {
    needObjects().then(function (BO) {
      var C0 = o.canvas, W = C0.width, H = C0.height, orig = p, cur = p, moved = false;
      var pts;
      if (mode === 'scale') pts = o.r.scale && o.r.scale.points ? o.r.scale.points.map(function (q) { return q.slice(); }) : [[W * 0.4, H * 0.5], [W * 0.6, H * 0.5]];
      else if (p && p.points) pts = p.points.map(function (q) { return q.slice(); });
      else { var L = Math.min(W, H) * 0.25; pts = [0, 1, 2, 3, 4].map(function (i) { return [W / 2 - L / 2 + L * i / 4, H / 2]; }); }
      var mm = String((o.r.scale && o.r.scale.mm) || 10).replace('.', ',');
      var ov = document.createElement('div'); ov.className = 'pe-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
      if (sq) ov.classList.add('pe-seq');
      ov.innerHTML = '<div class="pe-box"><div class="pe-head"><b>' + (mode === 'scale' ? 'Масштаб за лінійкою' : esc(p ? p.label : 'Новий хоботок') + ': точки') + '</b>' + (sq ? ' <span class="small muted">' + (sq.i + 1) + ' з ' + sq.n + '</span>' : '') +
        '<span class="pe-zoom"><label class="wv-chk"><input type="checkbox" id="pe-gray"> Ч/б</label><label class="wv-chk"><input type="checkbox" id="pe-hide"> Сховати точки</label>' +
        '<button type="button" class="btn sm" data-z="-1" aria-label="Зменшити">−</button><button type="button" class="btn sm" data-z="1" aria-label="Збільшити">+</button></span></div>' +
        '<p class="small pe-hint">' + (mode === 'scale' ? 'Поставте дві точки на рисках лінійки й укажіть відстань між ними.' : 'Перетягніть точки: <b>1</b> - основа підборіддя, <b>5</b> - край ложечки, між ними - уздовж хоботка.' + (window.matchMedia && matchMedia('(pointer: fine)').matches ? ' Стрілки рухають вибрану точку, коліщатко збільшує.' : ' Кнопка «+» збільшує, під пальцем зʼявляється лупа; фото можна посунути пальцем.')) + '</p>' +
        '<div class="pe-view"><canvas></canvas><canvas class="pe-loupe" width="140" height="140" hidden></canvas></div>' +
        '<p class="pe-info" aria-live="polite"></p>' +
        (mode === 'scale' ? '<div class="field pe-mm"><label for="pe-mm">Відстань між точками, мм</label><input id="pe-mm" inputmode="decimal" value="' + esc(mm) + '"></div>' : '') +
        '<div class="btns">' + (sq ? '<button type="button" class="btn primary" id="pe-conf">✓ Підтвердити</button>' : '<button type="button" class="btn primary" id="pe-ok">Готово</button>') +
        (mode === 'scale' ? (o.r.scaleAuto !== undefined ? '<button type="button" class="btn" id="pe-auto">Повернути автоматичний масштаб</button>' : '')
          : (p && p.manual ? '<button type="button" class="btn" id="pe-auto">Повернути автоматичні</button>' : '')) +
        (mode !== 'scale' && p ? '<button type="button" class="btn danger" id="pe-del">Прибрати, це не хоботок</button>' : '') +
        '<button type="button" class="btn" id="pe-no">Скасувати</button></div></div>';
      document.body.appendChild(ov);
      var cv = qs('.pe-view canvas', ov), lp = qs('.pe-loupe', ov), info = qs('.pe-info', ov), x = cv.getContext('2d');
      var vw, vh, sc, ox, oy, sel = mode === 'scale' ? 0 : 4, drag = null, gray = lsGet('bm-gray') === '1', hide = false;
      var fit = function () {
        vw = cv.width = Math.min(ov.clientWidth - 24, 1000); vh = cv.height = sq ? Math.max(200, window.innerHeight - (window.innerHeight < 520 ? 150 : 230)) : Math.max(240, Math.min(window.innerHeight * 0.6, 720));
        var xs = pts.map(function (q) { return q[0]; }), ys = pts.map(function (q) { return q[1]; });
        var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys), pad = Math.max(40, (x1 - x0 + y1 - y0) * 0.25);
        sc = Math.min(vw / (x1 - x0 + 2 * pad), vh / (y1 - y0 + 2 * pad), 8); ox = (x0 + x1) / 2 - vw / 2 / sc; oy = (y0 + y1) / 2 - vh / 2 / sc;
      };
      var S = function (q) { return [(q[0] - ox) * sc, (q[1] - oy) * sc]; };
      var errPx = function () { return Math.max(1, 2 / sc); };
      var calc = function () {
        if (mode === 'scale') { var d = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]), v = parseFloat(String(qs('#pe-mm', ov).value).replace(',', '.'));
          info.textContent = v > 0 ? 'Масштаб: ' + fmt(d / v, 1) + ' пікселів на мм' : 'Укажіть відстань у мм.'; return; }
        if (!moved && p) { info.innerHTML = 'Зараз: <b>' + esc(objLenTxt(p)) + '</b>' + (p.manual ? ' (виправлено вручну)' : ' (автоматично)'); return; }
        var r = BO.edit(o.r, orig, pts, { pointErrPx: errPx() });
        if (r.error) { info.textContent = r.error === 'too_short' ? 'Точки надто близько одна до одної.' : 'Не вдалося порахувати: ' + r.error; cur = null; return; }
        cur = r; info.innerHTML = 'Довжина: <b>' + esc(objLenTxt(r)) + '</b>' + (r.status === 'range' ? ' <span class="bad-t">поза звичними межами</span>' : '') + (r.comparable === false ? ' <span class="muted">(не для норм)</span>' : '');
      };
      var paint = function () {
        x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#222'; x.fillRect(0, 0, vw, vh);
        x.setTransform(sc, 0, 0, sc, -ox * sc, -oy * sc); x.imageSmoothingEnabled = sc < 2; x.drawImage(gray ? window.BMGray(C0) : C0, 0, 0);
        x.setTransform(1, 0, 0, 1, 0, 0);
        if (hide) return;
        // 1.29.0: тонка напівпрозора лінія, порожні кільця (видно край хоботка під точкою), номер збоку від точки.
        var line = mode === 'scale' ? pts : BO.curve(pts);
        x.lineWidth = 3; x.strokeStyle = 'rgba(0,0,0,.35)'; x.beginPath(); line.forEach(function (q, j) { var s2 = S(q); x[j ? 'lineTo' : 'moveTo'](s2[0], s2[1]); }); x.stroke();
        x.lineWidth = 1.3; x.strokeStyle = mode === 'scale' ? 'rgba(79,195,255,.85)' : 'rgba(255,225,77,.85)'; x.stroke();
        var dir = line.length > 1 ? [line[line.length - 1][0] - line[0][0], line[line.length - 1][1] - line[0][1]] : [1, 0], dl = Math.hypot(dir[0], dir[1]) || 1, nx = -dir[1] / dl, ny = dir[0] / dl;
        pts.forEach(function (q, j) { var s2 = S(q); if (window.BMMark) window.BMMark(x, s2[0], s2[1], j === sel ? 'sel' : '', 1, j);
          var t = mode === 'scale' ? (j ? 'Б' : 'А') : String(j + 1), off = j === sel ? 20 : 15, lx = s2[0] + nx * off, ly = s2[1] + ny * off;
          x.font = '600 12px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
          x.lineWidth = 3; x.strokeStyle = 'rgba(0,0,0,.75)'; x.strokeText(t, lx, ly); x.fillStyle = j === sel ? '#4fc3ff' : '#fff'; x.fillText(t, lx, ly); });
      };
      var loupe = function (q, at) {   // лупа: 3× навколо точки, у кутку подалі від пальця
        if (!q) { lp.hidden = true; return; } lp.hidden = false; var lx = lp.getContext('2d'), z = Math.max(3, sc * 3), r = 70;
        lp.style.left = (at[0] < vw / 2 ? vw - 150 : 10) + 'px'; lp.style.top = '10px';
        lx.setTransform(1, 0, 0, 1, 0, 0); lx.fillStyle = '#222'; lx.fillRect(0, 0, 140, 140); lx.setTransform(z, 0, 0, z, r - q[0] * z, r - q[1] * z); lx.imageSmoothingEnabled = false; lx.drawImage(gray ? window.BMGray(C0) : C0, 0, 0);
        lx.setTransform(1, 0, 0, 1, 0, 0); lx.strokeStyle = '#ffb300'; lx.lineWidth = 1.5; lx.beginPath(); lx.moveTo(r - 12, r); lx.lineTo(r + 12, r); lx.moveTo(r, r - 12); lx.lineTo(r, r + 12); lx.stroke();
      };
      var pos = function (e) { var b = cv.getBoundingClientRect(); return [(e.clientX - b.left) * vw / b.width, (e.clientY - b.top) * vh / b.height]; };
      cv.addEventListener('pointerdown', function (e) {
        var m = pos(e), best = -1, bd = e.pointerType === 'touch' ? 30 : 18;
        pts.forEach(function (q, j) { var s2 = S(q), d = Math.hypot(s2[0] - m[0], s2[1] - m[1]); if (d < bd) { bd = d; best = j; } });
        cv.setPointerCapture(e.pointerId);
        if (best >= 0) { sel = best; drag = { pt: best, dx: S(pts[best])[0] - m[0], dy: S(pts[best])[1] - m[1] }; loupe(pts[best], m); }
        else drag = { pan: true, m: m, ox: ox, oy: oy };
        paint(); e.preventDefault();
      });
      cv.addEventListener('pointermove', function (e) {
        if (!drag) return; var m = pos(e);
        if (drag.pan) { ox = drag.ox - (m[0] - drag.m[0]) / sc; oy = drag.oy - (m[1] - drag.m[1]) / sc; paint(); return; }
        var q = [Math.max(0, Math.min(W - 1, (m[0] + drag.dx) / sc + ox)), Math.max(0, Math.min(H - 1, (m[1] + drag.dy) / sc + oy))];
        pts[drag.pt] = q; moved = true; paint(); loupe(q, m); calc();
      });
      var up = function () { drag = null; loupe(null); }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
      cv.addEventListener('wheel', function (e) { e.preventDefault(); var m = pos(e), k = e.deltaY < 0 ? 1.25 : 0.8, wx = m[0] / sc + ox, wy = m[1] / sc + oy; sc = Math.max(0.05, Math.min(16, sc * k)); ox = wx - m[0] / sc; oy = wy - m[1] / sc; paint(); }, { passive: false });
      qsa('[data-z]', ov).forEach(function (b) { b.addEventListener('click', function () { var k = +b.getAttribute('data-z') > 0 ? 1.4 : 0.7, cx2 = vw / 2 / sc + ox, cy2 = vh / 2 / sc + oy; sc = Math.max(0.05, Math.min(16, sc * k)); ox = cx2 - vw / 2 / sc; oy = cy2 - vh / 2 / sc; paint(); }); });
      var key = function (e) {
        if (e.key === 'Escape') return close();
        var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d || /INPUT/.test((e.target || {}).tagName)) return;
        e.preventDefault(); var st = (e.shiftKey ? 5 : 1) / Math.max(1, sc); pts[sel] = [pts[sel][0] + d[0] * st, pts[sel][1] + d[1] * st]; moved = true; paint(); calc();
      };
      var close = function () { document.removeEventListener('keydown', key); window.removeEventListener('hashchange', close); ov.remove(); };
      document.addEventListener('keydown', key); window.addEventListener('hashchange', close);   // перехід на іншу сторінку чи «Назад» закриває редактор
      var mi = qs('#pe-mm', ov); if (mi) mi.addEventListener('input', calc);
      qs('#pe-no', ov).addEventListener('click', close);
      var pg = qs('#pe-gray', ov), ph = qs('#pe-hide', ov); pg.checked = gray;
      pg.addEventListener('change', function () { gray = pg.checked; lsSet('bm-gray', gray ? '1' : null); paint(); });
      ph.addEventListener('change', function () { hide = ph.checked; paint(); });
      var dl = qs('#pe-del', ov); if (dl) dl.addEventListener('click', function () { objPut(o, p, null); o.sel = null; close(); onDone(o); });
      var au = qs('#pe-auto', ov); if (au) au.addEventListener('click', function () {
        if (mode === 'scale') { o.r = BO.rescale(o.r, null); objSync(o); }
        else objPut(o, p, BO.reset(o.r, p));
        close(); onDone(o);
      });
      // 1.41.0: перевірка кожного хоботка поспіль - «Підтвердити» зберігає правку (якщо була) і відкриває наступний.
      var pc = qs('#pe-conf', ov); if (pc) pc.addEventListener('click', function () {
        var mk = function (q) { q.chk = { at: Date.now(), by: S.me ? S.me.id : null, ed: !!moved }; };
        if (moved) { if (!cur) return toast('Точки стоять неправильно: див. підказку під фото.', true); mk(cur); objPut(o, orig, cur); } else mk(p);
        close(); onDone(o); if (sq.next) sq.next();
      });
      var po = qs('#pe-ok', ov); if (po) po.addEventListener('click', function () {
        if (mode === 'scale') {
          var v = parseFloat(String(mi.value).replace(',', '.')), Sc = BO.scaleFromPoints(pts[0], pts[1], v, { width: W, height: H, pointErrPx: errPx() });
          if (!Sc || Sc.error) return toast(Sc && Sc.error === 'mm_required' ? 'Укажіть відстань між точками в мм.' : 'Не вдалося задати масштаб.', true);
          o.r = BO.rescale(o.r, Sc); objSync(o); close(); onDone(o); return;
        }
        if (!moved && p) { close(); return; }
        if (!cur) return toast('Точки стоять неправильно: див. підказку під фото.', true);
        objPut(o, orig, cur); close(); onDone(o);
      });
      fit(); paint(); calc(); cv.focus && cv.focus();
    }).catch(function (e) { toast(e.message, true); });
  }
  /* Окремий розділ «Хоботок» (1.25.0, пробна версія): фото препарату зі шкалою або огляд, одразу результат без дослідження.
     Той самий модуль objects.js, що й у вимірах дослідження: номери Х1, Х2…, рівень якості, експорт CSV. Фото не надсилається. */
  var PB = { om: 'labium', scale: null, obj: null, file: '', last: null };
  function pbQual(p) {
    var hand = p.manual ? ' Точки виправлено вручну.' : '';
    if (p.status === 'range' && p.lengthMm != null) return { lv: 'quick', text: 'Довжина поза звичними межами, перевірте точки й масштаб.' + hand };
    if (p.status === 'ok' && p.lengthMm != null && p.comparable === true) return { lv: 'reliable', text: 'Довжину виміряно за шкалою, похибка ±' + fmt(p.errMm, p.digits === 2 ? 2 : 1) + ' мм.' + hand };
    if (p.status === 'ok' && p.lengthMm != null) return { lv: 'quick', text: (p.partial ? 'Хоботок обрізаний або кінчик закритий, з нормами не порівнюємо.' : 'Видима частина хоботка на огляді, з нормами не порівнюємо.') + hand };
    var w = OBJ_WHY[p.status]; return { lv: 'none', text: w ? w.charAt(0).toUpperCase() + w.slice(1) + '.' : 'Довжину не виміряно.' };
  }
  function proboscisPage() {
    if (locked('traits')) {   // 1.50.1: у базовій версії хоботок - Pro (рахується в браузері, тому закрито інтерфейсом)
      set('<h1>Хоботок' + proTag() + '</h1><div class="card"><p>Довжину хоботків за фото препарату зі шкалою міряє версія Pro.</p><div class="btns">' + proBtn('Подати заявку на Pro', 'traits') + '</div></div>'); return;
    }
    var run = function () {
      var f = PB.last; if (!f) return;
      PB.obj = { busy: true }; draw();
      var lab = PB.om === 'labium';
      objectsDetect(f, lab ? { prep: 'labium', scaleFile: PB.scale, tickMm: tickFor() } : {})
        .then(function (o) { if (!o.r.error) o.img = objectsPreview(o); PB.obj = o; }, function (e) { PB.obj = { error: e.message }; }).then(draw);
    };
    var draw = function () {
      var o = PB.obj;
      var h = '<h1>Хоботок</h1>' +
        '<div class="card meas"><p class="small">Хоботок + лінійка в одному кадрі. <button type="button" class="linkbtn" data-lay="1">Як розкласти</button></p>' +
        '<div class="btns"><label class="btn primary"><input type="file" id="pb-file" accept="image/*" hidden>' + (PB.last ? 'Інше фото' : 'Додати фото') + '</label></div>' +
        '<details class="small"><summary><b>Як підготувати й зняти</b></summary><ol>' +
          '<li>Довжина хоботка: від основи підборіддя до кінця ложечки (наказ № 234/2015, п. 2.10).</li>' +
          '<li>Розпряміть препарат нижньої губи на склі, без бульбашок і перегинів.</li>' +
          '<li>На фото мають бути і хоботок, і шкала: лінійка поруч, обʼєкт-мікрометр або шкала окуляра.</li>' +
          '<li>Можна кілька хоботків на скельці: сайт сам знайде хоботки й масштаб. Фото на сервер не надсилається, обробка йде на цьому пристрої, також без інтернету.</li></ol></details>' +
        '<details class="small"><summary><b>Інші способи</b></summary><p>Якщо шкалу не видно на фото препарату, можна додати окремий знімок шкали при тому самому збільшенні й розмірі кадру.</p>' +
          '<div class="btns"><label class="btn sm"><input type="file" id="pb-scale" accept="image/*" hidden>' + (PB.scale ? 'Шкала: ' + esc(PB.scale.name) : 'Окремий знімок шкали') + '</label>' +
          (PB.scale ? '<button type="button" class="btn sm" id="pb-scale-x">Прибрати</button>' : '') + '</div></details>' +
        '</div>';
      if (o && o.busy) h += '<div class="card"><p>Шукаю хоботки й шкалу…</p></div>';
      else if (o && o.error) h += '<div class="card"><p class="bad-t">Не вдалося обробити фото: ' + esc(o.error) + '.</p><p class="small">Спробуйте інше фото: різке, з рівним світлом, хоботки окремо один від одного.</p></div>';
      else if (o && o.r && o.r.error) h += '<div class="card"><p class="bad-t">' + esc(OBJ_ERR[o.r.error] || o.r.error) + '.</p></div>';
      else if (o && o.r) {
        var cnt = { reliable: 0, quick: 0, none: 0 }, whole = PB.om !== 'labium' || o.r.fallback === 'whole';
        o.P.forEach(function (p) { cnt[pbQual(p).lv]++; });
        h += '<div class="card" id="pb-res"><h3>' + esc(PB.file) + '</h3><p><img class="meas-obj-img" src="' + o.img + '" alt="Знайдені хоботки з номерами"></p>' + objScaleHtml(o) +
          (o.r.fallback === 'whole' ? '' : '<p class="small">На фото ' + (whole ? 'цілі хоботки.' : 'препарат нижньої губи.') + (PB.om !== 'labium' ? ' <button type="button" class="linkbtn" id="pb-kind">Це препарат</button>' : ' <button type="button" class="linkbtn" id="pb-kind">Це цілі хоботки</button>') + '</p>') +
          (o.P.length ? '<p class="small"><b>Торкніться хоботка на фото</b>, щоб побачити й виправити його точки.</p><p class="small">' + ['reliable', 'quick', 'none'].map(function (k) { return qBadge({ lv: k }) + ' ' + cnt[k]; }).join(' &nbsp; ') + '</p>' +
            '<div class="tbl-wrap"><table class="tbl"><tr><th>№</th><th>Довжина</th><th>Якість</th><th>Чому</th><th></th></tr>' + o.P.map(function (p, i) { var q = pbQual(p);
              return '<tr data-pl="' + esc(p.label) + '"' + (o.sel === p.label ? ' class="sel"' : '') + '><td><b class="obj-lb">' + esc(p.label) + '</b></td><td>' + (p.lengthMm != null && (p.status === 'ok' || p.status === 'range') ? '<b>' + objLen(p) : '–') + (p.manual ? '<br><span class="badge">вручну</span>' : '') + '</td><td>' + qBadge(q) + '</td><td class="small">' + esc(q.text) + '</td>' +
                '<td>' + (p.chk ? '<span class="ok-t" title="точки перевірено">✓</span> ' : '') + '<button type="button" class="btn sm" data-pe="' + i + '">✎ Точки</button></td></tr>'; }).join('') + '</table></div>' +
            '<div class="btns">' + (function () { var nc = o.P.filter(function (q) { return !q.chk; }).length; return nc ? '<button type="button" class="btn primary" id="pb-ck">Перевірити ' + nc + ' ' + plural(nc, 'хоботок', 'хоботки', 'хоботків') + '</button>' : '<span class="ok-t small">✓ Усі хоботки перевірено</span>'; })() +
            '<button type="button" class="btn sm" id="pb-add">+ Додати хоботок, якого не знайдено</button><button class="btn sm" id="pb-csv">Вивантажити CSV</button></div>' +
            '<p class="small muted">Номери: рядами згори вниз, у ряду зліва направо. У висновок про расу йдуть лише «Надійно» виміряні хоботки препарату.</p>'
            : '<p class="small">Хоботків на фото не знайдено. Спробуйте кольорове фото, хоботки окремо один від одного, або додайте хоботок вручну.</p><div class="btns"><button type="button" class="btn sm" id="pb-add">+ Позначити хоботок вручну</button></div>') + '</div>';
      }
      set(h);
      var redo = function (o) { o.img = objectsPreview(o); draw(); };
      var fi = qs('#pb-file'); if (fi) fi.addEventListener('change', function () { var f = this.files && this.files[0]; this.value = ''; if (!f) return; PB.file = f.name; PB.last = f; PB.om = 'labium'; run(); });
      var sc = qs('#pb-scale'); if (sc) sc.addEventListener('change', function () { if (this.files && this.files[0]) { PB.scale = this.files[0]; if (PB.last) run(); else draw(); } });
      var sx = qs('#pb-scale-x'); if (sx) sx.addEventListener('click', function () { PB.scale = null; if (PB.last) run(); else draw(); });
      var kd = qs('#pb-kind'); if (kd) kd.addEventListener('click', function () { PB.om = PB.om === 'labium' ? 'whole' : 'labium'; run(); });
      if (PB.obj && PB.obj.r && !PB.obj.r.error) { bindObjScale(qs('#pb-res'), PB.obj, redo); bindObjImg(qs('#pb-res'), PB.obj, redo); }
      qsa('[data-pe]').forEach(function (b) { b.addEventListener('click', function () { var p = PB.obj.P[+b.getAttribute('data-pe')]; PB.obj.sel = p.label; objEditor(PB.obj, p, 'pts', redo); }); });
      var pa = qs('#pb-add'); if (pa) pa.addEventListener('click', function () { objEditor(PB.obj, null, 'pts', redo); });
      var pk = qs('#pb-ck'); if (pk) pk.addEventListener('click', function () {
        var L = PB.obj.P.filter(function (q) { return !q.chk; }), n = L.length, step = function (i) { if (i >= n) return toast('Хоботки перевірено');
          var q = L[i]; PB.obj.sel = q.label; objEditor(PB.obj, q, 'pts', redo, { i: i, n: n, next: function () { step(i + 1); } }); };
        step(0); });
      var cs = qs('#pb-csv'); if (cs) cs.addEventListener('click', function () {
        var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }, o = PB.obj;
        var pt = function (a) { return a ? a.map(function (z) { return Math.round(z[0] / o.k) + ' ' + Math.round(z[1] / o.k); }).join('; ') : ''; };
        var rows = [['файл', 'номер', 'режим', 'довжина_мм', 'похибка_мм', 'знаків', 'якість', 'quality', 'чому', 'точки_вручну', 'автоматично_мм', 'точки_пікс', 'масштаб_вручну', 'cx_пікс', 'cy_пікс', 'версія_модуля'].map(q).join(',')].concat(o.P.map(function (p) { var qq = pbQual(p);
          return [PB.file, p.label, PB.om === 'labium' && o.r.fallback !== 'whole' ? 'препарат' : 'огляд', p.status === 'ok' || p.status === 'range' ? p.lengthMm : '', p.errMm, p.digits, QLV[qq.lv][0], qq.lv, qq.text, p.manual ? 'так' : 'ні', p.auto ? p.auto.lengthMm : '', pt(p.points),
            o.r.scale && o.r.scale.manual ? 'так' : 'ні', Math.round(p.cx / o.k), Math.round(p.cy / o.k), o.r.version || ''].map(q).join(','); }));
        download(PB.file.replace(/\.\w+$/, '') + '-khobotky.csv', 'text/csv', '\ufeff' + rows.join('\n') + '\n');
      });
    };
    draw();
  }
  /* Фото скельця в дослідженні (1.28.0): одне фото - усі крила (К1, К2…, кожне окрема бджола проби) і хоботки (Х1, Х2…).
     Результат хоботків тримаємо до перезавантаження сторінки, щоб після збереження крил список Х лишився. */
  var MEAS_OBJ = {}, MEAS_G = {};
  function measureBlock(host, d, orderId, sid) {
    var M = d.measure; if (!M) return;
    var F = {}; ((S.forms && S.forms.sheets.body.fields) || []).forEach(function (f) { F[f.key] = f; });
    var B = {}; M.bees.forEach(function (b) { B[b.bee] = b.data; });
    if (S.me) M.names[S.me.id] = S.me.name;
    var W = {}; M.wings.forEach(function (w) { (W[w.bee_no] = W[w.bee_no] || []).push(w); });
    var maxBee = Math.max.apply(null, [1, M.n_received || 0].concat(Object.keys(B).map(Number), Object.keys(W).map(Number)));
    var st = { g: MEAS_G[sid] || 'wing', bee: 1, view: window.innerWidth >= 900 ? 'table' : 'bee', n: maxBee, obj: MEAS_OBJ[sid] || null };
    delete MEAS_G[sid];
    var can = M.can, req = M.required;
    var groups = [{ key: 'wing', title: 'Крило', fields: [] }].concat(M.groups);
    var unitOf = function (f) { return f && f.unit && ['безрозмірний', 'ціле', 'текст'].indexOf(f.unit) < 0 && !/\//.test(f.unit) ? f.unit : ''; };
    var beeDone = function (n) { var x = B[n] || {}; return req.every(function (k) { return x[k] != null && x[k] !== ''; }); };
    var stat = function (k) {
      var f = F[k], vals = [];
      for (var i = 1; i <= st.n; i++) { var v = (B[i] || {})[k]; if (v != null && v !== '') vals.push(v); }
      if (!vals.length) return 'не виміряно';
      if (f && f.type === 'enum') { var c = {}; vals.forEach(function (v) { c[v] = (c[v] || 0) + 1; });
        return Object.keys(c).map(function (v) { return ((f.option_labels || {})[v] || v) + ' ' + Math.round(100 * c[v] / vals.length) + ' %'; }).join(', ') + ' · n = ' + vals.length; }
      var nums = vals.map(Number), m = nums.reduce(function (a, b) { return a + b; }, 0) / nums.length;
      var sd = nums.length > 1 ? Math.sqrt(nums.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / (nums.length - 1)) : null;
      return 'середнє ' + fmt(m, 3) + (sd != null ? ' ± ' + fmt(sd, 3) : '') + ' ' + unitOf(f) + ' · n = ' + nums.length;
    };
    var input = function (bee, k) {
      var f = F[k] || { label: k, type: 'num' }, v = (B[bee] || {})[k], id = 'm-' + bee + '-' + k, dis = can ? '' : ' disabled';
      if (f.type === 'enum') return '<select id="' + id + '" data-mb="' + bee + '" data-mk="' + k + '"' + dis + '><option value=""></option>' + f.options.map(function (o) {
        return '<option value="' + esc(o) + '"' + (String(v) === o ? ' selected' : '') + '>' + esc((f.option_labels || {})[o] || o) + '</option>'; }).join('') + '</select>';
      return '<input id="' + id + '" data-mb="' + bee + '" data-mk="' + k + '" inputmode="decimal" autocomplete="off" value="' + esc(v == null ? '' : String(v).replace('.', ',')) + '"' + dis + '>';
    };
    var srcTxt = function (bee, k) {
      var s = ((B[bee] || {})._src || {})[k]; if (!s) return '';
      return (s.m === 'auto' ? 'з фото' + (s.ref && typeof s.ref[0] === 'string' ? ', хоботок ' + s.ref[0] : '') + (s.ver ? ' (' + s.ver + ', пробна)' : '') : 'вручну') + (s.by && M.names[s.by] ? ', ' + M.names[s.by] : '') + (s.at ? ', ' + kyivWhen(s.at) : '');
    };
    var wingTxt = function (bee) {
      var ws = W[bee] || []; if (!ws.length) return '<span class="muted">фото крила ще немає</span>';
      return ws.map(function (w) { return (w.side === 'L' ? 'ліве' : 'праве') + ': КІ ' + (w.ci_goetze != null ? fmt(w.ci_goetze, 2) + pctTxt(w.ci_alpatov) : fmt(w.ci_alpatov, 1) + ' %') + ', ДЗ ' + ({ 1: '+', 0: '0', '-1': '−' }[w.ds_sign] || '?') + (+w.excluded ? ' (виключено)' : ''); }).join('; ');
    };
    var draw = function () {
      var done = 0; for (var i = 1; i <= st.n; i++) if (beeDone(i)) done++;
      var wingsN = Object.keys(W).length;
      var g = groups.filter(function (x) { return x.key === st.g; })[0];
      var h = '<div class="card meas"><h3>Дослідження бджіл</h3>' +
        '<p class="small">Обовʼязкові ознаки виміряно в <b>' + done + '</b> з ' + M.min_bees + ' бджіл; фото крил: <b>' + wingsN + '</b> бджіл. ' +
        '<span class="muted">Методика 09: щонайменше ' + M.min_bees + ' бджіл із сімʼї (6.2.1); обовʼязкові ознаки позначено •.</span></p>' +
        '<div class="meas-bar"><span style="width:' + Math.round(100 * Math.min(done, M.min_bees) / M.min_bees) + '%"></span></div>' +
        // 1.34.1: на виду крило й хоботок; інші ознаки - лише в розширеному введенні (або якщо вже щось внесено).
        '<div class="chips">' + groups.filter(function (x) { return x.key === 'wing' || x.fields.indexOf('proboscis') >= 0 || lsGet('bm-mext') === '1' || x.key === st.g; }).map(function (x) {
          var reqIn = x.key === 'wing' || x.fields.some(function (k) { return req.indexOf(k) >= 0; });
          return '<button type="button" class="chip' + (x.key === st.g ? ' on' : '') + '" data-mg="' + x.key + '">' + esc(x.title) + (reqIn ? ' •' : '') + '</button>'; }).join('') +
          '<button type="button" class="chip chip-x" id="m-ext">' + (lsGet('bm-mext') === '1' ? 'Сховати інші ознаки' : 'Інші ознаки…') + '</button></div>';
      if (g.key === 'wing') {
        h += '<p class="small">Кубітальний індекс і дискоїдальне зміщення рахуються з 19 точок на фото крила кожної бджоли. Номер бджоли на фото = номер бджоли тут.</p>' +
          // Сітка замість 30 рядків (1.32.0): номер бджоли, КІ і знак ДЗ; деталі - у підказці й на сторінці крил.
          '<p class="small muted">У клітинці: бджола, КІ %, знак ДЗ. Наведіть чи натисніть, щоб побачити деталі.</p><div class="wgrid">' + Array.apply(null, { length: st.n }).map(function (_, i) { var ws = W[i + 1] || [], w = ws[0];
            return '<div class="wg' + (!w ? ' none' : +w.excluded ? ' ex' : '') + '" title="' + esc(String(wingTxt(i + 1)).replace(/<[^>]+>/g, '')) + '"><b>' + (i + 1) + '</b>' +
              (w ? ' ' + (w.ci_goetze != null ? fmt(w.ci_goetze, 2) : fmt(w.ci_alpatov, 1)) + '<span class="small"> ' + ({ 1: '+', 0: '0', '-1': '−' }[w.ds_sign] || '?') + '</span>' : ' <span class="small muted">–</span>') + '</div>'; }).join('') + '</div>' +
          (can ? '<div class="meas-slide"><label class="btn sm primary"><input type="file" id="m-slide" accept="image/jpeg,image/png,image/webp" hidden>Фото скельця з крилами</label>' +
            '<p class="small muted">Сайт знайде всі крила (К1, К2…), вони стануть бджолами по порядку. Хоботки - на вкладці «Хоботок».</p><div id="m-slst" class="small"></div></div>' : '') +
          (d.order.sample ? '<p class="small"><a class="btn sm" href="#/sample/' + d.order.sample.id + '/wings">' + (can ? 'Додати або виправити фото крил' : 'Відкрити фото крил') + '</a></p>' : '');
      } else {
        h += '<div class="seg"><button type="button" data-mv="bee" class="' + (st.view === 'bee' ? 'on' : '') + '">По бджолі</button><button type="button" data-mv="table" class="' + (st.view === 'table' ? 'on' : '') + '">Таблиця</button></div>';
        if (st.view === 'bee') {
          h += '<div class="meas-nav"><button type="button" class="btn sm" data-mstep="-1"' + (st.bee <= 1 ? ' disabled' : '') + '>‹</button>' +
            '<b>Бджола ' + st.bee + '</b> <span class="small ' + (beeDone(st.bee) ? 'ok-t' : 'muted') + '">' + (beeDone(st.bee) ? 'обовʼязкові є' : '') + '</span>' +
            '<button type="button" class="btn sm" data-mstep="1">›</button></div>' +
            '<p class="small muted">Крило: ' + wingTxt(st.bee) + '</p>' +
            g.fields.map(function (k) { var f = F[k] || { label: k };
              return '<div class="field"><label for="m-' + st.bee + '-' + k + '">' + (req.indexOf(k) >= 0 ? '• ' : '') + esc(f.label) + (unitOf(f) ? ', ' + esc(unitOf(f)) : '') + '</label>' + input(st.bee, k) +
                '<div class="help" data-msrc="' + st.bee + '-' + k + '">' + esc(srcTxt(st.bee, k)) + '</div></div>'; }).join('');
        } else {
          h += '<div class="tbl-wrap"><table class="tbl meas-t"><thead><tr><th>Бджола</th>' + g.fields.map(function (k) { var f = F[k] || { label: k };
              return '<th>' + (req.indexOf(k) >= 0 ? '• ' : '') + esc(f.label) + (unitOf(f) ? ', ' + esc(unitOf(f)) : '') + '</th>'; }).join('') + '</tr></thead><tbody>' +
            Array.apply(null, { length: st.n }).map(function (_, i) { return '<tr><th>' + (i + 1) + '</th>' + g.fields.map(function (k) { return '<td>' + input(i + 1, k) + '</td>'; }).join('') + '</tr>'; }).join('') +
            '</tbody></table></div>';
        }
        h += '<div class="meas-stat">' + g.fields.map(function (k) { return '<div class="small"><b>' + esc((F[k] || { label: k }).label) + ':</b> <span data-mstat="' + k + '">' + esc(stat(k)) + '</span></div>'; }).join('') + '</div>';
        if (can) h += '<div class="btns"><button type="button" class="btn sm" id="m-more">+ Ще бджола (' + (st.n + 1) + ')</button></div>';
        if (can && g.fields.indexOf('proboscis') >= 0) h += objBox();
      }
      h += '<p class="small muted" id="m-state"></p></div>';
      host.innerHTML = h;
      var mx = qs('#m-ext', host); if (mx) mx.addEventListener('click', function () { lsSet('bm-mext', lsGet('bm-mext') === '1' ? null : '1'); draw(); });
      qsa('[data-mg]', host).forEach(function (b) { b.addEventListener('click', function () { st.g = b.getAttribute('data-mg'); draw(); }); });
      qsa('[data-mv]', host).forEach(function (b) { b.addEventListener('click', function () { st.view = b.getAttribute('data-mv'); draw(); }); });
      qsa('[data-mstep]', host).forEach(function (b) { b.addEventListener('click', function () { st.bee = Math.max(1, st.bee + +b.getAttribute('data-mstep')); if (st.bee > st.n) st.n = st.bee; draw(); var f = qs('[data-mb]', host); if (f && window.innerWidth >= 700) f.focus(); }); });
      var mm = qs('#m-more', host); if (mm) mm.addEventListener('click', function () { st.n++; st.bee = st.n; draw(); });
      var os = qs('#m-objs', host); if (os) os.addEventListener('change', function () { if (this.files && this.files[0]) { st.oscale = this.files[0]; draw(); } });
      var of = qs('#m-objf', host); if (of) of.addEventListener('change', function () {
        var f = this.files && this.files[0]; this.value = ''; if (!f) return;
        st.obj = { busy: true }; draw();
        objectsDetect(f, { prep: 'labium', scaleFile: st.oscale, tickMm: tickFor() })
          .then(function (o) { if (!o.r.error) { objRelabel(o); o.img = objectsPreview(o); } st.obj = o; }, function (e) { st.obj = { error: e.message }; }).then(draw);
      });
      var oi = qs('#m-objin', host); if (oi) oi.addEventListener('click', objInsert);
      var sl = qs('#m-slide', host); if (sl) sl.addEventListener('change', function () {
        var f = this.files && this.files[0]; this.value = ''; if (!f) return;
        var box = qs('#m-slst', host), t0 = Date.now(), say = function (t, p) { box.innerHTML = esc(t) + (p != null ? '<div class="progress"><i style="width:' + Math.round(p * 100) + '%"></i></div>' : ''); };
        say('Шукаю крила…', 0);
        // 1.34.1: лише крила; хоботки додаються окремо на своїй вкладці.
        slideWings(f, sid, { force: true }, function (p, t) { say(t || 'Шукаю крила…', p); }).then(function (w) { return { w: w, nP: 0 }; })
          .then(function (x) {
            var w = x.w, s = Math.round((Date.now() - t0) / 1000);
            var msg = 'Готово за ' + s + ' с. Крил збережено: ' + (w.single ? 0 : w.saved.length) + (w.saved.length ? ' (' + w.saved.map(function (z) { return z.label; }).join(', ') + ')' : '') +
              (w.dup ? ', уже були: ' + w.dup : '') + (w.skipped.length ? ', не виміряно: ' + w.skipped.map(function (z) { return z.label; }).join(', ') : '') + '.';
            toast(msg); MEAS_G[sid] = 'wing'; sessionStorage.setItem('bm-slmsg-' + sid, msg);
            orderPage(orderId);
          }).catch(function (e) { say('Не вдалося обробити фото: ' + e.message); });
      });
      (function () { var m = sessionStorage.getItem('bm-slmsg-' + sid), b = qs('#m-slst', host); if (m && b) b.textContent = m; })();
      var mredo = function (o) { o.img = objectsPreview(o); draw(); };
      qsa('[data-me]', host).forEach(function (b) { b.addEventListener('click', function () { objEditor(st.obj, st.obj.P[+b.getAttribute('data-me')], 'pts', mredo); }); });
      var ma = qs('#m-objadd', host); if (ma) ma.addEventListener('click', function () { objEditor(st.obj, null, 'pts', mredo); });
      var mres = qs('#m-objres', host); if (mres && st.obj && st.obj.r) { bindObjScale(mres, st.obj, mredo); bindObjImg(mres, st.obj, mredo); }
      qsa('[data-mb]', host).forEach(function (el) { el.addEventListener('change', function () { save(el); }); });
    };
    // У ознаку «довжина хоботка» (з неї рахується висновок) вносимо лише виміри, які можна порівнювати з нормами (comparable).
    var objOk = function () { return st.obj && st.obj.P ? st.obj.P.filter(function (p) { return p.status === 'ok' && p.lengthMm != null && p.comparable === true && !p.suspect; }) : []; };
    st.om = st.om || 'labium';
    var objBox = function () {
      var o = st.obj, lab = st.om === 'labium';
      var h = '<div class="meas-obj"><h4>Хоботки з фото <span class="badge warn">попередньо</span></h4>' +
        '<p class="small">Одне фото: хоботок і шкала поруч (лінійка, обʼєкт-мікрометр або шкала окуляра). Довжина: від основи підборіддя до кінця ложечки (наказ № 234/2015, п. 2.10).</p>' +
        '<label class="btn sm primary"><input type="file" id="m-objf" accept="image/*" hidden>Додати фото</label>' +
        '<details class="small"><summary>Інші способи</summary><p>Окремий знімок шкали при тому самому збільшенні й розмірі кадру, якщо на фото препарату її не видно.</p>' +
          '<label class="btn sm"><input type="file" id="m-objs" accept="image/*" hidden>' + (st.oscale ? 'Шкала: ' + esc(st.oscale.name) : 'Окремий знімок шкали') + '</label></details>' +
        '<p class="small muted">Фото на сервер не надсилаються, обробка йде на цьому пристрої.</p>';
      if (o && o.busy) h += '<p class="small">Шукаю хоботки…</p>';
      else if (o && o.error) h += '<p class="small bad-t">Не вдалося обробити фото: ' + esc(o.error) + '. Спробуйте інше фото: різке, з рівним світлом.</p>';
      else if (o && o.r && o.r.error) h += '<p class="small bad-t">' + esc(OBJ_ERR[o.r.error] || o.r.error) + '.</p>';
      else if (o && o.r) {
        var ok = objOk();
        h += '<div id="m-objres"><p><img class="meas-obj-img" src="' + o.img + '" alt="Знайдені хоботки з номерами"></p>' + (o.P.length ? '<p class="small"><b>Торкніться хоботка на фото</b>, щоб виправити його точки.</p>' : '') + objScaleHtml(o) + '</div>';
        if (!o.P.length) h += '<p class="small">Хоботків на фото не знайдено. Потрібне кольорове фото, хоботки окремо один від одного.</p>';
        // objects.js 0.6.0: підсумок; понад 15 хоботків - список згорнуто. «Підозрілі» (suspect) у середнє не входять.
        var good = o.P.filter(function (p) { return p.status === 'ok' && p.lengthMm != null && !p.suspect; });
        var avg = good.length ? good.reduce(function (a, p) { return a + p.lengthMm; }, 0) / good.length : null;
        if (o.P.length) h += '<p class="small obj-sum"><b>Знайдено ' + o.P.length + '</b>, добре видно ' + good.length + (avg != null ? ', середня довжина ' + fmt(avg, 2) + ' мм' + (good.some(function (p) { return p.comparable !== true; }) ? ' <span class="muted">(видима частина, з нормами не порівнюється)</span>' : '') : '') + '.</p>';
        if (o.P.length > 15) h += '<details class="small"><summary>Усі хоботки (' + o.P.length + ')</summary>';
        if (o.P.length) h += '<ul class="small meas-obj-l">' + o.P.map(function (p) {
          return '<li data-pl="' + esc(p.label) + '"' + (o.sel === p.label ? ' class="sel"' : '') + '><b class="obj-lb">' + esc(p.label) + '</b> ' + (p.bee ? '<span class="muted">(було внесено в бджолу ' + p.bee + ')</span> ' : '') + (p.status === 'ok' && p.lengthMm != null ? '<b>' + objLen(p) + (p.comparable ? '' : ' <span class="muted">(видима частина, не для норм)</span>')
            : p.status === 'ok' ? 'знайдено, але без шкали довжину не виміряно' : esc(OBJ_WHY[p.status] || 'довжину не міряно')) + (p.count > 1 ? ' (щонайменше ' + p.count + ')' : '') +
            (p.manual ? ' <span class="badge">вручну</span>' : '') + (p.suspect ? ' <span class="warn-t">перевірте лінію</span>' : '') + ' <button type="button" class="btn sm" data-me="' + o.P.indexOf(p) + '">✎ Точки</button></li>'; }).join('') + '</ul>' + (o.P.length > 15 ? '</details>' : '') +
          '<div class="btns"><button type="button" class="btn sm" id="m-objadd">+ Хоботок, якого не знайдено</button></div>';
        h += '<p class="small muted">Пробна версія: справжніх знімків під мікроскопом ще не перевіряли. Звірте значення, перш ніж вносити.</p>';
        if (ok.length) h += '<button type="button" class="btn sm primary" id="m-objin">Внести ' + ok.length + ' ' + plural(ok.length, 'значення', 'значення', 'значень') + (ok.some(function (p) { return p.bee; }) ? ' (повторні - у ті самі бджоли)' : ok.length === 1 ? ' в бджолу ' + st.bee : ' в бджіл, починаючи з ' + st.bee) + '</button>';
        else if (o.P.some(function (p) { return p.status === 'ok' && p.lengthMm != null; })) h += '<p class="small">У бджіл ці значення не вносяться: їх не можна порівнювати з нормами рас.</p>';
      }
      return h + '</div>';
    };
    /* Повторний аналіз того самого фото (за SHA-256): номер і бджолу беремо з уже внесеного виміру, якщо центр
       хоботка ближче за половину його довжини. Так номер Х3 і бджола лишаються ті самі, навіть якщо нова версія
       модуля знайде іншу кількість хоботків. Нові хоботки отримують наступні вільні номери. */
    var objRelabel = function (o) {
      if (!o.sha) return;
      var prior = [];
      Object.keys(B).forEach(function (b) { var s = ((B[b] || {})._src || {}).proboscis, r = s && s.ref;
        if (r && r[0] && typeof r[0] === 'string' && r[5] === o.sha) prior.push({ bee: +b, label: r[0], cx: +r[1], cy: +r[2] }); });
      if (!prior.length) return;
      var used = {}, taken = {};
      o.P.forEach(function (p) {
        var best = null, bd = (p.boxLengthPx / o.k) / 2;
        prior.forEach(function (q) { if (used[q.bee]) return; var dd = Math.hypot(p.cx / o.k - q.cx, p.cy / o.k - q.cy); if (dd < bd) { bd = dd; best = q; } });
        if (best) { used[best.bee] = 1; p.label = best.label; p.bee = best.bee; taken[best.label] = 1; }
      });
      var max = 0; Object.keys(taken).concat(o.P.map(function (p) { return p.label; })).forEach(function (l) { var n = parseInt(String(l).slice(1), 10); if (n > max) max = n; });
      o.P.forEach(function (p) { if (!p.bee && taken[p.label]) { p.label = '\u0425' + (++max); } });
    };
    var objInsert = function () {
      var ok = objOk(), o = st.obj; if (!ok.length) return;
      // Бджола: та сама, що й минулого разу для цього хоботка; решта по черзі від поточної, оминаючи вже зайняті.
      var taken = {}; ok.forEach(function (p) { if (p.bee) taken[p.bee] = 1; });
      var nx = st.bee; ok.forEach(function (p) { if (p.bee) { p.to = p.bee; return; } while (taken[nx]) nx++; p.to = nx; taken[nx] = 1; nx++; });
      var busy = ok.filter(function (p) { var v = (B[p.to] || {}).proboscis; return !p.bee && v != null && v !== ''; }).map(function (p) { return p.to; });
      if (busy.length && !window.confirm('У бджіл ' + busy.join(', ') + ' довжину хоботка вже внесено. Замінити її значеннями з фото?')) return;
      var ppm = o.scale ? o.scale.pxPerMm / o.k : o.r.ruler ? o.r.ruler.pxPerMm / o.k : 0;   // у пікселях оригіналу фото
      var state = qs('#m-state', host), left = ok.length, done = [];
      ok.forEach(function (p) {
        var bee = p.to, d = p.digits === 2 ? 100 : 10, v = Math.round(p.lengthMm * d) / d;
        if (bee > st.n) st.n = bee;
        // Опис джерела: номер, центр і довжина рамки в пікселях оригіналу фото, похибка, відбиток фото. Самого фото на сервері немає.
        // 7-й і 8-й елементи (1.26.0): точки виправлено вручну (1/0) і самі 5 точок у пікселях оригіналу фото.
        var ref = [p.label, Math.round(p.cx / o.k), Math.round(p.cy / o.k), Math.round(p.boxLengthPx / o.k), p.errMm, o.sha || '', p.manual ? 1 : 0,
          p.manual && p.points ? p.points.map(function (z) { return [Math.round(z[0] / o.k), Math.round(z[1] / o.k)]; }) : null];
        if (o.r.scale && o.r.scale.manual) ppm = o.r.scale.pxPerMm / o.k;
        BMApi.post('/orders/' + orderId + '/measure', { sample_id: sid, bee: bee, values: { proboscis: v },
          src: { proboscis: { m: 'auto', ver: 'objects.js ' + (o.r.version || '') + ' ' + (o.r.prep || '') + (p.manual || (o.r.scale && o.r.scale.manual) ? ' вручну' : ''), mmpx: ppm ? +(1 / ppm).toFixed(6) : 0, ref: ref } } }, { queue: true, label: 'хоботок ' + p.label + ', бджола ' + bee })
          .then(function (r) { B[bee] = r.queued ? Object.assign(B[bee] || {}, { proboscis: v }) : r.data; p.bee = bee; done.push(p.label + ' → бджола ' + bee + (r.queued ? ' (чекає надсилання)' : '')); }, function (e) { toast(p.label + ', бджола ' + bee + ': ' + e.message, true); })
          .then(function () { if (--left === 0) { draw(); var s2 = qs('#m-state', host); if (s2) s2.textContent = 'Внесено з фото: ' + done.sort(function (x, y) { return parseInt(x.slice(1), 10) - parseInt(y.slice(1), 10); }).join(', ') + '.'; } });
      });
      if (state) state.textContent = 'Зберігаю…';
    };
    var save = function (el) {
      var bee = +el.getAttribute('data-mb'), k = el.getAttribute('data-mk'), v = el.value.trim(), state = qs('#m-state', host), lab = (F[k] || {}).label || k;
      var vals = {}; vals[k] = v;
      el.classList.remove('bad', 'saved', 'queued'); el.classList.add('saving');
      // Без мережі значення стає в чергу на цьому пристрої й надсилається само (BMApi, opts.queue).
      BMApi.post('/orders/' + orderId + '/measure', { sample_id: sid, bee: bee, values: vals }, { queue: true, label: 'бджола ' + bee + ', ' + lab }).then(function (r) {
        el.classList.remove('saving');
        var cur = qs('[data-mk="' + k + '"][data-mb="' + bee + '"]', host);
        if (r.queued) {
          var x = B[bee] = B[bee] || {}; if (v === '') delete x[k]; else x[k] = isNaN(+v.replace(',', '.')) ? v : +v.replace(',', '.');
          if (cur) cur.classList.add('queued');
          if (state) state.textContent = 'Немає звʼязку. Значення збережено на цьому пристрої (бджола ' + bee + ', ' + lcFirst(lab) + '), надішлемо, щойно зʼявиться мережа.';
        } else {
          B[bee] = r.data; if (cur) cur.classList.add('saved');
          var srcEl = qs('[data-msrc="' + bee + '-' + k + '"]', host); if (srcEl) srcEl.textContent = srcTxt(bee, k);
          if (state) state.textContent = 'Збережено: бджола ' + bee + ', ' + lab + '.';
        }
        var sEl = qs('[data-mstat="' + k + '"]', host); if (sEl) sEl.textContent = stat(k);
      }).catch(function (e) { el.classList.remove('saving'); el.classList.add('bad'); toast(e.message, true); });
    };
    draw();
  }
  /* Таблиця висновку: ознака, значення, n, норма, відповідає чи ні. Норми - лише з таблиці норм сайту. */
  function ordTable(t, editRace, prev, prevCode) {
    if (!t || !t.rows) return '';
    var pv = function (r) { return prev ? '<td data-l="Було (' + esc(prevCode || '') + ')">' + esc(prev[r.label] || '—') + '</td>' : ''; };
    var mark = function (r) { return r.value == null ? '<span class="muted">не виміряно</span>' : r.ok === true ? '<span class="ok-t">так</span>' : r.ok === false ? '<span class="bad-t">ні</span>' : '<span class="muted">норми немає</span>'; };
    return '<div class="ord-table">' +
      (editRace ? '<div class="field"><label for="ord-race">Порівняти з расою</label><select id="ord-race">' + t.races.map(function (r) { return '<option value="' + esc(r.id) + '"' + (r.id === t.race ? ' selected' : '') + '>' + esc(r.name) + '</option>'; }).join('') + '</select></div>'
        : '<p class="small">Порівняння з нормами раси <b>' + esc(t.race_name || '') + '</b>.</p>') +
      (t.best ? '<p class="warn-t small" role="alert">Виміри краще відповідають расі <b>' + esc(t.best.name) + '</b> (у нормі ' + t.best.k + ' з ' + t.best.n + ' ознак), ніж обраній <b>' + esc(t.race_name || '') + '</b>' +
        (t.race_fit ? ' (' + t.race_fit.k + ' з ' + t.race_fit.n + ')' : '') + '. Змініть расу порівняння або обґрунтуйте вибір під час підтвердження.</p>' : '') +
      '<p class="small muted">Джерело норм: ' + esc(t.source || '') + '. Бджіл у дослідженні: ' + t.n_bees + ' (потрібно щонайменше ' + t.min_bees + ').</p>' +
      '<div class="tbl-wrap"><table class="tbl ord-tbl ord-res"><thead><tr><th>Ознака</th><th>Значення</th><th>n</th><th>Норма</th><th>Відповідає</th>' + (prev ? '<th>Було (' + esc(prevCode || '') + ')</th>' : '') + '</tr></thead><tbody>' +
      t.rows.map(function (r) { return '<tr><td class="t-l">' + (r.must ? '• ' : '') + esc(r.label) + '</td><td data-l="Значення">' + esc(r.value || '—') + '</td><td class="num" data-l="n">' + (r.n || '—') + '</td><td data-l="Норма">' + esc(r.norm || '—') + '</td><td data-l="Відповідає">' + mark(r) + '</td>' + pv(r) + '</tr>'; }).join('') +
      (t.extra || []).map(function (r) { return '<tr><td class="t-l">' + esc(r.label) + '</td><td data-l="Значення">' + esc(r.value) + '</td><td class="num" data-l="n">' + r.n + '</td><td data-l="Норма">—</td><td data-l="Відповідає"><span class="muted">норми немає</span></td>' + pv(r) + '</tr>'; }).join('') +
      '</tbody></table></div><p class="small muted">• обовʼязкові ознаки за методикою 09.</p></div>';
  }
  function ordTemplate(t, o) {
    var inN = t.rows.filter(function (r) { return r.ok === true; }), out = t.rows.filter(function (r) { return r.ok === false; }), no = t.rows.filter(function (r) { return r.value == null; });
    var li = function (a) { return a.map(function (r) { return r.label + ' ' + r.value + (r.norm ? ' (норма ' + r.norm + ')' : ''); }).join('; '); };
    return 'Дослідження ' + (o.code || '') + ', проба ' + ((o.sample || {}).code || '') + '. Досліджено бджіл: ' + t.n_bees + (t.n_bees < t.min_bees ? ' (менше, ніж ' + t.min_bees + ' за методикою, тому результат орієнтовний)' : '') + '.\n' +
      'Порівняння з нормами раси «' + (t.race_name || '') + '» за джерелом «' + (t.source || '') + '».\n' +
      (inN.length ? 'У межах норми: ' + li(inN) + '.\n' : '') + (out.length ? 'Поза нормою: ' + li(out) + '.\n' : '') +
      (no.length ? 'Не виміряно: ' + no.map(function (r) { return r.label; }).join(', ') + '.\n' : '') +
      'Висновок: ';
  }
  /* Що відомо про бджіл: заявка клієнта, виїзд, приймання. Видно і клієнтові, і команді. */
  function orderFacts(o) {
    var rq = o.request || {}, v = o.visit, r = o.received, rows = [];
    if (o.kind === 'visit') { rows.push(['Адреса пасіки', rq.address], ['Телефон', rq.contact], ['Коли зручно', rq.dates], ['Сімей', rq.families]); }
    if (o.kind === 'post') { rows.push(['Відправлення', [rq.carrier, rq.parcel].filter(Boolean).join(', ') || 'номер ще не вказано']); }
    if (v) rows.push(['Виїзд', fmtDay(v.date) + (v.who ? ', ' + v.who : '') + (v.note ? '. ' + v.note : '')]);
    if (r) rows.push([o.kind === 'visit' ? 'Відбір' : 'Приймання', fmtDay(r.date) + (r.by ? ', ' + r.by : '')],
      ['Вулик і сімʼя', r.hive], ['Бджіл', r.n_bees], ['Придатні', r.fit === 'no' ? 'ні' : 'так'], [r.fit === 'no' ? 'Чому непридатні' : 'Примітка', r.note]);
    rows = rows.filter(function (x) { return x[1] != null && x[1] !== ''; });
    return rows.length ? '<table class="tbl ord-tbl ord-facts"><tbody>' + rows.map(function (x) { return '<tr><th>' + esc(x[0]) + '</th><td>' + esc(String(x[1])) + '</td></tr>'; }).join('') + '</tbody></table>' : '';
  }
  /* Стандартні документи дослідження (assets/data/doc_forms.json): шаблони окремо від коду, з версією.
     Бланк - порожні поля; заповнений - з даних дослідження, а для виданої версії - із замороженого знімка. */
  function docForms() {
    if (S.docForms) return Promise.resolve(S.docForms);
    return fetch(BMApi.base + 'assets/data/doc_forms.json', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) { S.docForms = j; return j; });
  }
  function pVal(k, v) {
    if (v == null || v === '') return '';
    var f = ((S.forms && S.forms.sheets.passport.fields) || []).filter(function (x) { return x.key === k; })[0];
    if (f && f.type === 'enum') return (f.option_labels || {})[v] || v;
    if (typeof v === 'number') return String(v).replace('.', ',');
    return String(v);
  }
  function rowVal(t, label) { var r = ((t && t.rows) || []).filter(function (x) { return x.label === label; })[0]; return r && r.value ? r.value : ''; }
  function famVerdict(t) {
    if (!t || !t.rows) return '';
    var m = t.rows.filter(function (r) { return r.must && r.norm; }), ok = m.filter(function (r) { return r.ok === true; }).length, have = m.filter(function (r) { return r.value != null; }).length;
    var miss = m.filter(function (r) { return r.value == null; }).map(function (r) { return lcFirst(r.label); });
    return 'у межах норм раси «' + (t.race_name || '') + '»: ' + ok + ' з ' + have + ' виміряних ознак' + (miss.length ? '; не виміряно: ' + miss.join(', ') : '') + (t.n_bees < t.min_bees ? '; бджіл ' + t.n_bees + ' (менше ' + t.min_bees + ')' : '');
  }
  /* Дані для заповнення: o - дослідження, fams - рядки сімей, f/p - одна сімʼя та її паспорт, bees - журнал. */
  function docCtx(d, fam, sn) {
    var o = d.order, rq = o.request || {}, rc = o.received || {}, fs = (sn && sn.families) || d.families || [];
    var pass0 = (fs[0] || {}).passport || {};
    var ctx = { o: {
      code: o.code, date: fmtDay(o.created_at), client: o.client_name || (S.me && S.me.id && !isStaff() ? S.me.name : '') || '', kind: o.kind_name,
      address: rq.address || '', contact: rq.contact || '', dates: rq.dates || '', purpose: pass0.purpose ? (pass0.purpose === 'P' ? 'P - племінне' : 'O - ознайомче') : '',
      analysis: 'морфометрія', n_fam: fs.length || '', codes: fs.map(function (f) { return f.code; }).join(', '), prev: d.prev ? d.prev.code : '', note: o.note || '',
      lab: (sn && sn.lab_name) || d.lab_name || '', fixation: pVal('fixation', pass0.fixation), parcel: [rq.carrier, rq.parcel].filter(Boolean).join(', '),
      recv_date: rc.date ? fmtDay(rc.date) : '', recv_by: rc.by || '', recv_fit: rc.fit ? (rc.fit === 'no' ? 'непридатні' : 'придатні') : '', recv_note: rc.note || '' } };
    ctx.fams = fs.map(function (f, i) { var t = f.table, r = f.received || {};
      return { n: i + 1, colony: f.colony || '', hive: r.hive || '', n_bees: r.n_bees || '', code: f.code, proboscis: rowVal(t, 'Довжина хоботка'), t3: rowVal(t, 'Ширина 3-го тергіта'),
        ci: rowVal(t, 'Кубітальний індекс'), ds: rowVal(t, 'Дискоїдальне зміщення'), mass: rowVal(t, 'Маса одноденної бджоли'), verdict: famVerdict(t) }; });
    if (fam) {
      var j = fam.journal || {}, F = {}; ((S.forms && S.forms.sheets.body.fields) || []).forEach(function (x) { F[x.key] = x; });
      var lab = function (k, v) { return v == null || v === '' ? '' : F[k] && F[k].type === 'enum' ? ((F[k].option_labels || {})[v] || v) : String(v).replace('.', ','); };
      ctx.f = { code: fam.code, colony: fam.colony || '', operators: (j.operators || []).join(', '), measured: j.measured ? fmtDay(j.measured) : '',
        scale: j.px_per_mm ? fmt(j.px_per_mm, 3) + ' пікс/мм (фото крил)' : '' };
      ctx.p = fam.passport || {};
      ctx.bees = (j.bees || []).map(function (b) { var w = b._wing || {};
        return { bee: b.bee, side: w.side ? (w.side === 'L' ? 'ліве' : 'праве') : '', ci: w.ci != null ? fmt(w.ci, 1) : '', ds: w.ds != null ? ({ 1: '+', 0: '0', '-1': '−' }[w.ds] || '') : '',
          proboscis: lab('proboscis', b.proboscis), t3_transverse: lab('t3_transverse', b.t3_transverse), wm5_shape: lab('wm5_shape', b.wm5_shape),
          tomentum: [b.tomentum_a, b.tomentum_b].filter(function (x) { return x != null; }).map(function (x) { return String(x).replace('.', ','); }).join(' / '),
          hair_t5: lab('hair_t5', b.hair_t5), note: '', _n: { ci: w.ci, proboscis: b.proboscis, t3_transverse: b.t3_transverse, hair_t5: b.hair_t5 } }; });
    }
    return ctx;
  }
  function docForm(form, ctx, blank, meta) {
    var val = function (paths) {
      if (blank || !paths || !paths.length) return '';
      return paths.map(function (pth) { var a = pth.split('.'), src = ctx[a[0]] || {}, v = src[a[1]];
        return a[0] === 'p' ? pVal(a[1], v) : v == null ? '' : String(v); }).filter(Boolean).join(', ');
    };
    var h = '<article class="card doc-form">' + (blank ? '' : '<div class="ord-test">' + esc(meta.disclaimer || '') + '</div>') +
      '<h3>' + esc(form.title) + (meta.sub ? ' <span class="small muted">' + esc(meta.sub) + '</span>' : '') + '</h3>' +
      '<p class="small muted doc-src">' + (form.proposal ? '<b>Наша пропозиція.</b> ' : '') + 'Джерело: ' + esc(form.source) + ' Шаблон ' + esc(meta.ver || '') + (blank ? ', бланк.' : '.') + '</p>';
    if (form.fields) h += '<table class="tbl doc-fields"><tbody>' + form.fields.map(function (f) { return '<tr><th>' + esc(f.label) + '</th><td>' + esc(val(f.v)) + '</td></tr>'; }).join('') + '</tbody></table>';
    if (form.table) {
      var rows = blank ? [] : (ctx[form.table.rows] || []);
      if (blank) rows = form.table.rows === 'bees' ? [1, 2, 3, '…', 30].map(function (n) { return { bee: n }; }) : [1, 2, 3].map(function () { return {}; });
      var cell = function (c, r) { if (!c[1]) return ''; var k = c[1].split('.')[1]; return r[k] == null ? '' : String(r[k]); };
      h += '<div class="tbl-wrap"><table class="tbl doc-table"><thead><tr>' + form.table.cols.map(function (c) { return '<th>' + esc(c[0]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        (rows.length ? rows.map(function (r) { return '<tr>' + form.table.cols.map(function (c) { return '<td>' + esc(cell(c, r)) + '</td>'; }).join('') + '</tr>'; }).join('')
          : '<tr><td colspan="' + form.table.cols.length + '" class="muted">Даних ще немає.</td></tr>');
      if (form.table.foot) h += '<tr class="doc-foot">' + form.table.cols.map(function (c, i) {
        if (!i) return '<th>' + esc(form.table.foot) + '</th>';
        var k = c[1] ? c[1].split('.')[1] : '', nums = blank ? [] : rows.map(function (r) { return r._n ? r._n[k] : null; }).filter(function (x) { return x != null && x !== '' && !isNaN(x); }).map(Number);
        return '<td>' + (nums.length ? fmt(nums.reduce(function (a, b) { return a + b; }, 0) / nums.length, k === 'ci' ? 1 : 3) : '') + '</td>'; }).join('') + '</tr>';
      h += '</tbody></table></div>';
    }
    if (form.after) h += '<p class="small">' + esc(form.after) + '</p>';
    if (form.sign) h += '<div class="doc-sign">' + form.sign.map(function (s) { return '<div><span class="doc-line"></span><span class="small">' + esc(s) + '</span></div>'; }).join('') + '</div>';
    return h + '<div class="btns no-print"><button class="btn sm" data-docprint>Друкувати</button></div></article>';
  }
  function bindDocPrint(root) {
    qsa('[data-docprint]', root).forEach(function (b) { b.addEventListener('click', function () {
      var art = b.closest('.doc-form'); art.classList.add('doc-printing'); document.body.classList.add('doc-print'); window.print();
      setTimeout(function () { document.body.classList.remove('doc-print'); art.classList.remove('doc-printing'); }, 500); }); });
  }
  /* Блок «Документи дослідження» на сторінці замовлення. */
  function ordDocs(d, host) {
    docForms().then(function (D) {
      var o = d.order, staff = o.client_name !== undefined, fams = d.families || [];
      var issued = (d.versions || []).filter(function (v) { return v.issued_at; })[0];
      var list = D.forms.filter(function (f) { return (!f.kinds || f.kinds.indexOf(o.kind) >= 0) && (f.who !== 'team' || staff); });
      var items = [];
      list.forEach(function (f) {
        if (f.per === 'family') fams.forEach(function (fm, i) { items.push({ f: f, i: i, sub: fams.length > 1 ? (/^\d/.test(fm.colony || '') ? 'сімʼя № ' : '') + (fm.colony || fm.code || '') : '' }); });
        else items.push({ f: f, i: null, sub: '' });
      });
      // Багато зразків - довгий перелік: згортаємо, щоб не займав пів сторінки.
      var many = items.length > 8;
      host.innerHTML = (many ? '<details class="card"><summary><b>Документи дослідження</b> <span class="small muted">' + items.length + '</span></summary>' : '<div class="card"><h3>Документи дослідження</h3>') + '<p class="small muted">Форми за методичними рекомендаціями 09 і наказом № 234/2015; ті, яких там немає, позначено як нашу пропозицію. Шаблони ' + esc(D.version) + '.</p>' +
        '<ul class="doc-list">' + items.map(function (it, k) {
          var canFill = it.f.who !== 'issued' || issued;
          return '<li><span>' + esc(it.f.title) + (it.sub ? ' <span class="small muted">' + esc(it.sub) + '</span>' : '') + (it.f.proposal ? ' <span class="badge">пропозиція</span>' : '') + '</span>' +
            '<span class="doc-acts">' + (canFill ? '<button type="button" class="btn sm" data-doc="' + k + '">Заповнений</button>' : '<span class="small muted">після видачі</span>') +
            '<button type="button" class="btn sm" data-doc="' + k + '" data-blank="1">Бланк</button></span></li>'; }).join('') + '</ul>' + (many ? '</details>' : '</div>') + '<div id="doc-view"></div>';
      qsa('[data-doc]', host).forEach(function (b) { b.addEventListener('click', function () {
        var it = items[+b.getAttribute('data-doc')], blank = !!b.getAttribute('data-blank');
        var useSn = issued && (it.f.who === 'issued' || !staff) ? issued.snapshot : null;
        var fsrc = useSn && useSn.families ? useSn.families : fams, fm = it.i != null ? (fsrc[it.i] || fams[it.i]) : null;
        var ver = useSn && useSn.forms_ver ? useSn.forms_ver : D.version;
        var v = qs('#doc-view', host);
        v.innerHTML = docForm(it.f, docCtx(d, fm, useSn), blank, { disclaimer: d.disclaimer, ver: ver, sub: it.sub + (useSn && !blank ? ' · з виданої версії ' + issued.ver : '') });
        bindDocPrint(v); v.scrollIntoView({ block: 'start' });
      }); });
    }).catch(function () { host.innerHTML = ''; });
  }
  /* Бланк будь-якої форми без дослідження (зі сторінки «Документи»). */
  function formBlank(id) {
    docForms().then(function (D) {
      var f = D.forms.filter(function (x) { return x.id === id; })[0];
      if (!f) { set('<p>Немає такої форми.</p>'); return; }
      set('<p class="small no-print"><a href="#/docs">← Документи</a></p>' + docForm(f, {}, true, { ver: D.version }));
      bindDocPrint($view);
    }).catch(fail);
  }
  /* Сімʼї дослідження: кожна - своя проба. Команда може додати сімʼю клієнта чи прибрати порожню. */
  /* Чого бракує за методикою: менше 30 бджіл, не виміряні обовʼязкові ознаки. Не блокує, лише попереджає. */
  function lcFirst(x) { x = String(x || ''); return x.charAt(0).toLowerCase() + x.slice(1); }
  function ordGaps(fams) {
    var out = [], many = fams.length > 1;
    fams.forEach(function (f) { var t = f.table; if (!t) return;
      var pre = many ? (/^\d/.test(f.colony || '') ? 'сімʼя № ' : '') + (f.colony || f.code || '') + ': ' : '';
      if (t.n_bees < t.min_bees) out.push(pre + 'виміряно ' + t.n_bees + ', а наказ № 234 вимагає не менше ' + t.min_bees);
      if ((t.must_missing || []).length) out.push(pre + 'не виміряно ' + t.must_missing.map(lcFirst).join(', ')); });
    return out;
  }
  /* Виконавець і підтвердження окремого зразка (1.31.0): порожньо - у головного виконавця. */
  function famWho(d, f) {
    var o = d.order, c = d.can, me = S.me && S.me.id, sid = f.sci_id || o.scientist_id;
    if (!o.scientist_id && !f.sci_id) return '';
    var sel = c.sample_assign && d.scientists;
    var nm = sel ? '' : f.sci_id ? f.sci_name : o.scientist_name, h = ' <span class="small fam-who">· ' + (nm ? '<span class="ob-ex" aria-hidden="true">' + esc(initials(nm)) + '</span> ' + esc(nm.split(/\s+/)[0]) : '') +
      (f.ok_by ? ' <span class="ok-t">✓ підтвердив ' + esc((f.ok_name || '').split(/\s+/)[0]) + '</span>' : '') + '</span>';
    if (sel) h += ' <select class="fam-sel" data-fsci="' + f.sample_id + '" aria-label="Хто міряє зразок ' + esc(f.code) + '"><option value="0">' + esc((o.scientist_name || 'головний').split(/\s+/)[0]) + ' (головний)</option>' +
      d.scientists.filter(function (x) { return x.id != o.scientist_id; }).map(function (x) { return '<option value="' + x.id + '"' + (x.id == f.sci_id ? ' selected' : '') + '>' + esc(x.name || '') + '</option>'; }).join('') + '</select>';
    else if (c.sample_take && !f.sci_id && o.scientist_id != me) h += ' <button type="button" class="btn sm" data-ftake="' + f.sample_id + '">Взяти зразок</button>';
    else if (f.sci_id && f.sci_id == me) h += ' <button type="button" class="linkish small" data-fgive="' + f.sample_id + '">повернути головному</button>';
    return h;
  }
  function ordFamilies(d) {
    var fams = d.families || [], c = d.can;
    if (d.order.source === 'lab') {
      // Зразки лабораторії групуємо за пасікою (місцем відбору), номер матки видно поруч.
      var g = {}, keys = [];
      fams.forEach(function (f) { var k = f.apiary || ''; if (!g[k]) { g[k] = []; keys.push(k); } g[k].push(f); });
      return '<div class="card lab-card"><h3>' + (fams.length === 1 ? 'Зразок' : 'Зразки: ' + fams.length) + '</h3>' +
        '<p class="small">Напишіть великий код маркером на пакетику або скельці (перманентним, щоб не змився спиртом). Потім введіть його в пошук на сторінці «Замовлення», і відкриється цей зразок.</p>' +
        '<p class="small"><a href="#/labels/' + d.order.id + '">Або надрукуйте етикетки з тим самим кодом</a></p>' + keys.map(function (k) {
        return (k ? '<p class="lab-gh"><b>' + esc(k) + '</b>' + (g[k][0].site_address ? ' <span class="small muted">' + esc(g[k][0].site_address) + '</span>' : '') + '</p>' : '') +
          '<ul class="ord-fams">' + g[k].map(function (f) { var r = f.received || {};
            return '<li><a class="mk-code" href="#/sample/' + f.sample_id + '" title="Код для маркера">' + d.order.id + '-' + f.sort + '</a> ' + esc(f.mark || '') +
              (f.queen_ref ? ' <span class="small">· матка ' + esc(f.queen_ref) + '</span>' : '') +
              (f.queen_seen && Object.keys(f.queen_seen).length ? ' <span class="small warn-t">· ця матка вже була в ' + Object.keys(f.queen_seen).map(function (oid) { return '<a href="#/order/' + oid + '">' + esc(f.queen_seen[oid]) + '</a>'; }).join(', ') + '</span>' : '') +
              famWho(d, f) + '<br><span class="small muted">' + esc(f.code) + '</span><span class="small muted"> · ' + (r.fit === 'no' ? '<span class="bad-t">непридатний' + (r.reason ? ': ' + esc(r.reason) : '') + '</span>' : 'придатний') + '</span></li>'; }).join('') + '</ul>';
      }).join('') + '</div>';
    }
    if (fams.length < 2 && !c.families) return '';
    var used = fams.map(function (f) { return f.colony_id; });
    var free = (d.colonies || []).filter(function (x) { return used.indexOf(+x.id) < 0; });
    return '<div class="card"><h3>Сімʼї в дослідженні: ' + fams.length + '</h3><ul class="ord-fams">' + fams.map(function (f, i) {
      var r = f.received || {};
      return '<li><b>№ ' + esc(f.colony || '') + '</b> <span class="small muted">' + esc(f.apiary || '') + '</span> · проба <a href="#/sample/' + f.sample_id + '">' + esc(f.code) + '</a>' +
        (r.hive || r.n_bees ? '<span class="small"> · ' + esc([r.hive, r.n_bees ? 'бджіл ' + r.n_bees : ''].filter(Boolean).join(', ')) + '</span>' : '') +
        famWho(d, f) + (c.families && i > 0 ? ' <button type="button" class="linkish small" data-famdel="' + f.sample_id + '">прибрати</button>' : '') + '</li>'; }).join('') + '</ul>' +
      (c.families ? (free.length ? '<div class="row-inline"><select id="fam-col" aria-label="Сімʼя клієнта"><option value="">Додати сімʼю клієнта…</option>' + free.map(function (x) {
          return '<option value="' + x.id + '">№ ' + esc(x.code) + ' · ' + esc(x.apiary) + '</option>'; }).join('') + '</select><button type="button" class="btn sm" id="fam-add">Додати</button></div>'
        : '<p class="small muted">Інших сімей у кабінеті клієнта немає. Якщо на пасіці дослідили ще сімʼю, клієнт додає її в Кабінеті, тоді вона зʼявиться тут.</p>') : '') + '</div>';
  }
  /* ───────────── Лабораторія (1.27.0): замовлення від клієнта без облікового запису ─────────────
     Клієнт лише текстом, зразки без пасіки й сімʼї: напис з пакета, бджіл, придатний; матка й причина за «⋯».
     Кілька пасік з різними адресами - групами в межах одного замовлення. Один зразок - звичайний випадок. */
  var LAB = null;
  function labClientHtml(L) {
    var h = '';
    if (L.clist && L.clist.length) h += '<div class="lab-cl-l" role="list">' + L.clist.map(function (c, i) {
      return '<button type="button" class="lab-cl-i" role="listitem" data-clp="' + i + '"><b>' + esc(c.name) + '</b> <span class="small muted">' + esc([c.contact, c.orders + ' ' + plural(c.orders, 'замовлення', 'замовлення', 'замовлень'), 'останнє ' + fmtDay(c.last)].filter(Boolean).join(' · ')) + '</span></button>'; }).join('') +
      '<button type="button" class="lnk" id="lab-clnew">Новий клієнт</button></div>';
    if (L.cdup) h += '<p class="small warn-t">Цей телефон уже є в замовленнях: ' + esc(L.cdup.name) + '. <button type="button" class="lnk" data-clp="0" data-cld="1">Вибрати цього клієнта</button></p>';
    if (L.picked && L.picked.sites && L.picked.sites.length > 1) h += '<p class="small">Попередні пасіки: ' + L.picked.sites.map(function (st, i) {
      return '<button type="button" class="chip" data-cls="' + i + '">' + esc([st.name, st.address].filter(Boolean).join(', ')) + '</button>'; }).join(' ') + '</p>';
    return h;
  }
  function labBlankRow() { return { mark: '', fit: 'yes', reason: '', queen_ref: '', queen_year: '', open: false }; }
  function labNew() {
    if (!isStaff()) { set('<div class="empty">Замовлення лабораторії приймають працівники кафедри.</div>'); return; }
    if (!LAB) LAB = { key: BMApi.newKey(), client_name: '', client_contact: '', date: localDay(), purpose: 'O', by: S.me.name || '', parcel: '', code: '', ownCode: false,
                      sites: [{ name: '', address: '', rows: [labBlankRow()] }] };
    var L = LAB, multi = L.sites.length > 1, total = 0, fit = 0;
    L.sites.forEach(function (st) { st.rows.forEach(function (r) { total++; if (r.fit === 'yes') fit++; }); });
    // Той самий номер матки двічі в замовленні - попередження (не заборона: буває повторний відбір).
    var norm = function (q) { return String(q || '').toUpperCase().replace(/[^0-9A-ZА-ЯІЇЄҐ]/g, ''); }, dupQ = {};
    L.sites.forEach(function (s) { s.rows.forEach(function (r) { var k = norm(r.queen_ref); if (k) dupQ[k] = (dupQ[k] || 0) + 1; }); });
    var dupN = Object.keys(dupQ).filter(function (k) { return dupQ[k] > 1; }).length;
    var n = 0;
    var row = function (r, si, ri) { n++; var nn = String(n).padStart(total > 99 ? 3 : 2, '0');
      return '<tr' + (r.open ? ' class="x"' : '') + '><td class="n">' + nn + '</td>' +
        '<td><input data-lf="mark" data-s="' + si + '" data-r="' + ri + '" value="' + esc(r.mark) + '" maxlength="120" placeholder="наприклад, вулик 15" aria-label="Напис з пакета, зразок ' + nn + '"></td>' +
        '<td class="q"><input data-lf="queen_ref" data-s="' + si + '" data-r="' + ri + '" value="' + esc(r.queen_ref) + '" maxlength="60" placeholder="матка, як у документі" aria-label="Номер матки, зразок ' + nn + '"' + (dupQ[norm(r.queen_ref)] > 1 ? ' class="warn-in"' : '') + '></td>' +
        '<td class="f"><label class="fit"><input type="checkbox" data-lf="fit" data-s="' + si + '" data-r="' + ri + '"' + (r.fit === 'yes' ? ' checked' : '') + '> ' + (r.fit === 'yes' ? 'так' : '<span class="bad-t">ні</span>') + '</label></td>' +
        '<td class="more"><button type="button" data-lmore="' + si + ',' + ri + '" aria-expanded="' + r.open + '" aria-label="' + (r.open ? 'Сховати' : 'Примітка або причина') + '">' + (r.open ? '⌃' : '⋯') + '</button></td></tr>' +
        (r.open ? '<tr class="sub x"><td></td><td colspan="4"><div class="sub-in one">' +
          '<input data-lf="reason" data-s="' + si + '" data-r="' + ri + '" value="' + esc(r.reason) + '" maxlength="300" placeholder="' + (r.fit === 'yes' ? 'Примітка' : 'Чому непридатний (обовʼязково)') + '" aria-label="Причина"></div></td></tr>' : ''); };
    var site = function (st, si) {
      return (multi ? '<div class="lab-site"><div class="lab-site-h"><b>Пасіка ' + (si + 1) + '</b>' +
          '<button type="button" class="btn sm" data-ldel="' + si + '">Прибрати</button></div>' +
          '<div class="g2s"><input data-ls="name" data-s="' + si + '" value="' + esc(st.name) + '" maxlength="120" placeholder="Коротка назва, для етикетки" aria-label="Назва пасіки ' + (si + 1) + '">' +
          '<input data-ls="address" data-s="' + si + '" value="' + esc(st.address) + '" maxlength="255" placeholder="Адреса: село, громада, область" aria-label="Адреса пасіки ' + (si + 1) + '"></div>' : '') +
        '<table class="st"><thead><tr><th>№</th><th>Напис з пакета</th><th>Матка</th><th>Придатний</th><th></th></tr></thead><tbody>' + st.rows.map(function (r, ri) { return row(r, si, ri); }).join('') + '</tbody></table>' +
        '<div class="tools"><button type="button" class="lnk" data-ladd="' + si + '">+ Зразок</button></div>' + (multi ? '</div>' : '');
    };
    set('<p class="small"><a href="#/orders">← Замовлення</a></p>' +
      '<div class="lab-head"><h1>Нове замовлення</h1><span class="small muted">' + (L.ownCode ? '' : 'номер дасться сам · <button type="button" class="lnk" id="lab-own">свій номер</button>') + '</span></div>' +
      '<div class="card lab-card"><h3>Клієнт</h3>' +
      '<div class="g3"><div class="field"><label for="lab-cn">Імʼя або організація</label><input id="lab-cn" data-lt="client_name" value="' + esc(L.client_name) + '" maxlength="190" autocomplete="off" placeholder="почніть вводити: імʼя або телефон" aria-describedby="lab-cl"></div>' +
      '<div class="field"><label for="lab-cc">Телефон або пошта</label><input id="lab-cc" data-lt="client_contact" value="' + esc(L.client_contact) + '" maxlength="190" autocomplete="off"></div>' +
      '<div class="field"><label for="lab-d">Отримано</label><input id="lab-d" type="date" data-lt="date" value="' + esc(L.date) + '"></div></div>' +
      '<div id="lab-cl" class="lab-cl" aria-live="polite">' + labClientHtml(L) + '</div>' +
      '<div class="g3">' + (multi ? '' : '<div class="field"><label for="lab-ad">Звідки бджоли</label><input id="lab-ad" data-ls="address" data-s="0" value="' + esc(L.sites[0].address) + '" maxlength="255" placeholder="село, громада, область"></div>') +
      '<div class="field"><label for="lab-p">Мета</label><select id="lab-p" data-lt="purpose"><option value="O"' + (L.purpose === 'O' ? ' selected' : '') + '>Ознайомче (O)</option><option value="P"' + (L.purpose === 'P' ? ' selected' : '') + '>Племінне (P)</option></select></div>' +
      '<div class="field"><label for="lab-sd">Дата відбору <span class="muted">(якщо відома)</span></label><input id="lab-sd" type="date" data-lt="sampled" value="' + esc(L.sampled || '') + '"></div>' +
      '<div class="field"><label for="lab-how">Як отримано зразки <span class="muted">(необовʼязково)</span></label><select id="lab-how" data-lt="how"><option value=""></option>' +
        [['self', 'Відібрали самі на пасіці'], ['post', 'Надіслали'], ['brought', 'Принесли']].map(function (o) { return '<option value="' + o[0] + '"' + (L.how === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="lab-sby">Хто відібрав <span class="muted">(необовʼязково)</span></label><input id="lab-sby" data-lt="sampled_by" value="' + esc(L.sampled_by || '') + '" maxlength="120" placeholder="ПІБ" autocomplete="off"></div>' +
      (L.ownCode ? '<div class="field"><label for="lab-code">Свій номер</label><input id="lab-code" data-lt="code" value="' + esc(L.code) + '" maxlength="40" placeholder="BM-2026-0001" autocomplete="off"></div>' : '') + '</div></div>' +
      '<div class="card lab-card"><h3>Зразки</h3><p class="small muted">' + SAMPLE_TIP_STAFF + '</p>' +
      '<div class="tools"><button type="button" class="lnk" id="lab-paste">Вставити з Excel</button>' + '</div>' +
      '<div id="lab-pastebox"></div>' +
      (dupN ? '<p class="small warn-t">Той самий номер матки вписано кілька разів (' + dupN + '). Перевірте, чи це не помилка.</p>' : '') +
      L.sites.map(site).join('') +
      '<div class="tools"><button type="button" class="lnk" id="lab-site">+ Ще одна пасіка</button></div></div>' +
      '<div class="lab-foot"><button class="btn primary" id="lab-save">Прийняти ' + (total === 1 ? 'зразок' : total + ' ' + plural(total, 'зразок', 'зразки', 'зразків')) + '</button>' +
      (total > 1 ? '<span class="small muted">придатних ' + fit + '</span>' : '') + '</div>' +
      '<p class="small muted">Пасік і сімей кафедра не заводить, клієнтові реєструватися не треба. Повторне натискання дубля не створить.</p>');
    var keep = function () { qsa('[data-lt]').forEach(function (e) { L[e.getAttribute('data-lt')] = e.value; }); };
    // Клієнт, який уже звертався: пошук за імʼям чи телефоном, вибір підставляє контакти й пасіки (1.28.0).
    var findT = null, findQ = function (q, mode) {
      clearTimeout(findT);
      findT = setTimeout(function () {
        if (String(q || '').trim().length < 2) { L.clist = null; L.cdup = null; qs('#lab-cl').innerHTML = labClientHtml(L); return; }
        BMApi.get('/orders/lab/clients?q=' + encodeURIComponent(q.trim())).then(function (r) {
          var items = r.items || [];
          if (mode === 'dup') { var nm = String(L.client_name || '').trim().toLowerCase(); L.cdup = items.filter(function (c) { return String(c.name).trim().toLowerCase() !== nm; })[0] || null; }
          else L.clist = L.picked && L.picked.name === q ? null : items;
          var box = qs('#lab-cl'); if (box) { box.innerHTML = labClientHtml(L); bindCl(); }
        }).catch(function () {});
      }, 250);
    };
    var pick = function (c) {
      keep(); L.client_name = c.name; L.client_contact = c.contact || ''; L.picked = c; L.clist = null; L.cdup = null;
      if (c.sites && c.sites.length === 1 && L.sites.length === 1 && !L.sites[0].address) { L.sites[0].address = c.sites[0].address || c.sites[0].name || ''; L.sites[0].name = c.sites[0].name || ''; }
      labNew();
    };
    var bindCl = function () {
      qsa('[data-clp]').forEach(function (b) { b.addEventListener('click', function () { var i = +b.getAttribute('data-clp'); pick(b.hasAttribute('data-cld') ? L.cdup : L.clist[i]); }); });
      qsa('[data-cls]').forEach(function (b) { b.addEventListener('click', function () {
        keep(); var st = L.picked.sites[+b.getAttribute('data-cls')], t = L.sites[L.sites.length - 1];
        if (t.address || t.name) { L.sites.push({ name: st.name || '', address: st.address || '', rows: [labBlankRow()] }); }
        else { t.address = st.address || (L.sites.length === 1 ? st.name : '') || ''; t.name = st.name || ''; }
        labNew(); }); });
      var nw = qs('#lab-clnew'); if (nw) nw.addEventListener('click', function () { L.clist = null; L.picked = null; qs('#lab-cl').innerHTML = ''; qs('#lab-cc').focus(); });
    };
    bindCl();
    qs('#lab-cn').addEventListener('input', function () { L.picked = null; findQ(this.value, 'list'); });
    qs('#lab-cc').addEventListener('change', function () { if (!L.picked && String(this.value).replace(/\D+/g, '').length >= 6) findQ(this.value, 'dup'); });
    qsa('[data-lt]').forEach(function (e) { e.addEventListener('input', keep); e.addEventListener('change', keep); });
    qsa('[data-ls]').forEach(function (e) { e.addEventListener('input', function () { L.sites[+e.getAttribute('data-s')][e.getAttribute('data-ls')] = e.value; }); });
    qsa('[data-lf]').forEach(function (e) {
      var r = L.sites[+e.getAttribute('data-s')].rows[+e.getAttribute('data-r')], f = e.getAttribute('data-lf');
      if (f === 'fit') e.addEventListener('change', function () { keep(); r.fit = e.checked ? 'yes' : 'no'; if (r.fit === 'no') r.open = true; labNew(); });
      else e.addEventListener('input', function () { r[f] = e.value; });
    });
    qsa('[data-lmore]').forEach(function (b) { b.addEventListener('click', function () { keep(); var p = b.getAttribute('data-lmore').split(','), r = L.sites[+p[0]].rows[+p[1]]; r.open = !r.open; labNew(); }); });
    qsa('[data-ladd]').forEach(function (b) { b.addEventListener('click', function () { keep(); L.sites[+b.getAttribute('data-ladd')].rows.push(labBlankRow()); labNew(); var all = qsa('[data-lf=mark]'); if (all.length) all[all.length - 1].focus(); }); });
    qsa('[data-ldel]').forEach(function (b) { b.addEventListener('click', function () { keep(); var si = +b.getAttribute('data-ldel'); if (L.sites[si].rows.some(function (r) { return r.mark || r.n_bees; }) && !confirm('Прибрати пасіку разом з її зразками?')) return; L.sites.splice(si, 1); labNew(); }); });
    qs('#lab-site').addEventListener('click', function () { keep(); L.sites.push({ name: '', address: '', rows: [labBlankRow()] }); labNew(); });
    var own = qs('#lab-own'); if (own) own.addEventListener('click', function () { keep(); L.ownCode = true; labNew(); var c = qs('#lab-code'); if (c) c.focus(); });
    qs('#lab-paste').addEventListener('click', function () {
      var box = qs('#lab-pastebox');
      box.innerHTML = '<div class="field"><label for="lab-pt">Скопіюйте з Excel стовпці: напис, номер матки, за бажанням пасіка (назва або адреса)</label><textarea id="lab-pt" rows="5"></textarea></div>' +
        '<div class="btns"><button type="button" class="btn sm primary" id="lab-pgo">Додати рядки</button><button type="button" class="btn sm" id="lab-px">Скасувати</button></div>';
      qs('#lab-pt').focus();
      qs('#lab-px').addEventListener('click', function () { box.innerHTML = ''; });
      qs('#lab-pgo').addEventListener('click', function () {
        keep();
        var lines = qs('#lab-pt').value.split(/\r?\n/).map(function (l) { return l.split('\t').map(function (c) { return c.trim(); }); }).filter(function (c) { return c.join('') !== ''; });
        if (lines.length && /напис|вулик|mark/i.test(lines[0].join(' '))) lines.shift();   // рядок заголовків
        if (!lines.length) return toast('Нічого не вставлено.', true);
        // Порожні рядки, що лишились від початкового «1 зразок», замінюємо; пасіки з третього стовпця розкладаємо по групах.
        L.sites.forEach(function (s) { s.rows = s.rows.filter(function (r) { return r.mark || r.queen_ref; }); });
        lines.forEach(function (c) {
          var sn = c[2] || '', st = sn ? L.sites.filter(function (s) { return s.name === sn || s.address === sn; })[0] : L.sites[0];
          if (!st) { st = L.sites[0].rows.length || L.sites[0].name || L.sites[0].address ? null : L.sites[0]; if (st) st.name = sn; else { st = { name: sn, address: '', rows: [] }; L.sites.push(st); } }
          st.rows.push({ mark: c[0] || '', fit: 'yes', reason: '', queen_ref: c[1] || '', queen_year: '', open: false });
        });
        L.sites = L.sites.filter(function (s) { return s.rows.length; });
        if (!L.sites.length) L.sites = [{ name: '', address: '', rows: [labBlankRow()] }];
        labNew(); toast('Додано рядків: ' + lines.length);
      });
    });
    qs('#lab-save').addEventListener('click', function () {
      keep();
      var samples = [];
      L.sites.forEach(function (s) { s.rows.forEach(function (r) { samples.push({ mark: r.mark, fit: r.fit, reason: r.reason, queen_ref: r.queen_ref,
        site: L.sites.length > 1 ? s.name : '', site_address: s.address }); }); });
      if ((L.client_name || '').trim().length < 2) { toast('Вкажіть клієнта.', true); return qs('#lab-cn').focus(); }
      var bad = samples.filter(function (x) { return x.fit === 'no' && !x.reason.trim(); });
      if (bad.length) return toast('Напишіть, чому зразок непридатний.', true);
      var btn = qs('#lab-save'); btn.disabled = true;
      BMApi.post('/orders/lab', { client_name: L.client_name, client_contact: L.client_contact, client_origin: L.sites.length === 1 ? L.sites[0].address : '',
        date: L.date, sampled: L.sampled || '', how: L.how || '', sampled_by: L.sampled_by || '', purpose: L.purpose, by: L.by, code: L.ownCode ? L.code : '', samples: samples }, { key: L.key, queue: true, label: 'замовлення: ' + L.client_name })
        .then(function (r) {
          LAB = null;
          if (r.queued) { toast('Немає звʼязку: замовлення збережено на пристрої, надішлемо самі.'); location.hash = '#/outbox'; return; }
          toast('Прийнято: ' + r.code); location.hash = '#/order/' + r.id;
        })
        .catch(function (e) { btn.disabled = false; fail(e); });
    });
  }
  function plural(n, a, b, c) { var m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; }

  /* Пошук і архів (1.31.0): усі замовлення, поточні й закриті. Видані й скасовані з дошки зникають, але знаходяться тут завжди.
     Шукає за номером, кодом зразка, написом з пакета, клієнтом, телефоном, пасікою, номером матки; фільтр за роком і станом. */
  function archivePage() {
    var q = S.arch || { q: '', year: '', status: 'closed' };
    set('<div class="ob-head"><h1>Пошук і архів</h1><a class="btn sm" href="#/orders">Дошка</a></div>' +
      '<form class="arch-f" id="arch-f" role="search"><input id="ar-q" type="search" value="' + esc(q.q) + '" autocomplete="off" placeholder="Номер, код зразка, клієнт, телефон, пасіка, матка" aria-label="Що шукати">' +
      '<select id="ar-st" aria-label="Стан"></select><select id="ar-y" aria-label="Рік"><option value="">Усі роки</option></select><button class="btn primary sm">Знайти</button></form>' +
      '<div id="arch-l"><p class="muted">Завантаження…</p></div>');
    var first = true;
    var load = function () {
      BMApi.get('/orders/archive?q=' + encodeURIComponent(q.q) + '&status=' + encodeURIComponent(q.status) + '&year=' + q.year).then(function (d) {
        if (first) { first = false;
          qs('#ar-st').innerHTML = [['closed', 'Видані й скасовані'], ['open', 'Поточні'], ['all', 'Усі стани']].concat(Object.keys(d.statuses).map(function (k) { return [k, d.statuses[k]]; }))
            .map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === q.status ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('');
          qs('#ar-y').innerHTML += d.years.map(function (y) { return '<option' + (String(y) === String(q.year) ? ' selected' : '') + '>' + y + '</option>'; }).join(''); }
        qs('#arch-l').innerHTML = d.items.length ? '<p class="small muted">Знайдено: ' + d.items.length + (d.items.length >= 300 ? ' (показано перші 300, уточніть пошук)' : '') + '</p><ul class="ob-list">' +
          d.items.map(function (o) { return '<li class="ob-row"><a class="ob-main" href="#/order/' + o.id + '"><span class="ob-l1"><b>' + esc(o.code || ('№ ' + o.id)) + '</b> ' + esc(o.client_name || '') + '</span>' +
            '<span class="ob-l2 small"><span class="badge ' + (ORD_CLS[o.status] || '') + '">' + esc(d.statuses[o.status] || o.status) + '</span> · зразків ' + o.n_fam +
            ' · створено ' + esc(fmtDay(o.created_at)) + (o.issued_at ? ' · видано ' + esc(fmtDay(o.issued_at)) : ' · змінено ' + esc(fmtDay(o.updated_at))) +
            (o.scientist_name ? ' · ' + esc(o.scientist_name) : '') + '</span></a></li>'; }).join('') + '</ul>' : '<div class="empty">Нічого не знайдено.</div>';
      }).catch(fail);
    };
    qs('#arch-f').addEventListener('submit', function (e) { e.preventDefault(); q = S.arch = { q: qs('#ar-q').value.trim(), status: qs('#ar-st').value, year: qs('#ar-y').value }; load(); });
    ['#ar-st', '#ar-y'].forEach(function (k) { qs(k).addEventListener('change', function () { qs('#arch-f').requestSubmit(); }); });
    load();
  }

  /* Етикетки на пакети: код зразка великим, напис з пакета й коротка назва пасіки (без адреси й контактів). */
  function labelsPage(id) {
    set('<p class="muted">Завантаження…</p>');
    BMApi.get('/orders/' + id).then(function (d) {
      var fams = d.families || [];
      document.body.classList.add('lbl-print');
      set('<p class="small no-print"><a href="#/order/' + id + '">← ' + esc(d.order.code) + '</a></p><h1 class="no-print">Етикетки ' + esc(d.order.code) + '</h1>' +
        '<p class="no-print">Щоб не переплутати зразки: наклейте на пакетик або скельце. Друкувати не обовʼязково: той самий код можна написати маркером.</p>' +
        '<div class="btns no-print"><button class="btn primary" id="lbl-go">Друкувати</button></div>' +
        '<p class="small muted no-print">Розмір 2,5 × 2,5 см, як у методичці 09 (6.4): код проби, пасіка, сімʼя, дата відбору. QR відкриває зразок лише працівникові після входу, даних клієнта в коді немає.</p>' +
        '<div class="lbl-grid">' + fams.map(function (f) {
          var u = location.origin + location.pathname + '#/sample/' + f.sample_id;
          return '<div class="lbl"><div class="lbl-q">' + BMQR.svg(u, null, 'QR зразка ' + f.code) + '<span class="lbl-why">Для лабораторії: відкрити зразок</span></div><div class="lbl-t"><b class="lbl-mk">' + d.order.id + '-' + f.sort + '</b><span class="lbl-c">' + esc(f.code) + '</span>' +
            '<span>' + esc(f.apiary || '') + '</span><span>' + esc(f.colony || '') + '</span><span>' + esc(f.sampled_on ? fmtDay(f.sampled_on) : 'відбір: ____') + '</span>' +
            (f.received && f.received.fit === 'no' ? '<span>непридатний</span>' : '') + '</div></div>'; }).join('') + '</div>');
      qs('#lbl-go').addEventListener('click', function () { window.print(); });
      var off = function () { document.body.classList.remove('lbl-print'); window.removeEventListener('hashchange', off); };
      window.addEventListener('hashchange', off);
    }).catch(fail);
  }

  /* Документ результату за методикою 09: розділ 9 (обробка й висновок), таблиця 4.3 (вид дослідження), додаток Д.1 (графи форми
     «Результати лабораторних досліджень» наказу № 234/2015). Одна форма для сторінки клієнта і PDF. Лише узагальнення по зразку:
     середнє, стандартне відхилення, CV, n, норма; виміри окремих бджіл і координати лишаються в лабораторії. */
  function resultDoc(R, opt) {
    opt = opt || {};
    var F = R.families || [], pur = (F[0] || {}).purpose === 'P' ? 'P' : 'O';
    var num = function (v) { return v == null || v === '' ? '' : String(v).replace('.', ','); };
    var pick = function (f, re) { var r = ((f.table || {}).rows || []).filter(function (x) { return re.test(x.label || ''); })[0]; return r && r.value != null ? r : null; };
    var verdict = function (f) {
      if (f.fit === 'no') return 'непридатний' + (f.reason ? ': ' + f.reason : '');
      var t = f.table || {}, rows = (t.rows || []).filter(function (x) { return x.must; });
      // Чесно: «відповідає» лише коли всі обовʼязкові ознаки виміряно й вони в нормі; без вимірів - «не досліджено».
      if (!rows.filter(function (x) { return x.value != null; }).length) return 'не досліджено';
      var bad = rows.filter(function (x) { return x.ok === false; }), none = rows.filter(function (x) { return x.ok == null; });
      var race = t.race_name ? ' · ' + t.race_name : '';
      if (bad.length) return 'ні: ' + bad.map(function (x) { return x.label.toLowerCase(); }).join(', ') + race;
      if (none.length) return 'неповні дані: не визначено ' + none.map(function (x) { return x.label.toLowerCase(); }).join(', ') + race;
      return 'так' + race;
    };
    var traits = {}; F.forEach(function (f) { ((f.table || {}).rows || []).forEach(function (x) { if (x.value != null) traits[x.label] = 1; }); if (f.mean_wing) traits['Форма крила за 19 точками'] = 1; });
    var day = function (v) { return v ? fmtDay(v) : 'не вказано'; };
    var addr = opt.full ? (F.map(function (f) { return f.site_address; }).filter(Boolean)[0] || R.client_origin || '') : '';
    var h = '<article class="card res-doc">' +
      '<header class="rd-head"><div>' + (R.lab_name ? '<p class="rd-lab">' + esc(R.lab_name) + '</p>' : '') +
      '<h1>' + (pur === 'P' ? 'Результати лабораторних досліджень показників екстерʼєру бджіл' : 'Орієнтовна оцінка расової належності бджіл') + '</h1>' +
      '<p class="rd-no">№ ' + esc(R.code) + (R.ver > 1 ? ', версія ' + R.ver : '') + '</p></div>' +
      (opt.qr ? '<figure class="rd-qr">' + BMQR.svg(opt.qr, 112, 'QR-код для перевірки результату') + '<figcaption>Скануйте, щоб перевірити<br>справжність результату</figcaption></figure>' : '') + '</header>' +
      (pur === 'O' ? '<p class="rd-kind">Ознайомче дослідження (O). Не є підставою для племінного обліку.</p>' : '<p class="rd-kind">Племінне дослідження (P).</p>') +
      '<table class="rd-f"><tbody>' +
      (opt.full ? '<tr><th>Замовник</th><td>' + esc(R.client_name || '') + '</td></tr><tr><th>Місце розташування пасіки</th><td>' + esc(addr || 'не вказано') + '</td></tr>' : '') +
      '<tr><th>Дата відбору</th><td>' + esc(day((F[0] || {}).sampled_on)) + '</td></tr>' +
      (R.sampled_by_lab != null || R.sampled_by ? '<tr><th>Зразки відібрав</th><td>' + esc([R.sampled_by_lab === true ? 'лабораторія' : R.sampled_by_lab === false ? 'замовник' : '', R.sampled_by || ''].filter(Boolean).join(', ')) + '</td></tr>' : '') +
      '<tr><th>Надійшло до лабораторії</th><td>' + esc(day(R.received_on)) + '</td></tr>' +
      '<tr><th>Дата досліджень</th><td>' + esc(day(R.approved_at)) + '</td></tr>' +
      '<tr><th>Досліджені ознаки</th><td>' + esc(Object.keys(traits).join(', ') || 'немає') + '</td></tr>' +
      '<tr><th>Зразків</th><td>' + (R.part ? F.length + ' з ' + R.part.total : F.length) + '</td></tr></tbody></table>' +
      (R.part ? '<p class="callout small">Частковий результат: зразків ' + R.part.n + ' з ' + R.part.total + '. Результати решти зразків буде видано окремо.</p>' : '');
    // Зведена таблиця: графи форми з додатка Д.1.
    h += '<h2>Результати по зразках</h2><div class="tbl-wrap"><table class="tbl rd-sum"><thead><tr><th>№</th><th>Зразок</th><th>Довжина хоботка, мм</th><th>Ширина 3-го тергіта, мм</th>' +
      '<th>Кубітальний індекс</th><th>Дискоїдальне зміщення</th><th>Відповідає нормам</th></tr></thead><tbody>' +
      F.map(function (f, k) {
        // У зведенні лише число: одиниці - у заголовку графи, пояснення - у подробицях.
        var c = function (re) { var r = pick(f, re); return r ? esc(String(r.value).replace(/\s*\(.*\)\s*$/, '').replace(/\s*мм$/, '')) : '<span class="muted">-</span>'; };
        return '<tr><td>' + (k + 1) + '</td><td><b class="nw">' + esc(f.code) + '</b>' + (f.mark ? '<br><span class="small">' + esc(f.mark) + '</span>' : '') +
          (f.queen ? '<br><span class="small">матка ' + esc(f.queen) + '</span>' : '') + (f.site ? '<br><span class="small muted">' + esc(f.site) + '</span>' : '') + '</td>' +
          '<td data-h="Хоботок, мм">' + c(/хоботк/i) + '</td><td data-h="Тергіт 3, мм">' + c(/тергіт/i) + '</td><td data-h="Кубітальний індекс">' + c(/кубітальн/i) + '</td><td data-h="Дискоїдальне зміщення">' + c(/дискоїдальн/i) + '</td><td data-h="Відповідає нормам">' + esc(verdict(f)) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    if (F.length > 1) h += rdSummary(F);
    // По кожному зразку: середнє, SD, CV, n і норма (методика 09, 9.1 і 9.4; приклад - додаток И, таблиця И.2).
    h += '<h2>Подробиці по зразках</h2>' + F.map(function (f) {
      var t = f.table || {}, rows = (t.rows || []).concat((t.extra || []).map(function (x) { return { label: x.label, value: x.value, sd: x.sd, n: x.n, norm: '', ok: null }; }));
      var body = f.fit === 'no' ? '<p>Зразок непридатний' + (f.reason ? ': ' + esc(f.reason) : '') + '.</p>' :
        (t.best ? '<p class="small warn-t">Виміри краще відповідають расі ' + esc(t.best.name) + ' (у нормі ' + t.best.k + ' з ' + t.best.n + ' ознак)' + (t.race_fit ? ', ніж ' + esc(t.race_name) + ' (' + t.race_fit.k + ' з ' + t.race_fit.n + ')' : '') + '.</p>' : '') +
        (t.race_name ? '<p class="small">Порівняння з нормами: <b>' + esc(t.race_name) + '</b>' + (t.source ? ', ' + esc(t.source) : '') + (t.n_bees ? '. Досліджено бджіл: ' + t.n_bees : '') + (f.n_bees_in ? ' з ' + f.n_bees_in + ' у зразку' : '') + '.</p>' : '') +
        '<div class="tbl-wrap"><table class="tbl rd-t"><thead><tr><th>Ознака</th><th>Середнє</th><th>SD</th><th>CV, %</th><th>n</th><th>Норма</th><th>Відповідає</th></tr></thead><tbody>' +
        rows.map(function (x) {
          // SD з тією самою кількістю знаків, що й середнє (методика 09, 9.1), а не 4 знаки з бази.
          var dm = /(\d+)[,.](\d+)/.exec(String(x.value || '')), dd = dm ? dm[2].length : 1, sdv = x.sd == null ? '' : fmt(+x.sd, dd);
          var td = function (h, v) { return v === '' ? '<td class="e"></td>' : '<td data-h="' + h + '">' + v + '</td>'; };
          return '<tr><td><b>' + esc(x.label) + '</b></td>' + td('Середнє', x.value == null ? '<span class="muted">не виміряно</span>' : esc(num(x.value))) + td('SD', esc(sdv)) + td('CV, %', esc(num(x.cv))) +
            td('n', esc(x.n || '')) + td('Норма', esc(x.norm || '')) + td('Відповідає', x.ok === true ? 'так' : x.ok === false ? '<b>ні</b>' : '') + '</tr>'; }).join('') + '</tbody></table></div>' +
        (f.mean_wing ? rdWing(f.mean_wing) : '');
      return '<details class="rd-one"' + (F.length === 1 ? ' open' : '') + '><summary><b>' + esc(f.code) + '</b>' + (f.mark ? ' · ' + esc(f.mark) : '') + '</summary>' + body + '</details>';
    }).join('');
    h += '<h2>Висновок</h2><div class="ord-text">' + (R.text ? esc(R.text).replace(/\n/g, '<br>') : '<span class="muted">Немає тексту висновку.</span>') + '</div>' +
      (R.race_note ? '<p class="small"><b>Обґрунтування вибору раси для порівняння:</b> ' + esc(R.race_note) + '</p>' : '') +
      '<div class="doc-sign rd-sign">' +
      '<div><span class="doc-line"></span><span class="small">Дослідження проводив(ла)' + (R.executor ? ': ' + esc(R.executor.name) : '') + '</span></div>' +
      '<div><span class="doc-line"></span><span class="small">Затвердив(ла)' + (R.approver ? ': ' + esc(R.approver.name) + (R.approver.position ? ', ' + esc(R.approver.position) : '') : '') + '</span></div>' +
      (opt.full ? '<div><span class="doc-line"></span><span class="small">Керівник підприємства або власник пасіки</span></div>' : '') + '</div>' +
      '<p class="small rd-foot">Видано ' + esc(day(R.issued_at)) + '. ' + esc(R.disclaimer || '') + '</p></article>';
    return h;
  }
  /* Зведення: матка → пасіка → замовлення. Одиниця - матка (сімʼя): спершу середнє по зразках однієї матки, далі середнє з середніх
     по матках пасіки й усього замовлення, завжди з кількістю. Зразок без номера матки - окрема одиниця. Непридатні не враховуються. */
  var RD_TR = [['Хоботок, мм', /хоботк/i, 2], ['Тергіт 3, мм', /ширина 3-го тергіта/i, 2], ['Кубітальний індекс, %', /кубітальн/i, 1], ['ДЗ додатне, %', /дискоїдальн/i, 0]];
  function rdNum(f, re) {
    var r = ((f.table || {}).rows || []).filter(function (x) { return re.test(x.label || ''); })[0];
    var m = r && r.value != null ? /-?\d+(?:[.,]\d+)?/.exec(String(r.value)) : null;
    return m ? parseFloat(m[0].replace(',', '.')) : null;
  }
  function rdUnits(F) {
    var u = {}, order = [];
    F.forEach(function (f) {
      if (f.fit === 'no') return;
      var q = (f.queen || '').toUpperCase().replace(/[^0-9A-ZА-ЯІЇЄҐ]/g, ''), k = (f.site || '') + '|' + (q || '#' + f.code);
      if (!u[k]) { u[k] = { site: f.site || '', queen: f.queen || '', samples: [], races: {} }; order.push(k); }
      u[k].samples.push(f);
      var rn = (f.table || {}).race_name; if (rn) u[k].races[rn] = 1;
    });
    return order.map(function (k) {
      var x = u[k];
      x.v = RD_TR.map(function (t) { var a = x.samples.map(function (f) { return rdNum(f, t[1]); }).filter(function (v) { return v != null; }); return a.length ? a.reduce(function (p, c) { return p + c; }, 0) / a.length : null; });
      x.wings = x.samples.reduce(function (p, f) { return p + ((f.mean_wing || {}).n || 0); }, 0);
      return x;
    });
  }
  function rdAgg(units) {
    return RD_TR.map(function (t, i) {
      var a = units.map(function (x) { return x.v[i]; }).filter(function (v) { return v != null; });
      if (!a.length) return null;
      var m = a.reduce(function (p, c) { return p + c; }, 0) / a.length, sd = a.length > 1 ? Math.sqrt(a.reduce(function (p, c) { return p + (c - m) * (c - m); }, 0) / (a.length - 1)) : null;
      return { m: m, sd: sd, n: a.length };
    });
  }
  function rdSummary(F) {
    var U = rdUnits(F).filter(function (x) { return x.v.some(function (v) { return v != null; }); });
    var none = rdUnits(F).filter(function (x) { return !x.v.some(function (v) { return v != null; }); });
    if (!U.length) return '';
    var one = false, cell = function (g, d) { return g ? fmt(g.m, d) + (g.sd != null ? ' ± ' + fmt(g.sd, d) : '') + (one ? '' : ' <span class="small muted">n=' + g.n + '</span>') : '<span class="muted">-</span>'; };
    var head = '<tr><th></th>' + RD_TR.map(function (t) { return '<th>' + t[0] + '</th>'; }).join('') + '</tr>';
    var sites = {}, so = []; U.forEach(function (x) { if (!sites[x.site]) { sites[x.site] = []; so.push(x.site); } sites[x.site].push(x); });
    var row = function (label, units, cls) { var g = rdAgg(units); one = units.length === 1; return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + label + '</td>' + g.map(function (x, i) { return '<td data-h="' + RD_TR[i][0] + '">' + cell(x, RD_TR[i][2]) + '</td>'; }).join('') + '</tr>'; };
    var h = '<h2>Зведення</h2><p class="small">Одиниця зведення - матка: спершу середнє по її зразках, далі середнє з середніх по матках пасіки й усього замовлення (± SD між матками, n - кількість маток). Непридатні зразки не враховано.</p>' +
      '<div class="tbl-wrap"><table class="tbl rd-agg"><thead>' + head + '</thead><tbody>';
    so.forEach(function (sk) {
      var us = sites[sk], races = {}; us.forEach(function (x) { Object.keys(x.races).forEach(function (r) { races[r] = (races[r] || 0) + 1; }); });
      h += '<tr class="rd-site"><td colspan="' + (RD_TR.length + 1) + '"><b>' + esc(sk || 'Пасіка не вказана') + '</b> <span class="small muted">маток: ' + us.length +
        (Object.keys(races).length ? ' · порівняно з: ' + Object.keys(races).map(function (r) { return esc(r) + ' ' + races[r]; }).join(', ') : '') + '</span></td></tr>';
      us.forEach(function (x) {
        h += row((x.queen ? 'матка ' + esc(x.queen) : esc(x.samples[0].mark || x.samples[0].code)) + ' <span class="small muted">зразків ' + x.samples.length + (x.wings ? ', крил ' + x.wings : '') + '</span>', [x]);
      });
      if (us.length > 1) h += row('<b>Пасіка, середнє з маток</b>', us, 'rd-tot');
    });
    if (so.length > 1) h += row('<b>Усе замовлення</b> <span class="small muted">пасік ' + so.length + ', маток ' + U.length + '</span>', U, 'rd-tot');
    return h + '</tbody></table></div>' + (none.length ? '<p class="small muted">Ще без вимірів: ' + none.map(function (x) { return esc(x.queen ? 'матка ' + x.queen : (x.samples[0].mark || x.samples[0].code)); }).join(', ') + '.</p>' : '');
  }
  /* Середнє крило зразка: малюнок 19 точок і розкид, без таблиці координат (координати - у лабораторії й у файлі для фахівця). */
  function rdWing(m) {
    var xs = m.pts.map(function (p) { return p[0]; }), ys = m.pts.map(function (p) { return -p[1]; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var VW = 300, pad = 16, sc = (VW - 2 * pad) / (x1 - x0), VH = Math.round((y1 - y0) * sc + 2 * pad);
    var X = function (v) { return (pad + (v - x0) * sc).toFixed(1); }, Y = function (v) { return (pad + (-v - y0) * sc).toFixed(1); };
    var svg = '<svg class="rd-wing" viewBox="0 0 ' + VW + ' ' + VH + '" role="img" aria-label="Середнє крило зразка, 19 точок">';
    m.pts.forEach(function (p, q) {
      svg += '<circle cx="' + X(p[0]) + '" cy="' + Y(p[1]) + '" r="' + Math.max(2.5, 2 * m.sd[q] * sc).toFixed(1) + '" fill="none" stroke="#b07a1f" stroke-opacity=".5"/>' +
        '<circle cx="' + X(p[0]) + '" cy="' + Y(p[1]) + '" r="2.2" fill="#1d1d1f"/><text x="' + (+X(p[0]) + 4).toFixed(1) + '" y="' + (+Y(p[1]) - 3).toFixed(1) + '" font-size="9" fill="#555">' + (q + 1) + '</text>';
    });
    var avg = m.sd.reduce(function (a, b) { return a + b; }, 0) / m.sd.length;
    return '<figure class="rd-wf">' + svg + '</svg><figcaption class="small">Середнє крило зразка: ' + m.n + ' ' + plural(m.n, 'крило', 'крила', 'крил') +
      ', 19 точок після суміщення за положенням, поворотом і розміром. Кола: розкид крил (2 SD), середній розкид точки ' + String(avg.toFixed(4)).replace('.', ',') + ' розміру центроїда.</figcaption></figure>';
  }
  function rdPrint() {
    var d = qsa('.res-doc details'), was = d.map(function (x) { return x.open; });
    d.forEach(function (x) { x.open = true; });
    document.body.classList.add('ord-print'); window.print();
    setTimeout(function () { document.body.classList.remove('ord-print'); d.forEach(function (x, i) { x.open = was[i]; }); }, 500);
  }
  function rdCsv(R) {
    var c = function (v) { v = v == null ? '' : String(v); return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var out = [['номер', 'зразок', 'напис', 'матка', 'пасіка', 'вид', 'ознака', 'середнє', 'sd', 'cv', 'n', 'норма', 'раса_порівняння', 'відповідає', 'придатний'].join(',')];
    R.families.forEach(function (f) { var t = f.table || {}, rows = t.rows || [], base = [R.code, f.code, f.mark, f.queen, f.site, f.purpose];
      if (!rows.length) out.push(base.concat(['', '', '', '', '', '', '', '', f.fit === 'no' ? 'ні' : 'так']).map(c).join(','));
      rows.forEach(function (x) { out.push(base.concat([x.label, x.value, x.sd, x.cv, x.n, x.norm, t.race_name, x.ok === true ? 'так' : x.ok === false ? 'ні' : '', f.fit === 'no' ? 'ні' : 'так']).map(c).join(',')); }); });
    // Зведення в тому ж файлі: рівень, пасіка, матка, ознака, середнє, SD між матками, n маток.
    var U = rdUnits(R.families);
    if (R.families.length > 1 && U.length) {
      out.push(''); out.push(['рівень', 'пасіка', 'матка', 'ознака', 'середнє', 'sd', 'n_маток'].join(','));
      var put = function (lvl, site, q, units) { rdAgg(units).forEach(function (g, i) { if (g) out.push([lvl, site, q, RD_TR[i][0], fmt(g.m, RD_TR[i][2] + 1), g.sd == null ? '' : fmt(g.sd, RD_TR[i][2] + 1), g.n].map(c).join(',')); }); };
      var bySite = {}; U.forEach(function (x) { (bySite[x.site] = bySite[x.site] || []).push(x); });
      Object.keys(bySite).forEach(function (sk) { bySite[sk].forEach(function (x) { put('матка', sk, x.queen || x.samples[0].code, [x]); }); put('пасіка', sk, '', bySite[sk]); });
      put('замовлення', '', '', U);
    }
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + out.join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = R.code + '.csv'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function rdButtons(R) {
    qs('#res-pdf').addEventListener('click', rdPrint);
    qs('#res-csv').addEventListener('click', function () { rdCsv(R); });
  }

  /* Результат за приватним посиланням: без входу, лише результат (без контактів і адрес). Код у частині # не йде в журнали сервера. */
  function resultPage(token) {
    set('<p class="muted">Завантаження…</p>');
    fetch(BMApi.url('/r/' + token), { credentials: 'omit', cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.ok) { set('<h1>Результат</h1><div class="empty">' + esc(d.error || 'Посилання недійсне або відкликане.') + '</div>'); return; }
      set(resultDoc(d.result, { qr: location.origin + location.pathname + '#/r/' + token }) +
        '<div class="btns no-print"><button class="btn primary" id="res-pdf">Зберегти PDF або друкувати</button><button class="btn" id="res-csv">Таблиця CSV</button></div>');
      rdButtons(d.result);
    }).catch(function () { set('<h1>Результат</h1><div class="empty">Немає звʼязку. Спробуйте ще раз.</div>'); });
  }
  /* Той самий документ для працівника: із замовником і адресою (для PDF). QR - якщо в цій вкладці щойно створено посилання. */
  function labDocPage(id) {
    set('<p class="muted">Завантаження…</p>');
    BMApi.get('/orders/' + id + '/result').then(function (d) {
      var tok = sessionStorage.getItem('bm-lt-' + id);
      set('<p class="small no-print"><a href="#/order/' + id + '">← ' + esc(d.result.code) + '</a></p>' +
        (tok ? '' : '<p class="small no-print warn-t">QR для перевірки зʼявиться, коли створите посилання на результат на сторінці замовлення.</p>') +
        resultDoc(d.result, { full: true, qr: tok ? location.origin + location.pathname + '#/r/' + tok : null }) +
        '<div class="btns no-print"><button class="btn primary" id="res-pdf">Зберегти PDF або друкувати</button><button class="btn" id="res-csv">Таблиця CSV</button></div>');
      rdButtons(d.result);
    }).catch(fail);
  }

  /* Блок замовлення лабораторії на його сторінці: клієнт, номер, етикетки, посилання на результат. */
  function labBlock(d) {
    var o = d.order, c = d.can, issued = o.status === 'issued';
    var h = '<div class="card lab-card"><p>Клієнт: <b>' + esc(o.client_name || '') + '</b>' + (o.client_contact ? ' · ' + esc(o.client_contact) : '') + (o.client_origin ? ' · ' + esc(o.client_origin) : '') + '<br><span class="small">' + (o.scientist_name ? 'Виконує: <b>' + esc(o.scientist_name) + '</b>' : 'Виконавця ще не призначено') + '</span></p>' +
      '<div class="tools">' + (issued ? '<a class="lnk" href="#/orders/' + o.id + '/doc">Документ результату</a>' : '<button type="button" class="lnk" id="lab-recode">Змінити номер</button>') + '</div></div>';
    if (c.links || (d.links || []).length) {
      h += '<div class="card lab-card"><h3>Видати результат</h3><p class="small">Клієнтові не треба реєструватися. За посиланням лише результат, без телефону й адреси.</p>' +
        '<div id="lab-newlink"></div>' +
        (d.links || []).map(function (l) { return '<p class="small">' + (l.revoked_at ? '<s>Посилання від ' + esc(fmtDay(l.created_at)) + '</s> · відкликано' :
          'Посилання від ' + esc(fmtDay(l.created_at)) + ' · відкрито ' + l.views + ' р.' + (l.last_view_at ? ', останній ' + esc(fmtDay(l.last_view_at)) : '') +
          (c.links ? ' <button type="button" class="lnk" data-unlink="' + l.id + '">Відкликати</button>' : '')) + '</p>'; }).join('') +
        (c.links ? '<div class="btns"><button class="btn primary" id="lab-link">Створити посилання</button></div>' : '') + '</div>';
    }
    return h;
  }
  function bindLabBlock(d, again) {
    var o = d.order, b;
    if ((b = qs('#lab-recode'))) b.addEventListener('click', function () {
      var v = prompt('Новий номер замовлення. Коди зразків зміняться разом із ним.', o.code); if (!v || v.trim().toUpperCase() === o.code) return;
      BMApi.post('/orders/' + o.id + '/code', { code: v.trim() }).then(function (r) { toast(r.reprint ? 'Номер змінено. Надрукуйте етикетки знову.' : 'Номер змінено.'); again(); }).catch(fail);
    });
    if ((b = qs('#lab-link'))) b.addEventListener('click', function () {
      BMApi.post('/orders/' + o.id + '/link', {}).then(function (r) {
        var url = location.origin + location.pathname + '#/r/' + r.token;
        try { sessionStorage.setItem('bm-lt-' + o.id, r.token); } catch (e) {}   // для QR на документі в цій вкладці; на сервері код не зберігається
        qs('#lab-newlink').innerHTML = '<div class="field"><label for="lab-lu">Нове посилання (показується один раз)</label><input id="lab-lu" readonly value="' + esc(url) + '"></div>' +
          '<div class="btns"><button type="button" class="btn sm" id="lab-lc">Копіювати</button><a class="btn sm" href="#/orders/' + o.id + '/doc">Документ з QR</a></div>';
        var i = qs('#lab-lu'); i.select();
        qs('#lab-lc').addEventListener('click', function () { (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { toast('Скопійовано'); }, function () { i.select(); document.execCommand('copy'); toast('Скопійовано'); }); });
      }).catch(fail);
    });
    qsa('[data-unlink]').forEach(function (x) { x.addEventListener('click', function () {
      if (!confirm('Відкликати посилання? Клієнт більше не відкриє результат за ним.')) return;
      BMApi.post('/orders/' + o.id + '/link/' + x.getAttribute('data-unlink') + '/revoke', {}).then(function () { toast('Відкликано'); again(); }).catch(fail);
    }); });
  }
  /* Вікно поверх сторінки (1.32.0): переносить готовий блок у <dialog> і назад, тож обробники й введене не губляться.
     Esc і «Назад» на телефоні закривають; вікно у вікні не відкриваємо. */
  var OP_DLG = null;
  /* 1.48.0 (Євген, 30.12: «натискаєш і - і виходиш із перегляду точок»): вікно, відкрите з іншого вікна (підказка «і»),
     стає поверх нього, а не закриває його; після закриття людина лишається там, де була. Кнопка «Назад» закриває лише верхнє. */
  var OP_SKIP = 0, OP_BACK = 0;
  function opPop(title, node) {
    var prev = OP_DLG;
    var home = node.parentNode, mark = document.createComment('op');
    home.insertBefore(mark, node);
    var dl = document.createElement('dialog'); dl.className = 'op-dlg';
    var vf = document.getElementById('ver-fix');
    dl.innerHTML = '<div class="op-dlg-h"><b>' + esc(title) + '</b><button type="button" class="btn sm" data-dlgx aria-label="Закрити">✕</button></div><div class="op-dlg-b"></div>';
    qs('.op-dlg-b', dl).appendChild(node); node.hidden = false; if (vf) dl.appendChild(vf.cloneNode(true)).removeAttribute('id'); if (node.tagName === 'DETAILS') node.open = true;
    qsa(':scope > details, :scope > .card > details', node).forEach(function (x) { x.open = true; });
    $view.appendChild(dl); OP_DLG = dl; dl.showModal();
    history.pushState({ dlg: 1 }, '');
    var back = function () {
      if (OP_SKIP) { OP_SKIP--; window.addEventListener('popstate', back, { once: true }); return; }   // це наш власний history.back() після закриття верхнього
      if (OP_DLG === dl) { dl._pop = 1; dl.close(); } else if (dl.isConnected) window.addEventListener('popstate', back, { once: true }); };
    window.addEventListener('popstate', back, { once: true });
    dl.addEventListener('close', function () {
      if (mark.parentNode) { mark.parentNode.insertBefore(node, mark); mark.remove(); node.hidden = true; }
      dl.remove(); if (OP_DLG === dl) OP_DLG = prev && prev.isConnected && prev.open ? prev : null;
      window.removeEventListener('popstate', back);
      if (!dl._pop && history.state && history.state.dlg) { if (OP_DLG) OP_SKIP++; else OP_BACK = 1; history.back(); }
    });
    qs('[data-dlgx]', dl).addEventListener('click', function () { dl.close(); });
    dl.addEventListener('click', function (e) { if (e.target === dl) dl.close(); });
  }
  /* Робоча сторінка замовлення для працівника (1.32.0): шапка в один рядок, ліворуч таблиця зразків, праворуч вибраний зразок
     із вкладками; рідкісне - у «Ще» й вікнах. Перебудовуємо вже готову сторінку: усі кнопки й обробники ті самі. */
  function opLayout(d, id, fi) {
    var o = d.order, c = d.can, fams = d.families || [], v = $view;
    var h1 = qs('h1', v); if (!h1) return;
    var line = h1.nextElementSibling;
    var store = document.createElement('div'); store.className = 'op-store'; store.hidden = true;
    var pops = [];
    var addPop = function (sel, title) { qsa(sel, v).forEach(function (n, i) { if (store.contains(n)) return; n.hidden = true; store.appendChild(n); if (i === 0) pops.push([title, n]); else pops[pops.length - 1].push(n); }); };
    // Шапка
    var prim = c.take ? ['#ord-take', 'Взяти собі'] : c.review ? ['#ord-ok', 'Підтвердити'] : c.issue ? ['#ord-issue', 'Видати'] : c.write ? ['@write', o.status === 'returned' ? 'Виправити висновок' : 'Висновок'] : c.receive ? ['@recv', 'Прийняти зразки'] : null;
    var head = document.createElement('div'); head.className = 'op-head';
    head.innerHTML = '<div class="op-t"><a href="#/orders" class="op-back" aria-label="До дошки">←</a><h1>' + esc(o.code || ('№ ' + o.id)) + '</h1>' +
      '<span class="op-cl">' + esc(o.client_name || '') + '</span><span class="badge ' + (ORD_CLS[o.status] || '') + '">' + esc(d.statuses[o.status] || o.status) + '</span>' +
      (o.sla ? slaHtml(o.sla) : '') + (o.scientist_name ? '<span class="small muted">виконує ' + esc(o.scientist_name) + '</span>' : '') + '</div>' +
      '<div class="op-act">' + (prim ? '<button type="button" class="btn primary sm" id="op-prim">' + prim[1] + '</button>' : '') +
      '<div class="op-more"><button type="button" class="btn sm" id="op-more" aria-haspopup="true" aria-expanded="false">Ще ▾</button><div class="op-menu" id="op-menu" hidden></div></div></div>';
    h1.replaceWith(head); if (line && line.tagName === 'P') line.remove();
    var steps = qs('.ord-steps', v); if (steps) steps.remove();
    var back = qs('p.small > a[href="#/orders"]', v); if (back && back.parentNode.parentNode === v) back.parentNode.remove();
    // У вікна
    addPop('[data-op="facts"], .ord-dates, [data-op="client"]', 'Клієнт і дані');
    addPop('[data-op="assign"]', 'Виконавець'); addPop('.ord-sched', 'Строк і план'); addPop('[data-op="plan"]', 'Виїзд');
    addPop('.ord-folder', 'Папка з фото'); addPop('[data-op="fams"]', fams.length > 1 ? 'Склад і етикетки' : 'Зразок і етикетки');
    addPop('#ord-docs', 'Документи'); addPop('.ord-hist', 'Історія і звіт для перевірки');
    addPop('[data-op="revise"]', 'Нова версія висновку'); addPop('[data-op="repeat"]', 'Повторне дослідження');
    addPop('[data-op="release"]', 'Відмовитися'); addPop('[data-op="cancel"]', 'Скасувати замовлення');
    var take = qs('[data-op="take"]', v); if (take) { take.hidden = true; store.appendChild(take); }
    var tabs = qs('.ord-famtabs', v); if (tabs) tabs.remove();
    v.appendChild(store);
    var menu = qs('#op-menu', head);
    menu.innerHTML = pops.map(function (p, i) { return '<button type="button" data-opp="' + i + '">' + esc(p[0]) + '</button>'; }).join('');
    qs('#op-more', head).addEventListener('click', function (e) { e.stopPropagation(); menu.hidden = !menu.hidden; this.setAttribute('aria-expanded', String(!menu.hidden)); });
    document.addEventListener('click', function () { menu.hidden = true; }, { once: true });
    qsa('[data-opp]', menu).forEach(function (b) { b.addEventListener('click', function () {
      var p = pops[+b.getAttribute('data-opp')], box = document.createElement('div'); menu.hidden = true;
      // кілька вузлів одного вікна - разом
      p.slice(1).forEach(function (n) { box.appendChild(n); n.hidden = false; }); store.appendChild(box);
      opPop(p[0], box);
    }); });
    // Сітка: таблиця зразків + панель вибраного
    var meas = qs('#ord-meas', v), ft = qsa('[data-op="ftable"]', v), wr = qs('[data-op="write"]', v);
    if (fams.length) {
      var solo = !(meas || ft.length || wr);   // до взяття в роботу: лише таблиця зразків на всю ширину
      var grid = document.createElement('div'); grid.className = 'op-grid' + (solo ? ' op-solo' : S.opOne ? ' op-one' : '');
      var me = S.me && S.me.id;
      var rows = fams.map(function (f, i) {
        var who = f.sci_id ? f.sci_name : o.scientist_name, r = f.received || {};
        return '<tr class="' + (i === fi ? 'on' : '') + '" data-opr="' + i + '"><th><button type="button" class="linkish" data-opr="' + i + '">' + (o.source === 'lab' ? o.id + '-' + f.sort : '№ ' + esc(f.colony || f.code)) + '</button></th>' +
          '<td>' + esc(f.mark || f.colony || '') + (f.apiary ? '<br><span class="small muted">' + esc(f.apiary) + '</span>' : '') + '</td>' +
          '<td class="small">' + esc(f.queen_ref || '') + '</td>' +
          '<td class="small">' + (who ? '<span class="ob-ex">' + esc(initials(who)) + '</span>' : '–') + '</td>' +
          '<td class="num' + (f.n_wings >= 30 ? ' ok-t' : '') + '">' + (f.n_wings || 0) + '</td><td class="num">' + (f.n_prob || 0) + '</td>' +
          '<td class="small">' + (r.fit === 'no' ? '<span class="sla-late">непридатний</span>' : f.ok_by ? '<span class="ok-t">✓ ' + esc((f.ok_name || '').split(/\s+/)[0]) + '</span>' : f.n_wings >= 30 ? 'готово' : '') + '</td></tr>';
      }).join('');
      var cur = fams[fi] || {};
      var tabsDef = [['meas', 'Виміри', meas], ['ft', 'Таблиця', ft.length ? ft : null], ['wr', 'Висновок', wr]].filter(function (t) { return t[2]; });
      var tab = (S.opTab && tabsDef.some(function (t) { return t[0] === S.opTab; })) ? S.opTab : (tabsDef[0] || [''])[0];
      grid.innerHTML = solo ? '<section class="op-list"><div class="op-lh"><b>Зразки: ' + fams.length + '</b> <span class="small muted">крил з точками / хоботків</span></div><div class="op-tw"><table class="tbl op-st"><thead><tr><th>Код</th><th>Напис</th><th>Матка</th><th>Хто</th><th class="num">Крил</th><th class="num">Хоб.</th><th>Стан</th></tr></thead><tbody>' + rows.replace(/ class="on"/, '') + '</tbody></table></div></section>' : '<section class="op-list"><div class="op-lh"><b>Зразки: ' + fams.length + '</b> <span class="small muted">крил з точками / хоботків</span></div><div class="op-tw"><table class="tbl op-st"><thead><tr><th>Код</th><th>Напис</th><th>Матка</th><th>Хто</th><th class="num">Крил</th><th class="num">Хоб.</th><th>Стан</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>' +
        '<section class="op-panel"><div class="op-ph"><button type="button" class="btn sm op-bk" id="op-bk">← Зразки</button><b>' + esc(o.source === 'lab' ? o.id + '-' + cur.sort : '№ ' + (cur.colony || '')) + '</b> <span class="small muted">' + esc(cur.mark || cur.code || '') + '</span>' + famWho(d, cur) +
        '<span class="op-nav"><button type="button" class="btn sm" data-opn="-1"' + (fi <= 0 ? ' disabled' : '') + ' aria-label="Попередній зразок">‹</button><button type="button" class="btn sm" data-opn="1"' + (fi >= fams.length - 1 ? ' disabled' : '') + ' aria-label="Наступний зразок">Наступний ›</button></span></div>' +
        '<div class="op-tabs" role="tablist">' + tabsDef.map(function (t) { return '<button type="button" role="tab" class="ob-tab' + (t[0] === tab ? ' on' : '') + '" aria-selected="' + (t[0] === tab) + '" data-opt="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div><div class="op-body"></div></section>';
      var anchor = meas || ft[0] || wr || store; anchor.parentNode.insertBefore(grid, anchor);
      if (solo) { qsa('tr[data-opr], [data-opr]', grid).forEach(function (el) { el.style.cursor = 'default'; }); grid = null; }
    }
    if (grid) {
      var body = qs('.op-body', grid);
      tabsDef.forEach(function (t) { var box = document.createElement('div'); box.setAttribute('data-optb', t[0]); box.hidden = t[0] !== tab; [].concat(t[2]).forEach(function (n) { box.appendChild(n); }); body.appendChild(box); });
      var pick = function (i) { S.ordFam = S.ordFam || {}; S.ordFam[id] = i; S.opOne = window.innerWidth < 1000; orderPage(id); };
      qsa('[data-opr]', grid).forEach(function (el) { el.addEventListener('click', function (e) { e.stopPropagation(); pick(+el.getAttribute('data-opr')); }); });
      qsa('[data-opn]', grid).forEach(function (b) { b.addEventListener('click', function () { pick(fi + +b.getAttribute('data-opn')); }); });
      qs('#op-bk', grid).addEventListener('click', function () { S.opOne = false; grid.classList.remove('op-one'); });
      qsa('[data-opt]', grid).forEach(function (b) { b.addEventListener('click', function () { S.opTab = b.getAttribute('data-opt');
        qsa('[data-opt]', grid).forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
        qsa('[data-optb]', grid).forEach(function (x) { x.hidden = x.getAttribute('data-optb') !== S.opTab; }); }); });
      // famWho у шапці панелі - ті самі обробники, що й у списку
      qsa('[data-fsci]', grid).forEach(function (x) { x.addEventListener('change', function () { BMApi.post('/orders/' + id + '/family/' + x.getAttribute('data-fsci') + '/assign', { scientist_id: +x.value || 0 }).then(function () { toast('Виконавця зразка змінено'); orderPage(id); }).catch(fail); }); });
      qsa('[data-ftake]', grid).forEach(function (x) { x.addEventListener('click', function () { BMApi.post('/orders/' + id + '/family/' + x.getAttribute('data-ftake') + '/assign', { scientist_id: S.me.id }).then(function () { toast('Зразок ваш'); orderPage(id); }).catch(fail); }); });
      qsa('[data-fgive]', grid).forEach(function (x) { x.addEventListener('click', function () { BMApi.post('/orders/' + id + '/family/' + x.getAttribute('data-fgive') + '/assign', { scientist_id: 0 }).then(function () { toast('Зразок повернуто головному'); orderPage(id); }).catch(fail); }); });
    }
    var pb = qs('#op-prim', head);
    if (pb) pb.addEventListener('click', function () {
      if (prim[0] === '@write') { var t = qs('[data-opt="wr"]'); if (t) t.click(); var ta = qs('#ord-text'); if (ta) { ta.scrollIntoView({ block: 'center' }); ta.focus(); } return; }
      if (prim[0] === '@recv') { var rv = qs('#ord-recv'); if (rv) { rv.closest('details').open = true; rv.scrollIntoView({ block: 'center' }); } return; }
      var b = qs(prim[0]); if (b) b.click(); else { var tk = qs('[data-op="take"] button'); if (tk) tk.click(); }
    });
  }
  function orderPage(id) {
    set('<p class="muted">Завантаження…</p>');
    BMApi.get('/orders/' + id).then(function (d) {
      var o = d.order, c = d.can, st = d.statuses, staff = o.client_name !== undefined, fams = d.families || [];
      var fi = Math.min((S.ordFam || {})[id] || 0, Math.max(0, fams.length - 1)), fam = fams[fi] || {};
      var h = '<p class="small"><a href="' + (isStaff() ? '#/orders' : '#/cabinet') + '">← ' + (isStaff() ? 'Замовлення' : 'Кабінет') + '</a></p>' +
        '<h1>' + (o.source === 'lab' ? 'Замовлення ' : 'Дослідження ') + esc(o.code || ('№ ' + o.id)) + '</h1><p><span class="badge ' + (ORD_CLS[o.status] || '') + '">' + esc(st[o.status]) + '</span> ' +
        '<span class="small muted">' + (o.sample ? 'проба <a href="#/sample/' + o.sample.id + '">' + esc(o.sample.code) + '</a>' : 'пробу видалено') + ' · замовлено ' + esc(fmtDay(o.created_at)) + ' · ' + esc(o.kind_name || '') + '</span></p>' +
        orderSteps(o.status, o.kind) + '<div data-op="facts">' + orderFacts(o) + '</div>' +
        // Дати й строк (1.31.0), київський час; строк бачать лише працівники.
        (staff ? '<p class="small ord-dates">Створено ' + esc(kyivWhen(o.created_at)) + (o.accepted_at ? ' · прийнято ' + esc(kyivWhen(o.accepted_at)) : '') +
          ' · змінено ' + esc(kyivWhen(o.updated_at)) + (o.last_by ? ' (' + esc(o.last_by) + ')' : '') +
          (o.plan_from ? ' · почати з ' + esc(fmtDay(o.plan_from)) : '') + (o.sla ? ' · ' + slaHtml(o.sla) + (o.sla_hours ? ' <span class="muted">(свій строк ' + o.sla_hours + ' год)</span>' : '') : '') + '</p>' : '') +
        (d.prev ? '<p class="small">Повторне дослідження до <a href="#/order/' + d.prev.id + '">' + esc(d.prev.code) + '</a>: у висновку буде порівняння з ним.</p>' : '') +
        ((d.next || []).length ? '<p class="small">Повторні дослідження: ' + d.next.map(function (n) { return '<a href="#/order/' + n.id + '">' + esc(n.code) + '</a>'; }).join(', ') + '</p>' : '') +
        '<div data-op="fams">' + ordFamilies(d) + '</div>' + (o.source === 'lab' && staff ? '<div data-op="client">' + labBlock(d) + '</div>' : '') +
        (staff && o.source !== 'lab' ? '<p class="small" data-op="client">Клієнт: <b>' + esc(o.client_name || '') + '</b>' + (o.scientist_name ? ' · виконує: <b>' + esc(o.scientist_name) + '</b>' : ' · виконавця ще не призначено') + '</p>' : '') +
        (o.note ? '<p class="small" data-op="client">Побажання клієнта: «' + esc(o.note) + '»</p>' : '');
      if (!staff) h += '<p class="small muted">' + esc({ ordered: o.kind === 'visit' ? 'Замовлення прийнято. Кафедра звʼяжеться з вами, щоб домовитися про виїзд.' : o.kind === 'post' ? 'Замовлення прийнято. Чекаємо на ваші зразки бджіл. ' + SAMPLE_TIP_CLIENT : 'Замовлення прийнято. Незабаром його візьме в роботу науковець.',
        visit_planned: 'Виїзд на пасіку заплановано, дата вище.', received: 'Бджіл отримано. Незабаром почнеться дослідження.',
        unfit: 'На жаль, зразок не придатний для дослідження, причина вище. Можна надіслати бджіл ще раз або скасувати замовлення.',
        in_work: 'Науковець досліджує бджіл і готує висновок.',
        returned: 'Висновок доопрацьовують.', review: 'Висновок готовий і чекає на підтвердження керівника.', approved: 'Висновок підтверджено, незабаром він зʼявиться тут.',
        issued: 'Висновок готовий, він нижче.', cancelled: 'Замовлення скасовано.' }[o.status] || '') + '</p>';
      if (o.return_note && (c.write || staff)) h += '<div class="callout">' + (o.status === 'returned' ? 'Повернуто на виправлення: ' : 'Причина нової версії: ') + esc(o.return_note) + '</div>';
      if (c.plan) h += '<div class="card" data-op="plan"><h3>' + (o.visit ? 'Перенести виїзд' : 'Запланувати виїзд на пасіку') + '</h3>' +
        '<div class="field"><label for="ord-vdate">Дата виїзду</label><input id="ord-vdate" type="date" value="' + esc((o.visit || {}).date || '') + '"></div>' +
        '<div class="field"><label for="ord-vwho">Хто їде</label><input id="ord-vwho" maxlength="200" value="' + esc((o.visit || {}).who || '') + '"></div>' +
        '<div class="field"><label for="ord-vnote">Примітка для клієнта (необовʼязково)</label><input id="ord-vnote" maxlength="1000"></div>' +
        '<button class="btn primary" id="ord-plan">' + (o.visit ? 'Перенести' : 'Запланувати') + '</button><p class="small muted">Клієнт побачить дату й примітку.</p></div>';
      if (c.receive) h += '<details class="card"' + (o.status === 'visit_planned' || (o.kind === 'post' && o.status === 'ordered') ? ' open' : '') + '><summary><b>' + (o.kind === 'visit' ? 'Бджіл відібрано' : 'Зразки отримано') + '</b></summary>' +
        '<div class="field"><label for="ord-rdate">Дата</label><input id="ord-rdate" type="date" value="' + esc(localDay()) + '"></div>' +
        '<div class="field"><label for="ord-rby">' + (o.kind === 'visit' ? 'Хто відібрав' : 'Хто прийняв') + '</label><input id="ord-rby" maxlength="200" value="' + esc(S.me.name || '') + '"></div>' +
        (fams.length > 1 ? '<div class="field"><label>По кожній сімʼї: вулик і скільки бджіл</label>' + fams.map(function (f) {
            return '<div class="ord-rfam"><b>№ ' + esc(f.colony || '') + '</b><input data-rhive="' + f.sample_id + '" maxlength="200" placeholder="вулик" aria-label="Вулик, сімʼя ' + esc(f.colony || '') + '">' +
              '<input data-rn="' + f.sample_id + '" type="number" min="0" max="5000" placeholder="бджіл" aria-label="Бджіл, сімʼя ' + esc(f.colony || '') + '"></div>'; }).join('') +
            '<div class="help">За методикою досліджують щонайменше 30 бджіл із сімʼї.</div></div>'
          : '<div class="field"><label for="ord-rhive">Вулик і сімʼя</label><input id="ord-rhive" maxlength="200" placeholder="наприклад, вулик 15, сімʼя 15"></div>' +
            '<div class="field"><label for="ord-rn">Скільки бджіл</label><input id="ord-rn" type="number" min="0" max="5000"><div class="help">За методикою досліджують щонайменше 30 бджіл із сімʼї.</div></div>') +
        '<div class="field"><label>Чи придатні для дослідження</label><label class="check"><input type="radio" name="ord-fit" value="yes" checked> так</label><label class="check"><input type="radio" name="ord-fit" value="no"> ні: зіпсовані, замало чи інша причина</label></div>' +
        '<div class="field"><label for="ord-rnote">Примітка</label><textarea id="ord-rnote" maxlength="1000"></textarea><div class="help">Якщо непридатні, напишіть чому: клієнт побачить це пояснення.</div></div>' +
        '<button class="btn primary" id="ord-recv">Зберегти</button></details>';
      if (c.take && !c.assign) h += '<div class="card" data-op="take"><h3>Без виконавця</h3><p class="small">Можна взяти це дослідження собі.</p><button class="btn primary" id="ord-take">Взяти собі</button></div>';
      if (c.write && o.status === 'in_work') h += '<details class="small ord-rel" data-op="release"><summary>Не можу виконати</summary><p>Замовлення знову стане вільним, виміри лишаться.</p><button class="btn sm" id="ord-release">Відмовитися від дослідження</button></details>';
      if (c.assign) h += '<div class="card" data-op="assign"><h3>' + (o.scientist_id ? 'Змінити виконавця' : 'Призначити виконавця') + '</h3><div class="field"><label for="ord-sci">Хто виконує</label><select id="ord-sci">' +
        '<option value="">Оберіть…</option>' + (d.scientists || []).map(function (x) { return '<option value="' + x.id + '"' + (x.id == o.scientist_id ? ' selected' : '') + '>' + esc(x.name || ('№ ' + x.id)) + ' (' + esc(x.role_name) + ')</option>'; }).join('') +
        '</select><div class="help">Хто виконує, той не підтверджує: підтвердить інший керівник або адміністратор.</div></div><div class="btns"><button class="btn primary" id="ord-assign">Призначити</button>' +
        ((d.scientists || []).some(function (x) { return x.me && x.id != o.scientist_id; }) ? '<button class="btn" id="ord-self">Призначити себе</button>' : '') + '</div></div>';
      if (c.schedule) h += '<details class="card ord-sched"><summary><b>Строк і план</b> <span class="small muted">' + (o.plan_from ? 'почати з ' + esc(fmtDay(o.plan_from)) : 'почати одразу') + ' · ' + (o.sla_hours || o.sla_default) + ' роб. год</span></summary>' +
        '<div class="g2"><div class="field"><label for="sc-plan">Почати роботу</label><input id="sc-plan" type="date" value="' + esc(o.plan_from || '') + '"><div class="help" id="sc-week"></div></div>' +
        '<div class="field"><label for="sc-h">Строк, робочих годин</label><input id="sc-h" type="number" min="1" max="2000" inputmode="numeric" placeholder="' + o.sla_default + '" value="' + (o.sla_hours || '') + '"><div class="help">Порожньо - як для всіх (' + o.sla_default + ').</div></div></div>' +
        '<div class="field"><label for="sc-why">Причина іншого строку</label><input id="sc-why" maxlength="300" placeholder="наприклад, 10 зразків"></div>' +
        '<button type="button" class="btn sm" id="sc-save">Зберегти</button><p class="small muted">Строк рахується від дати «Почати роботу», якщо вона пізніше прийому. Зміни йдуть в історію.</p></details>';
      if (staff && o.status !== 'cancelled') h += '<details class="card ord-folder"' + (o.photo_folder ? '' : ' open') + '><summary><b>Папка з фото</b> ' +
        (o.photo_folder ? '<a href="' + esc(o.photo_folder) + '" target="_blank" rel="noopener noreferrer">відкрити</a>' : '<span class="small muted">не вказано</span>') + '</summary>' +
        '<p class="small">Оригінали фото сайт не зберігає. Покладіть їх у хмару в папку з назвою <b>' + esc(o.code || '') + '</b> і вставте сюди посилання. Видно лише команді, клієнт не бачить.</p>' +
        '<div class="field"><input id="ord-folder" type="url" inputmode="url" placeholder="https://drive.google.com/..." value="' + esc(o.photo_folder || '') + '"></div>' +
        '<button type="button" class="btn sm" id="ord-folder-save">Зберегти посилання</button></details>';
      if (fams.length > 1 && (fam.measure || fam.table)) h += '<div class="ord-famtabs" role="tablist" aria-label="Сімʼя">' + fams.map(function (f, i) {
          return '<button type="button" role="tab" aria-selected="' + (i === fi) + '" class="chip' + (i === fi ? ' on' : '') + '" data-fam="' + i + '">Сімʼя № ' + esc(f.colony || '') + '</button>'; }).join('') + '</div>';
      if (fam.measure) h += '<div id="ord-meas"></div>';
      if (fam.table && staff) h += '<div class="card" data-op="ftable"><h3>Таблиця висновку' + (fams.length > 1 ? ', сімʼя № ' + esc(fam.colony || '') : '') + '</h3>' +
        ordTable(fam.table, c.write, d.prev && d.prev.by_colony ? d.prev.by_colony[fam.colony_id] : null, d.prev && d.prev.code) +
        (c.write ? '<div class="btns"><button type="button" class="btn sm" id="ord-tpl">Вставити заготовку тексту</button></div>' : '') + '</div>';
      if (!fam.table && d.summary && (c.write || o.status === 'review') && staff) {
        var sm = d.summary;
        h += '<div class="card" data-op="ftable"><h3>Показники проби зараз</h3><p class="small">Крил: <b>' + (sm.n_wings || 0) + '</b>' + (sm.ci_goetze_mean != null ? ' · КІ (Гетце): <b>' + fmt(sm.ci_goetze_mean, 2) + '</b>' : '') +
          (sm.ci_goetze_mean != null ? ' · КІ: <b>' + fmt(sm.ci_goetze_mean, 2) + '</b>' + pctTxt(sm.ci_alpatov_mean) : sm.ci_alpatov_mean != null ? ' · КІ (Алпатов): <b>' + fmt(sm.ci_alpatov_mean, 1) + ' %</b>' : '') + '</p><p class="small"><a href="#/sample/' + (o.sample ? o.sample.id : 0) + '">Відкрити пробу: фото крил і точки</a></p></div>';
      }
      if (c.write) h += '<div class="card" data-op="write"><h3>Висновок, версія ' + o.ver + '</h3><div class="field"><label for="ord-text">Текст висновку</label><textarea id="ord-text" rows="8" maxlength="20000">' + esc(o.text || '') + '</textarea>' +
        '<div class="help">Що виміряно, з якими нормами порівняно і до якої раси проба найближча. Не пишіть, що висновок відповідає наказу № 234/2015: для цього потрібні 30 бджіл і виміри під мікроскопом.</div></div>' +
        // Видача частинами (1.28.0): кілька зразків - можна надіслати готові, решту видати наступною версією.
        (fams.length > 1 ? '<fieldset class="ord-ready"><legend><b>Які зразки видати зараз</b></legend><p class="small muted">Решту видасте пізніше наступною версією.</p>' + fams.map(function (f) {
          var on = !o.ready || o.ready.indexOf(+f.sample_id) >= 0;
          return '<label class="check"><input type="checkbox" data-ready="' + f.sample_id + '"' + (on ? ' checked' : '') + '> ' + esc(f.code) + (f.mark ? ' <span class="small muted">' + esc(f.mark) + '</span>' : f.colony ? ' <span class="small muted">сімʼя № ' + esc(f.colony) + '</span>' : '') + '</label>'; }).join('') + '</fieldset>' : '') +
        '<div class="btns"><button class="btn" id="ord-save">Зберегти чернетку</button><button class="btn primary" id="ord-submit">Надіслати на підтвердження</button></div></div>';
      if (o.status === 'review' && staff && o.text != null) h += '<div class="card"><h3>Висновок на підтвердженні, версія ' + o.ver + '</h3>' + (o.ready ? '<p class="callout small">Частина: зразків ' + o.ready.length + ' з ' + fams.length + '. Решта буде в наступній версії.</p>' : '') + '<div class="ord-text">' + esc(o.text).replace(/\n/g, '<br>') + '</div></div>';
      if (d.own_work) h += '<div class="callout">Це ваша власна робота: її підтверджує інший керівник або адміністратор.</div>';
      var gaps = ordGaps(fams);
      if (c.review) h += '<div class="card"><h3>Рішення керівника</h3>' + (gaps.length ? '<div class="callout">Зверніть увагу: ' + esc(gaps.join('; ')) + '.</div>' : '')+ '<div class="field"><label for="ord-rnote">Пояснення, якщо повертаєте</label><textarea id="ord-rnote" maxlength="1000"></textarea></div>' +
        '<div class="btns"><button class="btn primary" id="ord-ok">Підтвердити</button><button class="btn danger" id="ord-back">Повернути на виправлення</button></div>' +
        '<p class="small muted">Після підтвердження текст цієї версії вже не змінюється. Виправити можна лише новою версією.</p></div>';
      if (c.issue) h += '<div class="card"><h3>Видати клієнту</h3><p class="small">Висновок зʼявиться в кабінеті клієнта.</p><button class="btn primary" id="ord-issue">Видати</button></div>';
      h += (d.versions || []).map(function (v) { return orderDoc(v, d.disclaimer, o); }).join('');
      var lastV = (d.versions || [])[0], partV = lastV && lastV.snapshot && lastV.snapshot.part;
      if (c.revise && partV) h += '<div class="card"><h3>Видано частину: зразків ' + partV.n + ' з ' + partV.total + '</h3><p class="small">Коли решта буде готова, продовжіть: виміри збережено, нова версія охопить і ці зразки, і нові.</p><button class="btn primary" id="ord-next">Продовжити з рештою зразків</button></div>';
      if (c.revise) h += '<details class="card" data-op="revise"><summary>Потрібно виправити підтверджений висновок</summary><div class="field"><label for="ord-why">Чому потрібна нова версія</label><textarea id="ord-why" maxlength="1000"></textarea></div>' +
        '<button class="btn" id="ord-revise">Почати нову версію</button><p class="small muted">Попередня версія лишиться як є. Нова знову пройде підтвердження.</p></details>';
      if (c.repeat) h += '<details class="card" data-op="repeat"><summary><b>Замовити повторне дослідження</b> <span class="small muted">тих самих сімей</span></summary>' +
        '<p class="small">Для кожної сімʼї буде нова проба, а попередній висновок лишиться як є. У новому висновку буде порівняння з ' + esc(o.code || '') + '.</p>' +
        '<div class="field"><label class="check"><input type="radio" name="rp-kind" value="visit" checked> Приїдьте на пасіку</label><label class="check"><input type="radio" name="rp-kind" value="post"> Надішлю поштою</label></div>' +
        '<div class="field"><label for="rp-addr">Адреса пасіки (для виїзду)</label><input id="rp-addr" maxlength="300" value="' + esc((o.request || {}).address || '') + '"></div>' +
        '<div class="field"><label for="rp-cont">Телефон (для виїзду)</label><input id="rp-cont" type="tel" maxlength="200" value="' + esc((o.request || {}).contact || '') + '"></div>' +
        '<div class="field"><label for="rp-note">Що вас цікавить (необовʼязково)</label><textarea id="rp-note" maxlength="1000"></textarea></div>' +
        '<button class="btn primary" id="rp-make">Замовити повторне</button><p class="small muted">Повтор за фото: створіть нову пробу в сімʼї, додайте фото й у замовленні вкажіть номер ' + esc(o.code || '') + '.</p></details>';
      if (c.cancel) h += '<div class="btns" data-op="cancel"><button class="btn danger sm" id="ord-cancel">Скасувати замовлення</button></div>';
      if (c.delete) h += '<div class="btns" data-op="cancel"><button class="btn danger sm" id="ord-del">Видалити замовлення</button></div><p class="small muted">Наприклад, тестове. Замовлення зникне разом з історією, у журналі адмінки лишиться запис.</p>';
      if (o.status !== 'cancelled') h += '<div id="ord-docs"></div>';
      h += '<details class="card ord-hist"><summary><b>Історія</b> <span class="small muted">' + d.log.length + ' ' + plural(d.log.length, 'запис', 'записи', 'записів') + '</span></summary>' +
        (staff ? '<p class="small"><a href="' + BMApi.base + 'api/orders/' + id + '/audit" download>Звіт для перевірки (CSV)</a>: історія, версії, зразки, хто міряв і підтвердив. Записи не змінюються й не видаляються.</p>' : '') + '<ul class="ord-log">' + d.log.map(function (l) {
        return '<li><span class="small muted">' + esc(fmtWhen(l.created_at)) + '</span> ' + esc(ORD_ACT[l.action] || l.action) + (l.name ? ' · ' + esc(l.name) + (l.role_name ? ' (' + esc(l.role_name) + ')' : '') : '') +
          (l.note ? '<div class="small">' + esc(l.note) + '</div>' : '') + '</li>'; }).join('') + '</ul></details>';
      set(h);
      if (qs('#ord-docs')) ordDocs(d, qs('#ord-docs'));
      if (fam.measure) measureBlock(qs('#ord-meas'), { measure: fam.measure, order: { sample: { id: fam.sample_id } } }, id, fam.sample_id);
      if (staff) opLayout(d, id, fi);
      qsa('[data-fam]').forEach(function (b) { b.addEventListener('click', function () { S.ordFam = S.ordFam || {}; S.ordFam[id] = +b.getAttribute('data-fam'); orderPage(id); }); });
      var rs = qs('#ord-race'); if (rs) rs.addEventListener('change', function () { BMApi.post('/orders/' + id + '/compare', { sample_id: fam.sample_id, race: rs.value }).then(function () { orderPage(id); }).catch(fail); });
      var fa = qs('#fam-add'); if (fa) fa.addEventListener('click', function () { var v = qs('#fam-col').value; if (!v) { toast('Оберіть сімʼю', true); return; }
        BMApi.post('/orders/' + id + '/family', { colony_id: +v }).then(function () { toast('Сімʼю додано'); orderPage(id); }).catch(fail); });
      qsa('[data-famdel]').forEach(function (b) { b.addEventListener('click', function () { if (!confirm('Прибрати цю сімʼю з дослідження?')) return;
        BMApi.post('/orders/' + id + '/family/' + b.getAttribute('data-famdel') + '/remove', {}).then(function () { toast('Сімʼю прибрано'); S.ordFam = {}; orderPage(id); }).catch(fail); }); });
      var rpm = qs('#rp-make'); if (rpm) rpm.addEventListener('click', function () {
        rpm.disabled = true;
        BMApi.post('/orders/' + id + '/repeat', { kind: qs('[name=rp-kind]:checked').value, address: qs('#rp-addr').value, contact: qs('#rp-cont').value, note: qs('#rp-note').value })
          .then(function (r) { toast('Повторне дослідження замовлено'); location.hash = '#/order/' + r.id; }).catch(function (e) { rpm.disabled = false; fail(e); }); });
      var tp = qs('#ord-tpl'); if (tp) tp.addEventListener('click', function () {
        var ta = qs('#ord-text'); if (!ta) return;
        if (ta.value.trim() && !confirm('Замінити поточний текст заготовкою?')) return;
        ta.value = fams.length > 1 ? fams.map(function (f) { return f.table ? 'Сімʼя № ' + (f.colony || '') + '. ' + ordTemplate(f.table, o) : ''; }).join('\n\n') : ordTemplate(fam.table, o); ta.focus(); ta.scrollIntoView({ block: 'center' });
      });
      var go = function (path, body, msg) { return BMApi.post('/orders/' + id + path, body || {}).then(function () { toast(msg); orderPage(id); return true; }).catch(function (e) { fail(e); return false; }); };
      var b;
      if ((b = qs('#sc-save'))) b.addEventListener('click', function () { go('/schedule', { plan_from: qs('#sc-plan').value, sla_hours: qs('#sc-h').value, reason: qs('#sc-why').value }, 'Збережено'); });
      var scp = qs('#sc-plan'), scw = function () {
        // Скільки вже заплановано на той тиждень і в кого - щоб не перевантажити одну людину.
        var v = scp.value, el = qs('#sc-week'); if (!v) { el.textContent = ''; return; }
        var dt = new Date(v + 'T12:00:00'), mon = new Date(dt); mon.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
        var sun = new Date(mon); sun.setDate(mon.getDate() + 6), iso = function (x) { return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
        var wk = (d.planned || []).filter(function (p) { return p.plan_from >= iso(mon) && p.plan_from <= iso(sun); }), by = {};
        wk.forEach(function (p) { var k = p.who || 'без виконавця'; by[k] = (by[k] || 0) + 1; });
        el.textContent = wk.length ? 'На цей тиждень уже заплановано ' + wk.length + ': ' + Object.keys(by).map(function (k) { return k.split(/\s+/)[0] + ' ' + by[k]; }).join(', ') + '.' : 'На цей тиждень ще нічого не заплановано.';
      };
      if (scp) { scp.addEventListener('change', scw); scw(); }
      qsa('[data-fsci]').forEach(function (x) { x.addEventListener('change', function () { go('/family/' + x.getAttribute('data-fsci') + '/assign', { scientist_id: +x.value || 0 }, 'Виконавця зразка змінено'); }); });
      qsa('[data-ftake]').forEach(function (x) { x.addEventListener('click', function () { go('/family/' + x.getAttribute('data-ftake') + '/assign', { scientist_id: S.me.id }, 'Зразок ваш'); }); });
      qsa('[data-fgive]').forEach(function (x) { x.addEventListener('click', function () { go('/family/' + x.getAttribute('data-fgive') + '/assign', { scientist_id: 0 }, 'Зразок повернуто головному'); }); });
      if ((b = qs('#ord-folder-save'))) b.addEventListener('click', function () { go('/folder', { url: qs('#ord-folder').value.trim() }, 'Посилання збережено'); });
      if ((b = qs('#ord-plan'))) b.addEventListener('click', function () { go('/plan', { date: qs('#ord-vdate').value, who: qs('#ord-vwho').value, note: qs('#ord-vnote').value }, 'Виїзд заплановано'); });
      if ((b = qs('#ord-recv'))) b.addEventListener('click', function () { var fit = qs('[name=ord-fit]:checked').value;
        if (fit === 'no' && !confirm('Позначити зразок непридатним? Клієнт побачить пояснення.')) return;
        var nn = fams.length > 1 ? fams.map(function (f) { return +qs('[data-rn="' + f.sample_id + '"]').value || 0; }) : [+qs('#ord-rn').value || 0];
        if (fit === 'yes' && nn.some(function (n) { return n < 30; }) && !confirm('Менше 30 бджіл із сімʼї: за методикою 09 (6.2.1) це замало, результат буде орієнтовним. Все одно прийняти?')) return;
        var body = { date: qs('#ord-rdate').value, by: qs('#ord-rby').value, fit: fit, note: qs('#ord-rnote').value };
        if (fams.length > 1) body.families = fams.map(function (f) { return { sample_id: f.sample_id, hive: qs('[data-rhive="' + f.sample_id + '"]').value, n_bees: qs('[data-rn="' + f.sample_id + '"]').value }; });
        else { body.hive = qs('#ord-rhive').value; body.n_bees = qs('#ord-rn').value; }
        go('/receive', body, fit === 'yes' ? 'Зразок прийнято' : 'Позначено непридатним'); });
      if ((b = qs('#ord-take'))) b.addEventListener('click', function () { go('/assign', { scientist_id: S.me.id }, 'Ви виконавець'); });
      if ((b = qs('#ord-release'))) b.addEventListener('click', function () { if (confirm('Відмовитися від цього дослідження? Його зможе взяти інший.')) go('/release', {}, 'Ви більше не виконавець'); });
      if ((b = qs('#ord-self'))) b.addEventListener('click', function () { var m = (d.scientists || []).filter(function (x) { return x.me; })[0]; if (m) go('/assign', { scientist_id: +m.id }, 'Ви виконавець'); });
      if ((b = qs('#ord-assign'))) b.addEventListener('click', function () { var v = qs('#ord-sci').value; if (!v) { toast('Оберіть виконавця', true); return; } go('/assign', { scientist_id: +v }, 'Призначено'); });
      if ((b = qs('#ord-save'))) b.addEventListener('click', function () { go('/draft', { text: qs('#ord-text').value }, 'Чернетку збережено').then(dropDraft); });
      // Текст висновку зберігається на пристрої під час введення: якщо звʼязок зник чи сторінка закрилася, він не пропаде.
      var dKey = 'bm-ordtext-' + id + '-' + o.ver, dropDraft = function (ok) { if (ok === false) return; try { localStorage.removeItem(dKey); } catch (e) {} }, ta0 = qs('#ord-text');
      if (ta0) {
        var kept = null; try { kept = localStorage.getItem(dKey); } catch (e) {}
        if (kept && kept !== (o.text || '')) { ta0.value = kept; ta0.insertAdjacentHTML('beforebegin', '<p class="callout small">Відновлено текст, який ви ще не зберегли на сайті. Натисніть «Зберегти чернетку».</p>'); }
        ta0.addEventListener('input', function () { try { localStorage.setItem(dKey, ta0.value); } catch (e) {} });
      }
      if ((b = qs('#ord-submit'))) b.addEventListener('click', function () { if (confirm((gaps.length ? 'Ще не все за методикою: ' + gaps.join('; ') + '.\n\n' : '') + 'Надіслати висновок на підтвердження? Поки керівник дивиться, змінити текст не вийде.')) go('/submit', Object.assign({ text: qs('#ord-text').value }, qsa('[data-ready]').length ? { ready: qsa('[data-ready]').filter(function (x) { return x.checked; }).map(function (x) { return +x.getAttribute('data-ready'); }) } : {}), 'Надіслано на підтвердження').then(dropDraft); });
      if ((b = qs('#ord-next'))) b.addEventListener('click', function () { go('/revise', { note: 'Наступна частина зразків' }, 'Розпочато наступну частину'); });
      // Підтвердження за зразками (1.31.0): одна кнопка підтверджує все чуже; якщо ще щось чекає іншої людини - кажемо що.
      var okGo = function (body) { BMApi.post('/orders/' + id + '/review', body).then(function (r) {
        toast(r.waiting ? 'Ваше підтверджено. Ще чекає іншого: ' + r.waiting.slice(0, 3).join('; ') + (r.waiting.length > 3 ? '…' : '') : 'Підтверджено'); orderPage(id); }).catch(fail); };
      if ((b = qs('#ord-ok'))) b.addEventListener('click', function () {
        // Виміри ближчі до іншої раси, ніж у порівнянні: без обґрунтування не підтверджуємо (сервер перевіряє те саме).
        var conf = fams.filter(function (f) { return f.table && f.table.best; });
        if (conf.length) {
          var why = prompt('Виміри ' + conf.length + ' ' + plural(conf.length, 'зразка', 'зразків', 'зразків') + ' краще відповідають іншій расі, ніж обрана для порівняння (' +
            conf.slice(0, 3).map(function (f) { return f.code + ': ' + f.table.best.name; }).join('; ') + (conf.length > 3 ? '…' : '') + '). Обґрунтування для документа:');
          if (!why || why.trim().length < 5) { toast('Без обґрунтування не підтверджено. Можна змінити расу порівняння.', true); return; }
          okGo({ decision: 'approve', race_note: why.trim() }); return;
        }
        if (confirm('Підтвердити? Після повного підтвердження текст цієї версії не змінюється.')) okGo({ decision: 'approve' }); });
      if ((b = qs('#ord-back'))) b.addEventListener('click', function () { go('/review', { decision: 'return', note: qs('#ord-rnote').value }, 'Повернуто на виправлення'); });
      if ((b = qs('#ord-issue'))) b.addEventListener('click', function () { go('/issue', {}, 'Видано клієнту'); });
      if ((b = qs('#ord-revise'))) b.addEventListener('click', function () { go('/revise', { note: qs('#ord-why').value }, 'Розпочато нову версію'); });
      if (o.source === 'lab' && staff) bindLabBlock(d, function () { orderPage(id); });
      if ((b = qs('#ord-del'))) b.addEventListener('click', function () { if (confirm('Видалити це скасоване замовлення разом з історією? Повернути не вийде.')) BMApi.post('/orders/' + id + '/delete', {}).then(function () { toast('Замовлення видалено'); location.hash = '#/orders'; }).catch(fail); });
      if ((b = qs('#ord-cancel'))) b.addEventListener('click', function () { if (confirm('Скасувати замовлення?')) go('/cancel', {}, 'Скасовано'); });
      on('[data-print]', 'click', function () { document.body.classList.add('ord-print'); window.print(); setTimeout(function () { document.body.classList.remove('ord-print'); }, 500); });
    }).catch(function (e) { set('<p class="small"><a href="#/' + (isStaff() ? 'orders' : 'cabinet') + '">← Назад</a></p><p>' + esc(e.message) + '</p>' +
      (S.test ? '' : S.canTest ? '<p class="small muted">Тестові замовлення видно лише в тестовому режимі.</p>' : '')); });
  }

  function review() {
    if (!isExpert()) { set('<p>Лише для керівника й адміністратора.</p>'); return; }
    BMApi.get('/review').then(function (d) {
      set('<h1>Проби на рецензії</h1>' + (d.items.length ? '<ul class="list">' + d.items.map(function (s) {
        return '<li><a href="#/sample/' + s.id + '/result"><div class="grow"><div class="title">' + esc(s.code) + ' <span class="badge">' + s.purpose + '</span></div>' +
          '<div class="small muted">' + esc(s.name || s.email) + ' · ' + esc(s.date || '') + ' · крил: ' + s.n_wings + '</div></div><span class="chev"></span></a></li>';
      }).join('') + '</ul>' : '<div class="empty">Нових проб немає.</div>'));
    }).catch(fail);
  }

  function profile() {
    var u = S.me;
    // Мої права (1.30.0): з тієї самої матриці, що перевіряє сервер; лише перегляд.
    var myPerms = u.perm_list ? '<details class="card my-perms"><summary><b>Мої права</b> <span class="small muted">' + esc(u.role_name) + '</span></summary><ul class="perm-l">' +
      u.perm_list.map(function (a) { var y = (u.perms || []).indexOf(a.key) >= 0; return '<li class="' + (y ? 'y' : 'n') + '"><span aria-hidden="true">' + (y ? '✓' : '–') + '</span> ' + esc(a.name) + '<span class="sr-only">' + (y ? ': можна' : ': не можна') + '</span></li>'; }).join('') +
      (u.role !== 'admin' ? (u.perm_locked || []).map(function (t) { return '<li class="n"><span aria-hidden="true">–</span> ' + esc(t) + '<span class="sr-only">: не можна</span></li>'; }).join('') : (u.perm_locked || []).map(function (t) { return '<li class="y"><span aria-hidden="true">✓</span> ' + esc(t) + '</li>'; }).join('')) +
      '</ul><p class="small muted">Свій результат не підтверджує ніхто: це робить інша людина.</p>' +
      (u.role !== 'admin' ? '<p class="small">Потрібно більше прав? Зверніться до адміністратора' + (u.admins && u.admins.length ? ': ' + esc(u.admins.join(', ')) : '') + '.</p>' : '<p class="small"><a href="#/admin/users">Змінити права ролей</a></p>') + '</details>'
      : (u.role_help ? '<details class="card my-perms"><summary><b>Що мені доступно</b></summary><p class="small">' + esc(u.role_help) + '</p></details>' : '');
    set('<h1>Профіль</h1><div class="card"><p><b>' + esc(u.name || u.email) + '</b><br><span class="muted">' + esc(u.email) + '</span><br>Роль: ' + esc(u.role_name) + '</p></div>' + myPerms +
      '<form class="card form" id="pf">' + field('name', 'Імʼя для звітів', u.name) +
      (isStaff() ? field('position', 'Посада для документів', u.position, { placeholder: 'наприклад, завідувач кафедри бджільництва', help: 'Пишеться у висновку біля вашого імені, коли ви його підтверджуєте.' }) : '') +
      '<div class="btns"><button class="btn primary">Зберегти</button><a class="btn" href="#/settings">Налаштування</a></div></form>' +
      '<div class="card">' + offReadyHtml() + '</div>' +   // 1.50.4: «Встановити застосунок» - у меню «Ще»

      '<div class="btns"><a class="btn" href="' + PUB('help') + '">Довідка</a><button class="btn danger" id="out">Вийти</button></div>');
    offCheck();
    bindInstall();
    qs('#pf').addEventListener('submit', function (e) {
      e.preventDefault();
      var pos = qs('#f-position');
      BMApi.post('/me', pos ? { name: qs('#f-name').value, position: pos.value } : { name: qs('#f-name').value }).then(loadMe).then(function () { toast('Збережено'); profile(); }).catch(fail);
    });
    qs('#out').addEventListener('click', logout);
  }

  /* 1.44.0: особисті налаштування - окремо від профілю й від адміністрування; діють лише для цієї людини. */
  function settingsPage() {
    var u = S.me;
    set('<h1>Налаштування</h1><p class="small muted">Лише для вас, інших користувачів не змінює.</p>' +
      '<form class="card form" id="sf">' +
      (!isPro() ? '' : '<div class="field"><label>Режим інтерфейсу</label>') +
      (!isPro() ? '' : '<label class="check"><input type="radio" name="ui_mode" value="simple"' + (u.ui_mode !== 'full' ? ' checked' : '') + '> Простий: основні поля й пояснення результату</label>') +
      (!isPro() ? '' : '<label class="check"><input type="radio" name="ui_mode" value="full"' + (u.ui_mode === 'full' ? ' checked' : '') + '> Повний: усі поля методики, вимірювання тіла, ДНК, висновок</label>') +
      (!isPro() ? '' : '<div class="help small muted">Режим лише ховає чи показує поля. Збережені дані й висновки не змінюються.</div></div>') +
      '<div class="field"><label class="check"><input type="checkbox" id="sf-quick"' + (quickPref() ? ' checked' : '') + '> Хочу швидкий автоматичний результат</label>' +
      '<div class="help small muted">Результат одразу, без перевірки точок, з позначкою «автоматично, точки не перевірено». У лабораторне дослідження все одно йдуть лише перевірені крила. Діє на цьому пристрої.</div></div>' +
      '<div class="field"><label for="sf-cty">' + RT.country + '</label><select id="sf-cty">' + COUNTRIES.map(function (c) { return '<option value="' + c[0] + '"' + (country() === c[0] ? ' selected' : '') + '>' + esc(c[1]) + '</option>'; }).join('') + '</select>' +
      '<div class="help small muted">' + RT.countryHelp + '</div></div>' +
      (country() !== 'UA' ? '' :
      '<div class="field"><label class="check"><input type="checkbox" id="sf-pct"' + (pctOn() ? ' checked' : '') + '> Показувати кубітальний індекс також у відсотках</label>' +
      '<div class="help small muted">Основна шкала - коефіцієнт a/b, як у Європі й методичних рекомендаціях 2009. З галочкою поруч у дужках - відсоток за Алпатовим (наказ № 234): 2,58 (38,7 %). Діє на цьому пристрої.</div></div>') +
      '<div class="btns"><button class="btn primary">Зберегти</button></div></form>' +
      (isAdmin() ? '<p class="small"><a href="#/admin/settings">Налаштування для всіх користувачів</a> - в адмініструванні.</p>' : ''));
    qs('#sf').addEventListener('submit', function (e) {
      e.preventDefault();
      setQuickPref(qs('#sf-quick').checked);
      try { if (qs('#sf-pct')) localStorage.setItem('bm-pct' + (S.me ? '-' + S.me.id : ''), qs('#sf-pct').checked ? '1' : '0'); localStorage.setItem('bm-country', qs('#sf-cty').value); } catch (e) {}
      var mode = (qs('[name=ui_mode]:checked') || {}).value;
      (mode ? BMApi.post('/me', { ui_mode: mode }).then(loadMe) : Promise.resolve()).then(function () { toast('Збережено'); settingsPage(); }).catch(fail);
    });
  }

  /* 1.44.1: вихід стирає з пристрою незавершену роботу «Крило» (фото на сервер не йдуть). Раніше це було мовчки - тепер попереджаємо. */
  function logout() {
    var go2 = function () { logout2(); };
    BMApi.workGet('quick').then(function (w) {
      var n = w && w.items && qSig(w.items, w.hive) !== w.savedSig ? w.items.length : 0;
      if (n && !window.confirm('На цьому пристрої є незавершена робота на сторінці «Крило»: ' + n + ' ' + plural(n, 'крило', 'крила', 'крил') + '. Результати не збережено. Скасуйте й натисніть «Зберегти» на сторінці «Крило». Вихід зітре фото з цього пристрою. Все одно вийти?')) { history.back(); return; }
      go2();
    }, go2);
  }
  function logout2() {
    if (S.editor && S.editorDirty && !window.confirm('Є незбережені зміни точок. Все одно вийти?')) { history.back(); return; }
    if ((OUTN || OUTREJ) && !window.confirm('На цьому пристрої є ненадіслані зміни (' + (OUTN + OUTREJ) + '). Вихід їх зітре. Спершу натисніть «Зберегти файлом» у смузі вгорі або дочекайтеся надсилання. Все одно вийти?')) { history.back(); return; }
    window.onbeforeunload = null;
    try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('bm-ordtext-') === 0) localStorage.removeItem(k); }); } catch (e) {}   // незбережені тексти висновків не лишаються на чужому пристрої
    try { localStorage.removeItem('bm-me'); localStorage.removeItem('bm-me-at'); localStorage.removeItem('bm-offready'); Object.keys(localStorage).forEach(function (k) { if (/^bm-(idmap|tmpseq)-/.test(k)) localStorage.removeItem(k); }); } catch (e) {}
    BMApi.clear();   // збережене для роботи без мережі не лишається на пристрої
    BMApi.post('/auth/logout').then(function () { S.me = null; S.norms = null; S.access = !S.closed; go(''); toast('Ви вийшли'); })
      .catch(function (e) { if (e && e.status === 401) { S.me = null; go(''); } else fail(e); });
  }

  // ───────────────────────────────────── адміністрування ───
  function admin(tab) {
    if (!isAdmin()) { set('<p>Лише для адміністраторів.</p>'); return; }
    tab = tab || 'overview';
    var tabs = [['overview', 'Огляд'], ['users', 'Люди й доступи' + (S.accPending ? ' (' + S.accPending + ')' : '')], ['stats', 'Аналітика'], ['settings', 'Налаштування'], ['norms', 'Норми рас'], ['audit', 'Журнал']];
    set('<h1>Адміністрування</h1><nav class="tabs">' + tabs.map(function (t) {
      return '<a href="#/admin/' + t[0] + '"' + (t[0] === tab ? ' class="on"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav><div id="tab"></div>');
    var host = qs('#tab');
    ({ overview: adminOverview, stats: adminStats, settings: adminSettings, norms: adminNorms, users: adminUsers, audit: adminAudit }[tab] || adminOverview)(host);
  }
  /* Аналітика анонімної статистики сторінки «Крило». Це неперевірені дані сайту, не наукова база. */
  var FAIL_UK = { cropped: 'крило обрізане краєм', blurry: 'розмите фото', small: 'крило замале', hind: 'заднє крило', overlap: 'крила накладаються',
    glare: 'тінь чи відблиск', not_bee: 'не крило бджоли', no_wing: 'крила не знайдено', veins: 'не видно жилок', shape: 'не знайдено всіх точок',
    none: 'не знайдено переднього крила', partial: 'крило не повністю', unknown: 'причина невідома', bad_file: 'файл не відкрився', rough: 'дуже розмите (без раси)', other: 'інше' };
  var DEV_UK = { mobile: 'телефон', tablet: 'планшет', desktop: 'компʼютер' }, WHO_UK = { guest: 'гості', user: 'зареєстровані' };
  var SF = { from: '', to: '', country: '', region: '', device: '', who: '' };
  var countryName = (function () { var dn = null; try { dn = new Intl.DisplayNames(['uk'], { type: 'region' }); } catch (e) {} return function (c) { if (!c) return 'невідомо'; try { return dn ? dn.of(c) : c; } catch (e) { return c; } }; })();
  function statQs() { return Object.keys(SF).filter(function (k) { return SF[k]; }).map(function (k) { return k + '=' + encodeURIComponent(SF[k]); }).join('&'); }
  function hbars(list, red) {
    var mx = Math.max.apply(null, list.map(function (x) { return x[1]; }).concat([1]));
    return list.length ? list.map(function (x) { return '<div class="hb' + (red ? ' red' : '') + '"><span>' + esc(x[0]) + '</span><i><b style="width:' + (100 * x[1] / mx).toFixed(1) + '%"></b></i><em>' + x[1] + (x[2] != null ? ' · ' + x[2] : '') + '</em></div>'; }).join('')
      : '<p class="muted small">Немає даних.</p>';
  }
  function adminStats(host) {
    if (!SF.from) { var d = new Date(Date.now() - 29 * 864e5); SF.from = d.toISOString().slice(0, 10); }
    var raceName = function (id) { var rc = (normsOf().races || []).filter(function (r) { return r.id === id; })[0]; return rc ? raceUk(rc) : id; };
    BMApi.get('/admin/stats?' + statQs()).then(function (d) {
      var t = d.totals || {}, RN = d.region_names || {}, rn = function (k) { return k === 'other' ? 'інші області (менше 3 користувачів)' : k ? (RN[k] || k) : 'не вказано'; };
      var opt = function (v, l, cur) { return '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + esc(l) + '</option>'; };
      var pct = function (a, b) { return b ? fmt(100 * a / b, 0) + ' %' : '–'; };
      var days = d.days || [], mxd = Math.max.apply(null, days.map(function (x) { return +x.runs; }).concat([1]));
      var sizeOrder = ['1', '2–4', '5–9', '10–19', '20–29', '30+'], sz = {}; (d.sizes || []).forEach(function (x) { sz[x.b] = +x.runs; });
      var rr = d.race_regions || {};
      host.innerHTML = '<div class="an-note">Це анонімна статистика сторінки «Крило», неперевірені дані сайту. Раси ніхто не підтверджував, тож для науки ці дані не придатні: наукова база окрема, перевірена керівником.</div>' +
        '<form class="an-filt" id="sf"><label>Від<input type="date" name="from" value="' + esc(SF.from) + '"></label><label>До<input type="date" name="to" value="' + esc(SF.to) + '"></label>' +
        '<label>Країна<select name="country">' + opt('', 'усі', SF.country) + (d.countries || []).filter(function (x) { return x.country; }).map(function (x) { return opt(x.country, countryName(x.country), SF.country); }).join('') + '</select></label>' +
        '<label>Пристрій<select name="device">' + opt('', 'усі', SF.device) + Object.keys(DEV_UK).map(function (k) { return opt(k, DEV_UK[k], SF.device); }).join('') + '</select></label>' +
        '<label>Хто<select name="who">' + opt('', 'усі', SF.who) + opt('guest', 'гості', SF.who) + opt('user', 'зареєстровані', SF.who) + '</select></label>' +
        '<button class="btn sm primary">Показати</button><button type="button" class="btn sm" id="sx">Excel (XLSX)</button>' +
        '<a class="btn sm" href="' + esc(BMApi.url('/admin/raw.csv') + '?from=' + encodeURIComponent(SF.from || '') + '&to=' + encodeURIComponent(SF.to || '')) + '" title="Усі збережені набори точок крил (сторінка «Крило» й кабінет), з назвою файлу й версією розпізнавання">Сирі координати (CSV)</a></form>' +
        '<div class="grid">' + [[t.runs || 0, 'Вимірів'], [t.photos || 0, 'Фото'], [pct(+t.ok, +t.photos), 'Фото увійшли в результат'], [pct(+t.fail, +t.photos), 'Фото не розпізнано'],
          [t.ci != null ? fmt(+t.ci, 2) : '–', 'Середній кубітальний індекс']].map(function (k) { return kpi(k[0], k[1]); }).join('') + '</div>' +
        '<div class="an-grid">' +
        '<div class="an-card"><h3>Виміри по днях</h3>' + (days.length ? '<div class="vb">' + days.map(function (x) { return '<span title="' + esc(x.day) + ': ' + x.runs + ' вимірів, ' + x.photos + ' фото" style="height:' + (100 * x.runs / mxd).toFixed(1) + '%"></span>'; }).join('') +
          '</div><div class="vb-ax"><span>' + esc(days[0].day) + '</span><span>' + esc(days[days.length - 1].day) + '</span></div>' : '<p class="muted small">Немає даних.</p>') + '</div>' +
        '<div class="an-card"><h3>Скільки фото в одному вимірі</h3>' + hbars(sizeOrder.map(function (k) { return [k + ' фото', sz[k] || 0]; })) +
          '<p class="small muted">Для висновку за нормами потрібно 20–30 бджіл однієї сімʼї.</p></div>' +
        '<div class="an-card"><h3>Країни</h3>' + hbars((d.countries || []).map(function (x) { return [countryName(x.country), +x.runs, x.ci != null ? 'КІ ' + fmt(+x.ci, 2) : null]; })) +
          '<p class="small muted">Країна приблизна: за часовим поясом пристрою, IP не використовується.</p></div>' +
        '<div class="an-card"><h3>Області України</h3>' + hbars((d.regions || []).map(function (x) { return [rn(x.region), +x.runs, x.ci != null ? 'КІ ' + fmt(+x.ci, 2) : null]; })) +
          '<p class="small muted">Лише від зареєстрованих, з області пасіки в кабінеті. Області, де менше 3 користувачів, обʼєднано.</p></div>' +
        '<div class="an-card"><h3>Чому фото не розпізнано</h3>' + hbars(Object.keys(d.fails || {}).map(function (k) { return [FAIL_UK[k] || k, d.fails[k]]; }), true) + '</div>' +
        '<div class="an-card"><h3>Кубітальний індекс (середній по виміру)</h3>' + hbars((d.ci || []).map(function (x) { return [fmt(+x.b, 1) + '–' + fmt(+x.b + 0.1, 1), +x.runs]; })) + '</div>' +
        '<div class="an-card"><h3>Відповідність нормам рас</h3>' + hbars(Object.keys(d.races || {}).map(function (k) { return [raceName(k), d.races[k]]; })) +
          '<p class="small muted">Скільки вимірів відповідають усім нормам раси за крилом.</p></div>' +
        '<div class="an-card"><h3>Пристрої і хто</h3>' + hbars((d.devices || []).map(function (x) { return [DEV_UK[x.device] || x.device, +x.runs]; })) + hbars((d.who || []).map(function (x) { return [WHO_UK[x.who] || x.who, +x.runs]; })) + '</div>' +
        '</div>' +
        '<p class="small" style="margin-top:1rem">Збір статистики ' + (S.statsOn === false ? '<b>вимкнено</b>' : 'увімкнено') + ' (вимикається в «Налаштуваннях»). ' +
        '<button type="button" class="btn sm danger" id="sclr">Очистити всю статистику</button></p>';
      qs('#sclr').addEventListener('click', function () {
        if (!window.confirm('Видалити всю анонімну статистику? Відновити її буде неможливо.')) return;
        BMApi.post('/admin/stats/clear', { confirm: 'yes' }).then(function (r) { toast('Видалено рядків: ' + r.deleted); adminStats(host); }).catch(fail);
      });
      qs('#sf').addEventListener('submit', function (e) { e.preventDefault(); var f = formData(this); Object.keys(SF).forEach(function (k) { SF[k] = f[k] || ''; }); adminStats(host); });
      qs('#sx').addEventListener('click', function () {
        BMApi.get('/admin/stats/rows?' + statQs()).then(function (r) {
          var hd = ['Дата', 'Країна', 'Область', 'Пристрій', 'Хто', 'Фото', 'Увійшли в результат', 'З них орієнтовні', 'Не розпізнано', 'Причини', 'КІ (Гетце)', 'КІ (Алпатов), %', 'Відповідає нормам рас', 'Версія сайту'];
          var rows = r.rows.map(function (x) {
            var f = x.fails ? JSON.parse(x.fails) : {}, rc = x.races ? JSON.parse(x.races) : [];
            return [x.day, x.country ? countryName(x.country) : '', x.region ? rn(x.region) : '', DEV_UK[x.device] || x.device, WHO_UK[x.who] || x.who, +x.n_photos, +x.n_ok, +x.n_check, +x.n_fail,
              Object.keys(f).map(function (k) { return (FAIL_UK[k] || k) + ': ' + f[k]; }).join('; '), x.ci_mean != null ? +x.ci_mean : '', x.alp_mean != null ? +x.alp_mean : '',
              rc.map(raceName).join(', '), x.site_ver || ''];
          });
          download('beemorf-statystyka-' + new Date().toISOString().slice(0, 10) + '.xlsx', '', BMXlsx.build([{ name: 'Виміри', rows: [hd].concat(rows) },
            { name: 'Примітка', rows: [['Анонімна статистика сторінки «Крило» BeeMorf. Неперевірені дані сайту, не наукова база.'], ['Фільтри: ' + (statQs() || 'без фільтрів')]] }]));
        }).catch(fail);
      });
    }).catch(fail);
  }
  /* Змінилось правило висновку (Morph::RULE): список проб «було → стане», перераховує лише адміністратор кнопкою. */
  function verdictCard(host) {
    BMApi.get('/admin/verdicts').then(function (d) {
      var it = d.items || []; if (!it.length) return;
      var el = document.createElement('div'); el.className = 'card'; el.id = 'vd-card';
      el.innerHTML = '<h3>Підсумки проб за старим правилом: ' + it.length + '</h3>' +
        '<p class="small">Змінилось, що входить у висновок про расу (методичка 09): автоматичне дискоїдальне зміщення лише показуємо «попередньо», внесене вручну враховується; вимір «лише язичок» не порівнюємо з нормою хоботка; виключене крило більше не прибирає інші ознаки бджоли; індекси томентуму й тарзальний рахуються з промірів. ' +
        'У цих проб підсумок за новим правилом буде інший. Доки ви не натиснете «Перерахувати», лишається старий з позначкою «пораховано за старим правилом». Тексти виданих і збережених офіційних висновків не змінюються.</p>' +
        '<div class="tbl-wrap"><table class="tbl small"><tr><th>Проба</th><th>Пораховано</th><th>Було</th><th>Стане</th></tr>' + it.map(function (x) {
          return '<tr><td>' + esc(x.code || '#' + x.id) + '</td><td>' + esc((x.calc_at || '').slice(0, 10)) + '</td><td>' + x.was.map(esc).join('<br>') + '</td><td>' + x.will.map(esc).join('<br>') + '</td></tr>'; }).join('') + '</table></div>' +
        '<p class="small muted">Старий підсумок з датою збережеться в журналі дій.</p><button class="btn primary" type="button" id="vd-go">Перерахувати ' + it.length + ' ' + plural(it.length, 'пробу', 'проби', 'проб') + '</button>';
      if (host.parentNode) host.parentNode.insertBefore(el, host);
      qs('#vd-go', el).addEventListener('click', function () {
        if (!window.confirm('Перерахувати підсумки ' + it.length + ' ' + plural(it.length, 'проби', 'проб', 'проб') + ' за новим правилом? Старі збережуться в журналі дій.')) return;
        BMApi.post('/admin/verdicts/recompute', {}).then(function (r) { toast('Перераховано: ' + r.n); el.remove(); }).catch(fail);
      });
    }).catch(function () {});
  }
  function adminOverview(host) {
    verdictCard(host);
    Promise.all([BMApi.get('/admin/overview'), BMApi.get('/admin/users')]).then(function (rr) {
      var d = rr[0], s = d.stats, y = d.system;
      host.innerHTML = peopleCard(rr[1]) + testCard(s.test_rows) + '<div class="grid">' + [
        [s.users, 'Користувачів з доступом' + (s.users_all > s.users ? ' (ще ' + (s.users_all - s.users) + ' без доступу)' : '')], [s.users_7d, 'Заходили за 7 днів'], [s.apiaries, 'Пасік'], [s.colonies, 'Сімей'], [s.samples, 'Проб'],
        [s.samples_submitted, 'На рецензії'], [s.samples_approved, 'Затверджено'], [s.wings, 'Фото крил'], [s.wings_marked, 'Розмічено'], [fmt(s.storage_mb, 1) + ' МБ', 'Фото на диску']
      ].map(function (k) { return kpi(k[0], k[1]); }).join('') + '</div>' +
        '<h2>Сервер</h2><div class="tbl-wrap"><table class="tbl"><tbody>' + [
          ['Версія сайту', (S.versions || {}).site], ['Розпізнавання', S.algoVer], ['Формули індексів', (S.versions || {}).formulas], ['Норми рас', S.normsVer], ['PHP', y.php], ['База', y.db], ['Схема бази', y.schema], ['upload_max_filesize', y.upload_max_filesize], ['post_max_size', y.post_max_size],
          ['curl (потрібен для Google)', y.curl ? 'так' : 'НІ'], ['Адреса повернення Google', y.google_redirect_uri]
        ].map(function (r) { return '<tr><th>' + esc(r[0]) + '</th><td style="white-space:normal;overflow-wrap:anywhere">' + esc(r[1]) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    }).catch(fail);
  }
  /* Велика картка на огляді адмінки: скільки людей, скільки чекають, перехід одним натисканням. */
  function peopleCard(d) {
    var it = d.items, pend = it.filter(function (u) { return u.access === 'pending' && u.access_requested_at && !+u.blocked; }).length;
    var withAcc = it.filter(function (u) { return u.access === 'approved' && !+u.blocked; }).length;
    return '<a class="card people-card' + (pend ? ' acc-req' : '') + '" href="#/admin/users"><div class="pc-t"><b>Люди й доступи</b>' +
      '<span>' + it.length + ' ' + plural(it.length, 'людина', 'людини', 'людей') + ', з доступом ' + withAcc + '</span></div>' +
      (pend ? '<span class="badge warn">' + pend + ' ' + plural(pend, 'новий запит', 'нові запити', 'нових запитів') + '</span>' : '<span class="badge">запитів немає</span>') +
      '<span class="chev"></span></a>';
  }
  /* Норми українських рас для підказки на «Розрахунку». Раси з повʼязаними підвидами і джерела норм
     (вмикаються, редагуються, додаються). Порожня клітинка - межа не задана. Скидання повертає значення методики 09. */
  var NF = [['ci_min', 'КІ від'], ['ci_max', 'КІ до'], ['pos_min', 'ДЗ+ від, %'], ['pos_max', 'ДЗ+ до, %'], ['neg_min', 'ДЗ− від, %'], ['neg_max', 'ДЗ− до, %'],
    ['prob_min', 'Хоботок від, мм'], ['prob_max', 'Хоботок до, мм'], ['t3_min', 'T3 від, мм'], ['t3_max', 'T3 до, мм'],
    ['wm_min', 'Дзеркальце S5 вигнуте від, %'], ['wm_max', 'Дзеркальце S5 вигнуте до, %'], ['hair_min', 'Волоски T5 від, мм'], ['hair_max', 'Волоски T5 до, мм'],
    ['mass_min', 'Маса від, мг'], ['mass_max', 'Маса до, мг'], ['wl_min', 'Крило від, мм'], ['wl_max', 'Крило до, мм'], ['hi_min', 'Гантельний від'], ['hi_max', 'Гантельний до'], ['t34_min', 'T3+T4 від, мм'], ['t34_max', 'T3+T4 до, мм']];
  var COLOURS = ['сірий', 'світло-сірий', 'темно-сірий'];
  function adminNorms(host) {
    var PREV = null;
    // 1.51.0: раси країни - які раси й у якому порядку показувати на графіку («Порівняння»); решта доступна в Pro через «Мої раси». Зміни - у журнал.
    if (CR_ON) host.innerHTML = '<div class="card" id="cr-adm"><h3>Раси країн</h3><label for="cr-cc" class="small">Країна</label> <select id="cr-cc">' +
      COUNTRIES.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === 'UA' ? ' selected' : '') + '>' + esc(c[1]) + '</option>'; }).join('') + '</select> ' +
      '<button type="button" class="btn sm" id="cr-ed" data-raced="admin" data-cc="UA">Змінити список</button></div><div></div>'; host = host.lastChild;
    var crs = qs('#cr-cc'); if (crs) crs.addEventListener('change', function () { qs('#cr-ed').setAttribute('data-cc', crs.value); crLoad(crs.value); });
    BMApi.get('/admin/norms').then(function (d) { PREV = d.prev; draw(JSON.parse(JSON.stringify(d.norms))); }).catch(fail);
    function num(v) { return v == null ? '' : String(v); }
    function draw(N) {
      host.innerHTML = '<p class="muted">Ці норми показуються в підказці «Українські раси» на сторінці «Розрахунок», коли проба за формою крила близька до повʼязаного підвиду. ' +
        'КІ за Алпатовим задається у %, за Гетце як a/b. ДЗ - частка крил з позитивним чи негативним зміщенням, %. Порожня клітинка означає, що межі немає. ' +
        'Ці самі норми використовує висновок проби за сукупністю ознак (хоботок, T3, дзеркальце S5, волоски, маса, довжина крила, забарвлення).</p>' +
        '<fieldset><legend>Раси</legend><div class="tbl-wrap"><table class="tbl nrm"><thead><tr><th>Назва</th><th>Блок</th><th>Близькі підвиди (латиною, через кому)</th><th></th></tr></thead><tbody>' +
        N.races.map(function (r, i) { return '<tr><td><input data-rn="' + i + '" value="' + esc(r.name) + '"></td>' +
          '<td><select data-rg="' + i + '"><option value="ua"' + (r.group !== 'intl' ? ' selected' : '') + '>українські раси</option><option value="intl"' + (r.group === 'intl' ? ' selected' : '') + '>міжнародні підвиди</option></select></td><td><input data-rs="' + i + '" value="' + esc((r.near || []).join(', ')) + '" placeholder="carnica"></td>' +
          '<td><button type="button" class="btn sm danger" data-rdel="' + i + '">Видалити</button></td></tr>'; }).join('') +
        '</tbody></table></div><div class="btns"><button type="button" class="btn sm" id="n-race">+ Раса</button></div></fieldset>' +
        N.sources.map(function (sr, k) {
          return '<fieldset><legend>Джерело норм</legend><div class="form cols">' +
            '<div class="field"><label>Назва</label><input data-sn="' + k + '" value="' + esc(sr.name) + '"></div>' +
            '<div class="field"><label>Джерело (посилання)</label><input data-sci="' + k + '" value="' + esc(sr.cite || '') + '"></div>' +
            '<div class="field"><label>Шкала КІ</label><select data-sc="' + k + '"><option value="alp"' + (sr.scale !== 'goe' ? ' selected' : '') + '>за Алпатовим, %</option><option value="goe"' + (sr.scale === 'goe' ? ' selected' : '') + '>за Гетце, a/b</option></select></div></div>' +
            '<label class="check"><input type="checkbox" data-se="' + k + '"' + (sr.enabled ? ' checked' : '') + '> Показувати в підказці</label>' +
            '<div class="tbl-wrap"><table class="tbl nrm"><thead><tr><th>Раса</th>' + NF.map(function (f) { return '<th>' + f[1] + '</th>'; }).join('') + '<th>Забарвлення</th></tr></thead><tbody>' +
            N.races.map(function (r) { var g = (sr.ranges || {})[r.id] || {};
              return '<tr><th>' + esc(r.name) + '</th>' + NF.map(function (f) { return '<td><input type="number" step="any" data-k="' + k + '" data-r="' + esc(r.id) + '" data-f="' + f[0] + '" value="' + num(g[f[0]]) + '"></td>'; }).join('') +
                '<td><select data-k="' + k + '" data-r="' + esc(r.id) + '" data-col="1"><option value=""></option>' + COLOURS.map(function (c) { return '<option' + (g.colour === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></td></tr>'; }).join('') +
            '</tbody></table></div><div class="btns"><button type="button" class="btn sm danger" data-sdel="' + k + '">Видалити джерело</button></div></fieldset>';
        }).join('') +
        '<div class="btns"><button type="button" class="btn" id="n-src">+ Джерело норм</button></div>' +
        '<div class="btns"><button type="button" class="btn primary" id="n-save">Зберегти норми</button>' +
        (PREV ? '<button type="button" class="btn" id="n-undo">Скасувати останню зміну</button>' : '') + '</div>' +
        (PREV ? '<p class="small muted">Перед кожним збереженням чи скиданням сайт зберігає попередню копію норм. Остання копія: ' + esc(kyivWhen(PREV.at)) + (PREV.by ? ', ' + esc(PREV.by) : '') + '.</p>' : '') +
        '<details class="n-reset-box"><summary class="small">Почати з початкових норм</summary><p class="small">Кнопка нижче замінює всю таблицю норм на початковий набір з коду сайту: усі раси й джерела (наказ № 234/2015, чинна методика, монографія 2021, міжнародні стандарти). ' +
        'Ваші зміни в таблиці зникнуть, але їх можна повернути кнопкою «Скасувати останню зміну». Проби, крила й сімʼї не змінюються, висновки про расу перераховуються за новими нормами.</p>' +
        '<button type="button" class="btn sm danger" id="n-reset">Повернути початкові норми</button></details>';
      function collect() {
        qsa('[data-rn]', host).forEach(function (el) { N.races[+el.getAttribute('data-rn')].name = el.value; });
        qsa('[data-rg]', host).forEach(function (el) { N.races[+el.getAttribute('data-rg')].group = el.value; });
        qsa('[data-rs]', host).forEach(function (el) { N.races[+el.getAttribute('data-rs')].near = el.value.split(/[,;\s]+/).map(function (x) { return x.replace(/^a\.?\s*m\.?\s*/i, '').trim().toLowerCase(); }).filter(Boolean); });
        qsa('[data-sn]', host).forEach(function (el) { N.sources[+el.getAttribute('data-sn')].name = el.value; });
        qsa('[data-sci]', host).forEach(function (el) { N.sources[+el.getAttribute('data-sci')].cite = el.value; });
        qsa('[data-sc]', host).forEach(function (el) { N.sources[+el.getAttribute('data-sc')].scale = el.value; });
        qsa('[data-se]', host).forEach(function (el) { N.sources[+el.getAttribute('data-se')].enabled = el.checked; });
        qsa('[data-f]', host).forEach(function (el) {
          var sr = N.sources[+el.getAttribute('data-k')], id = el.getAttribute('data-r'), f = el.getAttribute('data-f');
          sr.ranges = sr.ranges || {}; sr.ranges[id] = sr.ranges[id] || {};
          if (el.value === '') delete sr.ranges[id][f]; else sr.ranges[id][f] = +el.value;
        });
        qsa('[data-col]', host).forEach(function (el) {
          var sr = N.sources[+el.getAttribute('data-k')], id = el.getAttribute('data-r');
          sr.ranges = sr.ranges || {}; sr.ranges[id] = sr.ranges[id] || {};
          if (el.value === '') delete sr.ranges[id].colour; else sr.ranges[id].colour = el.value;
        });
        return N;
      }
      qs('#n-race', host).addEventListener('click', function () { collect(); N.races.push({ id: 'r' + Date.now().toString(36), group: 'ua', name: 'нова раса', near: [] }); draw(N); });
      qs('#n-src', host).addEventListener('click', function () { collect(); N.sources.push({ name: 'нове джерело', enabled: false, scale: 'alp', ranges: {} }); draw(N); });
      qsa('[data-rdel]', host).forEach(function (b) { b.addEventListener('click', function () { collect(); N.races.splice(+b.getAttribute('data-rdel'), 1); draw(N); }); });
      qsa('[data-sdel]', host).forEach(function (b) { b.addEventListener('click', function () { collect(); N.sources.splice(+b.getAttribute('data-sdel'), 1); draw(N); }); });
      qs('#n-save', host).addEventListener('click', function () {
        BMApi.post('/admin/norms', { norms: collect() }).then(function (r) { toast('Норми збережено'); S.norms = r.norms; PREV = r.prev; draw(JSON.parse(JSON.stringify(r.norms))); }).catch(fail);
      });
      qs('#n-reset', host).addEventListener('click', function () {
        if (!window.confirm('Повернути початкові норми? Поточну таблицю буде збережено як копію, її можна повернути кнопкою «Скасувати останню зміну».')) return;
        BMApi.post('/admin/norms', { reset: 1 }).then(function (r) { toast('Повернуто початкові норми'); S.norms = r.norms; PREV = r.prev; draw(JSON.parse(JSON.stringify(r.norms))); }).catch(fail);
      });
      var ub = qs('#n-undo', host);
      if (ub) ub.addEventListener('click', function () {
        if (!window.confirm('Повернути норми, які були до останньої зміни? Поточні теж збережуться як копія.')) return;
        BMApi.post('/admin/norms', { undo: 1 }).then(function (r) { toast('Останню зміну скасовано'); S.norms = r.norms; PREV = r.prev; draw(JSON.parse(JSON.stringify(r.norms))); }).catch(fail);
      });
    }
  }
  function adminSettings(host) {
    BMApi.get('/admin/settings').then(function (d) {
      var groups = {};
      d.items.forEach(function (s) { (groups[s.group] = groups[s.group] || []).push(s); });
      // Групи вкладками (1.34.0): одна форма, видно одну групу; «Зберегти» зберігає все.
      var gk = Object.keys(groups), cur = gk.indexOf(S.setTab) >= 0 ? S.setTab : gk[0];
      host.innerHTML = '<div class="op-tabs st-tabs" role="tablist">' + gk.map(function (g) { return '<button type="button" role="tab" class="ob-tab' + (g === cur ? ' on' : '') + '" aria-selected="' + (g === cur) + '" data-stg="' + esc(g) + '">' + esc(g) + ' <span class="muted small">' + groups[g].length + '</span></button>'; }).join('') + '</div>' +
        '<form id="st">' + gk.map(function (g) {
        return '<fieldset class="st-g" data-stb="' + esc(g) + '"' + (g === cur ? '' : ' hidden') + '><legend class="sr-only">' + esc(g) + '</legend><div class="form cols st-f">' + groups[g].map(function (s) {
          if (s.type === 'bool') return '<label class="check"><input type="checkbox" name="' + s.key + '"' + (s.value === '1' ? ' checked' : '') + '> ' + esc(s.label) + '</label>' +
            (s.help ? '<div class="help small muted">' + esc(s.help) + '</div>' : '');
          if (s.type === 'select') return selectField(s.key, s.label, s.value, s.options, { help: s.help });
          if (s.type === 'secret') return field(s.key, s.label, '', { type: 'password', placeholder: s.is_set ? 'задано; залиште порожнім, щоб не змінювати' : 'не задано', help: s.help });
          return field(s.key, s.label, s.value, { type: s.type === 'number' && !s.decimal ? 'number' : 'text', textarea: s.type === 'textarea', help: s.help });
        }).join('') + '</div></fieldset>';
      }).join('') + '<div class="btns st-save"><button class="btn primary">Зберегти для всіх</button><span class="small muted">Для всіх користувачів; зберігаються всі вкладки. Особисте - у <a href="#/settings">Налаштуваннях</a>.</span></div></form>';
      qsa('[data-stg]', host).forEach(function (b) { b.addEventListener('click', function () { S.setTab = b.getAttribute('data-stg');
        qsa('[data-stg]', host).forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
        qsa('[data-stb]', host).forEach(function (x) { x.hidden = x.getAttribute('data-stb') !== S.setTab; }); }); });
      qs('#st').addEventListener('submit', function (e) {
        e.preventDefault();
        if (!window.confirm('Ці налаштування діють для всіх користувачів сайту. Зберегти?')) return;   // 1.44.0
        BMApi.post('/admin/settings', formData(qs('#st'))).then(function () { toast('Збережено для всіх'); return loadMe(); }).catch(fail);
      });
    }).catch(fail);
  }
  /* Запити на доступ (закритий тест): одна картка на «Огляді» й у «Користувачах», видна завжди. */
  function proCard(d) {   // 1.50.0: заявки на Pro
    var req = d.items.filter(function (u) { return u.role === 'amateur' && u.ext_requested_at && u.access !== 'rejected' && !+u.blocked; });
    if (!req.length) return '';
    return '<div class="card acc-req" id="pro-card"><h3>Заявки на Pro (' + req.length + ')</h3>' + req.map(function (u) {
      return '<div class="acc-row" data-id="' + u.id + '"><div><b>' + esc(u.name || u.email) + '</b> <span class="muted small">' + esc(u.email) + ' · ' + esc(u.ext_requested_at) + '</span>' +
        '<div class="small">' + (u.ext_note ? '«' + esc(u.ext_note) + '»' : '<span class="muted">без коментаря</span>') + '</div></div><div class="btns">' +
        '<button class="btn sm primary" data-pro-ok>✓ Дати Pro</button><button class="btn sm danger" data-pro-no>Відхилити</button></div></div>';
    }).join('') + '</div>';
  }
  function accCard(d) {
    var req = d.items.filter(function (u) { return u.access === 'pending' && u.access_requested_at && !+u.blocked; });
    return '<div class="card' + (req.length ? ' acc-req' : '') + '" id="acc-card"><h3>Запити на доступ' + (req.length ? ' (' + req.length + ')' : '') + '</h3>' +
      '<p class="small muted">' + (d.auto_basic ? 'Хто входить через Google, одразу має базову версію. Тут лише ті, кого ви закрили чи хто чекав до 1.50.' : 'Кожного нового користувача схвалюєте ви: хто входить через Google уперше, зʼявляється тут.') +
        ' <a href="#/admin/settings">Налаштування доступу</a></p>' +
      (req.length ? req.map(function (u) {
        return '<div class="acc-row" data-id="' + u.id + '"><div><b>' + esc(u.name || u.email) + '</b> <span class="muted small">' + esc(u.email) + ' · ' + esc(u.access_requested_at) + '</span>' +
          '<div class="small">' + (u.access_note ? '«' + esc(u.access_note) + '»' : '<span class="muted">про себе не написав(ла)</span>') + '</div>' +
          (u.access_rejected_at ? '<div class="small bad-t">Повторний запит: раніше відхилено ' + esc(u.access_rejected_at.slice(0, 16)) + '</div>' : '') + '</div><div class="btns">' +
          '<label class="small">Роль <select data-arole>' + Object.keys(d.roles).filter(function (r) { return r !== 'admin'; }).map(function (r) { return '<option value="' + r + '"' + (r === 'amateur' ? ' selected' : '') + '>' + esc(d.roles[r]) + '</option>'; }).join('') + '</select></label>' +
          '<button class="btn sm primary" data-acc="approved">✓ Схвалити</button><button class="btn sm danger" data-acc="rejected">Відхилити</button></div></div>';
      }).join('') : '<p class="muted">Нових запитів немає.</p>') + '</div>';
  }
  function accBind(host, again) {
    on('[data-pro-ok],[data-pro-no]', 'click', function () {
      var row = this.closest('.acc-row'), ok = this.hasAttribute('data-pro-ok');
      BMApi.post('/admin/users/' + row.getAttribute('data-id'), ok ? { role: 'pro' } : { ext: 'reject' }).then(function () {
        toast(ok ? 'Pro надано' : 'Заявку відхилено'); row.remove(); S.accPending = Math.max(0, (S.accPending || 1) - 1); }).catch(fail);
    }, host);
    on('[data-acc]', 'click', function () {
      var row = this.closest('.acc-row'), id = row.getAttribute('data-id'), a = this.getAttribute('data-acc');
      var body = a === 'approved' ? { access: a, role: qs('[data-arole]', row).value } : { access: a };
      BMApi.post('/admin/users/' + id, body).then(function (r) {
        toast(a === 'approved' ? 'Доступ відкрито' + (r && r.mailed ? ', людині надіслано лист' : r && r.mailed === false ? '. Лист не надіслано, повідомте людину самі' : '') : 'Запит відхилено'); S.accPending = Math.max(0, (S.accPending || 1) - 1); nav(); again();
      }).catch(fail);
    }, host);
  }
  /* Люди й доступи: спершу для телефона. Зверху нові запити, далі пошук і фільтри, кожна людина карткою.
     Натиснули на картку: роль (з поясненням, що вона може), доступ, блокування. Відхилені окремо внизу, згорнуто.
     Права перевіряє сервер (себе не можна понизити, заблокувати чи видалити). */
  var PF = { q: '', role: '', st: '' };
  function personState(u) {
    if (+u.blocked) return ['Заблоковано', 'bad'];
    if (u.access === 'approved') return ['Має доступ', 'ok'];
    if (u.access === 'rejected') return ['Відхилено', 'bad'];
    return ['Чекає на доступ', 'warn'];
  }
  /* Матриця прав (1.30.0): рядки - дії, стовпці - ролі працівників. Сервер перевіряє за нею ж; зміни пишуться в журнал. */
  function permMatrix(box) {
    BMApi.get('/admin/perms').then(function (d) {
      var M = {}; d.actions.forEach(function (a) { M[a.key] = a.roles.slice(); });
      var cell = function (a, r) { var on = M[a.key].indexOf(r.role) >= 0;
        return '<td class="pm-c" data-rn="' + esc(r.name) + '"><label class="pm-l"><input type="checkbox" data-pa="' + a.key + '" data-pr="' + r.role + '"' + (on ? ' checked' : '') + ' aria-label="' + esc(r.name + ': ' + a.name) + '"></label></td>'; };
      box.innerHTML = '<p class="small">Галочка - роль має це право. Користувач прав лабораторії не має.</p>' +
        '<div class="tbl-wrap"><table class="tbl pm"><thead><tr><th>Дія</th>' + d.roles.map(function (r) { return '<th class="pm-c">' + esc(r.name) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        d.actions.map(function (a) { return '<tr><td><b>' + esc(a.name) + '</b><br><span class="small muted">' + esc(a.help) + '</span></td>' + d.roles.map(function (r) { return cell(a, r); }).join('') + '</tr>'; }).join('') +
        d.locked.map(function (t) { return '<tr class="pm-lock"><td><b>' + esc(t) + '</b><br><span class="small muted">Завжди лише адміністратор, щоб не втратити доступ.</span></td>' + d.roles.map(function (r) { return '<td class="pm-c" data-rn="' + esc(r.name) + '">' + (r.role === 'admin' ? '✓' : '–') + '</td>'; }).join('') + '</tr>'; }).join('') +
        '</tbody></table></div><p class="small muted">Окреме правило, не галочка: свій результат не підтверджує ніхто.</p>' +
        '<div class="btns"><button type="button" class="btn primary" id="pm-save" disabled>Зберегти права</button>' + (d.custom ? '<button type="button" class="btn" id="pm-reset">Повернути початкові</button>' : '') + '</div>' +
        (d.log.length ? '<details class="small"><summary>Журнал змін (' + d.log.length + ')</summary><ul>' + d.log.map(function (l) { return '<li>' + esc(kyivWhen(l.created_at)) + ', ' + esc(l.name || '') + ': ' + esc(l.details || '') + '</li>'; }).join('') + '</ul></details>' : '');
      var sv = qs('#pm-save', box);
      qsa('[data-pa]', box).forEach(function (x) { x.addEventListener('change', function () {
        var a = x.getAttribute('data-pa'), r = x.getAttribute('data-pr'), L = M[a];
        if (x.checked) { if (L.indexOf(r) < 0) L.push(r); } else M[a] = L.filter(function (q) { return q !== r; });
        sv.disabled = false; }); });
      sv.addEventListener('click', function () { sv.disabled = true; BMApi.post('/admin/perms', { matrix: M }).then(function (r) { toast(r.changed ? 'Права збережено' : 'Нічого не змінено'); permMatrix(box); }).catch(function (e) { fail(e); sv.disabled = false; }); });
      var rs = qs('#pm-reset', box); if (rs) rs.addEventListener('click', function () { if (confirm('Повернути початкові права для всіх ролей?')) BMApi.post('/admin/perms/reset', {}).then(function () { toast('Повернуто початкові'); permMatrix(box); }).catch(fail); });
    }).catch(fail);
  }
  function adminUsers(host) {
    BMApi.get('/admin/users').then(function (d) {
      var roles = d.roles, help = d.role_help || {};
      // 1.45.2: «Селекціонер» прихований: у списку лише в того, хто вже має цю роль.
      var roleOpts = function (sel) { return Object.keys(roles).concat(sel && !roles[sel] && (d.roles_all || {})[sel] ? [sel] : []).map(function (r) { roles[r] = roles[r] || d.roles_all[r]; return '<option value="' + r + '"' + (sel === r ? ' selected' : '') + '>' + esc(roles[r]) + '</option>'; }).join(''); };
      var main = d.items.filter(function (u) { return u.access !== 'rejected' || +u.blocked; });
      var rej = d.items.filter(function (u) { return u.access === 'rejected' && !+u.blocked; });
      var card = function (u) {
        var st = personState(u), me = u.id == d.me, hasData = +u.n_samples + +u.n_wings + +u.n_apiaries > 0;
        var seen = +u.has_google ? (u.last_login_at ? 'останній вхід ' + kyivWhen(u.last_login_at) : 'ще не входив(ла)') : 'додано за поштою, ще не входив(ла)';
        return '<div class="person" data-id="' + u.id + '" data-role-v="' + u.role + '" data-st="' + (+u.blocked ? 'blocked' : u.access) + '" data-find="' + esc(((u.name || '') + ' ' + u.email).toLowerCase()) + '">' +
          '<button type="button" class="person-h" aria-expanded="false"><span class="grow"><span><b>' + esc(u.name || u.email) + '</b>' + (me ? ' <span class="badge p">це ви</span>' : '') + '</span>' +
          '<span class="small muted person-mail">' + esc(u.email) + '</span>' +
          '<span class="small">' + esc(roles[u.role] || u.role) + ' · <span class="badge ' + st[1] + '">' + st[0] + '</span></span>' +
          '<span class="small muted">' + esc(seen) + (hasData ? ' · проб ' + u.n_samples + ', крил ' + u.n_wings : '') + '</span></span><span class="chev"></span></button>' +
          '<div class="person-b hidden">' + (me ? '<p class="small muted">Свою роль і доступ змінює інший адміністратор.</p>' :
            '<label class="small">Роль <select data-prole>' + roleOpts(u.role) + '</select></label><p class="small muted role-help">' + esc(help[u.role] || '') + '</p>' +
            '<div class="btns">' + (u.access === 'approved' ? '<button class="btn sm" data-pacc="rejected">Закрити доступ</button>' : '<button class="btn sm primary" data-pacc="approved">Відкрити доступ</button>') +
            '<button class="btn sm' + (+u.blocked ? '' : ' danger') + '" data-pblock="' + (+u.blocked ? 0 : 1) + '">' + (+u.blocked ? 'Розблокувати' : 'Заблокувати') + '</button>' +
            (u.access === 'rejected' && !+u.blocked ? (hasData || u.role === 'admin' ? '' : '<button class="btn sm danger" data-pdel>Видалити зі списку</button>') : '') + '</div>' +
            (u.access === 'rejected' && hasData ? '<p class="small muted">Видалити не можна: у людини є пасіки, проби чи крила. Можна заблокувати.</p>' : '')) + '</div></div>';
      };
      if (!host.isConnected) return;   // 1.50.4: поки відповідав сервер, вкладку перемалювали - старий виклик нічого не робить
      host.innerHTML = proCard(d) + accCard(d) +
        '<div class="btns"><button class="btn" id="p-add">+ Додати людину</button></div><div id="p-form"></div>' +
        '<details class="card perm-box" id="perm-box"><summary><b>Права ролей</b> <span class="small muted">хто що може в лабораторії</span></summary><div class="perm-host"><p class="muted">Завантаження…</p></div></details>' +
        '<div class="people-f"><input type="search" id="p-q" placeholder="Пошук: імʼя або пошта" value="' + esc(PF.q) + '" aria-label="Пошук людей">' +
        '<select id="p-role" aria-label="Роль"><option value="">Усі ролі</option>' + roleOpts(PF.role) + '</select>' +
        '<select id="p-st" aria-label="Стан"><option value="">Усі стани</option>' + [['pending', 'Чекають'], ['approved', 'Мають доступ'], ['blocked', 'Заблоковані']].map(function (o) {
          return '<option value="' + o[0] + '"' + (PF.st === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
        '<div id="p-list">' + main.map(card).join('') + '</div><p class="muted small hidden" id="p-none">Нікого не знайдено.</p>' +
        (rej.length ? '<details class="people-rej"><summary>Відхилені (' + rej.length + ')</summary><p class="small muted">Їхні запити відхилено, доступу немає. Можна відкрити доступ або прибрати зі списку того, хто не має даних.</p>' + rej.map(card).join('') + '</details>' : '');
      var pb = qs('#perm-box', host); if (pb) pb.addEventListener('toggle', function () { if (pb.open) permMatrix(qs('.perm-host', pb)); });
      var filter = function () {
        var n = 0, q = qs('#p-q', host); if (!q) return;   // 1.50.4: вкладку могли перемалювати, поки відповідав сервер
        PF.q = q.value.trim().toLowerCase(); PF.role = qs('#p-role', host).value; PF.st = qs('#p-st', host).value;
        qsa('#p-list .person', host).forEach(function (el) {
          var ok = (!PF.q || el.getAttribute('data-find').indexOf(PF.q) >= 0) && (!PF.role || el.getAttribute('data-role-v') === PF.role) && (!PF.st || el.getAttribute('data-st') === PF.st);
          el.classList.toggle('hidden', !ok); if (ok) n++;
        });
        qs('#p-none', host).classList.toggle('hidden', n > 0);
      };
      on('#p-q', 'input', filter, host); on('#p-role', 'change', filter, host); on('#p-st', 'change', filter, host); filter();
      on('.person-h', 'click', function () {
        var b = this.nextElementSibling, open = b.classList.toggle('hidden') === false; this.setAttribute('aria-expanded', open ? 'true' : 'false');
      }, host);
      var idOf = function (el) { return el.closest('.person').getAttribute('data-id'); };
      var save = function (id, body, msg) { return BMApi.post('/admin/users/' + id, body).then(function (r) { toast(msg + (r && r.mailed ? ', людині надіслано лист' : r && r.mailed === false ? '. Лист не надіслано, повідомте людину самі' : '')); adminUsers(host); }).catch(function (e) { fail(e); adminUsers(host); }); };
      on('[data-prole]', 'change', function () {
        var sel = this, r = sel.value, row = sel.closest('.person');
        qs('.role-help', row).textContent = help[r] || '';
        if ((r === 'expert' || r === 'admin') && !confirm('Дати роль «' + roles[r] + '»? ' + (help[r] || ''))) { sel.value = row.getAttribute('data-role-v'); qs('.role-help', row).textContent = help[sel.value] || ''; return; }
        save(idOf(sel), { role: r }, 'Роль змінено: ' + roles[r]);
      }, host);
      on('[data-pacc]', 'click', function () {
        var a = this.getAttribute('data-pacc');
        save(idOf(this), { access: a }, a === 'approved' ? 'Доступ відкрито' : 'Доступ закрито, людину перенесено до відхилених');
      }, host);
      on('[data-pblock]', 'click', function () {
        var b = +this.getAttribute('data-pblock');
        if (b && !confirm('Заблокувати? Людина не зможе увійти, доки її не розблокують. Дані лишаються.')) return;
        save(idOf(this), { blocked: b }, b ? 'Заблоковано' : 'Розблоковано');
      }, host);
      on('[data-pdel]', 'click', function () {
        if (!confirm('Прибрати цю людину зі списку? Даних у неї немає. Якщо вона увійде знову, зʼявиться як новий запит.')) return;
        BMApi.post('/admin/users/' + idOf(this) + '/delete', {}).then(function () { toast('Прибрано зі списку'); adminUsers(host); }).catch(fail);
      }, host);
      qs('#p-add').addEventListener('click', function () {
        var f = qs('#p-form'); if (f.innerHTML) { f.innerHTML = ''; return; }
        f.innerHTML = '<form class="card form" id="ua"><h3>Додати людину за поштою</h3>' + field('email', 'Пошта Google', '', { type: 'email', required: true }) +
          '<label class="small">Роль <select name="role" id="ua-role">' + roleOpts('amateur') + '</select></label><p class="small muted" id="ua-help">' + esc(help.amateur || '') + '</p>' +
          '<div class="btns"><button class="btn primary">Додати</button></div><p class="small muted">Роль діятиме з першого входу через Google.</p></form>';
        qs('#ua-role').addEventListener('change', function () { qs('#ua-help').textContent = help[this.value] || ''; });
        qs('#ua').addEventListener('submit', function (e) {
          e.preventDefault();
          var r = qs('#ua-role').value;
          if ((r === 'expert' || r === 'admin') && !confirm('Дати роль «' + roles[r] + '»? ' + (help[r] || ''))) return;
          BMApi.post('/admin/users', formData(qs('#ua'))).then(function () { toast('Додано'); adminUsers(host); }).catch(fail);
        });
      });
      accBind(host, function () { adminUsers(host); });
    }).catch(fail);
  }
  function adminAudit(host) {
    BMApi.get('/admin/audit').then(function (d) {
      host.innerHTML = d.items.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Коли</th><th>Хто</th><th>Дія</th><th>Обʼєкт</th><th>Деталі</th></tr></thead><tbody>' +
        d.items.map(function (a) { return '<tr><td>' + esc(a.created_at) + '</td><td>' + esc(a.email || '') + '</td><td>' + esc(a.action) + '</td><td>' + esc(a.target || '') + '</td><td style="white-space:normal">' + esc(a.details || '') + (a.old_val || a.new_val ? '<details class="small"><summary>було / стало' + (a.app_ver ? ' · ' + esc(a.app_ver) : '') + '</summary><div class="aud-ov"><b>було:</b> ' + esc((a.old_val || '').slice(0, 1500)) + '<br><b>стало:</b> ' + esc((a.new_val || '').slice(0, 1500)) + '</div></details>' : '') + '</td></tr>'; }).join('') +
        '</tbody></table></div>' : '<div class="empty">Журнал порожній.</div>';
    }).catch(fail);
  }

  // ─────────────────────────────── документи, протоколи, звіти ───
  /*
   * Форми з додатків методичних рекомендацій: А (паспорт і етикетка), Б (супровідний лист),
   * В (робочий журнал), Д (форми наказу № 234/2015), Ж (памʼятка), журнал калібрування,
   * а також історія сімей за роками. Заповнюються з бази, друкуються, вивантажуються в Excel.
   */
  var DOCS = [
    ['history', 'Історія сімей за роками', 'Середні ознаки кожної сімʼї по роках: порівняння й динаміка.'],
    ['d1', 'Результати лабораторних досліджень (Д.1)', 'Форма додатка 2 до Технологічних вимог (наказ № 234/2015).'],
    ['d2', 'Відомість оцінки расової належності (Д.2)', 'Форма додатка 3 до Технологічних вимог: оцінки власника + лабораторія.'],
    ['letter', 'Супровідний лист до проб (Б)', 'Перелік проб для пересилання до лабораторії.'],
    ['labels', 'Етикетки 2,5 × 2,5 см (А)', 'Для банок і мішечків з пробами: друкувати й підписати олівцем.'],
    ['passports', 'Паспорти проб (А)', 'Заповнені паспорти вибраних проб.'],
    ['journal', 'Робочий журнал вимірювань (В)', 'Порожній бланк для роботи за мікроскопом.'],
    ['calib', 'Журнал калібрування', 'Окуляр-мікрометр, камера, сканер (розділ 7).'],
    ['memo', 'Памʼятка для власника пасіки (Ж)', 'Як відбирати й пересилати проби, на одному аркуші.']
  ];
  function docs(kind) {
    if (!kind) {
      set('<h1>Документи і звіти</h1><p class="muted">Протоколи методики заповнюються з ваших даних. Кожен документ можна надрукувати, а таблиці вивантажити в Excel.</p>' +
        '<ul class="list">' + DOCS.filter(function (d) { return country() === 'UA' || ['d1', 'd2'].indexOf(d[0]) < 0; }).map(function (d) {
          return '<li><a href="#/docs/' + d[0] + '"><div class="grow"><div class="title">' + esc(d[1]) + '</div><div class="small muted">' + esc(d[2]) + '</div></div><span class="chev"></span></a></li>';
        }).join('') + '</ul><h2>Бланки документів дослідження</h2><ul class="list" id="doc-blanks"><li class="muted small">Завантаження…</li></ul>');
      docForms().then(function (D) { var el = qs('#doc-blanks'); if (el) el.innerHTML = D.forms.filter(function (f) { return country() === 'UA' || !/234/.test(f.source || ''); }).map(function (f) {
        return '<li><a href="#/form/' + f.id + '"><div class="grow"><div class="title">' + esc(f.title) + (f.proposal ? ' <span class="badge">пропозиція</span>' : '') + '</div><div class="small muted">' + esc(f.source) + '</div></div><span class="chev"></span></a></li>'; }).join(''); }).catch(function () {});
      return;
    }
    var meta = DOCS.filter(function (d) { return d[0] === kind; })[0];
    if (!meta) { set('<p>Немає такого документа.</p>'); return; }
    if (kind === 'journal') { location.hash = '#/blank?n=30'; return; }
    if (kind === 'memo') return docMemo();
    if (kind === 'calib') return docCalib();
    var q = S.query, params = [];
    if (q.apiary) params.push('apiary_id=' + encodeURIComponent(q.apiary));
    if (q.year) params.push('year=' + encodeURIComponent(q.year));
    BMApi.get('/reports' + (params.length ? '?' + params.join('&') : '')).then(function (d) {
      var filt = '<form class="form cols no-print" id="flt">' +
        selectField('apiary', 'Пасіка', q.apiary || '', [['', 'усі пасіки']].concat(d.apiaries.map(function (a) { return [String(a.id), a.name]; })).reduce(function (o, x) { o[x[0]] = x[1]; return o; }, {})) +
        selectField('year', 'Рік', q.year || '', [['', 'усі роки']].concat(d.years.map(function (y) { return [String(y), String(y)]; })).reduce(function (o, x) { o[x[0]] = x[1]; return o; }, {})) +
        '</form>';
      var apiary = d.apiaries.filter(function (a) { return String(a.id) === String(q.apiary); })[0];
      var items = d.items;
      var head = '<div class="crumbs no-print"><a href="#/docs">Документи</a> › ' + esc(meta[1]) + '</div>';
      var tools = '<div class="btns no-print"><button class="btn primary" id="pr">Друкувати</button>' + (kind === 'labels' || kind === 'passports' ? '' : '<button class="btn" id="xl">Excel</button>') + '</div>';
      var body = { history: docHistory, d1: docD1, d2: docD2, letter: docLetter, labels: docLabels, passports: docPassports }[kind](items, d, apiary);
      set(head + '<h1 class="no-print">' + esc(meta[1]) + '</h1>' + filt + tools + (items.length ? body.html : '<div class="empty">Немає проб за цим фільтром.</div>'));
      on('#flt select', 'change', function () {
        var f = formData(qs('#flt'));
        location.hash = '#/docs/' + kind + '?' + ['apiary=' + f.apiary, 'year=' + f.year].join('&');
      });
      qs('#pr').addEventListener('click', function () { window.print(); });
      var xl = qs('#xl');
      if (xl) xl.addEventListener('click', function () {
        download(kind + (q.year ? '-' + q.year : '') + '.xlsx', '', BMXlsx.build([{ name: meta[1].slice(0, 31), rows: body.rows }]));
      });
    }).catch(fail);
  }
  function dsText(c) {
    if (!c.n_wings) return '';
    return '+ ' + fmt(c.ds_pos_share, 0) + ' %, − ' + fmt(c.ds_neg_share, 0) + ' %';
  }
  function tableHtml(rows, numFrom) {
    return '<div class="tbl-wrap"><table class="tbl"><thead><tr>' + rows[0].map(function (h) { return '<th style="white-space:normal">' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.slice(1).map(function (r) { return '<tr>' + r.map(function (v, i) { return '<td' + (i >= (numFrom || 99) && typeof v === 'number' ? ' class="num"' : '') + '>' + (typeof v === 'number' ? fmt(v) : esc(v)) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div>';
  }
  function docHistory(items) {
    var rows = [['Пасіка', 'Сімʼя', 'Рік', 'Дата відбору', 'Дата аналізу', 'Вид', 'Крил', 'КІ Гетце', 'КІ Алпатов, %', 'ДЗ +, %', 'ДЗ −, %', 'Хоботок, мм', 'T3, мм', 'S5 вигнутий, %', 'Висновок', 'ДНК']];
    var sorted = items.slice().sort(function (a, b) {
      return (a.passport.apiary + a.passport.colony).localeCompare(b.passport.apiary + b.passport.colony, 'uk', { numeric: true }) || String(a.passport.date || a.conclusion.sampled_on).localeCompare(String(b.passport.date || b.conclusion.sampled_on));
    });
    sorted.forEach(function (it) {
      var p = it.passport, c = it.conclusion, sd = p.date || c.sampled_on || '';
      rows.push([p.apiary, p.colony, sd ? +String(sd).slice(0, 4) : '', sd, c.analyzed_at ? fmtDay(c.analyzed_at) : '', p.purpose, c.n_wings, c.ci_goetze_mean, c.ci_alpatov_mean, c.ds_pos_share, c.ds_neg_share,
                 c.proboscis_mean, c.t3_transverse_mean, c.wm5_curved_share, c.conclusion ? (CONCL[c.conclusion] || c.conclusion) : '', it.n_dna || '']);
    });
    return { rows: rows, html: '<p class="small muted">Одна сімʼя за різні роки йде рядками поспіль. Дані P і O показано з позначкою виду: порівнювати між собою варто однаковий вид.</p>' + tableHtml(rows, 6) };
  }
  var CONCL = { breed: 'чистопородна', admixture: 'домішка', hybrid: 'гібрид' };
  function formHeader(title, d, apiary, extra) {
    return '<div class="print-only small">' + esc(extra || '') + '</div><h2 style="text-align:center">' + esc(title) + '</h2>' +
      '<p>Суб\'єкт господарювання, де проведено дослідження: ______________________________________</p>' +
      '<p>Власник пасіки (ПІБ): ' + esc(d.owner.name || '____________________________') + '</p>' +
      '<p>Місце розташування пасіки: ' + esc(apiary ? [apiary.name, apiary.region, apiary.locality].filter(Boolean).join(', ') : '______________________________') + '</p>';
  }
  function formFooter() {
    return '<p style="margin-top:1.5rem">Дата проведення досліджень ____________ &nbsp;&nbsp; Підпис особи, що проводила дослідження ____________</p>' +
      '<p>Підпис керівника підприємства або власника пасіки ____________</p>';
  }
  function docD1(items, d, apiary) {
    var rows = [['№ з/п', 'Номер бджолиної сімʼї', 'Довжина хоботка, мм', 'Ширина 3-го тергіта, мм', 'Кубітальний індекс, % (за Гетце)', 'Дискоїдальне зміщення', 'Висновок за результатами лабораторних досліджень']];
    items.forEach(function (it, i) {
      var c = it.conclusion;
      rows.push([i + 1, it.passport.colony, c.proboscis_mean, c.t3_transverse_mean,
        c.ci_goetze_mean != null ? fmt(c.ci_goetze_mean, 2) + pctTxt(c.ci_alpatov_mean) : c.ci_alpatov_mean != null ? fmt(c.ci_alpatov_mean, 1) + ' %' : '', dsText(c),
        c.conclusion ? (CONCL[c.conclusion] || c.conclusion) + (c.breed_best ? ', ' + c.breed_best : '') : '']);
    });
    return { rows: rows, html: formHeader('Результати лабораторних досліджень показників екстерʼєру бджіл щодо підтвердження їх чистопородності', d, apiary, 'Додаток 2 до Технологічних вимог (наказ Мінагрополітики № 234/2015)') +
      tableHtml(rows) + '<p class="small">Кубітальний індекс подано за Алпатовим (%), як у наказі; у дужках за Гетце. Дискоїдальне зміщення: частки бджіл з позитивним і негативним зміщенням.</p>' + formFooter() };
  }
  function docD2(items, d, apiary) {
    var rows = [['№ з/п', 'Номер бджолиної сімʼї', 'Поведінка при відкритті гнізда (1–4)', 'Забарвлення бджіл (відтінок)', 'Зимостійкість (індекс зимівлі)', 'Печатка меду',
                 'Пігментація, клас 0–3 (лаб.)', 'Довжина хоботка, мм', 'Ширина 3-го тергіта, мм', 'Кубітальний індекс, %', 'Дискоїдальне зміщення', 'Маса одноденної бджоли, мг',
                 'Маса неплідної матки, мг', 'Маса плідної матки, мг', 'Плодючість матки, яєць/добу', 'Висновок щодо расової належності']];
    items.forEach(function (it, i) {
      var p = it.passport, c = it.conclusion;
      rows.push([i + 1, p.colony, p.owner_calmness != null ? p.owner_calmness : (p.owner_gentleness != null ? p.owner_gentleness : ''), p.owner_hair_shade || '', p.owner_winter_index != null ? p.owner_winter_index : '',
        p.owner_capping || '', it.pigment_mean != null ? it.pigment_mean : '', c.proboscis_mean, c.t3_transverse_mean, c.ci_alpatov_mean, dsText(c), it.body_mass_mean != null ? it.body_mass_mean : '',
        '', '', '', c.conclusion ? (CONCL[c.conclusion] || c.conclusion) + (c.breed_best ? ', ' + c.breed_best : '') : '']);
    });
    return { rows: rows, html: formHeader('Відомість оцінки расової належності бджолиних сімей', d, apiary, 'Додаток 3 до Технологічних вимог (наказ № 234/2015); у наказі - «Відомість оцінки породності бджолиних сімей»') +
      tableHtml(rows) + '<p class="small">Перші чотири графи заповнює власник за спостереженнями (паспорт проби, п. 8.14). Маси маток і плодючість у BeeMorf поки не записуються: графи для заповнення вручну.</p>' + formFooter() };
  }
  function docLetter(items, d) {
    var rows = [['№', 'Код проби', 'Пасіка', 'Сімʼя', 'Дата відбору', 'Вид дослідження', 'Кількість бджіл', 'Фіксація', 'Генетичних зразків']];
    items.forEach(function (it, i) {
      var p = it.passport;
      rows.push([i + 1, p.sample, p.apiary, p.colony, p.date || '', p.purpose, p.n_bees != null ? p.n_bees : '', p.fixation || '', it.n_dna || '']);
    });
    var purposes = items.map(function (it) { return it.passport.purpose; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ');
    return { rows: rows, html: '<h2 style="text-align:center">Супровідний лист до проб</h2><div class="tbl-wrap"><table class="tbl"><tbody>' + [
        ['Відправник (установа або власник пасіки, адреса, телефон)', d.owner.name || ''], ['Одержувач (лабораторія)', ''], ['Дата відправлення', ''],
        ['Вид дослідження (P - племінне / O - ознайомче)', purposes], ['Вид аналізу (морфометрія / генетика: мтДНК, SNP, мікросателіти)', ''],
        ['Кількість проб', items.length], ['Спосіб фіксації і зберігання', items.map(function (it) { return it.passport.fixation; }).filter(Boolean).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ')],
        ['Особливі умови (заморожено, холодоагент)', ''], ['Відповідальна особа (ПІБ, підпис)', '']
      ].map(function (r) { return '<tr><th style="width:45%;white-space:normal">' + esc(r[0]) + '</th><td>' + esc(r[1]) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<h3>Перелік проб</h3>' + tableHtml(rows) };
  }
  function docLabels(items) {
    return { rows: [], html: '<p class="small muted no-print">Кожна етикетка 2,5 × 2,5 см. Після друку обвести текст простим олівцем або писати олівцем по порожніх полях: чорнило розчиняється в спирті.</p>' +
      '<div style="display:flex;flex-wrap:wrap;gap:2mm">' + items.map(function (it) {
        var p = it.passport;
        return '<div style="width:25mm;height:25mm;border:0.3mm solid #000;padding:1.2mm;font-size:6.5pt;line-height:1.25;overflow:hidden;box-sizing:border-box;background:#fff;color:#000">' +
          '<b>' + esc(p.sample) + '</b><br>' + esc(p.apiary) + '<br>Сімʼя ' + esc(p.colony) + '<br>' + esc(p.date || '') + '<br>' + esc(p.purpose) + '</div>';
      }).join('') + '</div>' };
  }
  function docPassports(items) {
    var F = S.forms.sheets.passport.fields;
    return { rows: [], html: items.map(function (it, i) {
      var p = it.passport;
      return '<div class="' + (i ? 'print-sheet' : '') + '"><h2>Паспорт проби ' + esc(p.sample) + '</h2><div class="tbl-wrap"><table class="tbl"><tbody>' + F.map(function (f) {
        var v = p[f.key];
        return '<tr><th style="width:45%;white-space:normal">' + esc(f.label) + '</th><td>' + esc(v == null ? '' : (f.option_labels ? (f.option_labels[v] || v) : v)) + '</td></tr>';
      }).join('') + '</tbody></table></div><p>Хто відібрав (ПІБ, підпис) ______________________</p></div>';
    }).join('') };
  }
  function docMemo() {
    set('<div class="btns no-print"><button class="btn primary" id="pr">Друкувати</button><a class="btn" href="#/docs">Документи</a></div>' +
      '<h1>Памʼятка для власника пасіки з відбору і пересилання проб</h1>' +
      '<p><b>Матеріали:</b> скляні флакони до 50 мл або контейнери за кількістю сімей; банка з етиловим спиртом 70 % з кришкою (або місце в морозильнику); марлеві мішечки; етикетки 2,5 × 2,5 см і простий олівець; бланки паспорта проби; телефон з GPS; для генетики пробірки 1,5–2 мл зі спиртом 95–96 % (лише для еталонних сімей або на вимогу лабораторії).</p>' +
      '<p><b>Строк відбору:</b> для племінного дослідження (P) у серпні, після завершення медозбору, усі сімʼї в один і той самий період; для ознайомчого (O) у будь-який час активного сезону, коли в сімʼї є зрілий печатний розплід, із записом дати. Лише здорові сімʼї на стільниках зі стандартною коміркою.</p>' +
      '<p><b>Порядок відбору проби з однієї сімʼї:</b></p><ol>' +
      '<li>вийняти з центру гнізда рамку зі зрілим печатним розплодом, на якому виходять молоді бджоли;</li>' +
      '<li>переконатися, що на цій ділянці рамки немає матки;</li>' +
      '<li>зібрати у флакон пінцетом або ексгаустером 30–50 (рекомендовано 50) молодих бджіл, які щойно вийшли з комірок; льотних бджіл з льотка і бджіл з квітів не брати;</li>' +
      '<li>одразу підписати етикетку олівцем: назва пасіки, номер сімʼї, дата, код проби, і вкласти її в мішечок разом з бджолами;</li>' +
      '<li>перенести мішечок у банку зі спиртом 70 % або покласти флакон у морозильник;</li>' +
      '<li>заповнити паспорт проби (у BeeMorf або на бланку) і записати GPS-координати пасіки.</li></ol>' +
      '<p><b>Пересилання:</b> щільно закрити банки, обгорнути, щоб не розбилися; додати супровідний лист і паспорти проб; заморожені проби відправляти в термосумці з холодоагентом. Спирт легкозаймистий, тому умови пересилання узгодити з перевізником.</p>' +
      '<p><b>Не допускається:</b> підписувати етикетки ручкою чи фломастером; змішувати бджіл різних сімей в одному мішечку; відбирати старих (льотних) бджіл; відбирати тканини матки без вказівки лабораторії.</p>' +
      '<p><b>Ознаки, які оцінює власник протягом сезону:</b> забарвлення бджіл, миролюбність і поведінку на стільнику, печатку меду, зимостійкість (за кількістю вуличок восени і навесні) і ройливість за єдиними шкалами п. 8.14. Результати заносять у паспорт проби.</p>' +
      '<p><b>Результат:</b> для племінного дослідження результати лабораторних досліджень за формою наказу № 234/2015 і, для еталонних сімей, результат генетичного аналізу. На їх основі власник складає відомість оцінки расової належності.</p>' +
      '<p class="small muted">Додаток Ж методичних рекомендацій.</p>');
    qs('#pr').addEventListener('click', function () { window.print(); });
  }
  function docCalib() {
    var cols = ['Дата', 'Прилад (мікроскоп, камера, сканер)', 'Обʼєктив / збільшення', 'Еталон (обʼєкт-мікрометр, лінійка)', 'Відома довжина, мм', 'Поділок або пікселів', 'Ціна поділки, мм або пікс/мм', 'Хто виконав'];
    set('<div class="btns no-print"><button class="btn primary" id="pr">Друкувати</button><a class="btn" href="#/docs">Документи</a></div>' +
      '<h1>Журнал калібрування</h1><p class="small">Розділ 7 методичних рекомендацій: окуляр-мікрометр (7.2), камера і сканер (7.3). Калібрування повторюють після кожної зміни збільшення або налаштувань.</p>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr>' + cols.map(function (c) { return '<th style="white-space:normal">' + c + '</th>'; }).join('') + '</tr></thead><tbody>' +
      Array.apply(null, Array(20)).map(function () { return '<tr>' + cols.map(function () { return '<td style="height:2em"></td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>');
    qs('#pr').addEventListener('click', function () { window.print(); });
  }

  // ───────────────────────────────────────────── довідка ───
  /* Сторінка «Параметри і джерела»: усе, за чим сайт визначає лінію, підвид і расу, з посиланнями.
     Норми КІ/ДЗ беруться з налаштувань (те саме, що бачить підказка), тому сторінка завжди актуальна. */
  function criteria() {
    var N = normsOf(), I = country() !== 'UA';   // 1.48.2: для іншої країни без посилань на методику 09 і наказ № 234 - лише міжнародні джерела
    var c09 = function (t) { return I ? String(t).replace(/\s*\(09,[^)]*\)/g, '').replace(/\s*\(методика 09[^)]*\)/g, '') : t; };
    var link = function (t) { return esc(t).replace(/(https?:\/\/[^\s;,]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>'); };
    var ref = function (t, url) { return '<li>' + esc(t) + (url ? ' <a href="' + url + '" target="_blank" rel="noopener">' + esc(url.replace(/^https:\/\/(doi\.org\/)?/, url.indexOf('doi.org') > 0 ? 'DOI ' : '')) + '</a>' : '') + '</li>'; };
    var grp = function (g) {
      var races = N.races.filter(function (r) { return (r.group || 'ua') === g; });
      return N.sources.filter(function (sr) { return races.some(function (r) { return sr.ranges && sr.ranges[r.id]; }); }).map(function (sr) {
        return '<h3>' + esc(c09(sr.name)) + (sr.enabled ? '' : ' <span class="muted">(вимкнено)</span>') + '</h3>' +
          '<p class="small">' + (sr.cite ? link(sr.cite) : '<span class="muted">Джерело не вказано.</span>') + '</p>' +
          '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>' + (g === 'intl' ? 'Підвид' : 'Раса') + '</th><th>Норми (КІ ' + (sr.scale === 'goe' ? 'за Гетце a/b' : 'за Алпатовим, %') + ', ДЗ та інші ознаки)</th></tr></thead><tbody>' +
          races.filter(function (r) { return sr.ranges[r.id]; }).map(function (r) { return '<tr><th>' + esc(r.name) + '</th><td>' + esc(normTxt(sr.ranges[r.id], sr.scale)) + '</td></tr>'; }).join('') +
          '</tbody></table></div>';
      }).join('');
    };
    set('<h1>Параметри і джерела</h1>' +
      '<p class="lead">Усе, за чим BeeMorf визначає лінію, підвид і расу бджоли, та звідки взято кожне значення.</p>' +
      '<div class="card"><h2>1. Форма крила: лінія і підвид (головне визначення)</h2>' +
      '<ul><li><b>Ознаки:</b> 19 точок на передньому крилі в порядку IdentiFly; координати вирівнюються прокрустовим методом (форма без розміру й повороту).</li>' +
      '<li><b>Класифікація:</b> лінійний дискримінантний аналіз, ймовірність за відстанню Махаланобіса з урахуванням похибки розстановки точок.</li>' +
      '<li><b>Еталон:</b> 1832 крила зі 187 сімей; 4 еволюційні лінії (A, C, M, O) і 25 підвидів.</li>' +
      '<li><b>Точки</b> ставляться автоматично; крило відхиляється, якщо форма не схожа на крило медоносної бджоли.</li></ul>' +
      '<p class="small"><b>Джерела:</b></p><ul class="small">' +
      ref('Nawrocka A. et al. Computer software for identification of honey bee subspecies and evolutionary lineages. Apidologie, 2018, 49(2): 172–184.', 'https://doi.org/10.1007/s13592-017-0538-y') +
      ref('Еталонні дані Nawrocka et al. 2018 (Zenodo, CC BY 4.0).', 'https://doi.org/10.5281/zenodo.7567336') +
      ref('Oleksa A. et al. Honey bee (Apis mellifera) wing images: a tool for identification and conservation. GigaScience, 2023, 12: giad019 (формат координат, демо-крило).', 'https://doi.org/10.1093/gigascience/giad019') +
      (I ? '' : ref('Методика BeeMorf 09, 8.1 (форма крила за 19 точками).', '')) + '</ul></div>' +
      '<div class="card"><h2>2. Класичні ознаки крила</h2><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Ознака</th><th>Як рахується</th><th>Джерело</th></tr></thead><tbody>' +
      '<tr><th>Кубітальний індекс за Гетце</th><td>a / b: a - відрізок між точками 2 і 4, b - між точками 1 і 2; поруч 90 % межі з урахуванням похибки точок</td><td>Ruttner, Tassencourt, Louveaux 1978 (<a href="https://doi.org/10.1051/apido:19780408" target="_blank" rel="noopener">DOI</a>); Tofilski, <a href="https://honeybee.drawwing.org/book/cubital-index" target="_blank" rel="noopener">Cubital index</a></td></tr>' +
      (I ? '' : '<tr><th>Кубітальний індекс за Алпатовим</th><td>100 · b / a, %</td><td>наказ № 234/2015; монографія 2021; методика 09, 8.2</td></tr>') +
      '<tr><th>Дискоїдальне зміщення</th><td>готується: формулу для 19 точок звіряємо з перевіреним джерелом, тому на сайті поки не показуємо. Координати точок зберігаються, тож пізніше його можна буде перерахувати</td><td>' + (I ? 'Ruttner 1988' : 'наказ № 234/2015; методика 09, 8.3') + '</td></tr>' +
      '<tr><th>Гантельний індекс</th><td>(1–4) / (3–6), <span class="muted">попередньо; у чек-листі рас лише там, де є норма</span></td><td>' + (I ? '' : 'методика 09, 8.3; ') + 'для темної лісової менше 0,923 - Herdebuchreglement apisuisse 2013 (<a href="https://apis-mellifera-mellifera.de/downloads/herdebuchreglement_2013d1.pdf" target="_blank" rel="noopener">PDF</a>)</td></tr>' +
      '</tbody></table></div></div>' +
      '<div class="card"><h2>3. Норми міжнародних підвидів</h2><p class="small muted">Довідково: за кубітальним індексом підвиди сильно перекриваються, тому головне - форма крила (розділ 1).' + (I ? '' : ' Значення з методики BeeMorf 09, додаток Е.') + '</p>' + grp('intl') + '</div>' +
      (I ? '' : 
      '<div class="card"><h2>4. Норми українських рас</h2><p class="small muted">Методика BeeMorf 09, таблиця 2.4. Звʼязок рас з підвидами: ' +
        N.races.filter(function (r) { return (r.group || 'ua') === 'ua'; }).map(function (r) { return esc(r.name) + ' ~ ' + (r.near || []).map(sspName).join(', '); }).join('; ') +
        ' (методика 09, 1.5.2). Хоботок, тергіти, воскове дзеркальце й інші ознаки тіла вносяться у вкладці проби «Ознаки тіла»; висновок проби порівнює їх з цими нормами.</p>' + grp('ua') + '</div>') +
      '<p class="small muted">Норми редагує адміністратор у розділі «Адміністрування → Норми рас»; ця сторінка завжди показує чинні значення.</p>' +
      '<p class="small muted">Логотип: крило бджоли з фото автора BeeMorf; стики жилок звірено з відкритим набором фото крил бджоли з України (Sanzhara et al. 2026, CC BY 4.0). Шрифт логотипа й заголовків Montserrat (SIL Open Font License 1.1).</p>');
  }
  /* 1.45.0: умови користування - один текст для сервера (SEO) і застосунку: assets/data/terms.html. */
  var TERMS_V = '2026-12-29';
  function termsPage() {
    set('<h1>Умови користування</h1><div class="card terms"><p class="muted">Завантаження…</p></div>');
    fetch(BMApi.base + 'assets/data/terms.html', { cache: 'no-cache' }).then(function (r) { return r.text(); }).then(function (t) { var c = qs('.terms'); if (c) c.innerHTML = t; });
  }
  function termsLine() { return '<p class="small muted">Входячи, ви приймаєте <a href="' + BMApi.base + 'terms">умови користування</a>: виміри без імен ідуть у базу, фото лишаються у вас.</p>'; }
  function help() {
    set('<h1>Довідка</h1><p><a class="btn" href="' + PUB('criteria') + '">Параметри визначення раси і джерела</a></p>' +
      '<h2>19 точок на крилі</h2><div id="pts"></div>' +
      '<p class="small"><b>Розмір центроїда</b>: корінь із суми квадратів відстаней 19 точок до їхнього центру, у мм за масштабом.</p>' +
      '<div class="hlp-g"><details class="hlp"><summary>Фото крила</summary><ul><li>Праве переднє крило робочої бджоли, розправлене між предметними стеклами, без складок і бульбашок.</li>' +
      '<li>Сканер 2400 dpi (94,488 пікс/мм) або 1200 dpi (47,244 пікс/мм), чи камера мікроскопа з фото лінійки при тому самому збільшенні.</li>' +
      '<li>Орієнтація як у IdentiFly: основа крила праворуч, передній край угору. Бік крила записують під час препарування: на фото праве й ліве не розрізнити.</li></ul>' + '</details>' +
      '<details class="hlp"><summary>Скельце з багатьма крилами</summary><ul><li>Світло крізь матову плівку, кальку або LED-панель, не голий екран.</li>' +
      '<li>Телефон на опорі, 10–15 см до скельця, без зуму; фокус - дотиком на крила.</li>' +
      '<li>Фото передавайте файлом (пошта, диск), не через месенджер: він стискає фото, і точки стають орієнтовними.</li></ul>' + '</details>' +
      '<details class="hlp"><summary>Як читати результат</summary><ul>' +
      '<li>Угорі - виміряне: кубітальний індекс (a/b), гантельний індекс, дискоїдальне зміщення. Для кількох крил - середні.</li>' +
      '<li>Графік: смуга - норма кубітального індексу раси, лінія - ваше крило або середнє, риски - окремі крила. Раси - ті, що поширені у вашій країні.</li>' +
      '<li>Раси стоять згори вниз за збігом: 1) більша частка крил у межах норми; 2) ближче до середини смуги; 3) поширеніша в країні. Це порядок схожості, а не ймовірність.</li>' +
      '<li>«Найближче до: …» сайт пише лише від 10 крил і лише про раси з графіка.</li>' +
      '<li>«Форма крила: лінія …» - еволюційна лінія (A, C, M, O) за всіма 19 точками.</li>' +
      '<li>Крило показує схожість, а не точну расу; висновок для племінного обліку дає лише лабораторна перевірка.</li></ul>' + '</details>' +
      '<details class="hlp"><summary>Керування</summary><ul><li>Дотик - наступна точка; потягнути точку - перемістити (зʼявиться лупа).</li><li>Два пальці або коліщатко миші - масштаб; потягнути фото - зсув.</li>' +
      '<li>На компʼютері: стрілки зсувають вибрану точку на 1 піксель, Shift+стрілка на 10, Ctrl+Z скасовує.</li></ul>' + '</details>' +
      '<details class="hlp"><summary>Вивантаження</summary><p>TPS і CSV координат відкриваються в IdentiFly, MorphoJ, tpsRelw, R (geomorph) і сумісні з відкритою базою крил Oleksa et al. 2023 (Zenodo, DOI 10.5281/zenodo.7244070). ' +
      (country() === 'UA' ? 'Таблиці XLSX/CSV мають колонки шаблону методичних рекомендацій.' : '') + '</p></details></div>' +
      (standalone() ? '' : '<p class="small"><a href="#install">Встановити застосунок</a> на телефон чи компʼютер.</p>') +
      (verFull() ? '<p class="small muted">' + esc(verFull()) + ' Унизу праворуч на кожному екрані: website - версія сайту, scan - версія розпізнавання крила.</p>' : ''));
    if (window.BMPoints && qs('#pts')) try { BMPoints.mount(qs('#pts')); } catch (e) {}
  }

  // ───────────────────────────────────────────── запуск ───
  /* Після входу, коли браузер вільний, заздалегідь завантажуємо все для роботи без мережі: моделі розпізнавання,
     модулі й сторінку швидкого розрахунку. Службовий процес збереже їх у кеші. Раз за відкриття сайту. */
  var WARMED = false;
  /* «Готово до роботи без інтернету» (1.25.0): перевіряємо, що в кеші пристрою є сайт, розпізнавання й моделі,
     і просимо браузер не стирати їх самому (постійне сховище). Стан видно в Профілі й на сторінці «Крило». */
  var OFFREADY = null;
  function offCheck() {
    if (!window.caches) return Promise.resolve(null);
    var need = [/assets\/data\/wing_model/, /assets\/js\/auto\.js/, /\/quick$/, /assets\/js\/app\.js/];
    return caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.open(k).then(function (c) { return c.keys(); }); })); }).then(function (a) {
      var urls = [].concat.apply([], a).map(function (r) { return r.url; });
      var ok = need.every(function (re) { return urls.some(function (u) { return re.test(u); }); });
      var per = navigator.storage && navigator.storage.persist ? navigator.storage.persist().catch(function () { return false; }) : Promise.resolve(false);
      return per.then(function (p) {
        OFFREADY = { ok: ok, persist: !!p, site: (S.versions || {}).site || '', rec: window.BMAuto && BMAuto.version || (S.versions || {}).recognition || '' };
        try { if (ok) localStorage.setItem('bm-offready', JSON.stringify(OFFREADY)); } catch (e) {}
        var el = document.getElementById('offready'); if (el) el.outerHTML = offReadyHtml();
        return OFFREADY;
      });
    }).catch(function () { return null; });
  }
  function offReadyHtml() {
    var r = OFFREADY; if (!r) { try { r = JSON.parse(localStorage.getItem('bm-offready') || 'null'); } catch (e) {} }
    if (!r) return '<p class="small muted" id="offready">Робота без інтернету: готуємо (завантажуємо розпізнавання на пристрій)…</p>';
    return r.ok ? '<p class="small ok-t" id="offready">✓ Готово до роботи без інтернету: сайт ' + esc(r.site) + ', розпізнавання ' + esc(r.rec) + '.' +
        (r.persist ? '' : ' <span class="muted">Браузер може сам очистити пам\u02bcять: встановіть сайт на головний екран і не очищайте дані браузера.</span>') + (OUTN ? ' Ненадісланих змін: ' + OUTN + '.' : '') + '</p>'
      : '<p class="small bad-t" id="offready">Робота без інтернету ще не готова: відкрийте сторінку «Крило» з інтернетом і дочекайтеся завантаження.</p>';
  }
  function warmOffline() {
    if (WARMED || !('serviceWorker' in navigator)) return; WARMED = true;
    var b = document.body, m = b.getAttribute('data-model') || '', abs = function (u) { return new URL(u, location.href).href; };
    var urls = [m, m.replace(/wing_model\.json/, 'wing_nn.json'), m.replace(/wing_model\.json/, 'wing_ref.json'), m.replace(/wing_model\.json/, 'wing_small.json'), b.getAttribute('data-worker'), b.getAttribute('data-objworker'), b.getAttribute('data-objects'), BMApi.base + 'quick']
      .filter(Boolean).map(abs);
    var scr = document.querySelector('script[src*="auto.js"]'); if (scr) urls.push(abs(scr.getAttribute('src')));
    var go = function () { navigator.serviceWorker.ready.then(function () {
      return Promise.all(urls.map(function (u, i) { return new Promise(function (r) { setTimeout(r, i * 300); }).then(function () {
        return fetch(u, { credentials: 'same-origin', mode: /\/quick$/.test(u) ? 'same-origin' : 'cors' }).then(function (x) { return x.ok; }, function () { return false; }); }); }));
    }).then(offCheck); };
    if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 8000 }); else setTimeout(go, 3000);
  }
  /* Смуга «Немає звʼязку» і лічильник змін у черзі. Коли мережа повертається, перевіряємо вхід і надсилаємо чергу. */
  var OUTN = 0, OUTREJ = 0, OUTWAIT = 0, NEEDLOGIN = false;
  function offBar() {
    var el = document.getElementById('offbar'), show = S.offline || OUTN > 0 || OUTREJ > 0 || OUTWAIT > 0;
    if (!show) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'offbar'; el.className = 'offbar'; el.setAttribute('role', 'status'); document.body.insertBefore(el, document.querySelector('main')); }
    var t = S.offline ? 'Немає звʼязку. Показуємо збережене на цьому пристрої.' : '';
    if (OUTN) t += (t ? ' ' : '') + 'Змін чекають на надсилання: ' + OUTN + '. ' + (NEEDLOGIN && !S.offline ? 'Строк входу минув: увійдіть знову, і ми надішлемо їх самі. Зміни збережено на цьому пристрої.' : 'Надішлемо самі, щойно звʼязок із сервером відновиться.');
    if (OUTWAIT && !S.me) t += (t ? ' ' : '') + 'На цьому пристрої є ненадіслані зміни (' + OUTWAIT + '). Увійдіть тим самим обліковим записом, і ми їх надішлемо.';
    if (OUTREJ) t += (t ? ' ' : '') + 'Потрібне ваше рішення: ' + OUTREJ + ' (конфлікт або сервер не прийняв). Зміни лишаються на пристрої.';
    el.innerHTML = esc(t) + (OUTN || OUTREJ ? ' <a class="btn sm" href="#/outbox">Чекає надсилання</a> <button type="button" class="btn sm" id="ob-save">Зберегти файлом</button>' : '') +
      (OUTREJ ? ' <button type="button" class="btn sm" id="ob-drop">Прибрати неприйняті</button>' : '') +
      ((NEEDLOGIN && OUTN || OUTWAIT && !S.me) && !S.offline ? ' <a class="btn sm primary" href="#/login">Увійти</a>' : '');
    var sv = el.querySelector('#ob-save'), dr = el.querySelector('#ob-drop');
    if (sv) sv.onclick = function () { BMApi.exportOut().then(function (j) { download('beemorf-nenadislani-' + new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-') + '.json', 'application/json', j); OBSAVED = true; }); };
    if (dr) dr.onclick = function () {
      if (!OBSAVED && !window.confirm('Неприйняті сервером зміни буде стерто з пристрою. Спершу збережіть їх файлом. Стерти?')) return;
      BMApi.dropRejected();
    };
  }
  var OBSAVED = false;
  window.addEventListener('bm-outbox', function (e) { var d = e.detail || {}; OUTN = d.n || 0; OUTREJ = d.rej || 0; OUTWAIT = d.wait || 0; if (!OUTN) NEEDLOGIN = false; offBar(); if (S.me && !isStaff()) nav(); });
  setInterval(function () { if (OUTN && navigator.onLine !== false && !NEEDLOGIN) BMApi.flush(); }, 60000);   // мережа буває «є», але сервер недоступний
  window.addEventListener('offline', function () { S.offline = true; offBar(); });
  window.addEventListener('online', function () { loadMe().then(function () { BMApi.flush(); }).catch(function () {}); });
  window.addEventListener('bm-flushed', function (e) {
    var r = e.detail || {};
    if (r.auth) { NEEDLOGIN = true; offBar(); if (!S.offline) toast('Строк входу минув. Увійдіть знову, і зміни з пристрою надішлемо самі.', true); }
    else NEEDLOGIN = false;
    if (r.sent) toast('Надіслано на сервер змін, зроблених без мережі: ' + r.sent + '.');
    if (r.failed && r.failed.length) toast('Не прийнято сервером: ' + r.failed.map(function (f) { return f.label + ' (' + f.error + ')'; }).join('; ') + '. Їх збережено на пристрої, можна зберегти файлом.', true);
    if (!DIRTY && !S.editor && !(Q.items || []).length) route();
  });
  /* Без мережі: беремо останню відповідь /me з цього пристрою (лише для входу, який уже був тут), і сайт працює
     зі збереженим. Ключ стирається при виході. */
  function loadMe() {
    return BMApi.get('/me').then(function (d) {
      S.offline = false; offBar();
      try { if (d.user) { var c = JSON.parse(JSON.stringify(d)); delete c.csrf; delete c.expired; localStorage.setItem('bm-me', JSON.stringify(c)); } else localStorage.removeItem('bm-me'); } catch (e) {}
      return d;
    }, function (e) {
      var c = null; try { c = JSON.parse(localStorage.getItem('bm-me') || 'null'); } catch (x) {}
      if (!(e && e.status === 0) || !c) throw e;
      S.offline = true; return c;
    }).then(function (d) {
      BMApi.setUser(d.user ? d.user.id : 0);
      if (d.user) { BMApi.setOffline(d.offline_days, !S.offline); if (!S.offline) BMApi.dropOthers(d.user.id); }
      else if (!S.offline) BMApi.dropOthers(-1);   // строк входу минув: копії сторінок стираємо, черга лишається
      if (!S.offline && d.user && d.access !== false) warmOffline();
      if (d.expired) toast('Сесію закрито через перерву в роботі або закінчення строку входу. Увійдіть ще раз.', true);
      S.me = d.user; S.google = d.google; S.limits = d.limits || {}; S.notice = d.notice; S.ordersOn = !!d.orders_on; S.norms = d.ua_norms || null; S.statsOn = d.stats_on !== false; S.rawOn = d.raw_on !== false; S.algoVer = d.algo_ver || ''; S.closed = !!d.closed; S.tier = d.tier || null; S.access = d.access !== false; S.guestSingle = !!d.guest_single; S.accPending = d.access_pending || 0; S.normsVer = d.norms_ver || ''; S.versions = d.versions || {}; verFix();
      S.test = d.test || null; S.canTest = !!d.can_test;
      testBar();
      var n = document.getElementById('notice');
      if (S.notice) {
        if (!n) { n = document.createElement('div'); n.id = 'notice'; n.className = 'notice'; document.body.insertBefore(n, document.querySelector('main')); }
        n.textContent = S.notice;
      } else if (n) n.remove();
    });
  }

  /* Тестовий режим «Спробувати як…»: смуга вгорі на кожній сторінці, перемикання ролі в один дотик і «Повернутися до себе».
     Роль адміністратора в базі не змінюється: сервер переводить сесію на тестову особу (Test.php). */
  function testBar() {
    var b = document.getElementById('testbar');
    if (!S.test) { if (b) b.remove(); document.body.classList.remove('test-on'); return; }
    if (!b) { b = document.createElement('div'); b.id = 'testbar'; b.className = 'testbar'; document.body.insertBefore(b, document.querySelector('header.top')); }
    document.body.classList.add('test-on');
    b.innerHTML = '<span class="tb-t">Тестовий режим: ви <b>' + esc(S.me.role_name) + '</b></span><span class="tb-r">' +
      S.test.roles.map(function (r) { return r.role === S.test.role ? '' : '<button type="button" class="tb-b" data-tas="' + r.role + '">' + esc(r.name) + '</button>'; }).join('') +
      '<button type="button" class="tb-b tb-x" data-texit="1">Повернутися до себе</button></span>';    var fit = function () { var x = document.getElementById('testbar'); document.documentElement.style.setProperty('--tbh', x ? x.offsetHeight + 'px' : '0px'); };
    fit(); if (!S.tbFit) { S.tbFit = 1; window.addEventListener('resize', fit); }
  }
  function testCard(rows) {
    return '<div class="card test-card"><h3>Спробувати як…</h3><p class="small">Тестовий режим: сайт показує себе так, як бачить людина з цією роллю. Ваша роль адміністратора не змінюється. ' +
      'Ви працюєте від імені окремої тестової особи (Тестовий клієнт, Тестовий науковець…), бачите лише тестові дані, справжніх людей і проб не торкаєтесь, листи не надсилаються. ' +
      'У Тестового клієнта вже є проба з 10 демо-крилами, з неї можна замовити висновок.</p><div class="btns">' +
      [['amateur', 'Користувач'], ['scientist', 'Науковець'], ['expert', 'Керівник']].map(function (r) { return '<button type="button" class="btn sm" data-tas="' + r[0] + '">' + r[1] + '</button>'; }).join('') + '</div>' +
      (rows ? '<p class="small muted">Тестових записів зараз: ' + rows + '. <button type="button" class="linkish" data-tclear="1">Очистити тестові дані</button></p>' : '') + '</div>';
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-tas],[data-texit],[data-tclear]');
    if (!t) return;
    var role = t.getAttribute('data-tas');
    if (role) {
      t.disabled = true;
      BMApi.post('/test/enter', { role: role }).then(loadMe).then(function () {
        nav(); toast('Тестовий режим: ' + S.me.role_name);
        var h = role === 'scientist' || role === 'expert' ? '#/orders' : '#/cabinet';
        if (location.hash === h) route(); else location.hash = h;
      }).catch(function (er) { t.disabled = false; fail(er); });
    } else if (t.hasAttribute('data-texit')) {
      BMApi.post('/test/exit').then(loadMe).then(function () { nav(); toast('Ви знову адміністратор'); if (location.hash === '#/admin/overview') route(); else location.hash = '#/admin/overview'; }).catch(fail);
    } else {
      if (!confirm('Стерти всі тестові проби, крила й замовлення? Справжні дані не зміняться. Повернути не вийде.')) return;
      BMApi.post('/admin/test/clear').then(function (r) { toast('Тестові дані стерто'); route(); }).catch(fail);
    }
  });

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); S.installEvt = e;
    var i = document.getElementById('install'); if (i) i.classList.remove('hidden');
  });
  // після встановлення блок зникає одразу, без перезавантаження сторінки
  window.addEventListener('appinstalled', function () {
    S.installEvt = null; var i = document.getElementById('install'); if (i) i.classList.add('hidden');
  });
  window.addEventListener('hashchange', route);

  var formsReq = fetch(BMApi.base + 'assets/data/forms.json', { credentials: 'same-origin' }).then(function (r) { return r.json(); });
  Promise.all([formsReq, loadMe().catch(function (e) { if (e && e.status === 0) { S.offline = true; offBar(); } })]).then(function (r) {
    offBar();
    S.forms = r[0];
    route();
  }).catch(function () {
    set('<h1>Немає звʼязку</h1><p>Без мережі працює лише <a href="' + PUB('quick') + '">швидкий розрахунок</a>.</p>');
  });

  if ('serviceWorker' in navigator) {
    /* Нова версія службового процесу забрала сторінку. Перезавантажуємо, лише коли користувач нічого не робить:
       інакше зникли б фото в обробці, відкритий редактор точок чи незбережена форма. Якщо зайнятий -
       показуємо плашку «Оновити» і оновлюємось при наступному переході між сторінками. */
    var hadCtrl = !!navigator.serviceWorker.controller, reloaded = false;
    document.addEventListener('input', function (e) { if (e.target.closest && e.target.closest('main')) DIRTY = true; }, true);
    document.addEventListener('change', function (e) { if (e.target.closest && e.target.closest('main')) DIRTY = true; if (e.target.type === 'file') { PICKING = Date.now(); try { sessionStorage.removeItem('bm-pick'); } catch (e2) {} var ql = document.getElementById('q-lost'); if (ql) ql.remove(); } }, true);   // 1.50.9: фото вибрали - сторінка зайнята (фото ще читається), не перезавантажувати
    /* Поки відкрито вікно вибору фото, сторінка теж «зайнята»: інакше нова версія сайту перезавантажувала її
       саме тоді, і вибране фото губилося (з другого разу додавалось). */
    document.addEventListener('click', function (e) {
      var t = e.target, l = t.closest && t.closest('label');
      if ((t.tagName === 'INPUT' && t.type === 'file') || (l && l.control && l.control.type === 'file') || (l && l.querySelector && l.querySelector('input[type=file]'))) { PICKING = Date.now(); try { sessionStorage.setItem('bm-pick', String(PICKING)); } catch (e2) {} }
    }, true);
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadCtrl || reloaded) return;
      if (!(Q.items.length || S.editor || DIRTY || PICKING || document.querySelector('.ck-ov, dialog[open]'))) { reloaded = true; location.reload(); return; }   // 1.50.9: після будь-якого вибору фото - лише плашка
      SW_PENDING = true;
      if (document.getElementById('sw-upd')) return;
      var b = document.createElement('div'); b.id = 'sw-upd'; b.className = 'sw-upd';
      b.innerHTML = '<span>Вийшла нова версія сайту. Ваші дані на сторінці збережуться, доки ви не оновите.</span> <button class="btn primary sm" type="button">Оновити</button>';
      b.querySelector('button').addEventListener('click', function () { location.reload(); });
      document.body.appendChild(b);
    });
    window.addEventListener('load', function () { navigator.serviceWorker.register(BMApi.base + 'sw.js').catch(function () {}); });
    /* 1.50.9 (Євген: «сайт постояв, я вставив фото - і пусто»): нову версію шукаємо, коли людина повертається на вкладку, -
       ще до того, як вона щось вибере. Порожня сторінка оновлюється одразу, а з фото чи точками - лише плашка «Оновити». */
    var swCheck = function () { if (document.visibilityState !== 'visible') return; navigator.serviceWorker.getRegistration().then(function (r) { if (r) r.update().catch(function () {}); }).catch(function () {}); };
    document.addEventListener('visibilitychange', swCheck); window.addEventListener('focus', function () { if (!PICKING) swCheck(); });
  }
})();
