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

  root.BMApi = {
    base: BASE,
    url: function (path) { return BASE + 'api' + path; },
    get: function (p) { return request('GET', p); },
    post: function (p, b) { return request('POST', p, b); },
    /* Завантаження з поступом (fetch його не показує, тому XHR). */
    upload: function (path, form, onProgress) {
      return new Promise(function (resolve, reject) {
        var x = new XMLHttpRequest();
        x.open('POST', BASE + 'api' + path);
        x.withCredentials = true;
        if (csrf) x.setRequestHeader('X-CSRF', csrf);
        x.setRequestHeader('Accept', 'application/json');
        if (x.upload && onProgress) x.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded / e.total); };
        x.onload = function () {
          var data; try { data = JSON.parse(x.responseText); } catch (e) { data = { ok: false, error: 'Помилка ' + x.status }; }
          if (x.status >= 200 && x.status < 300 && data.ok !== false) resolve(data); else reject(new Error(data.error || ('Помилка ' + x.status)));
        };
        x.onerror = function () { reject(new Error('Немає звʼязку із сервером.')); };
        x.send(form);
      });
    }
  };
})(this);
