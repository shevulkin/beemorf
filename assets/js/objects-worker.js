/*
 * Фоновий потік для objects.js (хоботки, лінійка й шкала на фото, пробна версія 0.x):
 * розбір фото триває до секунди, у головному потоці сторінка б «замерзла».
 * Повідомлення: {id, url, image: ImageData, prep?, scaleImage?: ImageData, tickMm?} → {id, result, scale} або {id, error}.
 * Для препарату нижньої губи (prep 'labium') шкалу калібруємо тут же: обʼєкт масштабу не передаємо між потоками.
 */
/* global importScripts, BMObjects */
var loaded = false;
self.onmessage = function (e) {
  var m = e.data;
  try {
    if (!loaded) { importScripts(m.url); loaded = true; }
    if (m.prep === 'labium') {
      var S = m.scaleImage ? BMObjects.calibrate(m.scaleImage, { tickMm: m.tickMm }) : null;
      if (S && S.error) { self.postMessage({ id: m.id, result: { error: S.error, objects: [] } }); return; }
      var r = BMObjects.detect(m.image, S ? { prep: 'labium', scale: S } : { prep: 'labium', tickMm: m.tickMm || 1 });
      self.postMessage({ id: m.id, result: r, scale: S ? { pxPerMm: S.pxPerMm } : null });
      return;
    }
    self.postMessage({ id: m.id, result: BMObjects.detect(m.image) });
  } catch (err) {
    self.postMessage({ id: m.id, error: String(err && err.message || err) });
  }
};
