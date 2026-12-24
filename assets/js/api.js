/* Клієнт API: усі звернення сайту до бази йдуть лише сюди. */
(function (root) {
  'use strict';
  var BASE = document.body.getAttribute('data-base') || './';
  var csrf = null;

  function request(method, path, body) {
    var headers = { 'Accept': 'application/json' };
    var opts = { method: method, credentials: 'same-origin', headers: headers };
    if (method === 'POST') {
      if (csrf) headers['X-CSRF'] = csrf;
      if (body instanceof FormData) opts.body = body;
      else { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body || {}); }
    }
    return fetch(BASE + 'api' + path, opts).then(function (res) {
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
      var r = indexedDB.open('beemorf', 1);
      r.onupgradeneeded = function () { var d = r.result; d.createObjectStore('get'); d.createObjectStore('out', { keyPath: 'id', autoIncrement: true }); };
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
  function cacheGet(p) { return uid ? tx('get', 'readonly', function (st) { return st.get(uid + '|' + p); }).catch(function () { return null; }) : Promise.resolve(null); }
  function cachePut(p, data) { if (uid && !NOCACHE.test(p)) tx('get', 'readwrite', function (st) { st.put({ at: Date.now(), data: data }, uid + '|' + p); }).catch(function () {}); }
  function emit() { outCount().then(function (n) { try { root.dispatchEvent(new CustomEvent('bm-outbox', { detail: { n: n } })); } catch (e) {} }); }
  function outAll() { return uid ? tx('out', 'readonly', function (st) { return st.getAll(); }).then(function (a) { return (a || []).filter(function (x) { return x.uid === uid; }); }).catch(function () { return []; }) : Promise.resolve([]); }
  function outCount() { return outAll().then(function (a) { return a.length; }); }
  function enqueue(item) { item.uid = uid; item.at = Date.now(); return tx('out', 'readwrite', function (st) { st.add(item); }).then(function () { emit(); return { ok: true, queued: true }; }); }
  function formToList(form) { var a = []; form.forEach(function (v, k) { a.push([k, v]); }); return a; }
  function listToForm(a) { var f = new FormData(); a.forEach(function (x) { if (x[1] instanceof Blob) f.append(x[0], x[1], x[1].name || 'file'); else f.append(x[0], x[1]); }); return f; }
  var flushing = null;
  /* Надсилаємо чергу по одній зміні, у тому ж порядку. Відповідь сервера з помилкою (не мережа) прибирає зміну з черги
     й потрапляє у звіт: інакше одна невалідна зміна назавжди блокувала б решту. */
  function flush() {
    if (flushing || !uid || (root.navigator && navigator.onLine === false)) return flushing || Promise.resolve({ sent: 0, failed: [] });
    var rep = { sent: 0, failed: [] };
    flushing = outAll().then(function (a) {
      var i = 0;
      function next() {
        if (i >= a.length) return rep;
        var it = a[i++];
        var send = it.kind === 'form' ? root.BMApi.upload(it.path, listToForm(it.form)) : request('POST', it.path, it.body);
        return send.then(function () { rep.sent++; return true; }, function (e) {
          if (e && e.status === 0) throw e;              // мережі знову немає: зупиняємось, решта лишається
          rep.failed.push({ label: it.label || it.path, error: e && e.message }); return true;
        }).then(function () { return tx('out', 'readwrite', function (st) { st.delete(it.id); }); }).then(next);
      }
      return next();
    }).catch(function () { return rep; }).then(function (r) { flushing = null; emit(); if (r.sent || r.failed.length) { try { root.dispatchEvent(new CustomEvent('bm-flushed', { detail: r })); } catch (e) {} } return r; });
    return flushing;
  }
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
    setUser: function (id) { uid = +id || 0; if (uid) { emit(); flush(); } },
    flush: flush,
    outCount: outCount,
    /* Вихід з облікового запису: стираємо все збережене для роботи без мережі на цьому пристрої. */
    clear: function () {
      uid = 0;
      // Копії моделей розпізнавання (закритий тест) теж прибираємо: наступний вхід отримає їх знову після перевірки доступу.
      var models = root.caches ? caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.open(k).then(function (c) {
        return c.keys().then(function (rs) { return Promise.all(rs.filter(function (r) { return /\/assets\/data\/wing_/.test(r.url); }).map(function (r) { return c.delete(r); })); }); }); })); }).catch(function () {}) : null;
      return Promise.all([tx('get', 'readwrite', function (st) { st.clear(); }), tx('out', 'readwrite', function (st) { st.clear(); }), models]).catch(function () {}).then(emit);
    },
    cached: cacheGet,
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
