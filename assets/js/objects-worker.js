/*
 * Фоновий потік для objects.js (хоботки, лінійка й шкала на тому самому фото, пробна версія 0.5):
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
      // 0.5.0: шкала шукається на тому самому фото. Окремий знімок шкали - додатковий спосіб; якщо він не підійшов, працюємо без нього.
      var S = m.scaleImage ? BMObjects.calibrate(m.scaleImage, { tickMm: m.tickMm }) : null;
      if (S && S.error) S = null;
      var opt = { prep: 'labium' };
      if (S) opt.scale = S; else if (m.tickMm) opt.tickMm = m.tickMm;
      var r = BMObjects.detect(m.image, opt);
      if (m.scaleImage && !S && !r.scaleWarning) r.scaleWarning = 'scale_photo_unusable';
      self.postMessage({ id: m.id, result: r, scale: S ? { pxPerMm: S.pxPerMm } : null });
      return;
    }
    self.postMessage({ id: m.id, result: BMObjects.detect(m.image) });
  } catch (err) {
    self.postMessage({ id: m.id, error: String(err && err.message || err) });
  }
};
