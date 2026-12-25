/* Клієнт API: усі звернення сайту до бази йдуть лише сюди. */
(function (root) {
  'use strict';
  var BASE = document.body.getAttribute('data-base') || './';
  var csrf = null;

  function request(method, path, body) {
    var headers = { 'Accept': 'application/json' };
    var opts = { method: method, credentials: 'same-origin', headers: headers }, tm = null;
    // GET при поганому зв'язку не чекає вічно: за 6 с вважаємо, що мережі немає, і беремо збережене (1.24.1).
    // POST не обриваємо: сервер міг уже прийняти зміну, повтор із черги її б задвоїв.
    if (method === 'GET' && root.AbortController) { var ac = new AbortController(); opts.signal = ac.signal; tm = setTimeout(function () { ac.abort(); }, 6000); }
    if (method === 'POST') {
      if (csrf) headers['X-CSRF'] = csrf;
      if (body instanceof FormData) opts.body = body;
      else { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body || {}); }
    }
    return fetch(BASE + 'api' + path, opts).then(function (res) {
      if (tm) clearTimeout(tm);
      return res.json().catch(function () { return { ok: false, error: 'Сервер повернув не JSON (' + res.status + ').' }; })
        .then(function (data) {
          if (data && data.csrf) csrf = data.csrf;
          if (!res.ok || data.ok === false) {
            var err = new Error((data && data.error) || ('Помилка ' + res.status));
            err.status = res.status; err.code = data && data.code;
            throw err;
          }
          return data;
        });
    }, function () {
      if (tm) clearTimeout(tm);
      var err = new Error('Немає звʼязку із сервером.');
      err.status = 0; throw err;
    });
  }

  /* Робота без мережі (сайт 1.24.0). Дані лише на цьому пристрої, в IndexedDB, окремо для кожного користувача:
     - 'get': останні відповіді GET (кабінет, проби, дослідження), щоб без мережі показати вже відкрите;
     - 'out': черга змін (виміри, ознаки, фото крил, точки), надсилається по черзі, щойно мережа повернеться.
     Службовий процес API не кешує; при виході з облікового запису все стирається (clear). */
  var uid = 0, dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (!root.indexedDB) return rej(new Error('no idb'));
      var r = indexedDB.open('beemorf', 2);
      // v2 (1.25.0): 'work' - незавершена робота сторінок (фото й точки «Крила»), щоб F5 чи закрита вкладка її не губили.
      r.onupgradeneeded = function () { var d = r.result, has = function (n) { return d.objectStoreNames.contains(n); };
        if (!has('get')) d.createObjectStore('get'); if (!has('out')) d.createObjectStore('out', { keyPath: 'id', autoIncrement: true }); if (!has('work')) d.createObjectStore('work'); };
      r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
    });
    dbp.catch(function () { dbp = null; });
    return dbp;
  }
  function tx(store, mode, fn) {
    return db().then(function (d) { return new Promise(function (res, rej) {
      var t = d.transaction(store, mode), st = t.objectStore(store), out = fn(st);
      t.oncomplete = function () { res(out && 'result' in out ? out.result : out); }; t.onerror = function () { rej(t.error); }; t.onabort = function () { rej(t.error); };
    }); });
  }
  var NOCACHE = /^\/(me|auth|test|admin\/|stats)/;
  /* Замовлення на пристрої (сайт 1.25.0): без контактів і адреси клієнта і лише offDays днів від останнього входу з мережею
     (налаштування адміністратора offline_days, типово 3). Потім без мережі не показуємо; «Крило» й черга працюють далі. */
  var ORD = /^\/orders(\/|$|\?)/, PII = { contact: 1, address: 1, phone: 1, email: 1, customer_email: 1, customer_phone: 1, customer_name: 1, owner_email: 1, owner_phone: 1 };
  var offDays = 3, meAt = 0;
  function stripPii(v) {
    if (Array.isArray(v)) return v.map(stripPii);
    if (v && typeof v === 'object') { var o = {}; Object.keys(v).forEach(function (k) { if (!PII[k]) o[k] = stripPii(v[k]); }); return o; }
    return v;
  }
  function ordHidden(p) { return ORD.test(p) && (!offDays || !meAt || Date.now() - meAt > offDays * 864e5); }
  function cacheGet(p) { return uid && !ordHidden(p) ? tx('get', 'readonly', function (st) { return st.get(uid + '|' + p); }).catch(function () { return null; }) : Promise.resolve(null); }
  function cachePut(p, data) {
    if (!uid || NOCACHE.test(p) || (ORD.test(p) && !offDays)) return;
    var d = ORD.test(p) ? stripPii(data) : data;
    tx('get', 'readwrite', function (st) { st.put({ at: Date.now(), data: d }, uid + '|' + p); }).catch(function () {});
  }
  // Застарілі копії замовлень стираємо з пристрою зовсім, а не лише ховаємо.
  function dropOrders() { return tx('get', 'readwrite', function (st) { var r = st.openCursor(); r.onsuccess = function () { var c = r.result; if (!c) return; if (/^\d+\|\/orders/.test(c.key)) c.delete(); c.continue(); }; }).catch(function () {}); }
  // Без входу (строк минув) зміст черги не показуємо, лише кількість: щоб людина знала, що треба увійти, і нічого не губилось.
  function waitCount() { return uid ? Promise.resolve(0) : tx('out', 'readonly', function (st) { return st.count(); }).catch(function () { return 0; }); }
  function emit() { Promise.all([outCount(), rejCount(), waitCount()]).then(function (c) { try { root.dispatchEvent(new CustomEvent('bm-outbox', { detail: { n: c[0], rej: c[1], wait: c[2] } })); } catch (e) {} }); }
  function outAll() { return uid ? tx('out', 'readonly', function (st) { return st.getAll(); }).then(function (a) { return (a || []).filter(function (x) { return x.uid === uid; }); }).catch(function () { return []; }) : Promise.resolve([]); }
  // Відхилені сервером зміни (422 тощо) не стираємо мовчки: лишаються з позначкою rej, поки людина не збереже їх файлом.
  function outCount() { return outAll().then(function (a) { return a.filter(function (x) { return !x.rej; }).length; }); }
  function rejCount() { return outAll().then(function (a) { return a.filter(function (x) { return x.rej; }).length; }); }
  function enqueue(item) { item.uid = uid; item.at = Date.now(); return tx('out', 'readwrite', function (st) { st.add(item); }).then(function () { emit(); return { ok: true, queued: true }; }); }
  function formToList(form) { var a = []; form.forEach(function (v, k) { a.push([k, v]); }); return a; }
  function listToForm(a) { var f = new FormData(); a.forEach(function (x) { if (x[1] instanceof Blob) f.append(x[0], x[1], x[1].name || 'file'); else f.append(x[0], x[1]); }); return f; }
  var flushing = null;
  /* Надсилаємо чергу по одній зміні, у тому ж порядку.
     - Немає мережі або сервер недоступний (0, 5xx): зупиняємось, усе лишається в черзі.
     - Вхід закінчився (401) або токен сторінки застарів (403 csrf): нічого не видаляємо. Для csrf раз беремо новий токен
       (GET /me) і повторюємо; не вийшло - зупиняємось і просимо увійти (auth у звіті). Надішлемо після входу того самого користувача.
     - Сервер відхилив саму зміну (422, 403 без прав тощо): позначаємо rej і йдемо далі, щоб одна зміна не блокувала решту;
       відхилене лишається на пристрої, доки людина не збереже його файлом (exportOut) і не прибере (dropRejected). (сайт 1.24.1) */
  function refreshCsrf() { return request('GET', '/me').then(function (d) { return !!(d && d.user && +d.user.id === uid); }, function () { return false; }); }
  function sendOne(it) { return it.kind === 'form' ? root.BMApi.upload(it.path, listToForm(it.form)) : request('POST', it.path, it.body); }
  function flush() {
    if (flushing || !uid || (root.navigator && navigator.onLine === false)) return flushing || Promise.resolve({ sent: 0, failed: [] });
    var rep = { sent: 0, failed: [] }, STOP = {};
    flushing = (csrf ? Promise.resolve(true) : refreshCsrf()).then(function (ok) {
      if (!ok) { rep.auth = true; return rep; }
      return outAll().then(function (a) {
        a = a.filter(function (x) { return !x.rej; });
        var i = 0;
        function next() {
          if (i >= a.length) return rep;
          var it = a[i++];
          return sendOne(it).catch(function (e) {
            if (e && e.status === 403 && e.code === 'csrf') return refreshCsrf().then(function (ok) { if (!ok) { rep.auth = true; throw STOP; } return sendOne(it); });
            throw e;
          }).then(function () {
            rep.sent++; return tx('out', 'readwrite', function (st) { st.delete(it.id); });
          }, function (e) {
            if (e === STOP) throw STOP;
            var st = e && e.status;
            if (!st || st >= 500) throw STOP;                              // мережа або сервер: решта лишається
            if (st === 401 || (st === 403 && e.code === 'csrf')) { rep.auth = true; throw STOP; }   // вхід: нічого не губимо
            rep.failed.push({ label: it.label || it.path, error: e && e.message });
            it.rej = { at: Date.now(), status: st, error: (e && e.message) || '' };
            return tx('out', 'readwrite', function (s2) { s2.put(it); });
          }).then(next);
        }
        return next();
      });
    }).catch(function () { return rep; }).then(function (r) { flushing = null; emit(); if (r.sent || r.failed.length || r.auth) { try { root.dispatchEvent(new CustomEvent('bm-flushed', { detail: r })); } catch (e) {} } return r; });
    return flushing;
  }
  /* Запасна копія черги файлом (JSON): ненадіслані й відхилені зміни, фото - як data URL. */
  function blobUrl(b) { return new Promise(function (res) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = function () { res(null); }; r.readAsDataURL(b); }); }
  function exportOut() {
    return outAll().then(function (a) {
      return Promise.all(a.map(function (it) {
        var o = { label: it.label || '', path: it.path, kind: it.kind, at: new Date(it.at).toISOString(), rejected: it.rej || null };
        if (it.kind !== 'form') { o.body = it.body; return o; }
        return Promise.all((it.form || []).map(function (x) { return x[1] instanceof Blob ? blobUrl(x[1]).then(function (u) { return [x[0], { file: x[1].name || 'file', type: x[1].type, dataUrl: u }]; }) : [x[0], x[1]]; }))
          .then(function (f) { o.form = f; return o; });
      })).then(function (items) { return JSON.stringify({ app: 'BeeMorf', kind: 'outbox', saved_at: new Date().toISOString(), user_id: uid, items: items }, null, 1); });
    });
  }
  function dropRejected() { return outAll().then(function (a) { return tx('out', 'readwrite', function (st) { a.forEach(function (x) { if (x.rej) st.delete(x.id); }); }); }).then(emit); }
  root.addEventListener('online', function () { flush(); });

  root.BMApi = {
    base: BASE,
    url: function (path) { return BASE + 'api' + path; },
    /* Без мережі повертаємо збережену відповідь з позначкою _cached (час збереження), якщо вона є. */
    get: function (p) {
      return request('GET', p).then(function (d) { cachePut(p, d); return d; }, function (e) {
        if (e && e.status === 0) return cacheGet(p).then(function (c) { if (!c) throw e; var d = JSON.parse(JSON.stringify(c.data)); d._cached = c.at; return d; });
        throw e;
      });
    },
    /* opts.queue: без мережі зміна стає в чергу на пристрої, відповідь {ok, queued: true}. opts.label - як назвати її у звіті. */
    post: function (p, b, opts) {
      return request('POST', p, b).catch(function (e) {
        if (e && e.status === 0 && opts && opts.queue && uid) return enqueue({ kind: 'json', path: p, body: b || {}, label: opts.label || '' });
        throw e;
      });
    },
    setUser: function (id) { uid = +id || 0; emit(); if (uid) flush(); },
    /* Вхід підтверджено сервером (з мережею): запам'ятовуємо час і строк для копій замовлень. Без мережі - лише читаємо. */
    setOffline: function (days, confirmedNow) {
      offDays = days == null ? 3 : +days;
      try { if (confirmedNow) localStorage.setItem('bm-me-at', String(Date.now())); meAt = +(localStorage.getItem('bm-me-at') || 0); } catch (e) { meAt = confirmedNow ? Date.now() : 0; }
      if (!offDays || (meAt && Date.now() - meAt > offDays * 864e5)) dropOrders();
    },
    /* Інший користувач увійшов на цьому пристрої: копії сторінок попереднього стираємо (черга лишається до його входу). */
    dropOthers: function (keepUid) { return tx('get', 'readwrite', function (st) { var r = st.openCursor(); r.onsuccess = function () { var c = r.result; if (!c) return; if (String(c.key).split('|')[0] !== String(keepUid)) c.delete(); c.continue(); }; }).catch(function () {}); },
    flush: flush,
    outCount: outCount,
    rejCount: rejCount,
    exportOut: exportOut,
    dropRejected: dropRejected,
    /* Вихід з облікового запису: стираємо все збережене для роботи без мережі на цьому пристрої. */
    clear: function () {
      uid = 0;
      // Копії моделей розпізнавання (закритий тест) теж прибираємо: наступний вхід отримає їх знову після перевірки доступу.
      var models = root.caches ? caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.open(k).then(function (c) {
        return c.keys().then(function (rs) { return Promise.all(rs.filter(function (r) { return /\/assets\/data\/wing_/.test(r.url); }).map(function (r) { return c.delete(r); })); }); }); })); }).catch(function () {}) : null;
      return Promise.all([tx('get', 'readwrite', function (st) { st.clear(); }), tx('out', 'readwrite', function (st) { st.clear(); }), tx('work', 'readwrite', function (st) { st.clear(); }), models]).catch(function () {}).then(emit);
    },
    cached: cacheGet,
    /* Незавершена робота на цьому пристрої (лише свого користувача). Фото лишаються тільки тут і стираються з «Очистити» чи виходом. */
    workPut: function (k, v) { return uid ? tx('work', 'readwrite', function (st) { st.put(v, uid + '|' + k); }).catch(function () {}) : Promise.resolve(); },
    workGet: function (k) { return uid ? tx('work', 'readonly', function (st) { return st.get(uid + '|' + k); }).catch(function () { return null; }) : Promise.resolve(null); },
    workDel: function (k) { return uid ? tx('work', 'readwrite', function (st) { st.delete(uid + '|' + k); }).catch(function () {}) : Promise.resolve(); },
    /* Завантаження з поступом (fetch його не показує, тому XHR). */
    upload: function (path, form, onProgress, opts) {
      if (opts && opts.queue && uid) return root.BMApi.upload(path, form, onProgress).catch(function (e) {
        if (e && e.status === 0) return enqueue({ kind: 'form', path: path, form: formToList(form), label: opts.label || '' });
        throw e;
      });
      return new Promise(function (resolve, reject) {
        var x = new XMLHttpRequest();
        x.open('POST', BASE + 'api' + path);
        x.withCredentials = true;
        if (csrf) x.setRequestHeader('X-CSRF', csrf);
        x.setRequestHeader('Accept', 'application/json');
        if (x.upload && onProgress) x.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded / e.total); };
        x.onload = function () {
          var data; try { data = JSON.parse(x.responseText); } catch (e) { data = { ok: false, error: 'Помилка ' + x.status }; }
          if (data && data.csrf) csrf = data.csrf;
          if (x.status >= 200 && x.status < 300 && data.ok !== false) resolve(data); else { var er = new Error(data.error || ('Помилка ' + x.status)); er.status = x.status || 0; reject(er); }
        };
        x.onerror = function () { var e = new Error('Немає звʼязку із сервером.'); e.status = 0; reject(e); };
        x.send(form);
      });
    }
  };
})(this);
