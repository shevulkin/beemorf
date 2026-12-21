/*
 * Фоновий потік для автоточок: розпізнавання фото 6 Мп триває кілька секунд,
 * і в головному потоці сторінка б «замерзла». Тут той самий auto.js (BMAuto).
 * Повідомлення: {id, autoUrl, modelUrl, image: ImageData} → {id, result} або {id, error}.
 */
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
    var onProgress = function (stage, f) { self.postMessage({ id: m.id, progress: { stage: stage, f: f } }); };
    BMAuto.ready().then(function () { return BMAuto.detect(m.image, { onProgress: onProgress }); })
      .then(function (r) { self.postMessage({ id: m.id, result: r }); },
            function (err) { self.postMessage({ id: m.id, error: String(err && err.message || err) }); });
  } catch (err) {
    self.postMessage({ id: m.id, error: String(err && err.message || err) });
  }
};
