/* BeeMorf objects.js — поділ фото на об'єкти (хоботок / крило / інше), лінійка, довжина хоботка.
   Чистий JS без залежностей; у браузері — window.BMObjects, у Node — module.exports. Мови інтерфейсу тут немає: лише коди.
   BMObjects.detect(ImageData) -> { version, ms, ruler, objects }, усі координати в пікселях вхідного зображення.
   Два режими:
   - detect(id) — цілий ротовий апарат: лише ВИДИМА довжина (comparable завжди false, з нормами рас не порівнювати);
   - detect(id, { prep: 'labium', scale }) — відпрепарована нижня губа. Довжина = основа підборіддя (submentum) + підборіддя (mentum)
     + язичок з ложечкою, від верхівки основи підборіддя до кінця ложечки (методичні рекомендації 2009, с. 6; наказ 234/2015, п. 2.10).
     Шкалу шукаємо на тому самому фото: лінійка поруч, об'єкт-мікрометр чи шкала окуляра поверх хоботка. scale.kind: ruler (ціна 1 мм) | fine | unknown.
     needTick: true — ціну поділки вписує людина: setTick(res, tickMm) або одразу detect(id, { prep, tickMm }). scale: calibrate(...) — окремий знімок, додаткова можливість.
     fallback: 'whole' — на фото цілі апарати, а не препарат. scaleWarning — окремий знімок шкали не підійшов, його не враховано.
     digits: 2, якщо errMm <= 0,05, інакше 1. comparable: чи можна порівнювати з нормами. status також: unclear_end.
     Помилки calibrate: tick_required, no_ticks. Нахил не помилка: він у tilt, масштабі й errMm.
   ruler: null | { pxPerMm, ticks, mm, confirmed (є довші риски через 10), tilt (зміна масштабу вздовж лінійки), line }
   objects[]: { kind: 'proboscis' | 'wing', box: [x0,y0,x1,y1], angle, conf, status, count, lengthPx, lengthMm, errMm, path }
   status хоботка: ok | touching (кілька торкаються, довжину не міряно) | cut (обрізаний краєм фото) | bent (зігнутий)
                   | tip_hidden (кінчик закритий) | background (строкатий фон) | range (довжина поза 3,5–8,5 мм). Довжину брати лише для ok.
   status крила: candidate — рамку підтверджує auto.js.
   Номери: кожен хоботок (виміряний і ні) має n, label 'Х1', 'Х2'… (кирилична Х), poly (4 кути повернутої рамки), cx, cy, angleDeg, boxLengthPx.
     Порядок: ряди згори вниз (центр ближче за половину медіанної вертикальної висоти рамок до першого в ряду), у ряду зліва направо.
     Купка, що торкається (count > 1), має один номер. Те саме між версіями: центри ближче за половину boxLengthPx.
   Ручна правка (функції нічого не змінюють на місці, повертають новий об'єкт; усе можна зберігати як JSON):
     points — 5 точок уздовж вигину: points[0] основа підборіддя, остання — край ложечки. pointsAuto=false: лише заготовка вздовж рамки.
     edit(res, obj | null, points, { pointErrPx }) — перерахунок довжини вздовж кривої; null — хоботок, якого програма не знайшла (номер наступний вільний).
       Результат: manual: true, auto: { автоматичні status, points, lengthMm, errMm… } або null; partial: видно не весь хоботок, тоді comparable: false.
     reset(res, obj) — повернути автоматичний вимір. scaleFromPoints(a, b, mm, { width, height, pointErrPx }) — масштаб за двома точками лінійки.
     rescale(res, scale | null) — новий res із перерахованими міліметрами; null — автоматичний масштаб. res.scale.points і .mm — точки й відстань для правки.
     curve(points) — точки кривої для малювання. Помилки: { error: points_required | too_short | mm_required | scale_size_mismatch }.
   path[0] — кінчик, останній — основа. */
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.BMObjects = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var VERSION = '0.5.0', WORK = 1600;

  /* ---------- базові операції ---------- */
  function planes(id, work) { // зменшення усередненням до WORK по довшому боці; три канали Float32
    var f = Math.max(1, Math.max(id.width, id.height) / (work || WORK)), w = Math.round(id.width / f), h = Math.round(id.height / f);
    var c = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)], d = id.data, W = id.width;
    for (var y = 0; y < h; y++) {
      var y0 = Math.floor(y * f), y1 = Math.max(y0 + 1, Math.min(id.height, Math.floor((y + 1) * f)));
      for (var x = 0; x < w; x++) {
        var x0 = Math.floor(x * f), x1 = Math.max(x0 + 1, Math.min(W, Math.floor((x + 1) * f))), r = 0, g = 0, b = 0, n = 0;
        for (var yy = y0; yy < y1; yy++) for (var xx = x0; xx < x1; xx++) { var i = (yy * W + xx) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
        var j = y * w + x; c[0][j] = r / n; c[1][j] = g / n; c[2][j] = b / n;
      }
    }
    return { w: w, h: h, f: f, c: c };
  }
  function boxBlur(a, w, h, r) {
    var t = new Float32Array(a.length), o = new Float32Array(a.length), x, y, s, n;
    for (y = 0; y < h; y++) { s = 0; n = 0; var q = y * w; for (x = 0; x < Math.min(r, w); x++) { s += a[q + x]; n++; }
      for (x = 0; x < w; x++) { if (x + r < w) { s += a[q + x + r]; n++; } if (x - r - 1 >= 0) { s -= a[q + x - r - 1]; n--; } t[q + x] = s / n; } }
    for (x = 0; x < w; x++) { s = 0; n = 0; for (y = 0; y < Math.min(r, h); y++) { s += t[y * w + x]; n++; }
      for (y = 0; y < h; y++) { if (y + r < h) { s += t[(y + r) * w + x]; n++; } if (y - r - 1 >= 0) { s -= t[(y - r - 1) * w + x]; n--; } o[y * w + x] = s / n; } }
    return o;
  }
  function pctl(a, p) { var b = Float32Array.from(a).sort(); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : 0; }
  function med(a) { return pctl(a, 0.5); }
  function background(a, w, h, cell) { // фон = 70-й перцентиль яскравості у вікні 3×3 клітинок, білінійно
    var gw = Math.max(1, Math.ceil(w / cell)), gh = Math.max(1, Math.ceil(h / cell)), G = new Float32Array(gw * gh);
    for (var gy = 0; gy < gh; gy++) for (var gx = 0; gx < gw; gx++) {
      var v = []; for (var y = Math.max(0, (gy - 1) * cell); y < Math.min(h, (gy + 2) * cell); y += 3) for (var x = Math.max(0, (gx - 1) * cell); x < Math.min(w, (gx + 2) * cell); x += 3) v.push(a[y * w + x]);
      G[gy * gw + gx] = pctl(v, 0.7);
    }
    var o = new Float32Array(w * h);
    for (y = 0; y < h; y++) { var fy = Math.min(gh - 1, Math.max(0, y / cell - 0.5)), y0 = Math.floor(fy), y1 = Math.min(gh - 1, y0 + 1), ty = fy - y0;
      for (x = 0; x < w; x++) { var fx = Math.min(gw - 1, Math.max(0, x / cell - 0.5)), x0 = Math.floor(fx), x1 = Math.min(gw - 1, x0 + 1), tx = fx - x0;
        o[y * w + x] = (G[y0 * gw + x0] * (1 - tx) + G[y0 * gw + x1] * tx) * (1 - ty) + (G[y1 * gw + x0] * (1 - tx) + G[y1 * gw + x1] * tx) * ty; } }
    return o;
  }
  function comps(b, w, h) { // 8-зв'язні області
    var L = new Int32Array(w * h), out = [], st = [];
    for (var i = 0; i < b.length; i++) if (b[i] && !L[i]) {
      var id = out.length + 1, px = []; L[i] = id; st.push(i);
      while (st.length) { var p = st.pop(); px.push(p); var x = p % w, y = (p - x) / w;
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; var q = Y * w + X; if (b[q] && !L[q]) { L[q] = id; st.push(q); } } }
      out.push(px);
    }
    return { list: out, lab: L };
  }
  function shape(px, w) { // центр, головна вісь, розмах уздовж і впоперек
    var n = px.length, mx = 0, my = 0, i, x, y; for (i = 0; i < n; i++) { x = px[i] % w; mx += x; my += (px[i] - x) / w; } mx /= n; my /= n;
    var a = 0, b = 0, c = 0; for (i = 0; i < n; i++) { x = px[i] % w - mx; y = Math.floor(px[i] / w) - my; a += x * x; b += x * y; c += y * y; }
    var t = 0.5 * Math.atan2(2 * b, a - c), ux = Math.cos(t), uy = Math.sin(t), l0 = 1e9, l1 = -1e9, s0 = 1e9, s1 = -1e9, X0 = 1e9, X1 = 0, Y0 = 1e9, Y1 = 0;
    for (i = 0; i < n; i++) { var xx = px[i] % w, yy = Math.floor(px[i] / w); x = xx - mx; y = yy - my; var l = x * ux + y * uy, s = -x * uy + y * ux;
      if (l < l0) l0 = l; if (l > l1) l1 = l; if (s < s0) s0 = s; if (s > s1) s1 = s; if (xx < X0) X0 = xx; if (xx > X1) X1 = xx; if (yy < Y0) Y0 = yy; if (yy > Y1) Y1 = yy; }
    return { n: n, x: mx, y: my, t: t, ux: ux, uy: uy, len: l1 - l0 + 1, wid: s1 - s0 + 1, box: [X0, Y0, X1, Y1], poly: [[l0, s0], [l1, s0], [l1, s1], [l0, s1]].map(function (q) { return [mx + q[0] * ux - q[1] * uy, my + q[0] * uy + q[1] * ux]; }), a: a / n, c: c / n };
  }

  /* ---------- лінійка ---------- */
  function rulerAt(g, w, h, wide) {
    // тонкі темні риски: яскравість нижча за середнє навколо
    var bg = boxBlur(g, w, h, 9), b = new Uint8Array(w * h), i;
    for (i = 0; i < b.length; i++) b[i] = g[i] < bg[i] * 0.86 - 1 ? 1 : 0;
    var CL = comps(b, w, h).list, base = null;
    if (wide) { var big = CL.filter(function (p) { return p.length >= 200; }).sort(function (a, b) { return b.length - a.length; }).slice(0, 6), add = []; big.forEach(function (p) { var q = baseline(p, w); if (!q) return; if (!base || q.len > base.len) base = q; CL.splice(CL.indexOf(p), 1); add.push(q.rest); });
      if (add.length) { b.fill(0); add.forEach(function (r) { r.forEach(function (i) { b[i] = 1; }); }); CL = CL.concat(comps(b, w, h).list); } }
    var S = CL.filter(function (p) { return p.length >= 10 && p.length < 1500; }).map(function (p) { return shape(p, w); })
      .filter(function (s) { return s.len >= 9 && s.len / Math.max(1, s.n / s.len) > 4 && s.wid < s.len * 0.45; });
    if (S.length < 6 || wide && S.length > 1500) return null;
    var best = null;
    // напрям рисок: перебір, беремо найдовший ланцюжок рівновіддалених рисок
    for (var d = 0; d < 180; d += 5) {
      var T = d * Math.PI / 180, cx = Math.cos(T), cy = Math.sin(T);
      var P = S.filter(function (s) { return Math.abs(s.ux * cx + s.uy * cy) > Math.cos(9 * Math.PI / 180); });
      if (P.length < 6) continue;
      P.forEach(function (s) { s.p = -s.x * cy + s.y * cx; s.q = s.x * cx + s.y * cy; });
      P.sort(function (a, b) { return a.p - b.p; });
      var K = chain(P, wide); if (K && (!best || K.score > best.score)) { best = K; best.dir = T; }
    }
    if (best && base) best.base = base;
    return best;
  }
  function baseline(px, w) { // пряма, на якій «сидять» риски: без неї вони злиті в одну фігуру
    var n = px.length, seed = 7, best = 0, L = null, st = Math.max(1, Math.floor(n / 1500)); function rnd() { seed = (seed * 16807) % 2147483647; return seed % n; }
    for (var it = 0; it < 400; it++) { var a = px[rnd()], b = px[rnd()], ax = a % w, ay = (a - ax) / w, bx = b % w, by = (b - bx) / w, l = Math.hypot(bx - ax, by - ay); if (l < 40) continue; var ux = (bx - ax) / l, uy = (by - ay) / l, c = 0;
      for (var i = 0; i < n; i += st) { var x = px[i] % w, y = (px[i] - x) / w; if (Math.abs((x - ax) * uy - (y - ay) * ux) < 1.2) c++; } if (c > best) { best = c; L = { x: ax, y: ay, ux: ux, uy: uy }; } }
    if (!L) return null; var t = [], o = [], t0 = 1e9, t1 = -1e9; px.forEach(function (p) { var x = p % w, y = (p - x) / w, d = Math.abs((x - L.x) * L.uy - (y - L.y) * L.ux), s = (x - L.x) * L.ux + (y - L.y) * L.uy; if (d < 1.2) { t.push(s); t0 = Math.min(t0, s); t1 = Math.max(t1, s); } if (d > 2.5) o.push(p); });
    var len = t1 - t0, B = {}; t.forEach(function (s) { B[Math.round(s)] = 1; }); if (len < 80 || Object.keys(B).length < 0.7 * len || o.length < 0.2 * n) return null;
    return { len: len, a: [L.x + L.ux * t0, L.y + L.uy * t0], b: [L.x + L.ux * t1, L.y + L.uy * t1], rest: o }; }
  function chain(P, wide) {
    var n = P.length, best = null;
    for (var i = 0; i < n; i++) for (var j = i + 1; j < Math.min(n, i + 9); j++) {
      var step = P[j].p - P[i].p; if (step < 4) continue; if (step > 160) break;
      if (Math.abs(P[j].q - P[i].q) > Math.max(P[i].len, P[j].len) * 0.8) continue;
      var C = [{ k: 0, s: P[i] }, { k: 1, s: P[j] }], st = step, miss = 0, k = 1, cur = P[j], prev = P[i], exp = P[j].p + st, err = 0;
      for (var guard = 0; guard < 400 && miss < (wide && C.length >= 8 ? Math.min(20, C.length) : 3); guard++) {
        k++; var hit = null, bd = 0.2 * st;
        for (var m = 0; m < n; m++) { var e = Math.abs(P[m].p - exp); if (e < bd && Math.abs(P[m].q - cur.q) < Math.max(P[m].len, cur.len) * 0.75 + 2) { bd = e; hit = P[m]; } }
        if (hit) { var kk = k - C[C.length - 1].k; st = wide && C.length >= 8 ? (hit.p - C[C.length - 8].s.p) / (k - C[C.length - 8].k) : 0.75 * st + 0.25 * (hit.p - cur.p) / kk; err += bd / st; cur = hit; C.push({ k: k, s: hit }); miss = 0; exp = hit.p + st; }
        else { miss++; exp += st; }
      }
      var sc = C.length - (wide ? 0.6 : 1.5) * (C[C.length - 1].k + 1 - C.length) - 2 * err;
      if (C.length >= 6 && (!best || sc > best.score)) best = { score: sc, C: C };
    }
    return best;
  }
  function solve(M, r) { var n = r.length, i, j, k; for (i = 0; i < n; i++) { var p = i; for (j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j; var t = M[i]; M[i] = M[p]; M[p] = t; t = r[i]; r[i] = r[p]; r[p] = t; if (Math.abs(M[i][i]) < 1e-12) return null;
    for (j = i + 1; j < n; j++) { var f = M[j][i] / M[i][i]; for (k = i; k < n; k++) M[j][k] -= f * M[i][k]; r[j] -= f * r[i]; } }
    for (i = n - 1; i >= 0; i--) { for (j = i + 1; j < n; j++) r[i] -= M[i][j] * r[j]; r[i] /= M[i][i]; } return r; }
  function polyfit(X, Y, deg) { var n = deg + 1, M = [], r = []; for (var i = 0; i < n; i++) { M.push([]); r.push(0); for (var j = 0; j < n; j++) M[i].push(0); }
    X.forEach(function (x, t) { for (var i = 0; i < n; i++) { r[i] += Y[t] * Math.pow(x, i); for (var j = 0; j < n; j++) M[i][j] += Math.pow(x, i + j); } }); return solve(M, r); }
  function findRuler(pl) { return findIn(pl, false, false); }
  function findScale(pl) { // лінійка, об'єкт-мікрометр або шкала окуляра: темні чи світлі риски, з лінією чи без
    var a = findIn(pl, false, false), L = a ? [a] : []; if (a && a.score >= 30) return a;
    [false, true].forEach(function (light) { var r = findIn(pl, light, true); if (r && r.score >= 12) L.push(r); }); var b = null; L.forEach(function (r) { if (!b || r.score > b.score * 1.15) b = r; }); return b; }
  function findIn(pl, light, wide) {
    var g = new Float32Array(pl.w * pl.h), i; for (i = 0; i < g.length; i++) { g[i] = (pl.c[0][i] + pl.c[1][i] + pl.c[2][i]) / 3; if (light) g[i] = 255 - g[i]; }
    var w = pl.w, h = pl.h, f = 1, best = null;
    for (var lv = 0; lv < 4 && Math.max(w, h) >= 200; lv++) {
      var R = rulerAt(g, w, h, wide); if (R) { R.f = f; if (!best || R.score > best.score * 1.15) best = R; }
      var W = w >> 1, H = h >> 1, o = new Float32Array(W * H); for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) o[y * W + x] = (g[2 * y * w + 2 * x] + g[2 * y * w + 2 * x + 1] + g[(2 * y + 1) * w + 2 * x] + g[(2 * y + 1) * w + 2 * x + 1]) / 4;
      g = o; w = W; h = H; f *= 2;
    }
    if (!best || best.score < 8) return null;
    var F = best.f, C = best.C, k = C.map(function (c) { return c.k; });
    // точна вісь лінійки: пряма через середини рисок
    var X = C.map(function (c) { return (c.s.x + 0.5) * F; }), Y = C.map(function (c) { return (c.s.y + 0.5) * F; });
    var td = 0; C.forEach(function (c) { var s = c.s.ux * Math.cos(best.dir) + c.s.uy * Math.sin(best.dir) < 0 ? -1 : 1; td += Math.atan2(s * c.s.uy, s * c.s.ux); });
    // напрям рисок — медіана, крок міряємо вздовж нормалі до рисок і ділимо на косинус перекосу
    var ts = C.map(function (c) { var a = Math.atan2(c.s.uy, c.s.ux) - best.dir; while (a > Math.PI / 2) a -= Math.PI; while (a < -Math.PI / 2) a += Math.PI; return a; });
    var T = best.dir + med(ts), nx = -Math.sin(T), ny = Math.cos(T);
    var pos = X.map(function (x, i) { return x * nx + Y[i] * ny; });
    var c = polyfit(k, pos, 2), keep;
    for (var it = 0; it < 3; it++) { var rs = pos.map(function (p, i) { return Math.abs(p - c[0] - c[1] * k[i] - c[2] * k[i] * k[i]); }), sg = Math.max(0.4, 1.5 * med(rs));
      keep = rs.map(function (r) { return r < 3 * sg; }); var kk = k.filter(function (_, i) { return keep[i]; }), pp = pos.filter(function (_, i) { return keep[i]; }); if (kk.length < 6) return null; c = polyfit(kk, pp, 2); }
    // чи це міліметри: кожна 10-та риска довша за сусідні, 5-та середня
    var L = C.map(function (q) { return q.s.len; }), mL = med(L), bestR = -1, bs = 0;
    for (var r = 0; r < 10; r++) { var A = [], B = []; k.forEach(function (v, i) { (v % 10 === r ? A : B).push(L[i]); }); if (A.length < 1) continue; var q = med(A) / med(B); if (q > bs) { bs = q; bestR = r; } }
    var kmax = k[k.length - 1], sc0 = c[1], sc1 = c[1] + 2 * c[2] * kmax;
    return { ticks: C.length, span: kmax, coef: c, n: [nx, ny], dir: T, kmax: kmax, confirmed: kmax >= 12 && bs > 1.25, longRatio: bs, tenAt: bestR, tilt: Math.abs(sc1 - sc0) / Math.min(sc0, sc1),
      pts: C.map(function (q, i) { return { x: X[i], y: Y[i], k: k[i], len: L[i] * F }; }), score: best.score, light: light, base: best.base ? { a: best.base.a.map(function (v) { return (v + 0.5) * F; }), b: best.base.b.map(function (v) { return (v + 0.5) * F; }) } : null,
      at: function (x, y) { // пікселів у мм біля точки (робочі пікселі)
        var p = x * nx + y * ny, a = c[2], b = c[1], cc = c[0] - p, D = b * b - 4 * a * cc, kk = Math.abs(a) < 1e-9 ? -cc / b : D < 0 ? kmax / 2 : (-b + Math.sqrt(D)) / (2 * a);
        kk = Math.max(0, Math.min(kmax, kk)); return b + 2 * a * kk; } };
  }

  /* ---------- сталі номери ---------- */
  function place(r, s, f) { r.poly = s.poly.map(function (p) { return [+((p[0] + 0.5) * f).toFixed(1), +((p[1] + 0.5) * f).toFixed(1)]; });
    r.cx = +((r.poly[0][0] + r.poly[2][0]) / 2).toFixed(1); r.cy = +((r.poly[0][1] + r.poly[2][1]) / 2).toFixed(1); r.angleDeg = r.angle; r.boxLengthPx = +(s.len * f).toFixed(1); return r; }
  function number(list) { // те саме правило, що для крил в auto.js: ряди згори вниз, у ряду зліва направо
    if (!list.length) return list; var ht = med(list.map(function (o) { var y = o.poly.map(function (p) { return p[1]; }); return Math.max.apply(null, y) - Math.min.apply(null, y); })), rows = [];
    list.slice().sort(function (a, b) { return a.cy - b.cy || a.cx - b.cx; }).forEach(function (o) { var r = rows[rows.length - 1]; if (r && o.cy - r[0].cy < ht / 2) r.push(o); else rows.push([o]); });
    var out = []; rows.forEach(function (r) { r.sort(function (a, b) { return a.cx - b.cx; }).forEach(function (o) { out.push(o); }); });
    out.forEach(function (o, i) { o.n = i + 1; o.label = '\u0425' + (i + 1); }); return out; }

  /* ---------- ручна правка точок ---------- */
  var NPT = 5;
  function resample(path, n) { // n точок через рівні відрізки ламаної
    var L = [0], i, o = []; for (i = 1; i < path.length; i++) L.push(L[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    for (var k = 0, j = 1; k < n; k++) { var t = L[L.length - 1] * k / (n - 1); while (j < path.length - 1 && L[j] < t) j++; var q = (t - L[j - 1]) / ((L[j] - L[j - 1]) || 1); o.push([path[j - 1][0] + (path[j][0] - path[j - 1][0]) * q, path[j - 1][1] + (path[j][1] - path[j - 1][1]) * q]); }
    return o; }
  function curve(P) { // плавна крива через усі точки (відцентрова Кетмулла — Рома)
    P = P.filter(function (p, i) { return !i || Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) > 1e-6; }); if (P.length < 3) return P.slice();
    var n = P.length, o = [P[0]];
    function ghost(a, b, c) { return [3 * a[0] - 3 * b[0] + c[0], 3 * a[1] - 3 * b[1] + c[1]]; } // продовження з тією самою кривиною
    var E = [ghost(P[0], P[1], P[2])].concat(P, [ghost(P[n - 1], P[n - 2], P[n - 3])]);
    for (var i = 1; i < n; i++) { var p = E.slice(i - 1, i + 3), t = [0]; for (var k = 1; k < 4; k++) t.push(t[k - 1] + Math.max(1e-6, Math.sqrt(Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]))));
      for (var s = 1; s <= 24; s++) { var u = t[1] + (t[2] - t[1]) * s / 24, mix = function (a, b, ta, tb) { var w = (u - ta) / (tb - ta); return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w]; };
        var A = mix(p[0], p[1], t[0], t[1]), B = mix(p[1], p[2], t[1], t[2]), C = mix(p[2], p[3], t[2], t[3]); o.push(mix(mix(A, B, t[0], t[2]), mix(B, C, t[1], t[3]), t[1], t[2])); } }
    return o; }
  function arc(p) { for (var l = 0, i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return l; }
  function r1(p) { return [+p[0].toFixed(1), +p[1].toFixed(1)]; }
  function addPoints(o) { // points[0] — основа підборіддя, остання — край ложечки; pointsAuto=false: лише заготовка вздовж рамки
    if (o.path) { o.points = resample(o.path.slice().reverse(), NPT).map(r1); o.pointsAuto = true; }
    else { var q = o.poly, m = function (a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }; o.points = resample([m(q[0], q[3]), m(q[1], q[2])], NPT).map(r1); o.pointsAuto = false; } return o; }
  function localScale(res, x, y) { // пікселів на мм біля точки
    var S = res.scale; if (!S || !S.pxPerMm) return null; var g = S.local; if (!g) return S.pxPerMm; var h = res.workScale / 2, p = (x - h) * g.n[0] + (y - h) * g.n[1], a = g.c[2], b = g.c[1], c = g.c[0] - p, D = b * b - 4 * a * c, k = Math.abs(a) < 1e-9 ? -c / b : D < 0 ? g.kmax / 2 : (-b + Math.sqrt(D)) / (2 * a); k = Math.max(0, Math.min(g.kmax, k)); return (b + 2 * a * k) / (S.tickMm || 1); }
  function toMm(o, res, ends) { // ends — похибка обох кінців разом, пікс. оригіналу
    var S = res.scale, mid = o.path[o.path.length >> 1], sc = localScale(res, mid[0], mid[1]); o.comparable = false; o.digits = 1; o.lengthMm = o.errMm = null; if (!sc) { if (o.status === 'range') o.status = 'ok'; return o; }
    var lab = o.prep === 'labium', rel = S.source === 'calibration' ? Math.hypot(S.relErr, S.scaleTol || 0.001) : lab ? Math.hypot(S.relErr || 0, S.kind === 'fine' ? 0.003 : 0.01, 0.3 * (S.tilt || 0)) : Math.hypot(S.relErr || 0, 0.02), mm = o.lengthPx / sc;
    o.lengthMm = +mm.toFixed(lab ? 3 : 2); o.errMm = +Math.hypot(ends / sc, rel * mm).toFixed(lab ? 3 : 2); if (o.status === 'range') o.status = 'ok';
    if (o.status === 'ok' && (mm < (lab ? 4.5 : 3.5) || mm > 8.5)) o.status = 'range'; if (lab) o.digits = o.errMm <= 0.05 ? 2 : 1;
    o.comparable = lab && o.status === 'ok' && !o.partial && o.errMm <= 0.1; return o; }
  function snap(o) { return { status: o.status, points: o.points, path: o.path, lengthPx: o.lengthPx, lengthMm: o.lengthMm, errMm: o.errMm, digits: o.digits, comparable: o.comparable }; }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function edit(res, obj, points, opts) {
    var o, P = points.map(r1), W = res.width, H = res.height; opts = opts || {}; if (P.length < 2 || P.some(function (p) { return !isFinite(p[0]) || !isFinite(p[1]); })) return { error: 'points_required' };
    if (obj) { o = copy(obj); if (o.auto === undefined) o.auto = snap(obj); }
    else { var last = 0; res.objects.forEach(function (q) { if (q.kind === 'proboscis') last = Math.max(last, q.n || 0); }); o = { kind: 'proboscis', prep: res.prep, conf: 1, count: 1, status: 'ok', n: last + 1, label: '\u0425' + (last + 1), auto: null }; }
    o.manual = true; o.points = P; o.pointsAuto = false; var c = curve(P); o.lengthPx = arc(c); o.path = c.map(r1).reverse(); if (o.lengthPx < 2) return { error: 'too_short' };
    var a = P[0], b = P[P.length - 1]; o.bend = +(o.lengthPx / Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]))).toFixed(3); o.status = 'ok';
    var near = function (p) { return p[0] < 3 || p[1] < 3 || p[0] > W - 4 || p[1] > H - 4; }; o.partial = !!(o.auto && (o.auto.status === 'cut' || o.auto.status === 'tip_hidden')) || near(a) || near(b); // видно не весь хоботок
    if (!obj) { var ux = (b[0] - a[0]) / Math.hypot(b[0] - a[0], b[1] - a[1]) || 0, uy = (b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]) || 0, t0 = 1e9, t1 = -1e9, s0 = 1e9, s1 = -1e9, w = o.lengthPx * 0.08; c.forEach(function (p) { var t = p[0] * ux + p[1] * uy, s = -p[0] * uy + p[1] * ux; t0 = Math.min(t0, t); t1 = Math.max(t1, t); s0 = Math.min(s0, s); s1 = Math.max(s1, s); });
      place(Object.assign(o, { angle: +(Math.atan2(uy, ux) * 180 / Math.PI).toFixed(1) }), { len: t1 - t0, poly: [[t0, s0 - w], [t1, s0 - w], [t1, s1 + w], [t0, s1 + w]].map(function (q) { return [q[0] * ux - q[1] * uy - 0.5, q[0] * uy + q[1] * ux - 0.5]; }) }, 1);
      var xs = o.poly.map(function (p) { return p[0]; }), ys = o.poly.map(function (p) { return p[1]; }); o.box = [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)].map(Math.round); }
    o.pointErrPx = opts.pointErrPx > 0 ? opts.pointErrPx : Math.max(2, Math.max(W, H) / 1000);
    return toMm(o, res, ends(o, res)); }
  function ends(o, res) { return o.prep === 'labium' ? Math.hypot(o.manual ? o.pointErrPx * Math.SQRT2 : 0, o.manual ? 0 : o.endErrPx || 0) : Math.max(5 * res.workScale, (o.pointErrPx || 0) * Math.SQRT2); }
  function reset(res, o) { if (!o.auto) return null; var q = copy(o); Object.assign(q, copy(o.auto)); q.pointsAuto = !!q.path; delete q.auto; delete q.manual; delete q.partial; delete q.pointErrPx; return q.path ? toMm(q, res, ends(q, res)) : q; }
  function scaleFromPoints(a, b, mm, opts) { opts = opts || {}; var d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (!(mm > 0)) return { error: 'mm_required' }; if (!(d >= 20)) return { error: 'too_short' };
    return { pxPerMm: d / mm, relErr: (opts.pointErrPx > 0 ? opts.pointErrPx : 2) * Math.SQRT2 / d, source: opts.calibration ? 'calibration' : 'ruler', manual: true, points: [r1(a), r1(b)], mm: mm, width: opts.width, height: opts.height }; }
  function rescale(res, S) { // новий масштаб для всього фото; S = null — повернути автоматичний
    if (S && (S.error || S.width && (S.width !== res.width || S.height !== res.height))) return { error: S.error || 'scale_size_mismatch' };
    var q = copy(res); if (q.scaleAuto === undefined) q.scaleAuto = q.scale; q.scale = S || q.scaleAuto; q.objects = q.objects.map(function (o) { if (o.kind !== 'proboscis') return o; if (o.auto === undefined && S) o.auto = snap(o); return o.path && o.lengthPx ? toMm(o, q, ends(o, q)) : o; }); return q; }

  function setTick(res, t) { // людина вписала ціну поділки знайденої шкали
    var base = res.scaleAuto || res.scale; if (!base || !base.tickPx) return { error: 'no_scale' }; if (!(t > 0)) return { error: 'mm_required' };
    var q = copy(res), S = withTick(base, t); S.needTick = false; if (q.scaleAuto) q.scaleAuto = S; if (!q.scale.manual) q.scale = S; q.objects = q.objects.map(function (o) { if (o.kind !== 'proboscis') return o; if (o.auto && o.auto.path) { var a = Object.assign(copy(o), copy(o.auto)); delete a.manual; delete a.pointErrPx; o.auto = snap(toMm(a, q, ends(a, q))); } return o.path && o.lengthPx ? toMm(o, q, ends(o, q)) : o; }); return q; }

  /* ---------- темрява й об'єкти ---------- */
  function densities(pl) { // оптична густина кожного каналу відносно фону
    var cell = Math.max(24, Math.round(Math.max(pl.w, pl.h) / 12));
    return pl.c.map(function (a) { var B = background(a, pl.w, pl.h, cell), o = new Float32Array(a.length); for (var i = 0; i < a.length; i++) o[i] = Math.log((B[i] + 8) / (a[i] + 8)); return o; });
  }
  function open(b, w, h, r) { // розмикання колом радіуса r: прибирає жилки й риски, лишає щільні тіла
    var O = []; for (var y = -r; y <= r; y++) for (var x = -r; x <= r; x++) if (x * x + y * y <= r * r + 0.5) O.push([x, y]);
    var e = new Uint8Array(b.length), o = new Uint8Array(b.length), i;
    for (y = r; y < h - r; y++) for (x = r; x < w - r; x++) { i = y * w + x; if (!b[i]) continue; var ok = 1; for (var k = 0; k < O.length; k++) if (!b[i + O[k][1] * w + O[k][0]]) { ok = 0; break; } if (ok) e[i] = 1; }
    for (i = 0; i < b.length; i++) if (e[i]) for (k = 0; k < O.length; k++) o[i + O[k][1] * w + O[k][0]] = 1;
    return o;
  }

  /* ---------- хоботки ---------- */
  var T = { rat: 0.36, dark: 0.62, amb: 0.42, ambD: 0.13, loA: 0.24, loD: 0.08, coreFrac: 0.12, coreLen: 0.18, coreFill: 0.45, tail: 0.21, minLen: 45, ridge: 0.09, base: 0.42, ratio: 1.45 };
  function distIn(m, w, h) { // відстань до краю маски (фаска 3-4)
    var D = new Float32Array(w * h), x, y, i, v; for (y = 0; y < h; y++) for (x = 0; x < w; x++) { i = y * w + x; if (!m[i]) continue; v = 1e6;
      if (!x || !y) v = 1; else { v = Math.min(D[i - 1] + 1, D[i - w] + 1, D[i - w - 1] + 1.34); if (x < w - 1) v = Math.min(v, D[i - w + 1] + 1.34); } D[i] = v; }
    for (y = h - 1; y >= 0; y--) for (x = w - 1; x >= 0; x--) { i = y * w + x; if (!m[i]) continue; v = D[i];
      if (x === w - 1 || y === h - 1) v = Math.min(v, 1); else { v = Math.min(v, D[i + 1] + 1, D[i + w] + 1, D[i + w + 1] + 1.34); if (x) v = Math.min(v, D[i + w - 1] + 1.34); } D[i] = v; }
    return D;
  }
  function dijkstra(m, w, h, src, cost) { // купа; повертає відстані й попередників
    var D = new Float64Array(w * h).fill(Infinity), P = new Int32Array(w * h).fill(-1), H = [], K = [];
    function push(k, i) { var n = H.length; H.push(i); K.push(k); while (n) { var p = (n - 1) >> 1; if (K[p] <= K[n]) break; var a = H[p]; H[p] = H[n]; H[n] = a; a = K[p]; K[p] = K[n]; K[n] = a; n = p; } }
    function pop() { var r = [K[0], H[0]], a = H.pop(), k = K.pop(); if (H.length) { H[0] = a; K[0] = k; var n = 0; for (;;) { var c = 2 * n + 1; if (c >= H.length) break; if (c + 1 < H.length && K[c + 1] < K[c]) c++; if (K[n] <= K[c]) break; a = H[c]; H[c] = H[n]; H[n] = a; a = K[c]; K[c] = K[n]; K[n] = a; n = c; } } return r; }
    src.forEach(function (i) { D[i] = 0; push(0, i); });
    while (H.length) { var q = pop(), i = q[1]; if (q[0] > D[i]) continue; var x = i % w, y = (i - x) / w;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; var X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; var j = Y * w + X; if (!m[j]) continue;
        var d = D[i] + (dx && dy ? Math.SQRT2 : 1) * (cost ? cost[j] : 1); if (d < D[j]) { D[j] = d; P[j] = i; push(d, j); } } }
    return { D: D, P: P };
  }
  function grow(seed, m, w, h) { var o = new Uint8Array(seed.length), st = []; for (var i = 0; i < seed.length; i++) if (seed[i] && m[i]) { o[i] = 1; st.push(i); }
    while (st.length) { var p = st.pop(), x = p % w, y = (p - x) / w; for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; var q = Y * w + X; if (m[q] && !o[q]) { o[q] = 1; st.push(q); } } } return o; }

  function measure(px, core, w, h, D) { // px — пікселі тіла, core — темне тіло підборіддя; довжина кінчик язичка → основа підборіддя
    var s = shape(px, w), pad = 3, bx = s.box[0] - pad, by = s.box[1] - pad, W = s.box[2] - bx + pad + 1, H = s.box[3] - by + pad + 1, m = new Uint8Array(W * H), c = [];
    px.forEach(function (p) { var x = p % w; m[((p - x) / w - by) * W + x - bx] = 1; });
    core.forEach(function (p) { var x = p % w; c.push(((p - x) / w - by) * W + x - bx); });
    var g = dijkstra(m, W, H, c), tip = -1, bd = -1, i; for (i = 0; i < m.length; i++) if (m[i] && g.D[i] < Infinity && g.D[i] > bd) { bd = g.D[i]; tip = i; }
    var ed = distIn(m, W, H), mx = 0; for (i = 0; i < ed.length; i++) if (ed[i] > mx) mx = ed[i];
    var cost = new Float32Array(W * H); for (i = 0; i < cost.length; i++) cost[i] = 1 + 2 * (1 - ed[i] / mx);
    var q = dijkstra(m, W, H, [tip]), base = -1, b = -1; c.forEach(function (j) { if (q.D[j] < Infinity && q.D[j] > b) { b = q.D[j]; base = j; } });
    // основа: середина заднього краю темного тіла, а не його кут
    var sx = 0, sy = 0, sn = 0, lim = b - Math.max(2, mx * 0.35); c.forEach(function (j) { if (q.D[j] >= lim) { sx += j % W; sy += Math.floor(j / W); sn++; } });
    var bp = [sx / sn, sy / sn], bj = Math.round(bp[1]) * W + Math.round(bp[0]); if (m[bj]) base = bj;
    var r = dijkstra(m, W, H, [tip], cost), path = []; for (i = base; i >= 0; i = r.P[i]) path.push([i % W + bx, Math.floor(i / W) + by]);
    var R = Math.max(3, Math.round(mx)), S = path.map(function (_, k) { var rr = Math.min(R, k, path.length - 1 - k), x = 0, y = 0; for (var t = -rr; t <= rr; t++) { x += path[k + t][0]; y += path[k + t][1]; } return [x / (2 * rr + 1), y / (2 * rr + 1)]; });
    var len = 1; for (i = 1; i < S.length; i++) len += Math.hypot(S[i][0] - S[i - 1][0], S[i][1] - S[i - 1][1]); // +1: від краю до краю пікселя
    var back = 0; if (sn) { c.forEach(function (j) { if (q.D[j] >= lim) back += q.D[j]; }); back = Math.max(0, b - back / sn); } // серединна точка основи лежить трохи всередині тіла
    if (S.length > 6 && back > 0) { var e = S[Math.min(S.length - 1, 6)], L0 = Math.hypot(S[0][0] - e[0], S[0][1] - e[1]) || 1; S.unshift([S[0][0] + (S[0][0] - e[0]) / L0 * back, S[0][1] + (S[0][1] - e[1]) / L0 * back]); len += back; }
    // кінчик язичка блідий і тонкий: ідемо від знайденого краю далі вздовж осі, поки видно тонку бурштинову лінію
    var smp = function (a, x, y) { x = Math.max(0, Math.min(w - 2, x)); y = Math.max(0, Math.min(h - 2, y)); var x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0, j = y0 * w + x0; return (a[j] * (1 - tx) + a[j + 1] * tx) * (1 - ty) + (a[j + w] * (1 - tx) + a[j + w + 1] * tx) * ty; };
    var am = function (x, y) { return smp(D[2], x, y) - 0.35 * smp(D[0], x, y); }, L1 = Math.max(3, mx * 0.7), max = Math.round(0.25 * len);
    var cutN = Math.min(Math.round(mx * 0.6), S.length >> 2); for (i = 0; i < cutN; i++) len -= Math.hypot(S[S.length - 1][0] - S[S.length - 2][0], S[S.length - 1][1] - S[S.length - 2][1]), S.pop(); // останні точки тяжіють до кута маски — відступаємо й проходимо їх заново
    var n = S.length, e1 = S[n - 1], e0 = S[Math.max(0, n - 1 - Math.max(8, Math.round(len * 0.2)))], a = Math.atan2(e1[1] - e0[1], e1[0] - e0[0]), cur = e1, ext = [], miss = 0;
    for (var st = 0; st < max && miss < 3; st++) { var bv = -9, ba = a; for (var da = -0.3; da <= 0.301; da += 0.1) { var X = cur[0] + 1.5 * Math.cos(a + da), Y = cur[1] + 1.5 * Math.sin(a + da), nx = -Math.sin(a + da) * L1, ny = Math.cos(a + da) * L1;
        var v = am(X, Y) - 0.5 * (am(X + nx, Y + ny) + am(X - nx, Y - ny)) - 0.02 * Math.abs(da); if (v > bv) { bv = v; ba = a + da; } }
      if (X < 2 || Y < 2 || X > w - 3 || Y > h - 3) break;
      a = 0.7 * a + 0.3 * ba; cur = [cur[0] + Math.cos(a), cur[1] + Math.sin(a)]; ext.push(cur); if (bv > T.ridge) miss = 0; else miss++; }
    ext.length = Math.max(0, ext.length - miss); if (ext.length < cutN) while (ext.length < cutN) { var g0 = ext.length ? ext[ext.length - 1] : e1; ext.push([g0[0] + Math.cos(a), g0[1] + Math.sin(a)]); } ext.forEach(function (p) { S.push(p); }); len += ext.length;
    // основа: до кінця темного тіла вздовж осі
    var z = S[Math.min(S.length - 1, Math.max(8, Math.round(len * 0.15)))], dx = S[0][0] - z[0], dy = S[0][1] - z[1], dl = Math.hypot(dx, dy) || 1, add = 0; dx /= dl; dy /= dl;
    while (add < 0.08 * len && smp(D[0], S[0][0] + dx, S[0][1] + dy) > T.base) { S.unshift([S[0][0] + dx, S[0][1] + dy]); add++; } len += add;
    var chord = Math.hypot(S[0][0] - S[S.length - 1][0], S[0][1] - S[S.length - 1][1]) + 1;
    var bend = len / chord;
    if (bend < 1.2) { // плавна вісь (парабола між основою й кінчиком): прибирає хвилі від бокових щупиків
      var A = S[0], B = S[S.length - 1], cx = B[0] - A[0], cy = B[1] - A[1], cl = Math.hypot(cx, cy), u = 0, v2 = 0; S.forEach(function (p) { var t = ((p[0] - A[0]) * cx + (p[1] - A[1]) * cy) / cl / cl, o = (-(p[0] - A[0]) * cy + (p[1] - A[1]) * cx) / cl, k = 4 * t * (1 - t); u += o * k; v2 += k * k; });
      var sag = u / v2, Q = []; for (i = 0; i <= 40; i++) { var tt = i / 40, kk = 4 * tt * (1 - tt) * sag; Q.push([A[0] + cx * tt - cy / cl * kk, A[1] + cy * tt + cx / cl * kk]); }
      S = Q; len = 1; for (i = 1; i < S.length; i++) len += Math.hypot(S[i][0] - S[i - 1][0], S[i][1] - S[i - 1][1]); }
    return { path: S.reverse(), len: len, bend: bend, tail: bd, half: mx };
  }

  function lobes(core, w) { // скільки окремих «потовщень» у темному тілі
    var s = shape(core, w), W = s.box[2] - s.box[0] + 3, H = s.box[3] - s.box[1] + 3, m = new Uint8Array(W * H); core.forEach(function (p) { var x = p % w; m[((p - x) / w - s.box[1] + 1) * W + x - s.box[0] + 1] = 1; });
    var D = distIn(m, W, H), mx = 0, i, best = 1; for (i = 0; i < D.length; i++) mx = Math.max(mx, D[i]);
    for (var t = 0.45; t < 0.85; t += 0.1) { var b = new Uint8Array(m.length); for (i = 0; i < b.length; i++) b[i] = D[i] > t * mx ? 1 : 0;
      best = Math.max(best, comps(b, W, H).list.filter(function (p) { var v = 0; p.forEach(function (q) { v = Math.max(v, D[q]); }); return v > 0.75 * mx && v > (t + 0.12) * mx && p.length > 12; }).length); }
    return best;
  }

  /* ---------- крила: лише рамки-кандидати; чи це справді крило, вирішує auto.js ---------- */
  function wings(pl, d, taken, rulerMask) {
    var w = pl.w >> 1, h = pl.h >> 1, n = w * h, a = new Float32Array(n), v = new Float32Array(n), x, y, i;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { var j = 2 * y * pl.w + 2 * x, q = y * w + x; a[q] = (d[2][j] + d[2][j + 1] + d[2][j + pl.w] + d[2][j + pl.w + 1]) / 4; if (taken[j] || rulerMask[j]) a[q] = 0; }
    var s1 = boxBlur(a, w, h, 6); for (i = 0; i < n; i++) v[i] = a[i] - s1[i] > 0.07 ? 1 : 0; // тонкі темні лінії = жилки
    var vd = boxBlur(v, w, h, 5), am = boxBlur(a, w, h, 3), m = new Uint8Array(n); for (i = 0; i < n; i++) m[i] = vd[i] > 0.09 && am[i] > 0.07 ? 1 : 0;
    m = open(m, w, h, 4);
    return comps(m, w, h).list.filter(function (p) { return p.length > 500; }).map(function (p) { var s = shape(p, w); s.fill = p.length / (s.len * s.wid); return s; })
      .filter(function (s) { return s.len > 45 && s.len / s.wid > 1.4 && s.len / s.wid < 6 && s.fill > 0.42 && s.wid > 14 && s.len < 0.9 * Math.max(w, h); });
  }

  /* ---------- точні вимірювання на повній роздільності ---------- */
  function lum(id, x, y) { x = Math.max(0, Math.min(id.width - 1.001, x)); y = Math.max(0, Math.min(id.height - 1.001, y)); var x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0, d = id.data, W = id.width;
    function g(X, Y) { var i = (Y * W + X) * 4; return d[i] * 0.3 + d[i + 1] * 0.4 + d[i + 2] * 0.3; }
    return (g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx) * (1 - ty) + (g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx) * ty; }
  function profile(id, x, y, ux, uy, a, b, hw) { // яскравість уздовж (ux,uy) від a до b, усереднена впоперек ±hw; крок 0,25 пікс.
    var o = [], m = Math.max(1, Math.round(hw)); for (var t = a; t <= b; t += 0.25) { var s = 0, n = 0; for (var q = -m; q <= m; q++) { s += lum(id, x + ux * t - uy * q * hw / m, y + uy * t + ux * q * hw / m); n++; } o.push(s / n); } return o; }
  function scaleFrom(id) { // шкала за рисками, уточненими на повній роздільності; у поділках, без міліметрів
    var pl = planes(id), R = findScale(pl); if (!R && pl.f > 1) { pl = planes(id, 3200); R = findScale(pl); } if (!R) return null; var f = pl.f, nx = R.n[0], ny = R.n[1], K = [], P = [], Q = [], LN = [], WD = [], CT = [], step = R.coef[1] * f, sg = R.light ? -1 : 1;
    R.pts.forEach(function (p) { var x = p.x * f, y = p.y * f, c = 0, a = -0.4 * step, pr, hi, lo;
      for (var it = 0; it < 2; it++) { pr = profile(id, x + nx * c, y + ny * c, nx, ny, a, -a, Math.max(1, p.len * f * 0.25)); if (sg < 0) pr = pr.map(function (v) { return 255 - v; }); hi = pctl(pr, 0.75); lo = pctl(pr, 0); var s = 0, w = 0; if (hi - lo < 6) return;
        for (var i = 0; i < pr.length; i++) { var v = Math.max(0, hi - pr[i] - 0.35 * (hi - lo)); s += v * (a + i * 0.25); w += v; } if (!w) return; c += s / w; }
      if (Math.abs(c) > 0.4 * step) return; K.push(p.k); P.push((x + nx * c) * nx + (y + ny * c) * ny); Q.push(x * -ny + y * nx); LN.push(p.len * f); CT.push(hi - lo); WD.push(pr.filter(function (v) { return v < (hi + lo) / 2; }).length * 0.25); });
    if (K.length < 6) return null;
    // чи немає між знайденими рисками дрібніших: інакше ціна поділки була б хибна у 2, 5 чи 10 разів
    var fc = polyfit(K, P, 2), fq = polyfit(K, Q, 1), mc = med(CT), ml = med(LN), mul = 1; if (!fc) return null;
    [10, 5, 4, 2].some(function (m) { var sm = step / m; if (sm < 4) return false; var best = 0; for (var z = -4; z <= 4; z++) { var n = 0, ok = 0; for (var k = 0; k < R.kmax; k++) for (var j = 1; j < m; j++) { var kk = k + j / m, p = fc[0] + fc[1] * kk + fc[2] * kk * kk, v = fq[0] + fq[1] * kk + z * ml / 8, x = p * nx - v * ny, y = p * ny + v * nx; if (x < sm || y < sm || x > id.width - sm - 1 || y > id.height - sm - 1) continue;
      var pr = profile(id, x, y, nx, ny, -0.5 * sm, 0.5 * sm, Math.max(1, ml / 16)).map(function (v) { return v * sg; }), a = pr.length, c = pctl(pr.slice(Math.floor(a * 0.3), Math.ceil(a * 0.7)), 0), e = Math.min(pctl(pr.slice(0, Math.floor(a * 0.3)), 0.7), pctl(pr.slice(Math.ceil(a * 0.7)), 0.7)); n++; if (e - c > 0.2 * mc) ok++; } if (n > 10) best = Math.max(best, ok / n); } if (best > 0.6) { mul = m; return true; } return false; });
    if (mul > 1) { K = K.map(function (k) { return k * mul; }); step /= mul; }
    function fit(deg) { var c, k, p, keep = K.map(function () { return true; }), rs; for (var it = 0; it < 3; it++) { k = K.filter(function (_, i) { return keep[i]; }); p = P.filter(function (_, i) { return keep[i]; }); if (k.length < 6) return null; c = polyfit(k, p, deg); if (!c) return null; rs = P.map(function (v, i) { return Math.abs(v - c[0] - c[1] * K[i] - (c[2] || 0) * K[i] * K[i]); }); var lim = Math.max(0.3, 4 * med(rs)); keep = rs.map(function (r) { return r < lim; }); }
      return { c: c, k: k, p: p, m: med(rs) }; }
    // хоботок може розривати шкалу надвоє: ідемо за передбаченими місцями в обидва боки до краю фото
    var kt = R.kmax * mul, k0 = 0, ex = med(LN), F0 = polyfit(K, P, K.length > 20 ? 2 : 1), G0 = polyfit(K, Q, 1); if (!F0 || !G0) return null; if (Math.abs((F0[2] || 0) * kt) < 0.01 * F0[1]) F0 = polyfit(K, P, 1);
    var known = {}; K.forEach(function (k) { known[k] = 1; });
    [0, 1, -1].forEach(function (e) { var hits = [], fc = F0.slice(), miss = 0; for (var k = e ? (e > 0 ? kt : 0) + e : 0, g = 0; e ? g < 400 && miss < 45 : k <= kt; k += e || 1, g++) { if (!e && known[k]) continue; var p = fc[0] + fc[1] * k + (fc[2] || 0) * k * k, v = G0[0] + G0[1] * k, st = fc[1] + 2 * (fc[2] || 0) * k, got = null; if (!(st > 3)) break; if (!e) miss = 0; var x = p * nx - v * ny, y = p * ny + v * nx; if (x < st || y < st || x > id.width - st || y > id.height - st) break;
        for (var z = 0; z < 7 && got === null; z++) { var o = (z & 1 ? 1 : -1) * Math.ceil(z / 2) * ex / 7, pr = profile(id, x - ny * o, y + nx * o, nx, ny, -0.5 * st, 0.5 * st, Math.max(1, ex / 14)).map(function (v) { return v * sg; }), a = pr.length, c = 0; for (var i = 1; i < a; i++) if (pr[i] < pr[c]) c = i; var d = -0.5 * st + c * 0.25, sd = Math.min(pctl(pr.slice(0, Math.max(1, c - 3)), 0.8), pctl(pr.slice(Math.min(a - 1, c + 3)), 0.8)); if (sd - pr[c] > 0.4 * med(CT) && Math.abs(d) < 0.2 * st) got = p + d; }
        if (got === null) miss++; else { miss = 0; hits.push([k, got]); if (hits.length % 5 === 0 && !(fc[2])) { var kk = K.concat(hits.map(function (h) { return h[0]; })), pp = P.concat(hits.map(function (h) { return h[1]; })); fc = polyfit(kk, pp, 1); } } }
      while (e && hits.length) { var n = hits.length, l = hits[n - 1][0], w = hits.filter(function (h) { return Math.abs(h[0] - l) < 5; }).length; if (w >= 4 || Math.abs(l - (e > 0 ? kt : 0)) <= n + 1) break; hits.pop(); }
      hits.forEach(function (h) { K.push(h[0]); P.push(h[1]); Q.push(G0[0] + G0[1] * h[0]); }); if (e && hits.length) { var l = hits[hits.length - 1][0]; if (e > 0) kt = l; else k0 = l; } if (!e && hits.length) { F0 = polyfit(K, P, F0.length - 1); } });
    if (k0 < 0) { K = K.map(function (k) { return k - k0; }); kt -= k0; }
    var A = fit(1), B = K.length >= 12 ? fit(2) : null; if (!A) return null; var kx = kt, tilt = 0, c = A.c, F = A;
    if (B) { var s0 = B.c[1], s1 = B.c[1] + 2 * B.c[2] * kx, tl = Math.abs(s1 - s0) / Math.min(s0, s1); if (Math.min(s0, s1) > 0 && tl > 0.004 && B.m < 0.7 * A.m) { tilt = tl; F = B; c = B.c; } }
    var mk = 0, sk = 0, sr = 0; F.k.forEach(function (v) { mk += v / F.k.length; }); F.k.forEach(function (v, i) { sk += (v - mk) * (v - mk); var e = F.p[i] - c[0] - c[1] * v - (c[2] || 0) * v * v; sr += e * e; });
    var tp = tilt ? c[1] + c[2] * kx : c[1], q = polyfit(K, Q, 1), dq = Q.map(function (v, i) { return v - q[0] - q[1] * K[i]; }), seen = {}; K.forEach(function (k) { seen[k] = 1; }); var nt = Object.keys(seen).length, have = nt / (kx + 1), pt = function (k) { var p = c[0] + c[1] * k + (c[2] || 0) * k * k, v = q[0] + q[1] * k; return [p * nx - v * ny, p * ny + v * nx]; };
    return { tickPx: tp, relErr: Math.sqrt(sr / (F.k.length - 2) / sk) / tp, ticks: nt, divisions: kx, tilt: tilt, light: R.light, confirmed: R.confirmed, conf: +Math.max(0.3, Math.min(1, 0.35 + 0.25 * Math.min(1, kx / 25) + 0.25 * have + (R.confirmed ? 0.15 : 0))).toFixed(2),
      width: id.width, height: id.height, line: [pt(0), pt(kx)], local: tilt ? { n: R.n, c: c, kmax: kx } : null,
      _: { n: R.n, c: [c[0], c[1], c[2] || 0], q: q, lo: pctl(LN.map(function (v, i) { return dq[i] - v / 2; }), 0.1), hi: pctl(LN.map(function (v, i) { return dq[i] + v / 2; }), 0.9), wd: med(WD), ct: med(CT), base: R.base && { a: R.base.a.map(function (v) { return v * f; }), b: R.base.b.map(function (v) { return v * f; }) } } }; }
  function withTick(S, t) { return Object.assign({}, S, { tickMm: t || null, pxPerMm: t ? S.tickPx / t : null, mm: t ? S.divisions * t : null, spanMm: t ? S.divisions * t : null }); }
  /* калібрування окремим знімком шкали (додаткова можливість). tickMm — ціна найменшої поділки, мм. Нахилена шкала не помилка, а більша похибка */
  function calibrate(id, o) { var t = o && o.tickMm; if (!(t > 0)) return { error: 'tick_required' }; var S = scaleFrom(id); if (!S) return { error: 'no_ticks' }; S = withTick(S, t); S.source = 'calibration'; S.scaleTol = Math.max(0.001, 0.3 * S.tilt); delete S._; delete S.local; return S; }
  function erase(id, S) { // риски, що лежать поверх хоботка, замінюємо кольором обабіч: інакше вони зливаються з ним
    var g = S._, W = id.width, H = id.height, out = { width: W, height: H, data: new Uint8ClampedArray(id.data) }, d = id.data, o = out.data, sg = S.light ? -1 : 1, hw = Math.min(0.48 * S.tickPx, g.wd / 2 + Math.max(1.5, g.wd * 0.5)), src = id, thr = Math.max(5, g.ct * 0.25);
    function px(x, y, k) { x = Math.max(0, Math.min(W - 1, Math.round(x))); y = Math.max(0, Math.min(H - 1, Math.round(y))); return d[(y * W + x) * 4 + k]; }
    function cut(x, y, ux, uy, q) { // (ux,uy) — упоперек лінії
      if (x < hw + 2 || y < hw + 2 || x > W - hw - 3 || y > H - hw - 3) return false; var c = 1e9, t, k; for (t = -1; t <= 1; t++) c = Math.min(c, sg * lum(src, x + ux * t, y + uy * t)); var a = sg * lum(src, x - ux * hw, y - uy * hw), b = sg * lum(src, x + ux * hw, y + uy * hw); if ((q ? Math.max(a, b) : Math.min(a, b)) - c < thr) return false;
      for (t = -hw; t <= hw; t += 0.5) { var X = Math.round(x + ux * t), Y = Math.round(y + uy * t), v = (t + hw) / (2 * hw), i = (Y * W + X) * 4; for (k = 0; k < 3; k++) o[i + k] = px(x - ux * hw, y - uy * hw, k) * (1 - v) + px(x + ux * hw, y + uy * hw, k) * v; } return true; }
    var nx = g.n[0], ny = g.n[1], ext = g.hi - g.lo, m = Math.max(4, 0.35 * ext); function tick(k) { var p = g.c[0] + g.c[1] * k + g.c[2] * k * k, q0 = g.q[0] + g.q[1] * k, n = 0, c = 0; for (var q = g.lo - m; q <= g.hi + m; q += 0.5) { n++; if (cut(p * nx - (q0 + q) * ny, p * ny + (q0 + q) * nx, nx, ny, k >= 0 && k <= S.divisions && q > g.lo && q < g.hi)) c++; } return c / n; }
    for (var k = 0; k <= S.divisions; k++) tick(k); [-1, 1].forEach(function (e) { for (var k = e < 0 ? -1 : S.divisions + 1, z = 0, j = 0; z < 3 && j < 60; k += e, j++) z = tick(k) > 0.25 ? 0 : z + 1; });
    if (g.base) { d = o.slice(); src = { width: W, height: H, data: d }; hw = g.wd / 2 + Math.max(2, g.wd * 0.5); var a = g.base.a, b = g.base.b, l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, T = [], O = []; // уточнюємо лінію, тоді стираємо
      for (var i = 0; i < 80; i++) { var t = l * (i + 0.5) / 80, pr = profile(src, a[0] + ux * t, a[1] + uy * t, -uy, ux, -3 * hw, 3 * hw, 1), bi = 0; pr.forEach(function (v, j) { if (sg * v < sg * pr[bi]) bi = j; }); T.push(t); O.push(-3 * hw + bi * 0.25); }
      var mo = med(O), I = O.map(function (v) { return Math.abs(v - mo) < hw; }), cf = polyfit(T.filter(function (_, i) { return I[i]; }), O.filter(function (_, i) { return I[i]; }), 1) || [mo, 0]; for (t = -3 * g.c[1]; t <= l + 3 * g.c[1]; t += 0.5) { var z = cf[0] + cf[1] * t; cut(a[0] + ux * t - uy * z, a[1] + uy * t + ux * z, -uy, ux, t > 0 && t < l); } }
    return out; }
  function judge(objs, S) { // лінійка чи дрібна шкала: хоботок 4–9 мм займає 4–9 міліметрових поділок
    var L = objs.filter(function (o) { return o.kind === 'proboscis' && o.lengthPx && o.status !== 'cut'; }).map(function (o) { return o.lengthPx / S.tickPx; }), lim = 9.5; if (!L.length) { L = objs.filter(function (o) { return o.kind === 'proboscis'; }).map(function (o) { return o.boxLengthPx / S.tickPx; }); lim = 12; }
    if (!L.length) return 'unknown'; var mxL = Math.max.apply(null, L); L = L.filter(function (v) { return v > mxL / 2; }); var m = med(L); return m >= 2.5 && m <= lim ? 'ruler' : m > lim ? 'fine' : 'unknown'; }
  function tickFor(objs, S, t) { var k = S.kind = judge(objs, S); if (k !== 'ruler') return t > 0 ? t : null; return 1; }

  function edgeAt(id, x, y, ux, uy, inPx, outPx, hw) { // край тіла на півпереході; (ux,uy) — назовні
    var pr = profile(id, x, y, ux, uy, -inPx, outPx, hw), n = pr.length, bg = med(pr.slice(Math.floor(n * 0.88))), io = Math.floor(inPx * 4), lv = med(pr.slice(0, Math.floor(io * 0.5))); if (bg - lv < 8) return null;
    function cross(q) { var th = bg - q * (bg - lv); for (var i = n - 1; i > 0; i--) if (pr[i - 1] <= th && pr[i] > th) return -inPx + 0.25 * (i - 1 + (th - pr[i - 1]) / (pr[i] - pr[i - 1])); return null; }
    var h = cross(0.5), a = cross(0.2), b = cross(0.8); return h === null ? null : { at: h, width: a !== null && b !== null ? Math.abs(a - b) : inPx }; }

  /* ---------- відпрепарована нижня губа: основа підборіддя + підборіддя + язичок з ложечкою ---------- */
  function labium(id, opts) {
    var t0 = Date.now(), pl = planes(id, 900), w = pl.w, h = pl.h, N = w * h, f = pl.f, i, cell = Math.round(Math.max(w, h) / 3), S = opts.scale || null, src = 'calibration', warn = null;
    if (S && (S.error || S.width !== id.width || S.height !== id.height)) { warn = S.error || 'scale_size_mismatch'; S = null; } // хоботки все одно показуємо
    if (!S) { S = scaleFrom(id); src = 'ruler'; if (S) { id = erase(id, S); pl = planes(id, 900); } }
    // темне поле навколо кола окуляра — не об'єкт
    var out = new Uint8Array(N), dkf = new Uint8Array(N), hasOut = false; for (i = 0; i < N; i++) dkf[i] = pl.c[0][i] + pl.c[1][i] + pl.c[2][i] < 135 ? 1 : 0;
    comps(dkf, w, h).list.forEach(function (p) { if (p.length < 0.02 * N) return; var B = shape(p, w).box; if (!(B[0] < 2 || B[1] < 2 || B[2] > w - 3 || B[3] > h - 3)) return; hasOut = true; p.forEach(function (j) { out[j] = 1; }); });
    if (hasOut) { var fr = boxBlur(Float32Array.from(out), w, h, 7); for (i = 0; i < N; i++) out[i] = fr[i] > 0.004 ? 1 : 0; pl.c.forEach(function (a) { var v = []; for (var i = 0; i < N; i += 7) if (!out[i]) v.push(a[i]); var m = med(v); for (i = 0; i < N; i++) if (out[i]) a[i] = m; }); }
    var D = null; pl.c.forEach(function (a) { var B = background(a, w, h, cell); if (!D) D = new Float32Array(N); for (var i = 0; i < N; i++) D[i] = Math.max(D[i], Math.log((B[i] + 8) / (a[i] + 8))); });
    D = boxBlur(D, w, h, 1); var m0 = med(D), dv = new Float32Array(N); for (i = 0; i < N; i++) dv[i] = Math.abs(D[i] - m0); var th = Math.max(0.1, m0 + 6 * med(dv)), b = new Uint8Array(N); for (i = 0; i < N; i++) b[i] = D[i] > th ? 1 : 0;
    if (src === 'ruler' && S) { // залишок фарби щільної шкали: у її смузі поріг вищий
      var G = S._, m5 = Math.max(3 * f, 0.35 * (G.hi - G.lo)), NB = 16, BI = [], BV = []; for (i = 0; i < NB; i++) { BI.push([]); BV.push([]); } for (i = 0; i < N; i++) { var X = (i % w + 0.5) * f, Y = (Math.floor(i / w) + 0.5) * f, kk = (X * G.n[0] + Y * G.n[1] - G.c[0]) / G.c[1], qq = -X * G.n[1] + Y * G.n[0] - G.q[0] - G.q[1] * kk; if (kk > -2 && kk < S.divisions + 2 && qq > G.lo - m5 && qq < G.hi + m5) { var rb = Math.min(NB - 1, Math.floor((qq - G.lo + m5) / (G.hi - G.lo + 2 * m5) * NB)); BI[rb].push(i); BV[rb].push(D[i]); } }
      BV.forEach(function (v, j) { var a = pctl(v, 0.35), tb = 1.7 * a; if (a < 0.5 && tb > th) BI[j].forEach(function (i) { if (D[i] < tb) b[i] = 0; }); }); }
    var objs = comps(b, w, h).list.filter(function (p) { return p.length > 150; }).map(function (p) { return { p: p, s: shape(p, w) }; }).filter(function (o) { return o.s.len > 60 && o.s.len / o.s.wid > 2.2 && o.p.length / o.s.len > 0.02 * o.s.len; }).map(function (o) {
      var s = o.s, r = { kind: 'proboscis', prep: 'labium', box: s.box.map(function (v) { return Math.round(v * f); }), angle: +(s.t * 180 / Math.PI).toFixed(1), conf: 0.6, status: 'ok', count: 1, lengthPx: null, lengthMm: null, errMm: null, digits: 1, comparable: false, path: null }; place(r, s, f);
      if (s.box[0] < 2 || s.box[1] < 2 || s.box[2] > w - 3 || s.box[3] > h - 3) { r.status = 'cut'; return r; } if (hasOut && o.p.some(function (p) { return out[p - 1] || out[p + 1] || out[p - w] || out[p + w]; })) { r.status = 'cut'; return r; }
      var bx = s.box[0] - 3, by = s.box[1] - 3, W = s.box[2] - bx + 4, H = s.box[3] - by + 4, m = new Uint8Array(W * H); o.p.forEach(function (p) { var x = p % w; m[((p - x) / w - by) * W + x - bx] = 1; });
      function far(src) { var g = dijkstra(m, W, H, [src]), k = src; for (var i = 0; i < m.length; i++) if (m[i] && g.D[i] < Infinity && g.D[i] > g.D[k]) k = i; return k; }
      var x0 = o.p[0] % w, st = ((o.p[0] - x0) / w - by) * W + x0 - bx, e1 = far(st), e2 = far(e1), ed = distIn(m, W, H), mx = 0; for (i = 0; i < ed.length; i++) mx = Math.max(mx, ed[i]);
      var thick = new Uint8Array(m.length); for (i = 0; i < m.length; i++) thick[i] = ed[i] > 0.6 * mx ? 1 : 0; var nt = comps(thick, W, H).list.filter(function (p) { return p.length > mx * mx * 0.5; }).length; if (nt > 1) { r.status = 'touching'; r.count = nt; return r; }
      var cost = new Float32Array(W * H); for (i = 0; i < cost.length; i++) cost[i] = 1 + 6 * Math.pow(1 - ed[i] / mx, 2);
      var g = dijkstra(m, W, H, [e1], cost), path = []; for (i = e2; i >= 0; i = g.P[i]) path.push(i);
      var q = path.length, wa = 0, wb = 0; path.forEach(function (k, j) { if (j < q / 2) wa += ed[k]; else wb += ed[k]; }); if (wa > wb) path.reverse(); // path[0] — кінчик, кінець — основа
      var P = path.map(function (k) { return [(k % W + bx + 0.5) * f, (Math.floor(k / W) + by + 0.5) * f]; }), rr = Math.max(4, Math.round(mx * 1.2));
      var tr = Math.max(3, Math.round(q * 0.03)); P = P.slice(tr, q - tr); // самі кінці маски тяжіють до кутів, край шукаємо окремо
      var Q = P.map(function (_, k) { var z = Math.min(rr, k, P.length - 1 - k), x = 0, y = 0; for (var t = -z; t <= z; t++) { x += P[k + t][0]; y += P[k + t][1]; } return [x / (2 * z + 1), y / (2 * z + 1)]; });
      function dir(a, b) { var x = Q[a][0] - Q[b][0], y = Q[a][1] - Q[b][1], l = Math.hypot(x, y); return [x / l, y / l]; }
      var n = Q.length, la = Math.max(6, Math.round(n * 0.1)), u = dir(0, la), v = dir(n - 1, n - 1 - la), reach = (tr + 12) * f, ht = Math.max(0.5, ed[path[tr]] * f * 0.3), hb = Math.max(0.5, ed[path[q - 1 - tr]] * f * 0.3);
      var T0 = edgeAt(id, Q[0][0], Q[0][1], u[0], u[1], 4 * f, reach, ht), B0 = edgeAt(id, Q[n - 1][0], Q[n - 1][1], v[0], v[1], 4 * f, reach, hb); if (!T0 || !B0) { r.status = 'unclear_end'; return r; }
      Q.unshift([Q[0][0] + u[0] * T0.at, Q[0][1] + u[1] * T0.at]); Q.push([Q[n][0] + v[0] * B0.at, Q[n][1] + v[1] * B0.at]);
      // рівна вісь: вимір прямий або парабола; сильно зігнутий міряємо вздовж середньої лінії
      var a = Q[0], c = Q[Q.length - 1], cx = c[0] - a[0], cy = c[1] - a[1], cl = Math.hypot(cx, cy), su = 0, sv = 0, os = Q.map(function (p) { var t = ((p[0] - a[0]) * cx + (p[1] - a[1]) * cy) / cl / cl, o = (-(p[0] - a[0]) * cy + (p[1] - a[1]) * cx) / cl; su += o * 4 * t * (1 - t); sv += 16 * t * t * (1 - t) * (1 - t); return [t, o]; }), sag = su / sv, res = 0; os.forEach(function (z) { res = Math.max(res, Math.abs(z[1] - 4 * z[0] * (1 - z[0]) * sag)); });
      var L = [], len = 0; if (res < mx * f * 0.6) for (i = 0; i <= 60; i++) { var t = i / 60, k = 4 * t * (1 - t) * sag; L.push([a[0] + cx * t - cy / cl * k, a[1] + cy * t + cx / cl * k]); } else L = Q;
      for (i = 1; i < L.length; i++) len += Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1]);
      r.path = L.map(function (p) { return [+p[0].toFixed(1), +p[1].toFixed(1)]; }); r.lengthPx = len; r.bend = +(len / cl).toFixed(3); if (r.bend > 1.15) r.status = 'bent';
      r.endErrPx = +Math.hypot(0.25 * T0.width + 0.5, 0.25 * B0.width + 0.5).toFixed(2);
      return r; });
    if (src === 'ruler' && S) objs = objs.filter(function (o) { var G = S._, k = (o.cx * G.n[0] + o.cy * G.n[1] - G.c[0]) / G.c[1], q = -o.cx * G.n[1] + o.cy * G.n[0] - G.q[0] - G.q[1] * k, e = G.hi - G.lo; return !(o.status === 'touching' && o.count > 3 && o.boxLengthPx < 0.2 * Math.max(id.width, id.height) && k > -3 && k < S.divisions + 3 && q > G.lo - e && q < G.hi + e); }); // залишки рисок і цифр
    if (!objs.length && src === 'ruler' && S) { var bigC = comps(b, w, h).list.sort(function (a, b) { return b.length - a.length; })[0], bs = bigC && shape(bigC, w); // щільна шкала злилася з хоботком: показуємо його, а точки ставить людина
      if (bs && bs.len > 0.2 * Math.max(w, h)) objs = [place({ kind: 'proboscis', prep: 'labium', box: bs.box.map(function (v) { return Math.round(v * f); }), angle: +(bs.t * 180 / Math.PI).toFixed(1), conf: 0.3, status: 'unclear_end', count: 1, lengthPx: null, lengthMm: null, errMm: null, digits: 1, comparable: false, path: null }, bs, f)]; }
    objs = number(objs); var sc = null;
    if (S) { if (src === 'ruler') { var t = tickFor(objs, S, opts.tickMm); sc = scaleOut(S, t); if (S.kind === 'ruler') objs = number(objs.filter(function (o) { return (o.lengthPx || o.boxLengthPx) > 3.5 * S.tickPx; })); }
      else sc = { pxPerMm: S.pxPerMm, relErr: S.relErr, scaleTol: S.scaleTol, source: 'calibration', points: null, mm: null }; }
    var res = { version: VERSION, prep: 'labium', width: id.width, height: id.height, workScale: f, scaleSource: S ? src : null, scaleWarning: warn || undefined, scale: sc, ruler: src === 'ruler' && S ? { pxPerMm: sc.pxPerMm, ticks: S.ticks, confirmed: S.confirmed, tilt: S.tilt, line: S.line } : null, objects: objs };
    objs.forEach(function (o) { if (o.lengthPx) toMm(o, res, o.endErrPx || 0); addPoints(o); }); res.ms = Date.now() - t0; return res;
  }
  function scaleOut(S, t) { S = withTick(S, t); return { source: 'ruler', kind: S.kind, needTick: !t, tickMm: S.tickMm, tickPx: S.tickPx, ticks: S.ticks, divisions: S.divisions, conf: S.conf, light: !!S.light, tilt: +S.tilt.toFixed(4), pxPerMm: S.pxPerMm, relErr: S.relErr, points: S.line.map(r1), mm: S.mm, local: S.local || undefined }; }

  function detect(id, opts) {
    if (opts && opts.prep === 'labium') { var lab = labium(id, opts), big = Math.max(id.width, id.height); if (lab.scaleSource === 'calibration' || lab.objects.some(function (o) { return o.status === 'ok' && o.lengthPx > 0.08 * big || o.status !== 'cut' && o.boxLengthPx > 0.3 * big; })) return lab;
      var wh = detect(id, null); if (!wh.objects.some(function (o) { return o.kind === 'proboscis'; })) return lab; wh.fallback = 'whole'; wh.scaleWarning = lab.scaleWarning; return wh; } // на фото не препарат, а цілі хоботки
    var t0 = Date.now(), pl = planes(id), w = pl.w, h = pl.h, N = w * h, f = pl.f, i;
    var ruler = findRuler(pl), raw = densities(pl), d = raw.map(function (a) { return boxBlur(a, w, h, 1); });
    var rm = new Uint8Array(N), dk = new Uint8Array(N), am = new Uint8Array(N), lo = new Uint8Array(N);
    for (i = 0; i < N; i++) { var r = d[0][i], b = d[2][i]; dk[i] = r > T.dark ? 1 : 0; am[i] = dk[i] || (b > T.amb && b - r > T.ambD && b - r > T.rat * b) ? 1 : 0; lo[i] = am[i] || (b > T.loA && b - r > T.loD && b - r > T.rat * b) ? 1 : 0; }
    if (ruler) { // смугу з рисками прибираємо, щоб цифри й риски не ставали об'єктами
      var q = ruler.pts.map(function (p) { return p.x * ruler.n[1] - p.y * ruler.n[0]; }), L = pctl(ruler.pts.map(function (p) { return p.len; }), 0.95), cs = polyfit(ruler.pts.map(function (p) { return p.k; }), q, 1);
      for (i = 0; i < N; i++) { var x = i % w, y = (i - x) / w, p = x * ruler.n[0] + y * ruler.n[1], v = x * ruler.n[1] - y * ruler.n[0], k = (p - ruler.coef[0]) / ruler.coef[1]; if (Math.abs(v - cs[0] - cs[1] * k) < L * 0.75) { dk[i] = am[i] = lo[i] = 0; rm[i] = 1; } }
    }
    var core = open(dk, w, h, 3), body = grow(am, lo, w, h), B = comps(body, w, h), C = comps(core, w, h).list.filter(function (p) { return p.length > 60; });
    var by = {}; C.forEach(function (p) { (by[B.lab[p[0]]] = by[B.lab[p[0]]] || []).push(p); });
    var out = [], reject = [];
    Object.keys(by).forEach(function (id2) {
      var px = B.list[id2 - 1], cs2 = by[id2]; if (!px) return; var s = shape(px, w), cn = 0; cs2.forEach(function (p) { cn += p.length; });
      cs2.sort(function (a, b) { return b.length - a.length; });
      var big = cs2.filter(function (p) { return p.length > 0.35 * cs2[0].length; }), k0 = shape(cs2[0], w);
      var ta = 0, tn = 0; px.forEach(function (p) { if (d[0][p] <= T.dark) { ta += d[2][p] - d[0][p]; tn++; } }); ta = tn ? ta / tn : 0;
      var edge = s.box[0] < 3 || s.box[1] < 3 || s.box[2] > w - 4 || s.box[3] > h - 4;
      var F = { n: px.length, frac: cn / px.length, coreLen: k0.len / s.len, fill: cs2[0].length / (k0.len * k0.wid), tail: ta, ratio: s.len / k0.len, cores: big.length, x: s.x, y: s.y, len: s.len };
      var isP = F.frac > T.coreFrac && F.frac < 0.8 && F.coreLen > T.coreLen && F.tail > T.tail && F.ratio > T.ratio && F.fill > T.coreFill;
      isP = isP && s.len >= T.minLen && !(edge && (F.frac > 0.5 || F.ratio < 1.8));
      if (!isP) { reject.push(F); return; }
      out.push({ F: F, s: s, px: px, big: big, edge: edge });
    });
    // два підборіддя, що злиплися боками, дають одне темне тіло: шукаємо другу «вершину» товщини або площу значно більшу за сусідів
    var ar = out.filter(function (o) { return o.big.length === 1 && !o.edge; }).map(function (o) { return o.big[0].length; }), mA = ar.length >= 4 ? pctl(ar, 0.4) : 0;
    out.forEach(function (o) { if (o.big.length !== 1) return; var k = lobes(o.big[0], w); if (mA && o.big[0].length > 1.6 * mA) k = Math.max(k, 2); o.nCore = k; });
    var busy = 0; for (i = 0; i < N; i++) busy += dk[i]; busy /= N;
    var objects = out.map(function (o) {
      var r = { kind: 'proboscis', prep: 'whole', comparable: false, digits: 1, box: o.s.box.map(function (v) { return Math.round(v * f); }), angle: +(o.s.t * 180 / Math.PI).toFixed(1), status: 'ok', count: Math.max(o.big.length, o.nCore || 1), lengthPx: null, lengthMm: null, errMm: null, path: null, _F: o.F }; place(r, o.s, f);
      if (o.edge) { r.status = 'cut'; return r; }
      if (r.count > 1) { r.status = 'touching'; return r; }
      var m = measure(o.px, o.big[0], w, h, raw);
      r.path = m.path.map(function (p) { return [+((p[0] + 0.5) * f).toFixed(1), +((p[1] + 0.5) * f).toFixed(1)]; }); r.lengthPx = m.len * f; r.bend = +m.bend.toFixed(3);
      if (m.bend > 1.2) r.status = 'bent';
      var tp = m.path[0], own = B.lab[o.px[0]], hid = 0; for (var yy = -7; yy <= 7; yy++) for (var xx = -7; xx <= 7; xx++) { var X = Math.round(tp[0]) + xx, Y = Math.round(tp[1]) + yy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; var lb = B.lab[Y * w + X]; if (lb && lb !== own && B.list[lb - 1].length > 25) hid++; }
      if (hid > 4 && r.status === 'ok') r.status = 'tip_hidden';
      if (ruler) { var mid = m.path[m.path.length >> 1], sc = ruler.at(mid[0], mid[1]); r.lengthMm = +(m.len / sc).toFixed(2); r.errMm = +Math.hypot(5 / sc, 0.02 * m.len / sc).toFixed(2); if (r.status === 'ok' && (r.lengthMm < 3.5 || r.lengthMm > 8.5)) r.status = 'range'; }
      return r;
    });
    objects = number(objects).map(addPoints);
    var tk = new Uint8Array(N); out.forEach(function (o) { var b = o.s.box; for (var y = Math.max(0, b[1] - 8); y <= Math.min(h - 1, b[3] + 8); y++) for (var x = Math.max(0, b[0] - 8); x <= Math.min(w - 1, b[2] + 8); x++) tk[y * w + x] = 1; });
    wings(pl, d, tk, rm).forEach(function (s) { objects.push({ kind: 'wing', box: s.box.map(function (v) { return Math.round(v * 2 * f); }), angle: +(s.t * 180 / Math.PI).toFixed(1), status: 'candidate', _F: s }); });
    if (busy > 0.07) objects.forEach(function (o) { if (o.kind === 'proboscis' && o.status === 'ok') o.status = 'background'; });
    objects.forEach(function (o) { // conf 0..1: наскільки впевнено це об'єкт цього виду
      var F = o._F; o.conf = o.kind === 'wing' ? 0.5 : +Math.max(0.3, Math.min(1, 0.5 + (F.tail - T.tail) * 2 + (F.ratio - T.ratio) * 0.1 - (busy > 0.07 ? 0.3 : 0))).toFixed(2); if (!opts || !opts.debug) delete o._F; });
    return { version: VERSION, busy: +busy.toFixed(3), ms: Date.now() - t0, width: id.width, height: id.height, objects: objects, rejected: opts && opts.debug ? reject : undefined,
      prep: 'whole', workScale: f, scale: ruler && { pxPerMm: +(ruler.at(w / 2, h / 2) * f).toFixed(3), relErr: 0, source: 'ruler', kind: 'ruler', needTick: false, tickMm: 1, tickPx: +(ruler.at(w / 2, h / 2) * f).toFixed(3), ticks: ruler.ticks, divisions: ruler.kmax, conf: ruler.confirmed ? 0.9 : 0.6, tilt: +ruler.tilt.toFixed(4), points: [ruler.pts[0], ruler.pts[ruler.pts.length - 1]].map(function (p) { return r1([p.x * f, p.y * f]); }), mm: ruler.kmax, local: { n: ruler.n, c: ruler.coef.map(function (v) { return v * f; }), kmax: ruler.kmax } },
      ruler: ruler && { pxPerMm: +(ruler.at(w / 2, h / 2) * f).toFixed(2), ticks: ruler.ticks, mm: ruler.kmax, confirmed: ruler.confirmed, tilt: +ruler.tilt.toFixed(3), line: [ruler.pts[0], ruler.pts[ruler.pts.length - 1]].map(function (p) { return [p.x * f, p.y * f]; }) } };
  }
  return { VERSION: VERSION, detect: detect, calibrate: calibrate, edit: edit, reset: reset, scaleFromPoints: scaleFromPoints, rescale: rescale, setTick: setTick, curve: curve, _: { T: T, open: open, planes: planes, findRuler: findRuler, findScale: findScale, scaleFrom: scaleFrom, erase: erase, densities: densities, comps: comps, shape: shape, boxBlur: boxBlur, pctl: pctl, med: med } };
});
