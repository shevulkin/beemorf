/*
 * Фоновий потік для автоточок: розпізнавання фото 6 Мп триває кілька секунд,
 * і в головному потоці сторінка б «замерзла». Тут той самий auto.js (BMAuto).
 * Повідомлення: {id, autoUrl, modelUrl, image: ImageData} → {id, result} або {id, error}.
 * Скельце паралельно (auto.js 4.3): {plan: true, image} → result = BMAuto.manyPlan(image);
 * {one: cd, key, image?} → result = BMAuto.manyOne(image, cd). Фото надсилаємо в потік один раз (key), далі лише ділянки.
 */
var IMG = null, IMGKEY = null;
/* global importScripts, BMAuto */
var loaded = false;
self.onmessage = function (e) {
  var m = e.data;
  try {
    if (!loaded) {
      self.BMAuto = { modelUrl: m.modelUrl };
      importScripts(m.autoUrl);
      loaded = true;
    }
    // onProgress(stage, частка 0..1): етапи 'search', 'landmarks', 'check', якщо модуль їх повідомляє.
    var onProgress = function (stage, f, i, n) { self.postMessage({ id: m.id, progress: { stage: stage, f: f, i: i, n: n } }); };
    // m.many: кілька крил на одному фото (auto.js 2.2, detectMany) - етап 'wing', i з n областей.
    if (m.image && m.key) { IMG = m.image; IMGKEY = m.key; }
    if (m.maxCandMs) BMAuto._maxCandMs = m.maxCandMs;   // 1.43.0: межа часу на ділянку для телефона (auto.js 6.0.1)
    BMAuto.ready().then(function () {
      if (m.finish) return BMAuto.manyFinish(m.plan, m.results, m.t0);   // 1.40.0: підсумок скельця у потоці
      if (m.plan) return BMAuto.manyPlan(m.image);
      if (m.one) { if (IMGKEY !== m.key) throw new Error('no_image'); return BMAuto.manyOne(IMG, m.one); }
      return m.many ? BMAuto.detectMany(m.image, { onProgress: onProgress }) : BMAuto.detect(m.image, { onProgress: onProgress });
    })
      .then(function (r) { self.postMessage({ id: m.id, result: r }); },
            function (err) { self.postMessage({ id: m.id, error: String(err && err.message || err) }); });
  } catch (err) {
    self.postMessage({ id: m.id, error: String(err && err.message || err) });
  }
};
