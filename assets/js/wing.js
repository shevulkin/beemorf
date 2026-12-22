/*
 * Розрахунки з 19 точок крила в браузері (дзеркало app/Core/Wing.php).
 * Рахуємо на пристрої користувача: результат видно одразу, сервер не навантажений,
 * а швидкий розрахунок для гостя працює навіть без мережі.
 *
 * Синтаксис ES5 навмисно: старі Android-браузери й WebView у месенджерах.
 */
(function (root) {
  'use strict';
  var N = 19;

  function d(p, q) { return Math.sqrt((p[0] - q[0]) * (p[0] - q[0]) + (p[1] - q[1]) * (p[1] - q[1])); }
  function r(x, n) { var k = Math.pow(10, n); return Math.round(x * k) / k; }

  /* Неповне крило: точки поза кадром = null (auto.js 2.0). Кожен індекс рахується, лише коли є всі його точки. */
  function has(lm) { for (var i = 1; i < arguments.length; i++) if (!lm[arguments[i] - 1]) return false; return true; }
  function missing(lm) { var m = []; for (var i = 0; i < N; i++) if (!lm[i]) m.push(i + 1); return m; }

  /* Виправлення пропорцій кадру (auto.js 2.1): {axis:'x'|'y', factor} або рядок "x:1.333333" з бази.
     Сирі точки - на зображенні (для показу); для вимірів, раси й експорту - toMeasure(), як BMAuto.toMeasure. */
  function asp(a) {
    if (!a) return null;
    if (typeof a === 'string') { var m = /^([xy]):([\d.]+)$/.exec(a); return m ? { axis: m[1], factor: +m[2] } : null; }
    return (a.axis === 'x' || a.axis === 'y') && a.factor > 1 ? a : null;
  }
  function aspStr(a) { a = asp(a); return a ? a.axis + ':' + (+a.factor).toFixed(6).replace(/0+$/, '').replace(/\.$/, '') : null; }
  function toMeasure(L, a) {
    a = asp(a); if (!a || !L) return L;
    var fx = a.axis === 'x' ? 1 / a.factor : 1, fy = a.axis === 'y' ? 1 / a.factor : 1;
    return L.map(function (p) { return p ? [r((p[0] + 0.5) * fx - 0.5, 2), r((p[1] + 0.5) * fy - 0.5, 2)] : null; });
  }
  function measureH(h, a) { a = asp(a); return a && a.axis === 'y' ? r(h / a.factor, 2) : h; }

  function compute(lm, pxPerMm) {
    if (!lm || lm.length !== N) return null;
    var P = function (i) { return lm[i - 1]; };
    var miss = missing(lm);
    if (miss.length === N) return null;

    // Кубітальний індекс: a = 2-4 (довга жилка), b = 1-2 (коротка), методика 8.2.
    var ciOk = has(lm, 1, 2, 4);
    var a = ciOk ? d(P(2), P(4)) : null, b = ciOk ? d(P(1), P(2)) : null;

    // Центр і розмір центроїда - за наявними точками; розмір без частини точок не порівнюється, тому null.
    var cx = 0, cy = 0, i, n = 0;
    for (i = 0; i < N; i++) if (lm[i]) { cx += lm[i][0]; cy += lm[i][1]; n++; }
    cx /= n; cy /= n;
    var ss = 0;
    for (i = 0; i < N; i++) if (lm[i]) ss += Math.pow(lm[i][0] - cx, 2) + Math.pow(lm[i][1] - cy, 2);
    var cs = miss.length ? null : Math.sqrt(ss);
    var dsOk = has(lm, 3, 5, 7, 19);
    if (!dsOk) {
      return { ci_a: a == null ? null : r(a, 3), ci_b: b == null ? null : r(b, 3),
        ci_goetze: b > 0 ? r(a / b, 3) : null, ci_alpatov: a > 0 ? r(b / a * 100, 2) : null,
        ds_sign: null, ds_angle: null, centroid_px: null, centroid_mm: null, missing: miss, _ds: null };
    }

    // Дискоїдальне зміщення (методика 8.3.4): лінія 19-7, перпендикуляр через 3, бік точки 5.
    // «До верхівки» = до того кінця радіальної комірки, що далі від центру конфігурації,
    // тож знак не залежить від дзеркальності чи повороту фото.
    var c = [cx, cy], p7 = P(7), p19 = P(19);
    var from = d(p7, c) < d(p19, c) ? p7 : p19, to = from === p7 ? p19 : p7;
    var len = d(from, to) || 1;
    var u = [(to[0] - from[0]) / len, (to[1] - from[1]) / len];
    var v = [P(5)[0] - P(3)[0], P(5)[1] - P(3)[1]];
    var along = v[0] * u[0] + v[1] * u[1];
    var across = Math.abs(-v[0] * u[1] + v[1] * u[0]);
    var angle = Math.atan2(along, across) * 180 / Math.PI;

    return {
      ci_a: a == null ? null : r(a, 3), ci_b: b == null ? null : r(b, 3),
      ci_goetze: b > 0 ? r(a / b, 3) : null,
      ci_alpatov: a > 0 ? r(b / a * 100, 2) : null,
      ds_sign: Math.abs(angle) < 0.05 ? 0 : (angle > 0 ? 1 : -1),
      ds_angle: r(angle, 2),
      centroid_px: cs == null ? null : r(cs, 3),
      centroid_mm: pxPerMm && cs != null ? r(cs / pxPerMm, 4) : null,
      missing: miss,
      // для малювання побудови
      _ds: { from: from, to: to, u: u }
    };
  }

  /*
   * TPS (формат tpsDig, Rohlf): y знизу вгору (y = висота - y), IMAGE, ID, SCALE = мм на піксель.
   * Так читають IdentiFly, tpsDig/tpsUtil і MorphoJ.
   */
  function toTps(items) {
    var out = '';
    items.forEach(function (it, k) {
      out += 'LM=19\n';
      // Точка поза кадром: -1 -1, як позначає відсутні точки tpsDig.
      it.landmarks.forEach(function (p) { out += p ? p[0].toFixed(2) + ' ' + (it.height - p[1]).toFixed(2) + '\n' : '-1 -1\n'; });
      out += 'IMAGE=' + it.file + '\n';
      out += 'ID=' + k + '\n';
      if (it.pxPerMm) out += 'SCALE=' + (1 / it.pxPerMm).toFixed(8) + '\n';
    });
    return out;
  }

  /*
   * Координати як у XX-raw-coordinates.csv бази Oleksa et al. 2023 (Zenodo 10.5281/zenodo.7244070):
   * "file","x1","y1",…,"x19","y19"; пікселі; y від НИЗУ зображення (як в IdentiFly).
   * Перевірено на AT-0001-031-003678-R: y1 = 327 - 137 = 190, як у файлі бази. Без BOM, кома, крапка.
   */
  function toCsv(items) {
    var q = function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; };
    var h = ['file'];
    for (var i = 1; i <= N; i++) { h.push('x' + i); h.push('y' + i); }
    var rows = [h.map(q).join(',')];
    items.forEach(function (it) {
      var row = [q(it.file)];
      it.landmarks.forEach(function (p) { if (!p) { row.push(q('')); row.push(q('')); return; } row.push(q(r(p[0], 2))); row.push(q(r(it.height - p[1], 2))); });
      rows.push(row.join(','));
    });
    return rows.join('\n') + '\n';
  }

  /*
   * Еталон: крило AT-0001-031-003678-R з відкритої бази Oleksa et al. 2023
   * (суспільне надбання), координати збережені авторами бази в IdentiFly.
   * Ним же перевіряється розрахунок: bin/test-wing.php.
   */
  var DEMO = {
    file: 'AT-0001-031-003678-R.png', width: 953, height: 327, pxPerMm: 94.488,
    landmarks: [[213,137],[234,138],[289,59],[281,116],[289,198],[359,53],[408,23],[388,46],[434,78],[404,101],
                [447,133],[452,176],[467,208],[482,30],[521,68],[601,104],[640,105],[648,134],[89,68]]
  };

  root.BMWing = { N: N, compute: compute, missing: missing, toMeasure: toMeasure, measureH: measureH, aspStr: aspStr, toTps: toTps, toCsv: toCsv, DEMO: DEMO };
})(this);
