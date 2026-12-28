/* BeeMorf: правило позначки в підсумку зразка (1.36.0). Окремий файл, щоб його перевіряв автотест: node bin/test-hdrule.js
   Обидва числа - «проходить» (середній КІ) і «N з M крил у межах норми» - рахуються за ОДНІЄЮ нормою названої раси.
   «Проходить» лише тоді, коли середнє в нормі І в межах норми хоча б половина крил. Інакше - «середнє в нормі, крила розкидані». */
(function (root) {
  'use strict';
  function verdict(o) {
    o = o || {};
    if (o.hits > 1) return { badge: 'норми перекриваються', kl: 'mid', pass: false };
    if (o.unk) return { badge: 'не відповідає нормам', kl: 'low', pass: false };
    if (o.quick) return { badge: 'попередньо', kl: 'mid', pass: false };
    if (o.meanOk) {
      if (o.n > 1 && o.inN != null && o.inN * 2 < o.n) return { badge: 'середнє в нормі, крила розкидані', kl: 'mid', pass: false };
      return { badge: '✓ проходить', kl: o.n < 10 ? 'mid' : 'ok', pass: true };
    }
    return { badge: '✗ не проходить', kl: 'low', pass: false };
  }
  root.BMHdRule = { verdict: verdict };
})(this);
