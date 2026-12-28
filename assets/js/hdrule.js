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
  /* Раси за середнім КІ (Гетце) - те саме правило, що в сліпому тесті 28.12 (pravylo_rasy_slipyi_test.md):
     поліська < 2,0; українська 2,2–2,5; карпатська 2,4–2,6; карніка > 2,5. Похибка середнього ~±0,2:
     раса - кандидат, якщо її межі ближче за похибку. Одну расу пишемо лише тоді, коли решта поза похибкою;
     інакше дві найближчі («карпатська або карніка»), певність низька. Лінію (C, M) це не зачіпає. */
  var CI_BANDS = [
    { id: 'polis', name: 'поліська', lo: null, hi: 2.0 },
    { id: 'steppe', name: 'українська', lo: 2.2, hi: 2.5 },
    { id: 'carp', name: 'карпатська', lo: 2.4, hi: 2.6 },
    { id: 'carnica', name: 'карніка', lo: 2.5, hi: null }
  ];
  function ciRaces(mean, err) {
    if (typeof mean !== 'number' || !isFinite(mean)) return [];
    var e = err == null ? 0.2 : err;
    var c = CI_BANDS.map(function (b) {
      var d = b.lo != null && mean < b.lo ? b.lo - mean : b.hi != null && mean > b.hi ? mean - b.hi : 0;
      var mid = b.lo == null ? b.hi - 0.15 : b.hi == null ? b.lo + 0.15 : (b.lo + b.hi) / 2;
      return { id: b.id, name: b.name, d: d, c: Math.abs(mean - mid) };
    }).filter(function (o) { return o.d <= e + 1e-9; });
    c.sort(function (a, b) { return a.d - b.d || a.c - b.c; });
    return c.slice(0, 2);
  }
  root.BMHdRule = { verdict: verdict, span: span, spread: spread, certainty: certainty, ciRaces: ciRaces, CI_BANDS: CI_BANDS };
})(this);
