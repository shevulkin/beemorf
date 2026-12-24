/*
 * Фоновий потік для objects.js (хоботки й лінійка на фото, пробна версія 0.x):
 * розбір фото триває до секунди, у головному потоці сторінка б «замерзла».
 * Повідомлення: {id, url, image: ImageData} → {id, result} або {id, error}.
 */
/* global importScripts, BMObjects */
var loaded = false;
self.onmessage = function (e) {
  var m = e.data;
  try {
    if (!loaded) { importScripts(m.url); loaded = true; }
    self.postMessage({ id: m.id, result: BMObjects.detect(m.image) });
  } catch (err) {
    self.postMessage({ id: m.id, error: String(err && err.message || err) });
  }
};
