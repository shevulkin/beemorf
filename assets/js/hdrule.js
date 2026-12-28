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
  /* Межі й середнє того самого набору крил: шкала будується так, щоб усі крила й середнє на ній було видно. */
  function span(vals) {
    var v = (vals || []).filter(function (x) { return typeof x === 'number' && isFinite(x); });
    if (!v.length) return null;
    var mn = Math.min.apply(null, v), mx = Math.max.apply(null, v), t = 0; v.forEach(function (x) { t += x; });
    return { n: v.length, min: mn, max: mx, mean: t / v.length };
  }
  /* Крила «розкидані»: у нормі названої раси менше половини. Тоді ні висока певність, ні «ознак помісі немає» не годяться. */
  function spread(o) { return !!(o && o.n > 1 && o.inN != null && o.inN * 2 < o.n); }
  function certainty(o) {
    o = o || {};
    if (o.quick) return 'низька';
    if (spread(o)) return 'низька';
    return o.n >= 30 ? 'висока' : o.n >= 10 ? 'середня' : 'низька';
  }
  root.BMHdRule = { verdict: verdict, span: span, spread: spread, certainty: certainty };
})(this);
