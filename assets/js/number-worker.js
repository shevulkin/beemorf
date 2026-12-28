/*
 * Фоновий потік для number.js (номер вулика на скельці, 0.1.0): 0,3–0,75 с на фото, тож не в головному потоці.
 * Повідомлення: {id, url, image: ImageData, known: [номери]} → {id, result} або {id, error}.
 */
/* global importScripts, BMNumber */
var loaded = false;
self.onmessage = function (e) {
  var m = e.data;
  try {
    if (!loaded) { importScripts(m.url); loaded = true; }
    self.postMessage({ id: m.id, result: BMNumber.read(m.image, { known: m.known || [] }) });
  } catch (err) {
    self.postMessage({ id: m.id, error: String(err && err.message || err) });
  }
};
