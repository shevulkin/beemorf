/* BeeMorf — автоматична розстановка 19 точок на передньому крилі медоносної бджоли
 * (схема Nawrocka et al. 2018 / IdentiFly), індекси та визначення лінії/підвиду.
 * Чистий JavaScript, без бібліотек, без eval, усе в браузері.
 *
 * API (window.BMAuto):
 *   BMAuto.ready()            -> Promise (завантажує assets/data/wing_model.json)
 *   BMAuto.detect(imageData)  -> Promise<{landmarks:[[x,y]x19] (пікселі оригіналу, y згори),
 *                                         reliable:bool, info:{...}}>
 *   BMAuto.indices(landmarks) -> {ci, ci_a, ci_b, hantel}
 *   BMAuto.classify(landmarks | [landmarks,...]) -> {lineage:[{name,p}], subspecies:[{name,p}]}
 *       (кілька крил однієї сім'ї -> класифікація за середньою формою, як в IdentiFly)
 *   BMAuto.analyze(imageData) -> Promise<{...detect, indices, classification}>
 */
(function (global) {
  'use strict';
  var MODEL = null, loading = null;
  // Версія модуля (MAJOR.MINOR.PATCH). MAJOR — змінилися точки чи визначення раси (старі й нові виміри не порівнювати без перерахунку);
  // MINOR — додано можливість без зміни попередніх результатів; PATCH — дрібне виправлення. Історія — CHANGELOG.md.
  var VERSION = '7.0.0';
  function versions() { return { auto: VERSION, model: MODEL && MODEL.semver || null, nn: NN && NN.semver || null, ref: REF && REF.semver || null }; }
  var CANW = 900, FIXWEAK = !(global.BMAuto && global.BMAuto.noFixWeak);

  function modelUrl() {
    if (global.BMAuto && global.BMAuto.modelUrl) return global.BMAuto.modelUrl;
    var base = (global.BMApi && global.BMApi.base) || '';
    return base + 'assets/data/wing_model.json';
  }
  function ready() { return Promise.all([ready0(), wzInit()]).then(function (a) { return a[0]; }); }
  function ready0() {
    if (MODEL) return Promise.resolve(MODEL);
    if (global.BMAuto && global.BMAuto.modelData) { MODEL = prepModel(global.BMAuto.modelData); return Promise.resolve(MODEL); }
    if (!loading) {
      loading = fetch(modelUrl(), { credentials: 'same-origin' })
        .then(function (r) { if (!r.ok) throw new Error('wing_model.json: HTTP ' + r.status); return r.json(); })
        .then(function (j) { MODEL = prepModel(j); return MODEL; });
    }
    return loading;
  }
  function prepModel(j) {
    j.tplF = j.tpl.map(function (t) { var a = new Float32Array(t.length * t.length), n = t.length, k = 0;
      for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) a[k++] = t[y][x]; return a; });
    j.tplN = j.tpl[0].length;
    return j;
  }

  /* ---------- зображення ---------- */
  function Img(w, h, data) { this.w = w; this.h = h; this.d = data || new Float32Array(w * h); }
  function toGray(id) {
    var w = id.width, h = id.height, s = id.data, g = new Img(w, h);
    for (var i = 0, j = 0; i < w * h; i++, j += 4) g.d[i] = Math.min(s[j], s[j + 1], s[j + 2]); // найтемніший канал: бурі жилки контрастніші
    return g;
  }
  function round8(img) { var d = img.d; for (var i = 0; i < d.length; i++) { var v = Math.round(d[i]); d[i] = v < 0 ? 0 : v > 255 ? 255 : v; } return img; }
  function resize(src, f) {
    var w = Math.max(1, Math.round(src.w * f)), h = Math.max(1, Math.round(src.h * f)), o = new Img(w, h), sd = src.d;
    if (f < 1) { // усереднення по площі
      var inv = 1 / f;
      for (var y = 0; y < h; y++) {
        var y0 = y * inv, y1 = Math.min(src.h, (y + 1) * inv);
        for (var x = 0; x < w; x++) {
          var x0 = x * inv, x1 = Math.min(src.w, (x + 1) * inv), s = 0, a = 0;
          for (var yy = Math.floor(y0); yy < Math.ceil(y1); yy++) {
            var wy = Math.min(yy + 1, y1) - Math.max(yy, y0); if (wy <= 0) continue;
            for (var xx = Math.floor(x0); xx < Math.ceil(x1); xx++) {
              var wx = Math.min(xx + 1, x1) - Math.max(xx, x0); if (wx <= 0) continue;
              s += sd[yy * src.w + xx] * wx * wy; a += wx * wy;
            }
          }
          o.d[y * w + x] = s / a;
        }
      }
    } else {
      for (var y2 = 0; y2 < h; y2++) for (var x2 = 0; x2 < w; x2++) o.d[y2 * w + x2] = bilin(src, (x2 + 0.5) / f - 0.5, (y2 + 0.5) / f - 0.5);
    }
    return round8(o);
  }
  function bilin(im, x, y) {
    if (x < 0) x = 0; if (y < 0) y = 0; if (x > im.w - 1) x = im.w - 1; if (y > im.h - 1) y = im.h - 1;
    var x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(x0 + 1, im.w - 1), y1 = Math.min(y0 + 1, im.h - 1), fx = x - x0, fy = y - y0, d = im.d, w = im.w;
    return (d[y0 * w + x0] * (1 - fx) + d[y0 * w + x1] * fx) * (1 - fy) + (d[y1 * w + x0] * (1 - fx) + d[y1 * w + x1] * fx) * fy;
  }
  function flipX(im) { var o = new Img(im.w, im.h); for (var y = 0; y < im.h; y++) for (var x = 0; x < im.w; x++) o.d[y * im.w + x] = im.d[y * im.w + im.w - 1 - x]; return o; }
  // Те саме, що warpSim, але позначає, які пікселі взято з кадру (msk=1), а поза кадром ставить рівне світле тло (fill).
  function warpSimM(src, A, w, h, fill) {
    var det = A[0] * A[4] - A[1] * A[3], i0 = A[4] / det, i1 = -A[1] / det, i3 = -A[3] / det, i4 = A[0] / det;
    var i2 = -(i0 * A[2] + i1 * A[5]), i5 = -(i3 * A[2] + i4 * A[5]), o = new Img(w, h), msk = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var sx = i0 * x + i1 * y + i2, sy = i3 * x + i4 * y + i5;
      if (sx >= 0 && sy >= 0 && sx <= src.w - 1 && sy <= src.h - 1) { o.d[y * w + x] = bilin(src, sx, sy); msk[y * w + x] = 1; } else o.d[y * w + x] = fill; }
    return { img: round8(o), inv: [i0, i1, i2, i3, i4, i5], msk: msk };
  }
  // 6.0.1: межа часу за годинником усередині довгих кроків пошуку шаблонами (на телефоні один бік може тривати хвилину).
  // DL — момент, після якого важкі функції кидають виняток bmTimeout; ставиться лише навколо detect() у rotDetect.
  var DL = 0;
  function chkDL() { if (DL && Date.now() > DL) { var e = new Error('bm_timeout'); e.bmTimeout = true; throw e; } }
  function warpSim(src, A, w, h) { // A: [a,b,c; d,e,f] відображає src->dst; беремо обернене
    chkDL();
    var det = A[0] * A[4] - A[1] * A[3], i0 = A[4] / det, i1 = -A[1] / det, i3 = -A[3] / det, i4 = A[0] / det;
    var i2 = -(i0 * A[2] + i1 * A[5]), i5 = -(i3 * A[2] + i4 * A[5]), o = new Img(w, h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) o.d[y * w + x] = bilin(src, i0 * x + i1 * y + i2, i3 * x + i4 * y + i5);
    return { img: round8(o), inv: [i0, i1, i2, i3, i4, i5] };
  }
  function refl(i, n) { if (n === 1) return 0; while (i < 0 || i >= n) { if (i < 0) i = -i; if (i >= n) i = 2 * n - 2 - i; } return i; }
  function gaussK(sigma, r) { var k = new Float32Array(2 * r + 1), s = 0; for (var i = -r; i <= r; i++) { k[i + r] = Math.exp(-i * i / (2 * sigma * sigma)); s += k[i + r]; } for (i = 0; i < k.length; i++) k[i] /= s; return k; }
  // 4.5.1: широке розмиття фону (σ ≥ 8) — на зменшеній у 4 рази копії й назад (білінійно): у ~15 разів швидше, різниця фону < 0,5 рівня яскравості
  function blur(im, sigma, r) {
    if (sigma >= 8 && !api._exactBlur && im.w >= 64 && im.h >= 64) return blurFast(im, sigma);
    return blurExact(im, sigma, r);
  }
  function blurFast(im, sigma) {
    var f = 4, w = im.w, h = im.h, sw = Math.ceil(w / f), sh = Math.ceil(h / f), sm = new Img(sw, sh), d = im.d, x, y, i, j;
    for (y = 0; y < sh; y++) for (x = 0; x < sw; x++) { var s0 = 0, n = 0; for (j = y * f; j < Math.min(h, y * f + f); j++) for (i = x * f; i < Math.min(w, x * f + f); i++) { s0 += d[j * w + i]; n++; } sm.d[y * sw + x] = s0 / n; }
    var sg = sigma / f, b = blurExact(sm, sg, Math.ceil(3 * sg)), o = new Img(w, h), bd = b.d, od = o.d;
    for (y = 0; y < h; y++) { var fy = (y + 0.5) / f - 0.5, y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy))), y1 = Math.min(sh - 1, y0 + 1), ty = Math.max(0, Math.min(1, fy - y0));
      for (x = 0; x < w; x++) { var fx = (x + 0.5) / f - 0.5, x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx))), x1 = Math.min(sw - 1, x0 + 1), tx = Math.max(0, Math.min(1, fx - x0));
        od[y * w + x] = (bd[y0 * sw + x0] * (1 - tx) + bd[y0 * sw + x1] * tx) * (1 - ty) + (bd[y1 * sw + x0] * (1 - tx) + bd[y1 * sw + x1] * tx) * ty; } }
    return o;
  }
  function blurExact(im, sigma, r) {
    chkDL();
    // Без refl() у внутрішньому циклі; ядро симетричне, тож множень удвічі менше (різниця з прямою сумою ~1e-12).
    var k = gaussK(sigma, r), w = im.w, h = im.h, t = new Float32Array(w * h), o = new Img(w, h), x, y, i, s, n = 2 * r + 1, d = im.d, od = o.d;
    var ix = new Int32Array(w + 2 * r), iy = new Int32Array(h + 2 * r), row = new Float64Array(w + 2 * r), col = new Float64Array(h + 2 * r);
    for (i = 0; i < w + 2 * r; i++) ix[i] = refl(i - r, w);
    for (i = 0; i < h + 2 * r; i++) iy[i] = refl(i - r, h);
    for (y = 0; y < h; y++) { var yw = y * w;
      for (i = 0; i < w + 2 * r; i++) row[i] = d[yw + ix[i]];
      for (x = 0; x < w; x++) { s = row[x + r] * k[r]; for (i = 0; i < r; i++) s += (row[x + i] + row[x + n - 1 - i]) * k[i]; t[yw + x] = s; } }
    for (x = 0; x < w; x++) {
      for (i = 0; i < h + 2 * r; i++) col[i] = t[iy[i] * w + x];
      for (y = 0; y < h; y++) { s = col[y + r] * k[r]; for (i = 0; i < r; i++) s += (col[y + i] + col[y + n - 1 - i]) * k[i]; od[y * w + x] = s; } }
    return o;
  }

  /* ---------- кандидати: перетини і кінці жилок ---------- */
  function otsu(d) {
    var hist = new Float64Array(256), n = d.length, i;
    for (i = 0; i < n; i++) hist[d[i]]++;
    var sum = 0; for (i = 0; i < 256; i++) sum += i * hist[i];
    var sB = 0, wB = 0, best = -1, th = 0;
    for (i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; var wF = n - wB; if (!wF) break; sB += i * hist[i];
      var mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; th = i; } }
    return th;
  }
  function morph(b, w, h, dil) {
    chkDL();
    var o = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var v = dil ? 0 : 1;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var xx = x + dx, yy = y + dy, p;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) p = dil ? 0 : 1; else p = b[yy * w + xx];
        if (dil) { if (p) v = 1; } else { if (!p) v = 0; }
      }
      o[y * w + x] = v;
    }
    return o;
  }
  function thin(b, w, h) { // Zhang–Suen
    chkDL();
    var img = new Uint8Array(b), changed = true, del = [];
    function P(x, y) { return (x < 0 || y < 0 || x >= w || y >= h) ? 0 : img[y * w + x]; }
    while (changed) {
      changed = false;
      for (var it = 0; it < 2; it++) {
        del.length = 0;
        for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
          if (!img[y * w + x]) continue;
          var p2 = P(x, y - 1), p3 = P(x + 1, y - 1), p4 = P(x + 1, y), p5 = P(x + 1, y + 1), p6 = P(x, y + 1), p7 = P(x - 1, y + 1), p8 = P(x - 1, y), p9 = P(x - 1, y - 1);
          var B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9; if (B < 2 || B > 6) continue;
          var A = (!p2 && p3) + (!p3 && p4) + (!p4 && p5) + (!p5 && p6) + (!p6 && p7) + (!p7 && p8) + (!p8 && p9) + (!p9 && p2);
          if (A !== 1) continue;
          if (it === 0) { if (p2 * p4 * p6 || p4 * p6 * p8) continue; } else { if (p2 * p4 * p8 || p2 * p6 * p8) continue; }
          del.push(y * w + x);
        }
        for (var i = 0; i < del.length; i++) img[del[i]] = 0;
        if (del.length) changed = true;
      }
    }
    return img;
  }
  function components(b, w, h) {
    var lab = new Int32Array(w * h), n = 0, area = [0], stack = [];
    for (var i = 0; i < w * h; i++) {
      if (!b[i] || lab[i]) continue; n++; area.push(0); lab[i] = n; stack.push(i);
      while (stack.length) { var p = stack.pop(), x = p % w, y = (p - x) / w; area[n]++;
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; var q = yy * w + xx; if (b[q] && !lab[q]) { lab[q] = n; stack.push(q); } } }
    }
    return { n: n + 1, lab: lab, area: area };
  }
  function candidates(g, robust) {
    chkDL();
    var w = g.w, h = g.h, bg = round8(blur(g, 15, 45)), d = new Img(w, h), i;
    for (i = 0; i < w * h; i++) { var v = bg.d[i] - g.d[i]; d.d[i] = v < 0 ? 0 : v; }
    d = round8(blur(d, 0.8, 1));
    var b = new Uint8Array(w * h);
    if (!robust) { var th = otsu(d.d); for (i = 0; i < w * h; i++) b[i] = d.d[i] > th ? 1 : 0; }
    else {
      // Фото бджоли на тлі тіла: темне тіло «з'їдає» поріг Оцу, і тонкі бліді жилки зникають.
      // Поріг рахуємо лише по світлих ділянках (фон світліший за 40-й перцентиль): медіана + 4·σ (за MAD).
      var bgs = Array.prototype.slice.call(bg.d).sort(function (x, y) { return x - y; }), bgt = bgs[Math.floor(0.4 * bgs.length)], dv = [];
      for (i = 0; i < w * h; i++) if (bg.d[i] > bgt) dv.push(d.d[i]);
      dv.sort(function (x, y) { return x - y; });
      var med = dv[dv.length >> 1], ad = dv.map(function (x) { return Math.abs(x - med); }).sort(function (x, y) { return x - y; });
      var thr = med + 4 * 1.4826 * Math.max(ad[ad.length >> 1], 0.5);
      for (i = 0; i < w * h; i++) b[i] = d.d[i] > thr && bg.d[i] > bgt ? 1 : 0;
    }
    b = morph(morph(b, w, h, true), w, h, false);
    var sk0 = thin(b, w, h), cc = components(b, w, h), sl = new Int32Array(cc.n), keep = new Uint8Array(cc.n), any = false, k;
    for (i = 0; i < w * h; i++) if (sk0[i]) sl[cc.lab[i]]++;
    for (k = 1; k < cc.n; k++) if (cc.area[k] >= 300 && sl[k] > 0 && cc.area[k] / sl[k] < 14) { keep[k] = 1; any = true; }
    if (!any && cc.n > 1) { var bi = 1; for (k = 2; k < cc.n; k++) if (cc.area[k] > cc.area[bi]) bi = k; keep[bi] = 1; }
    var sk = new Uint8Array(w * h); for (i = 0; i < w * h; i++) sk[i] = sk0[i] && keep[cc.lab[i]] ? 1 : 0;
    var C = junctions(sk, w, h); C.mask = b; return C;
  }
  function junctions(sk, w, h) {
    var J = [], E = [];
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      if (!sk[y * w + x]) continue;
      // сусіди по колу: N, NE, E, SE, S, SW, W, NW
      var ring = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]], v = [], nb = 0;
      for (var t = 0; t < 8; t++) { var xx = x + ring[t][0], yy = y + ring[t][1], on = (xx >= 0 && yy >= 0 && xx < w && yy < h && sk[yy * w + xx]) ? 1 : 0; v.push(on); nb += on; }
      var tr = 0; for (t = 0; t < 8; t++) if (!v[t] && v[(t + 1) % 8]) tr++;
      if (tr >= 3) J.push([x, y]); else if (nb === 1 || (tr === 1 && nb === 2 && (v[0] + v[2] + v[4] + v[6]) === 1 && (v[1] + v[3] + v[5] + v[7]) === 1 && adjacent(v))) E.push([x, y]);
    }
    return clus(J).concat(clus(E));
  }
  function adjacent(v) { for (var t = 0; t < 8; t++) if (v[t] && v[(t + 1) % 8]) return true; return false; }
  function clus(P) {
    var out = [], used = new Uint8Array(P.length);
    for (var i = 0; i < P.length; i++) { if (used[i]) continue; var sx = 0, sy = 0, n = 0;
      for (var j = 0; j < P.length; j++) { var dx = P[j][0] - P[i][0], dy = P[j][1] - P[i][1]; if (dx * dx + dy * dy < 25) { used[j] = 1; sx += P[j][0]; sy += P[j][1]; n++; } }
      out.push([sx / n, sy / n]); }
    return out;
  }
  function distT(C, w, h) { // фаска 3x3 як у OpenCV DIST_L2/3
    chkDL();
    var a = 0.955, b = 1.3693, D = new Float32Array(w * h).fill(1e9), x, y, i;
    for (i = 0; i < C.length; i++) { x = Math.min(w - 1, Math.max(0, C[i][0] | 0)); y = Math.min(h - 1, Math.max(0, C[i][1] | 0)); D[y * w + x] = 0; }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { var p = y * w + x, v = D[p];
      if (x > 0) v = Math.min(v, D[p - 1] + a); if (y > 0) { v = Math.min(v, D[p - w] + a); if (x > 0) v = Math.min(v, D[p - w - 1] + b); if (x < w - 1) v = Math.min(v, D[p - w + 1] + b); } D[p] = v; }
    for (y = h - 1; y >= 0; y--) for (x = w - 1; x >= 0; x--) { var q = y * w + x, u = D[q];
      if (x < w - 1) u = Math.min(u, D[q + 1] + a); if (y < h - 1) { u = Math.min(u, D[q + w] + a); if (x < w - 1) u = Math.min(u, D[q + w + 1] + b); if (x > 0) u = Math.min(u, D[q + w - 1] + b); } D[q] = u; }
    return D;
  }

  /* ---------- підгонка шаблону ---------- */
  function hypSearch(C, DT, w, h, base, opts) {
    chkDL();
    var n = C.length, best = { s: 1e18, P: null }, anch = MODEL.anchors, L = Math.max(w, h);
    var px = new Float64Array(19), py = new Float64Array(19);
    for (var ai = 0; ai < anch.length; ai++) for (var aj = ai + 1; aj < anch.length; aj++) {
      var i = anch[ai], j = anch[aj], tx = base[j][0] - base[i][0], ty = base[j][1] - base[i][1], tt = tx * tx + ty * ty;
      if (Math.sqrt(tt) <= 80) continue;
      for (var a = 0; a < n; a++) for (var c = 0; c < n; c++) {
        if (a === c) continue;
        var dx = C[c][0] - C[a][0], dy = C[c][1] - C[a][1];
        var qr = (dx * tx + dy * ty) / tt, qi = (dy * tx - dx * ty) / tt, s = Math.sqrt(qr * qr + qi * qi);
        if (opts.anyAngle) { var sr = s * opts.canw / L; if (sr <= 0.25 || sr >= 1.3) continue; }
        else { if (s <= opts.smin || s >= opts.smax || Math.abs(Math.atan2(qi, qr)) >= opts.maxAng) continue; }
        var sc = 0, out = false;
        for (var k = 0; k < 19; k++) {
          var bx = base[k][0] - base[i][0], by = base[k][1] - base[i][1];
          var X = qr * bx - qi * by + C[a][0], Y = qi * bx + qr * by + C[a][1];
          if (opts.anyAngle && (X < 0 || X >= w || Y < 0 || Y >= h)) { out = true; break; }
          var xi = X | 0, yi = Y | 0; if (xi < 0) xi = 0; if (yi < 0) yi = 0; if (xi > w - 1) xi = w - 1; if (yi > h - 1) yi = h - 1;
          var dv = DT[yi * w + xi]; sc += dv < 12 ? dv : 12; px[k] = X; py[k] = Y;
          if (sc >= best.s) { out = true; break; }
        }
        if (!out && sc < best.s) { best.s = sc; best.P = []; for (k = 0; k < 19; k++) best.P.push([px[k], py[k]]); }
      }
    }
    return best;
  }
  function hungarian(cost, n, m) { // n<=m, повертає assign[row]=col
    var INF = 1e18, u = new Float64Array(n + 1), v = new Float64Array(m + 1), p = new Int32Array(m + 1), way = new Int32Array(m + 1);
    for (var i = 1; i <= n; i++) {
      p[0] = i; var j0 = 0, minv = new Float64Array(m + 1).fill(INF), used = new Uint8Array(m + 1);
      do { used[j0] = 1; var i0 = p[j0], delta = INF, j1 = 0;
        for (var j = 1; j <= m; j++) if (!used[j]) { var cur = cost[i0 - 1][j - 1] - u[i0] - v[j]; if (cur < minv[j]) { minv[j] = cur; way[j] = j0; } if (minv[j] < delta) { delta = minv[j]; j1 = j; } }
        for (j = 0; j <= m; j++) { if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta; }
        j0 = j1; } while (p[j0] !== 0);
      do { var jj = way[j0]; p[j0] = p[jj]; j0 = jj; } while (j0);
    }
    var asg = new Int32Array(n).fill(-1); for (var q = 1; q <= m; q++) if (p[q]) asg[p[q] - 1] = q - 1; return asg;
  }
  function assign(cur, C) { // пари (точка шаблону, кандидат) з мінімальною сумою відстаней
    var n = cur.length, m = C.length, D = [], r, c, pairs = [];
    for (r = 0; r < n; r++) { D.push([]); for (c = 0; c < m; c++) D[r].push(Math.hypot(cur[r][0] - C[c][0], cur[r][1] - C[c][1])); }
    if (n <= m) { var a = hungarian(D, n, m); for (r = 0; r < n; r++) if (a[r] >= 0) pairs.push([r, a[r], D[r][a[r]]]); }
    else { var T = []; for (c = 0; c < m; c++) { T.push([]); for (r = 0; r < n; r++) T[c].push(D[r][c]); } var b = hungarian(T, m, n); for (c = 0; c < m; c++) if (b[c] >= 0) pairs.push([b[c], c, D[b[c]][c]]); }
    return pairs;
  }
  function simFit(A, B) {
    var n = A.length, ma = [0, 0], mb = [0, 0], i;
    for (i = 0; i < n; i++) { ma[0] += A[i][0] / n; ma[1] += A[i][1] / n; mb[0] += B[i][0] / n; mb[1] += B[i][1] / n; }
    var s1 = 0, s2 = 0, nn = 0;
    for (i = 0; i < n; i++) { var ax = A[i][0] - ma[0], ay = A[i][1] - ma[1], bx = B[i][0] - mb[0], by = B[i][1] - mb[1]; s1 += ax * bx + ay * by; s2 += ax * by - ay * bx; nn += ax * ax + ay * ay; }
    var c = s1 / nn, s = s2 / nn;
    return function (P) { return P.map(function (p) { var x = p[0] - ma[0], y = p[1] - ma[1]; return [c * x - s * y + mb[0], s * x + c * y + mb[1]]; }); };
  }
  function affFit(A, B) { // найменші квадрати, 3x2
    var M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], R = [[0, 0], [0, 0], [0, 0]], i, r, c;
    for (i = 0; i < A.length; i++) { var v = [A[i][0], A[i][1], 1]; for (r = 0; r < 3; r++) { for (c = 0; c < 3; c++) M[r][c] += v[r] * v[c]; R[r][0] += v[r] * B[i][0]; R[r][1] += v[r] * B[i][1]; } }
    var X = solve3(M, R);
    return function (P) { return P.map(function (p) { return [p[0] * X[0][0] + p[1] * X[1][0] + X[2][0], p[0] * X[0][1] + p[1] * X[1][1] + X[2][1]]; }); };
  }
  function solve3(M, R) {
    var a = M.map(function (row, i) { return row.concat(R[i]); }), n = 3, i, j, k;
    for (i = 0; i < n; i++) { var piv = i; for (j = i + 1; j < n; j++) if (Math.abs(a[j][i]) > Math.abs(a[piv][i])) piv = j; var t = a[i]; a[i] = a[piv]; a[piv] = t;
      for (j = 0; j < n; j++) if (j !== i) { var f = a[j][i] / a[i][i]; for (k = i; k < 5; k++) a[j][k] -= f * a[i][k]; } }
    return [[a[0][3] / a[0][0], a[0][4] / a[0][0]], [a[1][3] / a[1][1], a[1][4] / a[1][1]], [a[2][3] / a[2][2], a[2][4] / a[2][2]]];
  }
  function prepF(g) { // фон мінус зображення (жилки світлі), легке згладжування
    var bg = blur(g, 15, 60), o = new Img(g.w, g.h);
    for (var i = 0; i < g.d.length; i++) o.d[i] = bg.d[i] - g.d[i];
    return blur(o, 1.0, 4);
  }
  // Чи все вікно навколо точки (радіус r) лежить у кадрі: маска — опуклий чотирикутник, тож досить кутів.
  function winIn(msk, w, h, x, y, r) {
    if (!(x >= r && x < w - r && y >= r && y < h - r)) return false;
    if (!msk) return true;
    return msk[(y - r) * w + x - r] && msk[(y - r) * w + x + r] && msk[(y + r) * w + x - r] && msk[(y + r) * w + x + r] ? true : false;
  }
  function refine(g, pts, f0, msk) {
    chkDL();
    var f = f0 || prepF(g), HP = MODEL.HP, SR = MODEL.SR, N = 2 * HP + 1, W = 2 * SR + 1, out = [], ncc = [], w = g.w, h = g.h;
    for (var k = 0; k < 19; k++) {
      var x = Math.round(pts[k][0]), y = Math.round(pts[k][1]), r = HP + SR, T = MODEL.tplF[k];
      if (msk && !winIn(msk, w, h, x, y, r)) { out.push(pts[k].slice()); ncc.push(NaN); continue; } // точка за краєм кадру
      if (!(x >= r && x < w - r && y >= r && y < h - r)) { out.push(pts[k].slice()); ncc.push(0); continue; }
      var tm = 0, i; for (i = 0; i < T.length; i++) tm += T[i]; tm /= T.length; var tn = 0; for (i = 0; i < T.length; i++) tn += (T[i] - tm) * (T[i] - tm);
      var res = new Float64Array(W * W);
      for (var oy = 0; oy < W; oy++) for (var ox = 0; ox < W; ox++) {
        var x0 = x - r + ox, y0 = y - r + oy, s = 0, ss = 0, st = 0, n = N * N;
        for (var ty = 0; ty < N; ty++) { var row = (y0 + ty) * w + x0; for (var tx = 0; tx < N; tx++) { var v = f.d[row + tx]; s += v; ss += v * v; st += v * (T[ty * N + tx] - tm); } }
        var vv = ss - s * s / n, c = vv > 1e-9 ? st / Math.sqrt(vv * tn) : 0, ddx = ox - SR, ddy = oy - SR;
        res[oy * W + ox] = c - 0.002 * (ddx * ddx + ddy * ddy);
      }
      var bi = 0; for (i = 1; i < res.length; i++) if (res[i] > res[bi]) bi = i;
      var jy = (bi / W) | 0, jx = bi % W, sx = 0, sy = 0, A, B, Cc, dd;
      if (jx > 0 && jx < W - 1) { A = res[bi - 1]; B = res[bi]; Cc = res[bi + 1]; dd = A - 2 * B + Cc; sx = dd < 0 ? 0.5 * (A - Cc) / dd : 0; }
      if (jy > 0 && jy < W - 1) { A = res[bi - W]; B = res[bi]; Cc = res[bi + W]; dd = A - 2 * B + Cc; sy = dd < 0 ? 0.5 * (A - Cc) / dd : 0; }
      out.push([x + jx - SR + sx, y + jy - SR + sy]); ncc.push(res[bi]);
    }
    return { pts: out, ncc: ncc, f: f };
  }
  // Слабкі точки (NCC < WEAK): шаблон «з'їхав» уздовж жилки. Передбачаємо точку з решти точок за моделлю форми
  // і шукаємо шаблон лише поблизу передбачення. Нове положення беремо, лише якщо форма крила стала ближчою до моделі.
  function tplAt(f, k, cx, cy, SR, pen) {
    var HP = MODEL.HP, N = 2 * HP + 1, W = 2 * SR + 1, w = f.w, h = f.h, T = MODEL.tplF[k], r = HP + SR, x = Math.round(cx), y = Math.round(cy), i;
    if (!(x >= r && x < w - r && y >= r && y < h - r)) return null;
    var tm = 0; for (i = 0; i < T.length; i++) tm += T[i]; tm /= T.length; var tn = 0; for (i = 0; i < T.length; i++) tn += (T[i] - tm) * (T[i] - tm);
    var best = -9, bp = null, bc = 0;
    for (var oy = 0; oy < W; oy++) for (var ox = 0; ox < W; ox++) {
      var x0 = x - r + ox, y0 = y - r + oy, s = 0, ss = 0, st = 0, n = N * N;
      for (var ty = 0; ty < N; ty++) { var row = (y0 + ty) * w + x0; for (var tx = 0; tx < N; tx++) { var v = f.d[row + tx]; s += v; ss += v * v; st += v * (T[ty * N + tx] - tm); } }
      var vv = ss - s * s / n, c = vv > 1e-9 ? st / Math.sqrt(vv * tn) : 0, ddx = ox - SR, ddy = oy - SR, sc = c - pen * (ddx * ddx + ddy * ddy);
      if (sc > best) { best = sc; bc = c; bp = [x + ddx, y + ddy]; }
    }
    return { p: bp, ncc: bc };
  }
  var WEAKSR = 30, WEAKNCC = 0.6, WEAKCAND = 0.7;
  function fixWeak(rf, msk) {
    // кандидати — точки зі збігом < 0,7: лише вони можуть покращитись на 0,3 до впевненого рівня
    var weak = [], i; for (i = 0; i < 19; i++) if (rf.ncc[i] === rf.ncc[i] && rf.ncc[i] < WEAKCAND) weak.push(i);
    if (!weak.length || weak.length > 12) return rf;
    var pts = rf.pts.map(function (p) { return p.slice(); }), ncc = rf.ncc.slice(), changed = false;
    var fill = function (P) { return msk ? modelFill(P, rf.ncc.map(function (v) { return v === v; })) : P; };
    var sd0 = shapeDist(fill(pts)), cand = {};
    weak.forEach(function (k) {
      // ширший пошук (до ~3 % розмаху) з легким штрафом за відстань; беремо, лише якщо шаблон збігся впевнено
      var t = tplAt(rf.f, k, pts[k][0], pts[k][1], WEAKSR, 0.0003);
      if (t && t.ncc >= WEAKNCC && t.ncc >= ncc[k] + 0.3) cand[k] = t;
    });
    var ks = Object.keys(cand).map(Number), okSd = function (sd1, ts) { return sd1 <= sd0 + 1 || (ts.every(function (t) { return t.ncc >= 0.8; }) && sd1 <= PUNC.sd); };
    // спершу всі впевнені точки разом: часто зсунута ціла група (наприклад, 1, 2, 4 на сусідній жилці), і по одній форма лише гіршає
    if (ks.length > 1) {
      var tr = pts.map(function (p) { return p.slice(); }); ks.forEach(function (k) { tr[k] = cand[k].p; });
      var sdj = shapeDist(fill(tr));
      if (sdj <= sd0 + 1 || (ks.every(function (k) { return cand[k].ncc >= 0.75; }) && sdj <= PUNC.sd)) { pts = tr; ks.forEach(function (k) { ncc[k] = cand[k].ncc; }); sd0 = sdj; changed = true; ks = []; }
    }
    ks.forEach(function (k) {
      var t = cand[k], trial = pts.map(function (p) { return p.slice(); }); trial[k] = t.p;
      var sd1 = shapeDist(fill(trial));
      if (okSd(sd1, [t])) { pts = trial; ncc[k] = t.ncc; sd0 = sd1; changed = true; }
    });
    if (!changed) return rf;
    return { pts: pts, ncc: ncc, f: rf.f, sdPre: shapeDist(fill(rf.pts)) };
  }
  function procrustesTo(S, ref) { // вирівнює S (19x2) до ref, повертає 38 чисел
    var n = S.length, mx = 0, my = 0, i; for (i = 0; i < n; i++) { mx += S[i][0] / n; my += S[i][1] / n; }
    var a = [], ss = 0; for (i = 0; i < n; i++) { a.push([S[i][0] - mx, S[i][1] - my]); ss += a[i][0] * a[i][0] + a[i][1] * a[i][1]; }
    ss = Math.sqrt(ss); for (i = 0; i < n; i++) { a[i][0] /= ss; a[i][1] /= ss; }
    // найкраще ортогональне вирівнювання (поворот або поворот+дзеркало), як SVD у Python
    function rot(b) { var p = 0, q = 0; for (var k = 0; k < n; k++) { p += b[k][0] * ref[k][0] + b[k][1] * ref[k][1]; q += b[k][0] * ref[k][1] - b[k][1] * ref[k][0]; }
      return { t: Math.atan2(q, p), score: Math.sqrt(p * p + q * q) }; }
    var m = a.map(function (v) { return [v[0], -v[1]]; }), r1 = rot(a), r2 = rot(m), use = r2.score > r1.score ? m : a, r = r2.score > r1.score ? r2 : r1;
    var c = Math.cos(r.t), s = Math.sin(r.t), out = [];
    for (i = 0; i < n; i++) out.push(c * use[i][0] - s * use[i][1], s * use[i][0] + c * use[i][1]);
    return out;
  }
  function shapeDist(pts) {
    var sm = MODEL.shape, x = procrustesTo(pts, sm.ref), i, k;
    for (i = 0; i < 38; i++) x[i] -= sm.mu[i];
    var b = [], md = 0, rr = 0, proj = new Float64Array(38);
    for (k = 0; k < sm.P.length; k++) { var bk = 0; for (i = 0; i < 38; i++) bk += sm.P[k][i] * x[i]; b.push(bk); md += bk * bk / sm.var[k]; for (i = 0; i < 38; i++) proj[i] += bk * sm.P[k][i]; }
    for (i = 0; i < 38; i++) rr += (x[i] - proj[i]) * (x[i] - proj[i]);
    return md / sm.P.length + rr / sm.resvar;
  }
  function fitFrom(cur, C) {
    var steps = [[15, simFit], [10, simFit], [8, affFit], [6, affFit]];
    for (var s = 0; s < steps.length; s++) {
      var pr = assign(cur, C).filter(function (q) { return q[2] < steps[s][0]; });
      if (pr.length < 6) break;
      cur = steps[s][1](pr.map(function (q) { return cur[q[0]]; }), pr.map(function (q) { return C[q[1]]; }))(cur);
    }
    cur = cur.map(function (p) { return p.slice(); });
    assign(cur, C).forEach(function (q) { if (q[2] < 8) cur[q[0]] = C[q[1]].slice(); });
    return cur;
  }
  // Два старти: (1) вільний пошук у канонічній рамці, (2) положення, яке вже дала гіпотеза (точки = еталонне розміщення).
  // Беремо той, де шаблони точок збігаються краще (середнє NCC). Старт (2) рятує крила, де вільний пошук «з'їжджає».
  function predictCanonical(g, robust, msk) {
    var w = g.w, h = g.h, C = candidates(g, robust), base = MODEL.mean.map(function (p) { return [p[0] * w, p[1] * w]; });
    if (msk) C = C.filter(function (c) { return winIn(msk, w, h, Math.round(c[0]), Math.round(c[1]), 8); }); // межа кадру — не жилка
    var starts = [];
    if (C.length >= 5) {
      var r = hypSearch(C, distT(C, w, h), w, h, base, { smin: 0.45, smax: 1.6, maxAng: 25 * Math.PI / 180 });
      if (r.P) starts.push(r.P);
    }
    starts.push(MODEL.mean.map(function (p) { return [p[0] * CANW + 80, p[1] * CANW + 80]; })); // так рамку будує detect (tgt)
    var best = null, fpre = prepF(g); // одне зображення для обох стартів — рахуємо раз
    starts.forEach(function (st) {
      var cur = C.length >= 6 ? fitFrom(st, C) : st;
      var rf = refine(g, cur, fpre, msk), vn = rf.ncc.filter(function (v) { return v === v; }), m = vn.reduce(function (a, b) { return a + b; }, 0) / Math.max(1, vn.length);
      if (!best || m > best.m + 1e-9) best = { rf: rf, m: m };
    });
    if (FIXWEAK) best.rf = fixWeak(best.rf, msk);
    if (msk) return { pts: best.rf.pts, ncc: best.rf.ncc, f: best.rf.f };
    var rf = best.rf, n2 = rf.ncc.slice().sort(function (a, b) { return a - b; })[1], sd = shapeDist(rf.pts);
    return { pts: rf.pts, ncc: rf.ncc, f: rf.f, ncc2: n2, sd: sd, sdPre: rf.sdPre, reliable: n2 >= MODEL.shape.ncc_th && sd <= MODEL.shape.dth };
  }

  /* ---------- локальний коригувальник точок 1, 2, 4 (кубітальний індекс) ---------- */
  // КІ дуже чутливий: зсув точки 2 на 1–2 пікселі змінює його на 5–10 %. Шаблони ставлять точки 1, 2, 4 з точністю ~1–2 пікс.,
  // тож після них мала згорткова мережа (50 тис. параметрів) кілька разів дивиться на ділянку 32×32 навколо кожної з цих точок
  // і каже, на скільки її зсунути. Ділянку беремо в рамці крила (вісь і масштаб за 19 точками), тож розмір і поворот фото не важать.
  // Перевірка 23.12.2026 на 178 крилах відкладених сімей (не бачених ні в навчанні, ні під час вибору варіанта):
  // похибка КІ медіана 5,0 → 3,2 %, 90-й процентиль 12,8 → 7,9 %.
  var CIR = null;
  function ciNet() {
    if (CIR || !MODEL || !MODEL.ciRefine) return CIR;
    var J = MODEL.ciRefine, W = {};
    Object.keys(J.w).forEach(function (k) {
      var b = J.w[k], bin = typeof atob === 'function' ? atob(b) : Buffer.from(b, 'base64').toString('binary'), u = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      W[k] = new Float32Array(u.buffer);
    });
    CIR = { J: J, W: W }; return CIR;
  }
  function ciConv3(x, C, H, Wd, w, b, O) { // 3×3, відступ 1, ReLU
    var y = new Float32Array(O * H * Wd);
    for (var o = 0; o < O; o++) for (var yy = 0; yy < H; yy++) for (var xx = 0; xx < Wd; xx++) {
      var s = b[o];
      for (var c = 0; c < C; c++) { var wb = (o * C + c) * 9, xb = c * H * Wd;
        for (var ky = -1; ky <= 1; ky++) { var iy = yy + ky; if (iy < 0 || iy >= H) continue;
          for (var kx = -1; kx <= 1; kx++) { var ix = xx + kx; if (ix < 0 || ix >= Wd) continue; s += w[wb + (ky + 1) * 3 + kx + 1] * x[xb + iy * Wd + ix]; } } }
      y[(o * H + yy) * Wd + xx] = s > 0 ? s : 0;
    }
    return y;
  }
  function ciPool2(x, C, H, Wd) { var h = H >> 1, w = Wd >> 1, y = new Float32Array(C * h * w);
    for (var c = 0; c < C; c++) for (var i = 0; i < h; i++) for (var j = 0; j < w; j++) { var b = c * H * Wd + 2 * i * Wd + 2 * j;
      y[(c * h + i) * w + j] = Math.max(x[b], x[b + 1], x[b + Wd], x[b + Wd + 1]); }
    return y; }
  function ciForward(N, q, k) {
    var W = N.W, x = ciConv3(q, 1, 32, 32, W['f.0.weight'], W['f.0.bias'], 16);
    x = ciPool2(ciConv3(x, 16, 32, 32, W['f.2.weight'], W['f.2.bias'], 16), 16, 32, 32);
    x = ciPool2(ciConv3(x, 16, 16, 16, W['f.5.weight'], W['f.5.bias'], 32), 32, 16, 16);
    x = ciPool2(ciConv3(x, 32, 8, 8, W['f.8.weight'], W['f.8.bias'], 32), 32, 8, 8);
    var h = new Float32Array(64), w1 = W['h.1.weight'], b1 = W['h.1.bias'], w2 = W['h.3.weight'], b2 = W['h.3.bias'], i, j;
    for (i = 0; i < 64; i++) { var s = b1[i]; for (j = 0; j < 512; j++) s += w1[i * 512 + j] * x[j]; h[i] = s > 0 ? s : 0; }
    var out = [0, 0]; for (var t = 0; t < 2; t++) { var r = 2 * k + t, s2 = b2[r]; for (j = 0; j < 64; j++) s2 += w2[r * 64 + j] * h[j]; out[t] = s2; }
    return out;
  }
  // g — сіре зображення (оригінал), P — 19 точок у його координатах. Повертає нові точки (змінено лише 1, 2, 4) або null.
  function refineCI(g, P) {
    var N = ciNet(); if (!N) return null;
    var J = N.J, K = [0, 1, 3], i, k;
    for (i = 0; i < 19; i++) if (!P[i]) return null;
    var cx = 0, cy = 0; P.forEach(function (p) { cx += p[0] / 19; cy += p[1] / 19; });
    var sxx = 0, sxy = 0, syy = 0; P.forEach(function (p) { var dx = p[0] - cx, dy = p[1] - cy; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; });
    var cs = Math.sqrt(sxx + syy), th = 0.5 * Math.atan2(2 * sxy, sxx - syy), ax = [Math.cos(th), Math.sin(th)];
    if (ax[0] * (P[15][0] - P[0][0]) + ax[1] * (P[15][1] - P[0][1]) < 0) ax = [-ax[0], -ax[1]];
    var ey = [-ax[1], ax[0]], v1 = [P[0][0] - cx, P[0][1] - cy];
    if (ax[0] * v1[1] - ax[1] * v1[0] < 0) ey = [-ey[0], -ey[1]]; // дзеркальне крило: дивимось на ділянку дзеркально, як у навчанні
    var st = J.SP * cs, PS = J.PS, sig = Math.max(J.blurMin, cs * J.blurK), rb = Math.round(4 * sig);
    // фон (сильне розмиття) мінус зображення — лише на ділянці навколо трьох точок
    var reach = (PS + 1) * st * 1.5 + J.iters * J.clip * st * 1.5 + rb + 2, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    K.forEach(function (k) { x0 = Math.min(x0, P[k][0]); y0 = Math.min(y0, P[k][1]); x1 = Math.max(x1, P[k][0]); y1 = Math.max(y1, P[k][1]); });
    x0 = Math.max(0, Math.floor(x0 - reach)); y0 = Math.max(0, Math.floor(y0 - reach)); x1 = Math.min(g.w - 1, Math.ceil(x1 + reach)); y1 = Math.min(g.h - 1, Math.ceil(y1 + reach));
    if (x1 - x0 < 8 || y1 - y0 < 8) return null;
    var cw = x1 - x0 + 1, ch = y1 - y0 + 1, crop = new Img(cw, ch);
    for (var yy = 0; yy < ch; yy++) for (var xx = 0; xx < cw; xx++) crop.d[yy * cw + xx] = g.d[(yy + y0) * g.w + xx + x0];
    // межі ділянки, що не є межами фото, дають інше розмиття лише в смузі rb, а точки звідти не беремо
    var bg = blur(crop, sig, Math.min(rb, Math.floor(Math.min(cw, ch) / 2) - 1)), f = new Img(cw, ch);
    for (i = 0; i < f.d.length; i++) f.d[i] = bg.d[i] - crop.d[i];
    var L = P.map(function (p) { return p.slice(); }), q = new Float32Array(33 * 33), qq = new Float32Array(32 * 32);
    for (var it = 0; it < J.iters; it++) {
      var moves = K.map(function (k, ki) {
        var bx = L[k][0] - x0 - PS * (ax[0] + ey[0]) * st, by = L[k][1] - y0 - PS * (ax[1] + ey[1]) * st, m = 0, s2 = 0, a, b;
        for (b = 0; b < 33; b++) for (a = 0; a < 33; a++) { var v = bilin(f, bx + (a * ax[0] + b * ey[0]) * st, by + (a * ax[1] + b * ey[1]) * st); q[b * 33 + a] = v; m += v; }
        m /= 1089; for (i = 0; i < 1089; i++) s2 += (q[i] - m) * (q[i] - m);
        var sd = Math.sqrt(s2 / 1089) + 1e-6;
        for (b = 0; b < 32; b++) for (a = 0; a < 32; a++) qq[b * 32 + a] = (q[b * 33 + a] - m) / sd;
        return ciForward(N, qq, ki);
      });
      K.forEach(function (k, ki) { var d0 = Math.max(-J.clip, Math.min(J.clip, moves[ki][0])), d1 = Math.max(-J.clip, Math.min(J.clip, moves[ki][1]));
        L[k] = [L[k][0] + (d0 * ax[0] + d1 * ey[0]) * st, L[k][1] + (d0 * ax[1] + d1 * ey[1]) * st]; });
    }
    var maxMove = 0; K.forEach(function (k) { maxMove = Math.max(maxMove, Math.hypot(L[k][0] - P[k][0], L[k][1] - P[k][1]) / cs); });
    if (maxMove > J.maxMove) return null; // так далеко точку не зсуваємо: це вже не уточнення
    // Запобіжник: нова точка має лишитися на жилці. Порівнюємо «темність жилки» (фон мінус зображення, легко розмите) у новому й старому
    // положенні. На відкладених крилах бази відношення < 0,75 лише у 2 % крил (dev, 23.12.2026); на мікроскопному фото Євгена
    // точку 4 зсувало з жилки (0,64). Тоді жодної з трьох точок не міняємо, щоб КІ лишався узгодженим.
    var fs2 = blur(f, Math.max(1, cs * 0.0015), 3), ratio = 9;
    K.forEach(function (k) { var vo = bilin(fs2, P[k][0] - x0, P[k][1] - y0), vn = bilin(fs2, L[k][0] - x0, L[k][1] - y0); ratio = Math.min(ratio, vn / Math.max(1e-6, vo)); });
    if (ratio < J.minVein) return null;
    return { pts: L, move: maxMove, vein: ratio };
  }

  function refineNet(g, P, N) {
    var J = N.J, K = J.points.map(function (p) { return p - 1; }), i, k;
    for (i = 0; i < 19; i++) if (!P[i]) return null;
    var cx = 0, cy = 0; P.forEach(function (p) { cx += p[0] / 19; cy += p[1] / 19; });
    var sxx = 0, sxy = 0, syy = 0; P.forEach(function (p) { var dx = p[0] - cx, dy = p[1] - cy; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; });
    var cs = Math.sqrt(sxx + syy), th = 0.5 * Math.atan2(2 * sxy, sxx - syy), ax = [Math.cos(th), Math.sin(th)];
    if (ax[0] * (P[15][0] - P[0][0]) + ax[1] * (P[15][1] - P[0][1]) < 0) ax = [-ax[0], -ax[1]];
    var ey = [-ax[1], ax[0]], v1 = [P[0][0] - cx, P[0][1] - cy];
    if (ax[0] * v1[1] - ax[1] * v1[0] < 0) ey = [-ey[0], -ey[1]]; // дзеркальне крило: дивимось на ділянку дзеркально, як у навчанні
    var st = J.SP * cs, PS = J.PS, sig = Math.max(J.blurMin, cs * J.blurK), rb = Math.round(4 * sig);
    // фон (сильне розмиття) мінус зображення — лише на ділянці навколо трьох точок
    var reach = (PS + 1) * st * 1.5 + J.iters * J.clip * st * 1.5 + rb + 2, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    K.forEach(function (k) { x0 = Math.min(x0, P[k][0]); y0 = Math.min(y0, P[k][1]); x1 = Math.max(x1, P[k][0]); y1 = Math.max(y1, P[k][1]); });
    x0 = Math.max(0, Math.floor(x0 - reach)); y0 = Math.max(0, Math.floor(y0 - reach)); x1 = Math.min(g.w - 1, Math.ceil(x1 + reach)); y1 = Math.min(g.h - 1, Math.ceil(y1 + reach));
    if (x1 - x0 < 8 || y1 - y0 < 8) return null;
    var cw = x1 - x0 + 1, ch = y1 - y0 + 1, crop = new Img(cw, ch);
    for (var yy = 0; yy < ch; yy++) for (var xx = 0; xx < cw; xx++) crop.d[yy * cw + xx] = g.d[(yy + y0) * g.w + xx + x0];
    // межі ділянки, що не є межами фото, дають інше розмиття лише в смузі rb, а точки звідти не беремо
    var bg = blur(crop, sig, Math.min(rb, Math.floor(Math.min(cw, ch) / 2) - 1)), f = new Img(cw, ch);
    for (i = 0; i < f.d.length; i++) f.d[i] = bg.d[i] - crop.d[i];
    var L = P.map(function (p) { return p.slice(); }), q = new Float32Array(33 * 33), qq = new Float32Array(32 * 32);
    for (var it = 0; it < J.iters; it++) {
      var moves = K.map(function (k, ki) {
        var bx = L[k][0] - x0 - PS * (ax[0] + ey[0]) * st, by = L[k][1] - y0 - PS * (ax[1] + ey[1]) * st, m = 0, s2 = 0, a, b;
        for (b = 0; b < 33; b++) for (a = 0; a < 33; a++) { var v = bilin(f, bx + (a * ax[0] + b * ey[0]) * st, by + (a * ax[1] + b * ey[1]) * st); q[b * 33 + a] = v; m += v; }
        m /= 1089; for (i = 0; i < 1089; i++) s2 += (q[i] - m) * (q[i] - m);
        var sd = Math.sqrt(s2 / 1089) + 1e-6;
        for (b = 0; b < 32; b++) for (a = 0; a < 32; a++) qq[b * 32 + a] = (q[b * 33 + a] - m) / sd;
        return N.J.ch ? p3Forward(N, qq) : ciForward(N, qq, N.J.row0 != null ? k - N.J.row0 : k);
      });
      K.forEach(function (k, ki) { var d0 = Math.max(-J.clip, Math.min(J.clip, moves[ki][0])), d1 = Math.max(-J.clip, Math.min(J.clip, moves[ki][1]));
        L[k] = [L[k][0] + (d0 * ax[0] + d1 * ey[0]) * st, L[k][1] + (d0 * ax[1] + d1 * ey[1]) * st]; });
    }
    // Точку, яку зсунуло понад maxMove (1 % розміру крила) або через край кадру, лишаємо старою: це вже не уточнення.
    var maxMove = 0, kept = [];
    K.forEach(function (k) { var m = Math.hypot(L[k][0] - P[k][0], L[k][1] - P[k][1]) / cs; if (m > J.maxMove || !(L[k][0] >= 0 && L[k][1] >= 0 && L[k][0] <= g.w - 1 && L[k][1] <= g.h - 1) !== !(P[k][0] >= 0 && P[k][1] >= 0 && P[k][0] <= g.w - 1 && P[k][1] <= g.h - 1)) { L[k] = P[k].slice(); kept.push(k + 1); } else maxMove = Math.max(maxMove, m); });
    return { pts: L, move: maxMove, kept: kept };
  }


  /* ---------- точка 3 (4.0.0) ---------- */
  // На віддзеркалених фото (іспанські «-f» скани) шаблон точки 3 інколи стає на сусідню ділянку тієї ж жилки (збій 2–3 % розміру крила;
  // на 100 навчальних «-f» крилах 9 збоїв, на 100 звичайних 1). Тому прогнозуємо точку 3 за іншими 18 точками (лінійна регресія після
  // вирівнювання, 6 000 навчальних крил). Якщо шаблон далі від прогнозу, ніж T (0,8 % розміру крила; так буває в ~16 % крил),
  // ставимо точку в прогноз і уточнюємо малою мережею (4 кроки) по самому фото.
  var P3N = null;
  function f16to32(h) { // ваги мережі точки 3 зберігаємо у 16 бітах: файл моделі менший удвічі, точність ваг достатня
    var o = new Float32Array(h.length);
    for (var i = 0; i < h.length; i++) { var v = h[i], s = v & 0x8000 ? -1 : 1, e = (v >> 10) & 31, m = v & 1023;
      o[i] = e === 0 ? s * m * Math.pow(2, -24) : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * Math.pow(2, e - 15); }
    return o;
  }
  function p3Forward(N, q) { // та сама будова, що й ciForward, але розміри шарів беруться з моделі (мала мережа точки 3)
    var W = N.W, c = N.J.ch, x = ciConv3(q, 1, 32, 32, W['f.0.weight'], W['f.0.bias'], c[0]);
    x = ciPool2(ciConv3(x, c[0], 32, 32, W['f.2.weight'], W['f.2.bias'], c[1]), c[1], 32, 32);
    x = ciPool2(ciConv3(x, c[1], 16, 16, W['f.5.weight'], W['f.5.bias'], c[2]), c[2], 16, 16);
    x = ciPool2(ciConv3(x, c[2], 8, 8, W['f.8.weight'], W['f.8.bias'], c[3]), c[3], 8, 8);
    var nh = N.J.hid, nf = c[3] * 16, h = new Float32Array(nh), w1 = W['h.1.weight'], b1 = W['h.1.bias'], w2 = W['h.3.weight'], b2 = W['h.3.bias'], i, j;
    for (i = 0; i < nh; i++) { var s = b1[i]; for (j = 0; j < nf; j++) s += w1[i * nf + j] * x[j]; h[i] = s > 0 ? s : 0; }
    var out = [0, 0]; for (var t = 0; t < 2; t++) { var s2 = b2[t]; for (j = 0; j < nh; j++) s2 += w2[t * nh + j] * h[j]; out[t] = s2; }
    return out;
  }
  function pt3Net() {
    if (P3N || !MODEL || !MODEL.pt3Fix) return P3N;
    var J = MODEL.pt3Fix.net, W = {};
    Object.keys(J.w).forEach(function (k) {
      var b = J.w[k], bin = typeof atob === 'function' ? atob(b) : Buffer.from(b, 'base64').toString('binary'), u = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      W[k] = J.f16 ? f16to32(new Uint16Array(u.buffer)) : new Float32Array(u.buffer);
    });
    P3N = { J: J, W: W }; return P3N;
  }
  function p3Sim(A, B) { // подібність A→B (зсув, поворот, масштаб), без віддзеркалення
    var n = A.length, ma = [0, 0], mb = [0, 0], i;
    for (i = 0; i < n; i++) { ma[0] += A[i][0] / n; ma[1] += A[i][1] / n; mb[0] += B[i][0] / n; mb[1] += B[i][1] / n; }
    var nn = 0, a = 0, b = 0;
    for (i = 0; i < n; i++) { var ax = A[i][0] - ma[0], ay = A[i][1] - ma[1], bx = B[i][0] - mb[0], by = B[i][1] - mb[1]; nn += ax * ax + ay * ay; a += ax * bx + ay * by; b += ax * by - ay * bx; }
    a /= nn; b /= nn;
    return function (p) { var x = p[0] - ma[0], y = p[1] - ma[1]; return [a * x - b * y + mb[0], b * x + a * y + mb[1]]; };
  }
  function predictPt3(P) {
    // Ліве (віддзеркалене) крило: форму віддзеркалюємо (y → −y), прогнозуємо й повертаємо назад. Яке з двох — за меншою нев'язкою вирівнювання.
    var F = MODEL.pt3Fix, best = null;
    [1, -1].forEach(function (sg) {
      var X = [], i;
      for (i = 0; i < 19; i++) if (i !== 2) X.push([P[i][0], sg * P[i][1]]);
      var f = p3Sim(X, F.ref), Y = X.map(f), res = 0, sc = 0, my = [0, 0];
      for (i = 0; i < 18; i++) { res += (Y[i][0] - F.ref[i][0]) * (Y[i][0] - F.ref[i][0]) + (Y[i][1] - F.ref[i][1]) * (Y[i][1] - F.ref[i][1]); }
      if (best && res >= best.res) return;
      var fi = p3Sim(Y, X), q = [F.b0[0], F.b0[1]];
      for (i = 0; i < 18; i++) for (var t = 0; t < 2; t++) { q[0] += Y[i][t] * F.W[2 * i + t][0]; q[1] += Y[i][t] * F.W[2 * i + t][1]; }
      var p = fi(q); best = { res: res, p: [p[0], sg * p[1]], mirrored: sg < 0 };
    });
    return best.p;
  }
  function fixPt3(g, P) {
    var N = pt3Net(); if (!N) return null;
    for (var i = 0; i < 19; i++) if (!P[i]) return null;
    var cx = 0, cy = 0; P.forEach(function (p) { cx += p[0] / 19; cy += p[1] / 19; });
    var cs = 0; P.forEach(function (p) { cs += (p[0] - cx) * (p[0] - cx) + (p[1] - cy) * (p[1] - cy); }); cs = Math.sqrt(cs);
    var pr = predictPt3(P), dis = Math.hypot(pr[0] - P[2][0], pr[1] - P[2][1]) / cs;
    if (!(dis > MODEL.pt3Fix.T)) return { changed: false, dis: dis };
    if (dis > (MODEL.pt3Fix.Tmax || 0.04)) return { changed: false, dis: dis }; // так далеко — це вже не зсув уздовж жилки, а збій прогнозу: точку не чіпаємо
    if (!(pr[0] >= 0 && pr[1] >= 0 && pr[0] <= g.w - 1 && pr[1] <= g.h - 1)) return { changed: false, dis: dis };
    var S = P.map(function (p) { return p.slice(); }); S[2] = pr;
    var rr = refineNet(g, S, N); if (!rr || rr.kept.length) return { changed: false, dis: dis };
    return { changed: true, dis: dis, pts: rr.pts, from: P[2].slice() };
  }

  /* ---------- пошук крил на довільному фото ---------- */
  function diskOffsets(k) { var r = (k - 1) / 2, o = []; for (var dy = -r; dy <= r; dy++) for (var dx = -r; dx <= r; dx++) if ((dx * dx) / ((r + 0.5) * (r + 0.5)) + (dy * dy) / ((r + 0.5) * (r + 0.5)) <= 1) o.push([dx, dy]); return o; }
  function grayMorph(im, offs, isMax) {
    chkDL();
    var w = im.w, h = im.h, o = new Img(w, h), d = im.d;
    // розклад диска на горизонтальні відрізки: для кожного dy — діапазон dx
    var rows = {}; offs.forEach(function (q) { var r = rows[q[1]] || (rows[q[1]] = [q[0], q[0]]); r[0] = Math.min(r[0], q[0]); r[1] = Math.max(r[1], q[0]); });
    var R = Object.keys(rows).map(function (k) { return [+k, rows[k][0], rows[k][1]]; });
    // спершу 1D max/min по рядку для кожної потрібної ширини
    var widths = {}; R.forEach(function (r) { widths[r[2]] = 1; });
    var line = {};
    Object.keys(widths).forEach(function (rw) { rw = +rw; var t = new Float32Array(w * h);
      for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var v = isMax ? -1e9 : 1e9;
        for (var dx = -rw; dx <= rw; dx++) { var xx = x + dx; if (xx < 0 || xx >= w) continue; var u = d[y * w + xx]; if (isMax ? u > v : u < v) v = u; } t[y * w + x] = v; }
      line[rw] = t; });
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var v = isMax ? -1e9 : 1e9;
      for (var k = 0; k < R.length; k++) { var yy = y + R[k][0]; if (yy < 0 || yy >= h) continue; var u = line[R[k][2]][yy * w + x]; if (isMax ? u > v : u < v) v = u; }
      o.d[y * w + x] = v; }
    return o;
  }
  function candidatesBH(g) { // тонкі темні лінії (жилки) без великого темного тіла
    chkDL();
    var w = g.w, h = g.h, offs = diskOffsets(13), cl = grayMorph(grayMorph(g, offs, true), offs, false), bh = new Img(w, h), i;
    for (i = 0; i < w * h; i++) bh.d[i] = Math.max(0, cl.d[i] - g.d[i]);
    bh = round8(blur(bh, 0.8, 1));
    var th = otsu(bh.d), b = new Uint8Array(w * h); for (i = 0; i < w * h; i++) b[i] = bh.d[i] > th ? 1 : 0;
    var sk0 = thin(b, w, h), cc = components(b, w, h), sl = new Int32Array(cc.n), keep = new Uint8Array(cc.n), k;
    for (i = 0; i < w * h; i++) if (sk0[i]) sl[cc.lab[i]]++;
    for (k = 1; k < cc.n; k++) if (cc.area[k] >= 150 && sl[k] > 0 && cc.area[k] / sl[k] < 8) keep[k] = 1;
    var sk = new Uint8Array(w * h); for (i = 0; i < w * h; i++) sk[i] = sk0[i] && keep[cc.lab[i]] ? 1 : 0;
    var C = junctions(sk, w, h); C.mask = b; return C;
  }
  function mergeC(A, B) { var out = A.slice(); B.forEach(function (c) { for (var i = 0; i < A.length; i++) if (Math.hypot(A[i][0] - c[0], A[i][1] - c[1]) <= 4) return; out.push(c); }); return out; }
  function hypMulti(C, DT, w, h, base, K) {
    var n = C.length, anch = MODEL.anchors, L = Math.max(w, h), all = [];
    var px = new Float64Array(19), py = new Float64Array(19);
    for (var ai = 0; ai < anch.length; ai++) for (var aj = ai + 1; aj < anch.length; aj++) {
      var i = anch[ai], j = anch[aj], tx = base[j][0] - base[i][0], ty = base[j][1] - base[i][1], tt = tx * tx + ty * ty;
      if (Math.sqrt(tt) <= 80) continue;
      var top = []; // 6 найкращих для цієї пари опорних точок
      for (var a = 0; a < n; a++) for (var c = 0; c < n; c++) {
        if (a === c) continue;
        var dx = C[c][0] - C[a][0], dy = C[c][1] - C[a][1], qr = (dx * tx + dy * ty) / tt, qi = (dy * tx - dx * ty) / tt;
        var sr = Math.sqrt(qr * qr + qi * qi) * CANW / L; if (sr <= 0.12 || sr >= 1.3) continue;
        var lim = top.length < 6 ? 1e18 : top[top.length - 1].s, sc = 0, out = false;
        for (var k = 0; k < 19; k++) {
          var bx = base[k][0] - base[i][0], by = base[k][1] - base[i][1], X = qr * bx - qi * by + C[a][0], Y = qi * bx + qr * by + C[a][1];
          if (X < 0 || X >= w || Y < 0 || Y >= h) { out = true; break; }
          var dv = DT[(Y | 0) * w + (X | 0)]; sc += dv < 12 ? dv : 12; px[k] = X; py[k] = Y;
          if (sc >= lim) { out = true; break; }
        }
        if (out) continue;
        var P = []; for (k = 0; k < 19; k++) P.push([px[k], py[k]]);
        top.push({ s: sc, P: P }); top.sort(function (u, v) { return u.s - v.s; }); if (top.length > 6) top.pop();
      }
      all = all.concat(top);
    }
    all.sort(function (u, v) { return u.s - v.s; });
    var sel = [];
    for (var t = 0; t < all.length && sel.length < K; t++) {
      var P2 = all[t].P, cx = 0, cy = 0; P2.forEach(function (p) { cx += p[0] / 19; cy += p[1] / 19; });
      var size = Math.hypot(P2[18][0] - P2[16][0], P2[18][1] - P2[16][1]), ok = true;
      for (var q = 0; q < sel.length; q++) if (Math.hypot(cx - sel[q].cx, cy - sel[q].cy) <= 0.4 * size) { ok = false; break; }
      if (ok) sel.push({ s: all[t].s, P: P2, cx: cx, cy: cy });
    }
    return sel;
  }

  function proposals(maskA, maskB, w, h) { // окремі «сітки жилок» (зв'язні області) як кандидати в крила
    chkDL();
    var m = new Uint8Array(w * h), i; for (i = 0; i < w * h; i++) m[i] = maskA[i] || maskB[i] ? 1 : 0;
    m = morph(m, w, h, true);
    var lab = new Int32Array(w * h), n = 0, st = [null], stack = [], L = Math.max(w, h), boxes = [];
    for (i = 0; i < w * h; i++) {
      if (!m[i] || lab[i]) continue; n++; var b = { x0: 1e9, y0: 1e9, x1: -1, y1: -1, a: 0 }; st.push(b); lab[i] = n; stack.push(i);
      while (stack.length) { var p = stack.pop(), x = p % w, y = (p - x) / w; b.a++; if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; var q = yy * w + xx; if (m[q] && !lab[q]) { lab[q] = n; stack.push(q); } } }
    }
    for (var k = 1; k <= n; k++) { var c = st[k], bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
      if (Math.max(bw, bh) < 0.08 * L || c.a / (bw * bh) > 0.45) continue;
      var e = 0.15 * Math.max(bw, bh); boxes.push([Math.max(0, c.x0 - e), Math.max(0, c.y0 - e), Math.min(w, c.x1 + 1 + e), Math.min(h, c.y1 + 1 + e), c.a]); }
    boxes.sort(function (u, v) { return v[4] - u[4]; });
    boxes = boxes.slice(0, 6); boxes.push([0, 0, w, h, 0]); return boxes;
  }
  function boxSearch(C, w, h, box, base, K) {
    chkDL();
    var Cs = C.filter(function (c) { return c[0] >= box[0] && c[0] <= box[2] && c[1] >= box[1] && c[1] <= box[3]; });
    if (Cs.length < 6) return [];
    var CAP = box[4] === 0 ? 400 : 150; // вся картинка: більше кандидатів, бо там і шум, і всі жилки
    if (Cs.length > CAP) { var st = Cs.length / CAP, cc = []; for (var i = 0; i < CAP; i++) cc.push(Cs[Math.floor(i * st)]); Cs = cc; }
    var DT = distT(Cs, w, h), n = Cs.length, anch = MODEL.anchors, Lb = Math.max(box[2] - box[0], box[3] - box[1]), all = [];
    var px = new Float64Array(19), py = new Float64Array(19);
    var SPAN = Math.hypot(base[18][0] - base[16][0], base[18][1] - base[16][1]), MINLEN = 0.1 * Math.max(w, h);
    for (var ai = 0; ai < anch.length; ai++) for (var aj = ai + 1; aj < anch.length; aj++) {
      var a0 = anch[ai], a1 = anch[aj], tx = base[a1][0] - base[a0][0], ty = base[a1][1] - base[a0][1], tt = tx * tx + ty * ty;
      if (Math.sqrt(tt) <= 80) continue;
      var best = { s: 1e18, P: null };
      for (var a = 0; a < n; a++) for (var c = 0; c < n; c++) {
        if (a === c) continue;
        var dx = Cs[c][0] - Cs[a][0], dy = Cs[c][1] - Cs[a][1], qr = (dx * tx + dy * ty) / tt, qi = (dy * tx - dx * ty) / tt;
        var sr = Math.sqrt(qr * qr + qi * qi) * CANW / Lb; if (sr <= 0.45 || sr >= 1.4) continue;
        if (Math.sqrt(qr * qr + qi * qi) * SPAN < MINLEN) continue; // замале «крило» (волоски, шум): точки не виміряти
        var sc = 0, out = false;
        for (var k = 0; k < 19; k++) {
          var bx = base[k][0] - base[a0][0], by = base[k][1] - base[a0][1], X = qr * bx - qi * by + Cs[a][0], Y = qi * bx + qr * by + Cs[a][1];
          if (X < 0 || X >= w || Y < 0 || Y >= h) { out = true; break; }
          var dv = DT[(Y | 0) * w + (X | 0)]; sc += dv < 12 ? dv : 12; px[k] = X; py[k] = Y;
          if (sc >= best.s) { out = true; break; }
        }
        if (!out) { best.s = sc; best.P = []; for (k = 0; k < 19; k++) best.P.push([px[k], py[k]]); }
      }
      if (best.P) all.push(best);
    }
    all.sort(function (u, v) { return u.s - v.s; });
    var sel = [];
    for (var t = 0; t < all.length && sel.length < K; t++) {
      var P2 = all[t].P, cx = 0, cy = 0; P2.forEach(function (p) { cx += p[0] / 19; cy += p[1] / 19; });
      var size = Math.hypot(P2[18][0] - P2[16][0], P2[18][1] - P2[16][1]), ok = true;
      for (var q = 0; q < sel.length; q++) if (Math.hypot(cx - sel[q].cx, cy - sel[q].cy) <= 0.4 * size) { ok = false; break; }
      if (ok) sel.push({ s: all[t].s, P: P2, cx: cx, cy: cy });
    }
    return sel;
  }
  function pyramid(g0) { var lv = [g0]; while (Math.max(lv[lv.length - 1].w, lv[lv.length - 1].h) > 1200) lv.push(resize(lv[lv.length - 1], 0.5)); return lv; }
  var EDGES = [[6, 8], [16, 17], [1, 2], [7, 8], [7, 14], [2, 4], [13, 18], [9, 10], [12, 13]];
  function veinScore(f, pts, vis, msk) {
    // нормування: медіана й стандартне відхилення (за вибіркою пікселів; за неповного крила — лише з кадру)
    var d = f.d, n = d.length, step = Math.max(1, Math.floor(n / 20000)), smp = [], i, m = 0, v = 0;
    for (i = 0; i < n; i += step) if (!msk || msk[i]) smp.push(d[i]); smp.sort(function (a, b) { return a - b; });
    var med = smp[smp.length >> 1]; for (i = 0; i < smp.length; i++) m += smp[i] / smp.length; for (i = 0; i < smp.length; i++) v += (smp[i] - m) * (smp[i] - m) / smp.length;
    var sd = Math.sqrt(v) + 1e-6, vals = [];
    EDGES.forEach(function (e) { if (vis && !(vis[e[0] - 1] && vis[e[1] - 1])) return; var p = pts[e[0] - 1], q = pts[e[1] - 1], s = [];
      for (var k = 0; k < 20; k++) { var t = 0.15 + 0.7 * k / 19; s.push((bilin(f, p[0] * (1 - t) + q[0] * t, p[1] * (1 - t) + q[1] * t) - med) / sd); }
      s.sort(function (a, b) { return a - b; }); vals.push(s[3] + 0.8 * (s[4] - s[3])); }); // ~20-й перцентиль
    return { mean: vals.reduce(function (a, b) { return a + b; }, 0) / vals.length, min: Math.min.apply(null, vals), n: vals.length };
  }
  var VALID = { ncc2: 0.4, nccm: 0.6, veinMin: 0.5, sd: 6 };
  var PUNC = { nccm: 0.65, sd: 12 };
  var UNCERTAIN = { nccm: 0.6, ncc2: 0.1, sd: 6.5 };
  // Непевний рівень. Друга умова: крило вже проходило непевний рівень, але повторний пошук слабкої точки (fixWeak) знайшов її
  // з упевненим збігом шаблону, і форма стала незвичнішою (до 12). Шаблони мають збігатися дуже добре (nccMean >= 0,65; в інших комах не вище 0,42).
  function uncOk(w) { return w.ncc2 >= UNCERTAIN.ncc2 && ((w.nccMean >= UNCERTAIN.nccm && w.shapeDist <= UNCERTAIN.sd) ||
    (w.sdPre != null && w.sdPre <= UNCERTAIN.sd && w.nccMean >= PUNC.nccm && w.shapeDist <= PUNC.sd)); }
  // Номери точок, де шаблон збігся слабо (сайт обводить їх червоним). Поріг 0,4 — як для другої найгіршої точки у VALID.
  var WEAK = 0.4;
  function weakOf(ncc) { var o = []; (ncc || []).forEach(function (v, i) { if (v === v && v < WEAK) o.push(i + 1); }); return o; }
  var PTNAME = { 19: 'точка 19 (кінець радіальної комірки, біля верхівки крила)', 16: 'точка 16 (біля основи крила)', 17: 'точка 17 (біля основи крила)', 18: 'точка 18 (біля основи крила)',
    1: 'точка 1 (кубітальний індекс)', 2: 'точка 2 (кубітальний індекс)', 4: 'точка 4 (кубітальний індекс)' };
  function partialInfo(missing, missEdge) {
    var has = function (n) { return missing.indexOf(n) < 0; }, found = [];
    if (has(1) && has(2) && has(4)) found.push('кубітальний індекс');
    if (has(1) && has(3) && has(4) && has(6)) found.push('гантельний індекс');
    found.push('раса за формою крила (за ' + (19 - missing.length) + ' точками, класифікатор перенавчено без відсутніх)');
    return { found: found, missing: missing.map(function (m) { return (PTNAME[m] || 'точка ' + m) + (missEdge && missEdge[m] ? ' — за ' + missEdge[m] + ' краєм кадру' : ''); }) };
  }
  function resizeXY(im, fx, fy) { // білінійне масштабування з різним кроком по осях
    var w = Math.max(1, Math.round(im.w * fx)), h = Math.max(1, Math.round(im.h * fy)), o = new Img(w, h), sx = im.w / w, sy = im.h / h;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) o.d[y * w + x] = bilin(im, (x + 0.5) * sx - 0.5, (y + 0.5) * sy - 0.5);
    return o;
  }
  // Виміри для пояснення відмови: яскравість, контраст, різкість у ділянці крила, розмір і обрізаність (за нейромережею).
  function diagMetrics(g0, r) {
    var d = g0.d, n = d.length, h = new Uint32Array(256), i;
    for (i = 0; i < n; i++) h[Math.max(0, Math.min(255, d[i] | 0))]++;
    var pct = function (q) { var a = 0; for (var k = 0; k < 256; k++) { a += h[k]; if (a >= q * n) return k; } return 255; };
    var m = { p01: pct(0.01), p05: pct(0.05), p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), clip: (h[255] + h[254] + h[253] + h[252] + h[251] + h[250]) / n, w: g0.w, h: g0.h };
    if (r) {
      m.peakMean = r.peakMean; m.spanPx = r.spanPx; m.sdFix = r.sdFix;
      var P = r.pts, out = []; P.forEach(function (p, k) { if (!(p[0] >= 0 && p[1] >= 0 && p[0] <= g0.w - 1 && p[1] <= g0.h - 1)) out.push(k + 1); }); m.outPts = out;
      // різкість: середній модуль градієнта на жилках між сусідніми точками (поперечний профіль), поділений на контраст жилки
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; P.forEach(function (p) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
      x0 = Math.max(1, Math.floor(x0)); y0 = Math.max(1, Math.floor(y0)); x1 = Math.min(g0.w - 2, Math.ceil(x1)); y1 = Math.min(g0.h - 2, Math.ceil(y1));
      var gs = [], vs = [], st = Math.max(1, Math.floor(Math.sqrt((x1 - x0) * (y1 - y0) / 40000)));
      for (var y = y0; y <= y1; y += st) for (var x = x0; x <= x1; x += st) { var q = y * g0.w + x, gx = d[q + 1] - d[q - 1], gy = d[q + g0.w] - d[q - g0.w]; gs.push(Math.hypot(gx, gy)); vs.push(d[q]); }
      if (gs.length > 50) { gs.sort(function (a, b) { return a - b; }); vs.sort(function (a, b) { return a - b; });
        var con = vs[Math.floor(0.9 * vs.length)] - vs[Math.floor(0.1 * vs.length)] + 1e-6;
        // ширина краю: 99-й перцентиль градієнта відносно контрасту (різкий край — великий градієнт)
        m.sharp = gs[Math.floor(0.99 * gs.length)] / 2 / con * Math.max(1, r.spanPx / 600); m.contrast = con; }
    }
    return m;
  }
  // Перевірено 22.12.2026 на 150 зіпсованих крилах бази (по 30: розмиті, замалі, темні, засвічені, сильно обрізані) і 133 фото без крила медоносної бджоли:
  // названа причина правильна: темно 30/30, засвічено 29/29, замале 30/31, розмито 25/25, крила немає 22/22; решта — 'unknown'.
  // Сильно обрізані крила (видно лише середину) від фото без крила не відрізнити — тоді 'unknown'.
  function reasonOf(m) {
    var R = function (code, value, conf, text) { return { code: code, value: value, confidence: conf, text: text }; };
    if (m.p99 < 60) return R('too_dark', m.p99, 'high', 'Фото затемне: найсвітліші ділянки лише ' + m.p99 + ' з 255. Знімайте при кращому світлі або на просвіт.');
    if (m.clip > 0.8) return R('overexposed', +m.clip.toFixed(2), 'high', 'Фото засвічене: ' + Math.round(m.clip * 100) + ' % кадру повністю білі. Зменште яскравість або експозицію.');
    if (m.peakMean == null) return R('unknown', null, 'low', '');
    if (m.peakMean >= 0.6 && m.spanPx < 60) return R('too_small', Math.round(m.spanPx), 'medium', 'Крило на фото замале: близько ' + Math.round(m.spanPx) + ' пікс. завдовжки (потрібно хоча б 250). Сфотографуйте ближче.');
    if (m.peakMean >= 0.5 && m.sharp < 0.15 && m.sdFix < 400) return R('blurry', +m.sharp.toFixed(3), 'medium', 'Фото розмите: жилки крила нечіткі. Тримайте камеру нерухомо й наведіть різкість на крило.');
    if (m.peakMean >= 0.6 && m.sdFix < 100 && m.outPts && m.outPts.length >= 2) return R('cropped', m.outPts, 'medium', 'Крило обрізане краєм кадру (не видно точок ' + m.outPts.join(', ') + '). Сфотографуйте крило цілком.');
    // Крило, схоже, є (мережа його бачить або шаблони знайшли схожу форму), але точок не знайдено: кажемо, що саме заважає, а не «не крило».
    if (m.wingLike || (m.peakMean >= 0.6 && m.sdFix < 300)) {
      var px = Math.round(Math.min(m.spanPx || 1e9, m.wingLenPx || 1e9));
      if (px < 250) return R('too_small', px, 'medium', 'Схоже на крило, але воно на фото замале: близько ' + px + ' пікс. завдовжки (потрібно хоча б 250). Сфотографуйте ближче, у повній роздільності камери, або через мікроскоп.');
      if (m.sharp < 0.3) return R('blurry', +m.sharp.toFixed(3), 'low', 'Схоже на крило, але жилки нечіткі. Наведіть різкість на крило й тримайте камеру нерухомо.');
      return R('unclear_wing', null, 'low', 'Схоже на крило, але точки розпізнати не вдалося: жилки нечіткі, з відблисками або крило зігнуте (або це крило іншої комахи). Покладіть крило рівно, без води й відблисків, і перезніміть.');
    }
    if (m.peakMean < 0.38) return R('no_wing', +m.peakMean.toFixed(2), 'medium', 'На фото не видно крила медоносної бджоли.');
    return R('unknown', null, 'low', '');
  }
  // Якщо крило не знайдено в звичайному положенні (лежить вертикально чи навскоси, або дрібне на великому фото) — шукаємо по ділянках жилок:
  // кожну повертаємо горизонтально, збільшуємо й шукаємо точки там. Повертаємо найкраще крило.
  // Крила видно (ділянки, схожі на крило), але жодне не вдалося виміряти: кажемо саме це, а не «крила немає».
  function wingLikeReason(info, cands) {
    var wl = cands.filter(function (c) { return c.wingLike; }); if (!wl.length) return false;
    var px = Math.round(Math.max.apply(null, wl.map(function (c) { return c.len; }))), many = wl.length > 1 ? ' (схожих на крило ділянок: ' + wl.length + ')' : '';
    info.wingLike = wl.length; info.code = 'not_measurable'; info.issues = ['not_measurable'];
    if (px < 250) { info.reasonCode = 'too_small'; info.reasonValue = px;
      info.reasonText = info.reason = 'Схоже на крило' + many + ', але точки не знайшлися: крило на фото дрібне (близько ' + px + ' пікс.), і тонкі жилки на такому знімку зливаються або зникають у відблиску. Потрібно від 250 пікс., для надійного КІ від 300. Надішліть фото в повному розмірі, а не через месенджер, сфотографуйте ближче або через мікроскоп.'; }
    else { info.reasonCode = 'unclear_wing'; info.reasonValue = null;
      info.reasonText = info.reason = 'Схоже на крило' + many + ', але точки розпізнати не вдалося: жилки нечіткі, з відблисками або крило зігнуте (або це крило іншої комахи). Покладіть крило рівно на сухе скло, світло — знизу, на просвіт, і перезніміть.'; }
    info.reasonConfidence = 'medium'; return true;
  }
  // Рівень якості (4.2.0): quality 'reliable' | 'quick' | 'none', qualityText і checks — лише перевірки, які програма справді робить.
  // reliable = усі пройдено; точки є, але щось не пройдено — quick («Швидка перевірка»); точок немає — none.
  function quality(r) {
    var info = r.info || {}, L = r.landmarks, ch = [];
    if (!L) {
      info.quality = 'none'; info.checks = [];
      info.qualityText = 'Не виміряно: ' + String(info.reasonText || info.reason || 'точок не знайдено.').replace(/^./, function (c) { return c.toLowerCase(); });
      return r;
    }
    var px = info.wingLengthPx ? Math.round(info.wingLengthPx) : null, ci3 = (info.weakPts || []).filter(function (n) { return n === 1 || n === 2 || n === 4; });
    var miss = info.missing || [], nn = info.code === 'blurry' || !!info.nn;
    ch.push({ id: 'wing_length', name: 'Довжина крила на фото', pass: px != null && px >= 300, value: px, need: '≥ 300', unit: 'px' });
    ch.push({ id: 'self_check', name: 'Самоперевірка всіх 19 точок', pass: info.code === 'ok', value: info.code, need: 'ok', unit: null });
    ch.push({ id: 'ci_points', name: 'Точки 1, 2, 4 для кубітального індексу', pass: ci3.length === 0 && !miss.some(function (n) { return n === 1 || n === 2 || n === 4; }), value: ci3.length ? ci3.join(', ') : 'усі впевнені', need: 'усі впевнені', unit: null });
    ch.push({ id: 'whole_in_frame', name: 'Крило ціле в кадрі', pass: miss.length === 0, value: miss.length ? 'немає точок ' + miss.join(', ') : 'так', need: 'так', unit: null });
    ch.push({ id: 'method', name: 'Спосіб пошуку точок', pass: !nn, value: nn ? 'nn' : 'template', need: 'template', unit: null });
    var bad = ch.filter(function (c) { return !c.pass; });
    info.checks = ch; info.quality = bad.length ? 'quick' : 'reliable';
    if (!bad.length) info.qualityText = 'Надійно: крило ' + px + ' пікс., усі 19 точок пройшли самоперевірку.';
    else {
      var why = bad.map(function (c) {
        return c.id === 'wing_length' ? 'крило на фото дрібне (' + px + ' пікс., потрібно від 300)' : c.id === 'self_check' ? 'частина точок непевна' :
          c.id === 'ci_points' ? 'точка ' + c.value + ' для кубітального індексу непевна' : c.id === 'whole_in_frame' ? 'крило не ціле в кадрі (' + c.value + ')' : 'точки поставила запасна нейромережа';
      });
      info.qualityText = 'Швидка перевірка, не для висновку: ' + why.join('; ') + '.';
    }
    return r;
  }
  function detect(imageData, opts) {
    opts = opts || {};
    return detect1(imageData, opts).then(function (r) { return opts.noRot ? r : quality(r); });
  }
  function detect1(imageData, opts) {
    return detect0(imageData, opts).then(function (r) {
      if (r.landmarks && !opts.noRot) lowRes(r.info);
      if (r.landmarks || opts.noRot) return r;
      var g0 = toGray(imageData), cands = wingCands(g0, opts.rotCands || 4), best = null, rank = { ok: 3, partial: 2, uncertain: 1 }, i = 0, t0 = Date.now();
      // прогрес повернутого пошуку (4.2.0): стадія 'rotate', 0…1, лише зростає
      var outer = typeof opts.onProgress === 'function' ? opts.onProgress : null, pmax = 0, sub = Object.assign({}, opts);
      var rep = function (f) { f = Math.max(pmax, Math.min(1, f)); pmax = f; if (outer) { try { outer('rotate', f); } catch (e) { /* */ } } };
      var next = function () {
        if (i < cands.length) rep(i / cands.length);
        // менша ділянка за 0,7 довжини вже знайденого крила — це частина того самого крила або сміття
        if (best && i < cands.length && cands[i].len < 0.7 * best.cdLen) i = cands.length;
        if (i >= cands.length || (best && best.info.code === 'ok')) {
          rep(1);
          if (!best) { wingLikeReason(r.info, cands); return r; }
          best.info.ms = (r.info.ms || 0) + Date.now() - t0; best.info.wingsFoundRotated = true;
          return best;
        }
        var ci = i, cd = cands[i++];
        sub.onProgress = outer ? function (st, f) { rep((ci + 0.5 * (f || 0)) / cands.length); } : null;
        return rotDetect(imageData, cd, sub).then(function (w) {
          if (w) w.cdLen = cd.len;
          if (w && (!best || (rank[w.info.code] || 0) * 100 - (w.info.shapeDist || 0) > (rank[best.info.code] || 0) * 100 - (best.info.shapeDist || 0))) best = w;
          return next();
        });
      };
      return next();
    });
  }
  function detect0(imageData, opts) {
    opts = opts || {};
    return ready().then(function () {
      var t0 = Date.now(), g0 = toGray(imageData), f = 1000 / Math.max(g0.w, g0.h), g = resize(g0, f), fs = f;
      var pyr = pyramid(g0), K = opts.maxWings || 3, base = MODEL.mean.map(function (p) { return [p[0] * CANW, p[1] * CANW]; });
      var maxY = 0; MODEL.mean.forEach(function (p) { if (p[1] > maxY) maxY = p[1]; });
      var tgt = base.map(function (p) { return [p[0] + 80, p[1] + 80]; }), wings = [];
      var prog = function (stage, fr) { if (typeof opts.onProgress === 'function') { try { opts.onProgress(stage, Math.max(0, Math.min(1, fr))); } catch (e) { /* колбек не має ламати розрахунок */ } } };
      var candCache = {}; // кандидати першого проходу не змінюються — другий прохід бере їх звідси
      function runPass(robust) {
        var hyps = [], jobs = [];
        prog('search', 0);
        [false, true].forEach(function (flip) {
          var cc0 = candCache[flip] || (candCache[flip] = (function () { var gg = flip ? flipX(g) : g; return { gi: gg, CA: candidates(gg), CB: candidatesBH(gg) }; })());
          var gi = cc0.gi, CA = cc0.CA, CB = cc0.CB, C = mergeC(CA, CB);
          if (robust) { // другий прохід: додаємо жилки з порогом по світлих ділянках
            var CR = candidates(gi, true), mk = new Uint8Array(gi.w * gi.h);
            for (var ii = 0; ii < mk.length; ii++) mk[ii] = CA.mask[ii] || CR.mask[ii] ? 1 : 0;
            C = mergeC(mergeC(CR, CA), CB); CA = { mask: mk };
          }
          prog('search', flip ? 0.2 : 0.1);
          if (C.length < 6) return;
          proposals(CA.mask, CB.mask, gi.w, gi.h).forEach(function (box) { jobs.push({ flip: flip, gi: gi, C: C, box: box }); });
        });
        jobs.forEach(function (jb, i) {
          boxSearch(jb.C, jb.gi.w, jb.gi.h, jb.box, base, 2).forEach(function (hy) { hy.flip = jb.flip; hyps.push(hy); });
          prog('search', 0.2 + 0.8 * (i + 1) / jobs.length);
        });
        prog('search', 1);
        hyps.sort(function (u, v) { return u.s - v.s; });
        var hsel = hyps.slice(0, robust ? Math.min(4, opts.maxCandidates || 8) : (opts.maxCandidates || 8)); // у другому проході вдалою завжди була 1-ша гіпотеза (тест 22.12.2026), тож беремо 4
        prog('landmarks', 0);
        var stop = false;
        hsel.forEach(function (hy, hi) {
          var flip = hy.flip;
          // Рання зупинка: надійне праве крило вже є (його й обираємо) — далі не шукаємо.
          // Гіпотези на тому ж місці, де вже є надійне крило, пропускаємо (це те саме крило, інше крило лежить деінде).
          var skip = false;
          if (opts.earlyStop !== false) {
            if (wings.some(function (w) { return w.valid && w.mirrored; })) stop = true;
            var hx = 0, hyy = 0; hy.P.forEach(function (p) { hx += p[0] / 19; hyy += p[1] / 19; });
            if (flip) hx = g.w - 1 - hx; hx = (hx + 0.5) / fs - 0.5; hyy = (hyy + 0.5) / fs - 0.5;
            skip = wings.some(function (w) { if (!w.valid) return false; var cx = 0, cy = 0; w.landmarks.forEach(function (p) { cx += p[0] / 19; cy += p[1] / 19; });
              return Math.hypot(cx - hx, cy - hyy) < 0.5 * w.wingLengthPx; });
          }
          if (!stop && !skip) {
            // точки гіпотези в координатах оригіналу (дзеркального, якщо flip)
            var Po = hy.P.map(function (p) { return [(p[0] + 0.5) / fs - 0.5, (p[1] + 0.5) / fs - 0.5]; });
            var n = 19, ma = [0, 0], mb = [0, 0], q; for (q = 0; q < n; q++) { ma[0] += Po[q][0] / n; ma[1] += Po[q][1] / n; mb[0] += tgt[q][0] / n; mb[1] += tgt[q][1] / n; }
            var s1 = 0, s2 = 0, nn = 0; for (q = 0; q < n; q++) { var ax = Po[q][0] - ma[0], ay = Po[q][1] - ma[1], bx = tgt[q][0] - mb[0], by = tgt[q][1] - mb[1]; s1 += ax * bx + ay * by; s2 += ax * by - ay * bx; nn += ax * ax + ay * ay; }
            var c = s1 / nn, s = s2 / nn, scale = Math.hypot(c, s);
            // рівень піраміди: беремо найдрібніший, де збільшення ще >= 0.6 (без ступінчастості)
            var lvl = 0; while (lvl + 1 < pyr.length && scale * (g0.w / pyr[lvl + 1].w) >= 0.6) lvl++;
            var src = pyr[lvl], k0 = g0.w / src.w; // координати рівня = оригінал / k0
            var cl = c * k0, sl = s * k0, mal = [(ma[0] + 0.5) / k0 - 0.5, (ma[1] + 0.5) / k0 - 0.5];
            if (flip) src = flipX(src);
            var A = [cl, -sl, mb[0] - cl * mal[0] + sl * mal[1], sl, cl, mb[1] - sl * mal[0] - cl * mal[1]];
            var wp = warpSim(src, A, CANW + 160, Math.floor(maxY * CANW + 160));
            var res = predictCanonical(wp.img, robust), iv = wp.inv, ncs = res.ncc.slice().sort(function (a, b) { return a - b; });
            var vs = veinScore(res.f, res.pts), nccm = res.ncc.reduce(function (a, b) { return a + b; }, 0) / 19;
            var pts = res.pts.map(function (p) {
              var x = iv[0] * p[0] + iv[1] * p[1] + iv[2], y = iv[3] * p[0] + iv[4] * p[1] + iv[5];
              if (flip) x = src.w - 1 - x;
              return [(x + 0.5) * k0 - 0.5, (y + 0.5) * k0 - 0.5];
            });
            var valid = ncs[1] >= VALID.ncc2 && nccm >= VALID.nccm && vs.min >= VALID.veinMin && res.sd <= VALID.sd;
            wings.push({ landmarks: pts, valid: valid, reliable: valid && res.reliable, mirrored: flip, ncc: res.ncc,
              ncc2: ncs[1], nccMean: nccm, veinMean: vs.mean, veinMin: vs.min, shapeDist: res.sd, sdPre: res.sdPre, upscale: scale,
              wingLengthPx: Math.hypot(pts[18][0] - pts[16][0], pts[18][1] - pts[16][1]), rotationDeg: Math.atan2(s, c) * 180 / Math.PI });
          }
          prog('landmarks', (hi + 1) / hsel.length);
        });
      }
      // Перевірка крила від заданого положення точок P0 (координати оригіналу; частина може бути за кадром).
      // Точки, вікно шаблону яких виходить за кадр, вважаються відсутніми (null) — їх не вигадуємо.
      function partialEval(P0, G0, PYR) {
        var g0 = G0 || g0o, pyr = PYR || pyro;
        var flip = isMirrored(P0), P = flip ? P0.map(function (p) { return [g0.w - 1 - p[0], p[1]]; }) : P0;
        var I = []; P.forEach(function (p, i) { if (p[0] >= 0 && p[1] >= 0 && p[0] <= g0.w - 1 && p[1] <= g0.h - 1) I.push(i); });
        if (I.length < 12) return null;
        var n = I.length, ma = [0, 0], mb = [0, 0];
        I.forEach(function (q) { ma[0] += P[q][0] / n; ma[1] += P[q][1] / n; mb[0] += tgt[q][0] / n; mb[1] += tgt[q][1] / n; });
        var s1 = 0, s2 = 0, nn = 0; I.forEach(function (q) { var ax = P[q][0] - ma[0], ay = P[q][1] - ma[1], bx = tgt[q][0] - mb[0], by = tgt[q][1] - mb[1]; s1 += ax * bx + ay * by; s2 += ax * by - ay * bx; nn += ax * ax + ay * ay; });
        var c = s1 / nn, s = s2 / nn, scale = Math.hypot(c, s);
        var lvl = 0; while (lvl + 1 < pyr.length && scale * (g0.w / pyr[lvl + 1].w) >= 0.6) lvl++;
        var src = pyr[lvl], k0 = g0.w / src.w, cl = c * k0, sl = s * k0, mal = [(ma[0] + 0.5) / k0 - 0.5, (ma[1] + 0.5) / k0 - 0.5];
        if (flip) src = flipX(src);
        var hs = new Uint32Array(256); for (var ii = 0; ii < src.d.length; ii++) hs[src.d[ii] | 0]++;
        var acc = 0, fill = 255; for (ii = 0; ii < 256; ii++) { acc += hs[ii]; if (acc >= 0.75 * src.d.length) { fill = ii; break; } }
        var A = [cl, -sl, mb[0] - cl * mal[0] + sl * mal[1], sl, cl, mb[1] - sl * mal[0] - cl * mal[1]];
        var wp = warpSimM(src, A, CANW + 160, Math.floor(maxY * CANW + 160), fill);
        var res = predictCanonical(wp.img, false, wp.msk), iv = wp.inv;
        var vis = res.ncc.map(function (v) { return v === v; }), V = res.ncc.filter(function (v) { return v === v; });
        if (V.length < 15) return null; // бракує понад 4 точок — замало для перевірки
        var ncs = V.slice().sort(function (a, b) { return a - b; }), nccm = V.reduce(function (a, b) { return a + b; }, 0) / V.length;
        var vs = veinScore(res.f, res.pts, vis, wp.msk);
        var sd = shapeDist(modelFill(res.pts, vis));
        var valid = vs.n >= 6 && ncs[1] >= VALID.ncc2 && nccm >= VALID.nccm && vs.min >= VALID.veinMin && sd <= VALID.sd;
        // Непевний рівень для крила від положення мережі: шаблони збіглися дуже добре (в інших комах nccMean не вище 0,42),
        // жилки на місці, але форма відхиляється (нерівне крило, залишкове спотворення кадру) — точки з позначкою «перевірити».
        var unc = !valid && vs.n >= 6 && ncs[1] >= VALID.ncc2 && nccm >= PUNC.nccm && vs.min >= VALID.veinMin && sd <= PUNC.sd;
        var back = function (p) { var x = iv[0] * p[0] + iv[1] * p[1] + iv[2], y = iv[3] * p[0] + iv[4] * p[1] + iv[5]; if (flip) x = src.w - 1 - x; return [(x + 0.5) * k0 - 0.5, (y + 0.5) * k0 - 0.5]; };
        var full = modelFill(res.pts, vis).map(back), pts = res.pts.map(function (p, i) { return vis[i] ? back(p) : null; });
        var missing = []; vis.forEach(function (v, i) { if (!v) missing.push(i + 1); });
        var edgeOf = function (q) { var x = full[q][0], y = full[q][1], d = [[-x, 'лівим'], [x - (g0.w - 1), 'правим'], [-y, 'верхнім'], [y - (g0.h - 1), 'нижнім']].sort(function (a, b) { return b[0] - a[0]; }); return d[0][1]; };
        var missEdge = {}; missing.forEach(function (m) { missEdge[m] = edgeOf(m - 1); });
        return { landmarks: pts, valid: valid || unc, uncertain: unc, ncc: res.ncc, missEdge: missEdge, reliable: valid && !missing.length && ncs[1] >= MODEL.shape.ncc_th && sd <= MODEL.shape.dth, mirrored: flip, missing: missing,
          ncc2: ncs[1], nccMean: nccm, veinMin: vs.min, shapeDist: sd, wingLengthPx: Math.hypot(full[18][0] - full[16][0], full[18][1] - full[16][1]),
          rotationDeg: Math.atan2(s, c) * 180 / Math.PI };
      }
      var g0o = g0, pyro = pyr;
      runPass(false);
      var good = function (w) { return w.valid || uncOk(w); };
      // Другий прохід (лише якщо перший нічого не дав): поріг жилок по світлих ділянках — для фото бджоли на тлі тіла.
      if (!wings.some(good) && opts.robustPass !== false) { runPass(true); }
      prog('check', 0);
      var ok = wings.filter(function (w) { return w.valid; });
      // кілька крил: на фото бджоли зверху праве крило виглядає дзеркальним до еталонної орієнтації
      ok.sort(function (a, b) { return (b.mirrored - a.mirrored) || (b.nccMean - a.nccMean); });
      var info = { ms: 0, version: VERSION, versions: versions(), modelVersion: MODEL.version, candidatesChecked: wings.length, wingsFound: ok.length,
        wings: wings.map(function (w) { return { valid: w.valid, mirrored: w.mirrored, ncc2: w.ncc2, nccMean: w.nccMean, veinMin: w.veinMin, shapeDist: w.shapeDist, wingLengthPx: w.wingLengthPx }; }) };
      var sideOf = function (m) { return m ? 'праве (якщо фото зверху)' : 'ліве (якщо фото зверху) або розправлене крило'; };
      var done = function (res) {
        // Точки 1, 2 і 4 задають кубітальний індекс. Якщо котрась із них слабка, CI ненадійний (перевірка 23.12.2026: фото, розтягнуте
        // на 2–6 %, давало CI 1,2–3,8 замість 2,05 саме тоді, коли точка 1 або 2 була слабкою).
        if (res.landmarks && info.weakPts && info.weakPts.some(function (n) { return n === 1 || n === 2 || n === 4; })) {
          info.ciReliable = false; if (info.issues && info.issues.indexOf('ci_weak') < 0) info.issues.push('ci_weak');
          info.ciNote = 'Кубітальний індекс ненадійний: точка ' + info.weakPts.filter(function (n) { return n === 1 || n === 2 || n === 4; }).join(', ') + ' розпізнана погано. Перевірте її.';
        } else if (res.landmarks) info.ciReliable = true;
        // Форма крила далека від бази (відхилення > 6,5; у прийнятих крил бази не більше 6,5): точки можуть бути правильні,
        // але класифікатор раси тут працює за межами навчальних даних. Расу не називаємо, індекси показуємо.
        if (res.landmarks && info.shapeDist > UNCERTAIN.sd && info.raceOk) {
          res.raceOk = info.raceOk = false;
          info.raceNote = 'Форма крила нетипова (відхилення від бази ' + info.shapeDist.toFixed(1) + '), тому расу не визначаємо. Кубітальний індекс та інші виміри показано, але перевірте точки.';
          if (info.issues && info.issues.indexOf('atypical') < 0) info.issues.push('atypical');
        }
        // Точки за межами кадру не віддаємо (null): їх не видно, лише вгадано. Тоді крило — неповне.
        // Уточнення точок 1, 2, 4 для кубітального індексу. Лише для крила з кодом ok (форма й шаблони в межах бази, на чому коригувальник
        // перевірено). Для «непевних», неповних, розтягнутих крил і «лише нейромережі» точки не міняємо: там ефект не перевірено,
        // а на мікроскопному фото Євгена (код uncertain) коригувальник зсував точку 4 з жилки.
        if (res.landmarks && info.code === 'ok' && !info.aspectFix && info.method !== 'нейромережа' && opts.ciRefine !== false) {
          var af = info.aspectFix, fxA = af && af.axis === 'x' ? 1 / af.factor : 1, fyA = af && af.axis === 'y' ? 1 / af.factor : 1;
          var Pm = af ? res.landmarksMeasure : res.landmarks, inF = Pm && [0, 1, 3].every(function (k) { var p = res.landmarks[k]; return p && p[0] >= 0 && p[1] >= 0 && p[0] <= g0.w - 1 && p[1] <= g0.h - 1; });
          var rr = inF ? refineCI(af ? resizeXY(g0, fxA, fyA) : g0, Pm) : null;
          if (rr) {
            if (af) { res.landmarksMeasure = rr.pts; res.landmarks = res.landmarks.map(function (p, i) { return (i === 0 || i === 1 || i === 3) ? [(rr.pts[i][0] + 0.5) / fxA - 0.5, (rr.pts[i][1] + 0.5) / fyA - 0.5] : p; }); }
            else { if (res.landmarksMeasure === res.landmarks) res.landmarksMeasure = rr.pts; res.landmarks = rr.pts; }
            info.ciRefined = { version: MODEL.ciRefine.version, maxMovePct: +(rr.move * 100).toFixed(3), vein: +rr.vein.toFixed(3) };
          } else info.ciRefined = null;
        }
        if (res.landmarks && info.code === 'ok' && !info.aspectFix && info.method !== 'нейромережа' && opts.pt3Fix !== false && MODEL.pt3Fix) {
          var p3 = fixPt3(g0, res.landmarks);
          if (p3 && p3.changed) { res.landmarks = res.landmarks.slice(); res.landmarks[2] = p3.pts[2]; res.landmarksMeasure = res.landmarks; }
          info.pt3Fix = p3 ? { version: MODEL.pt3Fix.version, changed: !!p3.changed, disPct: +(p3.dis * 100).toFixed(2) } : null;
        }
        if (res.landmarks && !res.landmarksMeasure) res.landmarksMeasure = res.landmarks;
        if (res.landmarks) {
          var out = []; res.landmarks.forEach(function (p, i) { if (p && !(p[0] >= 0 && p[1] >= 0 && p[0] <= g0.w - 1 && p[1] <= g0.h - 1)) out.push(i); });
          if (out.length) {
            var edge = {}; out.forEach(function (i) { var p = res.landmarks[i], d = [[-p[0], 'лівим'], [p[0] - (g0.w - 1), 'правим'], [-p[1], 'верхнім'], [p[1] - (g0.h - 1), 'нижнім']].sort(function (a, b) { return b[0] - a[0]; });
              edge[i + 1] = d[0][1]; res.landmarks[i] = null; if (res.landmarksMeasure !== res.landmarks) res.landmarksMeasure[i] = null; });
            info.missing = (info.missing || []).concat(out.map(function (i) { return i + 1; })).sort(function (a, b) { return a - b; });
            info.partialEdge = Object.assign(info.partialEdge || {}, edge);
            if (info.weakPts) info.weakPts = info.weakPts.filter(function (n) { return info.missing.indexOf(n) < 0; });
            res.reliable = false; info.issues = (info.issues || []).filter(function (x) { return x !== 'partial'; }).concat(['partial']);
            if (info.code === 'ok' || info.code === 'uncertain') info.code = 'partial';
            if (info.code === 'partial') { info.partial = partialInfo(info.missing, info.partialEdge);
              info.warning = 'Крило не повністю в кадрі: немає точок ' + info.missing.join(', ') + '. ' + (info.missing.some(function (m) { return m === 1 || m === 2 || m === 4; }) ? 'Кубітальний індекс порахувати не можна. ' : 'Кубітальний індекс повний. ') + 'Расу визначено класифікатором, перенавченим без цих точок. Для повного аналізу сфотографуйте крило цілком.';
              info.raceNote = 'Расу визначено без точок ' + info.missing.join(', ') + ' (немає в кадрі).'; }
          }
          if (res.raceOk && res.landmarks.some(function (p) { return !p; }))
            return refReady().then(function () { info.versions = versions(); info.ms = Date.now() - t0; prog('check', 1); return res; },
              function () { res.raceOk = info.raceOk = false; info.raceNote = 'Не вдалося завантажити еталон (wing_ref.json) для крила без частини точок.'; info.ms = Date.now() - t0; prog('check', 1); return res; });
        }
        info.versions = versions(); info.ms = Date.now() - t0; prog('check', 1); return res; };
      if (ok.length) {
        var w = ok[0];
        info.side = sideOf(w.mirrored);
        info.mirrored = w.mirrored; info.rotationDeg = w.rotationDeg; info.ncc2 = w.ncc2; info.shapeDist = w.shapeDist; info.wingLengthPx = w.wingLengthPx;
        if (w.wingLengthPx < 250) info.warning = 'Крило дрібне на фото (' + Math.round(w.wingLengthPx) + ' пікс.), індекси орієнтовні. Краще сфотографувати ближче.';
        info.raceOk = true; info.code = 'ok'; info.issues = w.wingLengthPx < 250 ? ['small'] : []; info.missing = []; info.weakPts = weakOf(w.ncc);
        return done({ landmarks: w.landmarks, reliable: w.reliable && w.wingLengthPx >= 250, raceOk: true, info: info });
      }
      // Проміжний рівень: шаблони точок загалом збігаються (у інших комах на 1051 фото nccMean не вище 0,42),
      // але одна-дві точки непевні. Повертаємо точки з позначкою «перевірити», а не відмову.
      var unc = wings.filter(uncOk);
      if (unc.length) {
        unc.sort(function (a, b) { return (b.mirrored - a.mirrored) || (b.nccMean - a.nccMean); });
        var u = unc[0];
        info.side = sideOf(u.mirrored);
        info.mirrored = u.mirrored; info.rotationDeg = u.rotationDeg; info.ncc2 = u.ncc2; info.shapeDist = u.shapeDist; info.wingLengthPx = u.wingLengthPx;
        info.uncertain = true; info.wingsFound = 1;
        info.warning = 'Крило знайдено, але частина точок непевна (нечітке або старе фото). Перевірте точки й за потреби перетягніть.';
        info.raceOk = true; info.raceNote = 'Раса й CI орієнтовні: частина точок непевна.'; info.code = 'uncertain'; info.issues = ['uncertain']; info.missing = []; info.weakPts = weakOf(u.ncc);
        return done({ landmarks: u.landmarks, reliable: false, raceOk: true, info: info });
      }
      var reject = function (rr) {
        var bestW = wings.slice().sort(function (a, b) { return b.nccMean - a.nccMean; })[0];
        info.reason = !wings.length ? 'На фото не знайдено жилкування крила. Завантажте фото крила медоносної бджоли.' :
          (bestW.nccMean >= 0.45 && bestW.shapeDist <= 12 ? 'Схоже на крило, але точки розпізнати не вдалося (розмите, дрібне чи з відблисками фото, заднє крило або інша комаха).' :
          'На фото не знайдено переднього крила медоносної бджоли.');
        info.raceOk = false; info.missing = [];
        info.code = !wings.length ? 'no_veins' : (bestW && bestW.nccMean >= 0.45 && bestW.shapeDist <= 12 ? 'not_apis' : 'not_found'); info.issues = [info.code];
        // Одна виміряна причина (або 'unknown', якщо жоден вимір не виходить явно за межі)
        var dm = diagMetrics(g0, rr); if (bestW && bestW.nccMean >= 0.45 && bestW.shapeDist <= 12) { dm.wingLike = true; dm.wingLenPx = bestW.wingLengthPx; }
        var rs = reasonOf(dm);
        info.reasonCode = rs.code; info.reasonValue = rs.value; info.reasonConfidence = rs.confidence; info.reasonText = rs.text; info.metrics = dm;
        return done({ landmarks: null, reliable: false, raceOk: false, info: info });
      };
      if (opts.nn === false) return reject();
      // Запасний шлях: нейромережа для розмитих малих фото з телефона (якщо файл мережі доступний).
      prog('nn', 0);
      return nnReady().then(function () {
        var r = nnDetect(g0), acc = r.peakMean >= NNACC.peakMean && r.spanPx >= NNACC.spanPx && (r.sd <= NNACC.sd || r.sdFix <= NNACC.sdFix);
        info.nn = { peakMean: r.peakMean, shapeDist: r.sd, shapeDistFixed: r.sdFix, spanPx: r.spanPx, accepted: acc, replaced: r.replaced };
        // Класична перевірка від положення, яке знайшла мережа: точні точки, у т. ч. коли крило не повністю в кадрі.
        if (r.peakMean >= NNACC.peakMean && r.spanPx >= NNACC.spanPx && opts.partial !== false) {
          var pe = partialEval(r.pts), asp = null;
          // Фото з неправильними пропорціями (напр. кадр 4:3, збережений як 16:9): пробуємо стиснути по одній осі в 4/3 раза.
          if (!(pe && pe.valid) && r.peakMean >= 0.65 && opts.aspect !== false) {
            [['x', 4 / 3], ['y', 4 / 3]].some(function (a) {
              var fx = a[0] === 'x' ? 1 / a[1] : 1, fy = a[0] === 'y' ? 1 / a[1] : 1, g1 = resizeXY(g0, fx, fy), r1 = nnDetect(g1);
              if (r1.peakMean < NNACC.peakMean) return false;
              var p1 = partialEval(r1.pts, g1, pyramid(g1));
              if (!(p1 && p1.valid)) return false;
              var unS = function (p) { return p ? [(p[0] + 0.5) / fx - 0.5, (p[1] + 0.5) / fy - 0.5] : null; };
              p1.measure = p1.landmarks; p1.landmarks = p1.landmarks.map(unS); p1.aspect = { axis: a[0], factor: a[1], size: [g1.w, g1.h] };
              pe = p1; asp = p1.aspect; return true;
            });
          }
          if (pe && pe.valid) {
            prog('nn', 1);
            info.method = 'нейромережа + уточнення шаблонами'; info.wingsFound = 1; info.mirrored = pe.mirrored; info.side = sideOf(pe.mirrored);
            info.rotationDeg = pe.rotationDeg; info.ncc2 = pe.ncc2; info.shapeDist = pe.shapeDist; info.wingLengthPx = pe.wingLengthPx; info.missing = pe.missing;
            info.issues = []; if (pe.missing.length) info.issues.push('partial'); if (pe.wingLengthPx < 250) info.issues.push('small');
            info.code = pe.missing.length ? 'partial' : 'ok'; info.raceOk = true; info.weakPts = weakOf(pe.ncc);
            if (pe.missing.length) info.partial = partialInfo(pe.missing, pe.missEdge);
            if (pe.missing.length) {
              info.warning = 'Крило не повністю в кадрі: немає точок ' + pe.missing.join(', ') + '. ' +
                (pe.missing.some(function (m) { return m === 1 || m === 2 || m === 4; }) ? 'Кубітальний індекс порахувати не можна. ' : 'Кубітальний індекс повний. ') +
                'Расу визначено класифікатором, перенавченим без цих точок. Для повного аналізу сфотографуйте крило цілком.';
              info.raceNote = 'Расу визначено без точок ' + pe.missing.join(', ') + ' (немає в кадрі).';
            } else if (pe.wingLengthPx < 250) info.warning = 'Крило дрібне на фото (' + Math.round(pe.wingLengthPx) + ' пікс.), індекси орієнтовні. Краще сфотографувати ближче.';
            info.partialEdge = pe.missEdge;
            if (pe.uncertain) { info.issues.push('uncertain'); if (info.code === 'ok') info.code = 'uncertain'; info.raceNote = (info.raceNote ? info.raceNote + ' ' : '') + 'Раса й CI орієнтовні: форма крила відхиляється від еталону.'; }
            if (asp) {
              info.aspectFix = asp; info.issues.push('stretched');
              info.warning = 'Фото розтягнуте ' + (asp.axis === 'x' ? 'по горизонталі' : 'по вертикалі') + ' приблизно в ' + asp.factor.toFixed(2).replace('.', ',') + ' раза (неправильні пропорції кадру); виміри зроблено після виправлення пропорцій. ' + (info.warning || '');
            }
            return done({ landmarks: pe.landmarks, landmarksMeasure: pe.measure || pe.landmarks, reliable: pe.reliable && !pe.uncertain && !asp && pe.wingLengthPx >= 250, raceOk: true, info: info });
          }
        }
        prog('nn', 1);
        if (!acc) return reject(r);
        return (api._noNnSmall ? Promise.resolve(null) : smallReady().then(function () { return nnToSmall(g0, r); }, function () { return null; })).then(function (sq) {
        if (sq) { r.pts = smallCi(g0, sq.pts, info); r.sd = sq.sd; r.spanPx = sq.spanPx; r.peaks = sq.peaks; info.nn.small = { peakMean: +sq.peakMean.toFixed(3), shapeDist: +sq.sd.toFixed(2) }; }
        var mir = isMirrored(r.pts);
        info.method = 'нейромережа'; info.uncertain = true; info.wingsFound = 1; info.mirrored = mir; info.side = sideOf(mir);
        info.shapeDist = r.sd; info.wingLengthPx = r.spanPx;
        var Qm = MODEL.mean, aP = Math.atan2(r.pts[16][1] - r.pts[18][1], r.pts[16][0] - r.pts[18][0]), aQ = Math.atan2(Qm[16][1] - Qm[18][1], Qm[16][0] - Qm[18][0]);
        info.rotationDeg = (((aP - aQ) * 180 / Math.PI) % 360 + 540) % 360 - 180;
        // Расу й CI з цих точок не визначаємо: перевірка 22.12.2026 на 86 прийнятих «фото з телефона» з тестових сімей —
        // гілка збіглася з визначеною за точними точками лише в 47 % випадків, похибка CI у середньому 34 % (медіана).
        // Жоден поріг якості (peakMean, sdFix, peak2) не піднімав збіг вище 56 %.
        info.raceOk = false; info.code = 'blurry'; info.issues = ['blurry']; info.missing = [];
        info.weakPts = []; r.peaks.forEach(function (v, i) { if (v < 0.5) info.weakPts.push(i + 1); }); // для мережі — слабкий пік теплової карти
        info.raceNote = 'Фото надто нечітке, щоб визначити расу й кубітальний індекс. Сфотографуйте крило ближче й різкіше (крило має займати більшу частину кадру).';
        info.warning = 'Крило знайдено на нечіткому фото, точки приблизні. ' + info.raceNote;
        if (sq) info.method = 'нейромережа + мала мережа';
        return done({ landmarks: r.pts, reliable: false, raceOk: false, info: info });
        });
      }, function () { return reject(); });
    });
  }
  // Пороги прийняття результату нейромережі (підібрано на відкладених крилах і фото інших комах)
  // Прийняття: форма сирих точок мережі близька до крила (sd ≤ 80) або після заміни до 4 хибних точок (sdFix ≤ 25).
  // Перевірено 22.12.2026: 150 «фото з телефона» з тестових сімей — прийнято 57 % (медіана макс. похибки 4,1 % розмаху),
  // 133 не бачені при навчанні фото інших комах, крил джмелів і випадкових картинок — 0 прийнято (найближче sdFix = 35).
  var NNACC = { peakMean: 0.5, sd: 80, sdFix: 25, spanPx: 40 };
  // Чи крило дзеркальне до еталонної орієнтації (тоді на фото зверху це праве крило): знак визначника лінійної підгонки
  function isMirrored(P) {
    var Q = MODEL.mean, n = 19, mp = [0, 0], mq = [0, 0], i;
    for (i = 0; i < n; i++) { mp[0] += P[i][0] / n; mp[1] += P[i][1] / n; mq[0] += Q[i][0] / n; mq[1] += Q[i][1] / n; }
    var a = 0, b = 0, c = 0, d = 0;
    for (i = 0; i < n; i++) { var qx = Q[i][0] - mq[0], qy = Q[i][1] - mq[1], px = P[i][0] - mp[0], py = P[i][1] - mp[1]; a += qx * px; b += qy * px; c += qx * py; d += qy * py; }
    return a * d - b * c < 0;
  }

  /* ---------- нейромережа: запасний шлях для розмитих фото з телефона ---------- */
  // Мала згорткова мережа (лише 3×3 згортки + ReLU, без WASM): 192×192 сіре → 19 теплових карт 48×48.
  var NN = null, nnLoading = null;
  function nnUrl() {
    if (global.BMAuto && global.BMAuto.nnUrl) return global.BMAuto.nnUrl;
    return modelUrl().replace(/wing_model\.json(\?.*)?$/, 'wing_nn.json');
  }
  function b64f(str) { var bin = atob(str), n = bin.length, u = new Uint8Array(n); for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i); return new Float32Array(u.buffer); }
  function nnPrep(j) {
    j.layers.forEach(function (L) { L.W = b64f(L.w); L.B = b64f(L.b); delete L.w; delete L.b; });
    j.head.W = b64f(j.head.w); j.head.B = b64f(j.head.b); delete j.head.w; delete j.head.b;
    return j;
  }
  function nnReady() {
    if (NN) return Promise.resolve(NN);
    if (global.BMAuto && global.BMAuto.nnData) { NN = nnPrep(global.BMAuto.nnData); return Promise.resolve(NN); }
    if (!nnLoading) nnLoading = fetch(nnUrl(), { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('wing_nn.json: HTTP ' + r.status); return r.json(); })
      .then(function (j) { NN = nnPrep(j); return NN; });
    return nnLoading;
  }
  // 4.4.1: згортки мереж через WebAssembly SIMD (код wasm/conv.c, вбудований тут, без зовнішніх адрес): у 4–8 разів швидше
  // за чистий JS. Якщо браузер не вміє WASM SIMD (старі телефони) — та сама згортка на JS нижче, результат той самий з точністю float.
  var WZ_B64 = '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';
  var WZ = null, wzP = null;
  function wzInit() {
    if (wzP) return wzP;
    wzP = new Promise(function (res) {
      try {
        if (typeof WebAssembly === 'undefined') { WZ = false; return res(); }
        var bin = typeof atob === 'function' ? Uint8Array.from(atob(WZ_B64), function (c) { return c.charCodeAt(0); }) : new Uint8Array(Buffer.from(WZ_B64, 'base64'));
        if (!WebAssembly.validate(bin)) { WZ = false; return res(); }
        var mem = new WebAssembly.Memory({ initial: 64 });
        WebAssembly.instantiate(bin, { env: { memory: mem } }).then(function (r) {
          var ex = r.instance.exports; WZ = { ex: ex, mem: mem, wp: (ex.__heap_base.value + 15) & ~15 }; res();
        }, function () { WZ = false; res(); });
      } catch (e) { WZ = false; res(); }
    });
    return wzP;
  }
  function wzAlloc(bytes) { var p = WZ.wp; WZ.wp = (p + bytes + 15) & ~15; wzFit(WZ.wp); return p; }
  function wzFit(end) { var have = WZ.mem.buffer.byteLength; if (end > have) WZ.mem.grow(Math.ceil((end - have) / 65536)); }
  function wzConv3(x, C, H, W, L) {
    if (!L._wz) { var wo = wzAlloc(L.W.length * 4), bo = wzAlloc(L.B.length * 4);
      new Float32Array(WZ.mem.buffer, wo, L.W.length).set(L.W); new Float32Array(WZ.mem.buffer, bo, L.B.length).set(L.B); L._wz = [wo, bo]; }
    var s = L.s, Ho = Math.floor((H - 1) / s) + 1, Wo = Math.floor((W - 1) / s) + 1, O = L.cout, N = Ho * Wo;
    var xo = WZ.wp, oo = (xo + x.length * 4 + 15) & ~15, co = (oo + O * N * 4 + 15) & ~15; wzFit(co + C * 9 * (((N + 7) >> 3) * 8) * 4);
    new Float32Array(WZ.mem.buffer, xo, x.length).set(x);
    WZ.ex.conv3(xo, C, H, W, L._wz[0], L._wz[1], O, s, L.d, oo, co);
    return { x: new Float32Array(WZ.mem.buffer, oo, O * N).slice(), C: O, H: Ho, W: Wo };
  }
  function conv3(x, C, H, W, L) { // x: C×H×W, padding = dilation, як у PyTorch
    if (WZ && !api._noWasm) return wzConv3(x, C, H, W, L);
    var s = L.s, d = L.d, Ho = Math.floor((H - 1) / s) + 1, Wo = Math.floor((W - 1) / s) + 1, O = L.cout, out = new Float32Array(O * Ho * Wo);
    for (var o = 0; o < O; o++) {
      var ob = o * Ho * Wo, bias = L.B[o];
      for (var q = 0; q < Ho * Wo; q++) out[ob + q] = bias;
      for (var c = 0; c < C; c++) {
        var xb = c * H * W;
        for (var ky = 0; ky < 3; ky++) for (var kx = 0; kx < 3; kx++) {
          var wv = L.W[((o * C + c) * 3 + ky) * 3 + kx]; if (wv === 0) continue;
          var dy = ky * d - d, dx = kx * d - d;
          for (var oy = 0; oy < Ho; oy++) {
            var iy = oy * s + dy; if (iy < 0 || iy >= H) continue;
            var row = xb + iy * W, orow = ob + oy * Wo;
            var ox0 = Math.max(0, Math.ceil(-dx / s)), ox1 = Math.min(Wo - 1, Math.floor((W - 1 - dx) / s));
            for (var ox = ox0; ox <= ox1; ox++) out[orow + ox] += wv * x[row + ox * s + dx];
          }
        }
      }
      for (q = 0; q < Ho * Wo; q++) if (out[ob + q] < 0) out[ob + q] = 0;
    }
    return { x: out, C: O, H: Ho, W: Wo };
  }
  function nnForward(inp) { // inp: Float32Array 192×192, значення 0..1
    var t = { x: inp, C: 1, H: NN.input, W: NN.input }, stem = null;
    NN.layers.forEach(function (L) { t = conv3(t.x, t.C, t.H, t.W, L); if (L.grp === 'stem') stem = t; });
    var hd = NN.head, n = t.H * t.W, Cin = hd.cin, out = new Float32Array(hd.cout * n);
    for (var o = 0; o < hd.cout; o++) {
      var b = hd.B[o];
      for (var q = 0; q < n; q++) out[o * n + q] = b;
      for (var c = 0; c < Cin; c++) {
        var wv = hd.W[o * Cin + c], src = c < stem.C ? stem.x : t.x, cc = c < stem.C ? c : c - stem.C;
        for (q = 0; q < n; q++) out[o * n + q] += wv * src[cc * n + q];
      }
    }
    return { hm: out, G: t.H };
  }
  // Вікно зображення (центр cx,cy; бік side пікселів оригіналу) → 192×192, порожнє доповнюємо середнім
  function nnWindow(g0, cx, cy, side) {
    var S = NN.input, f = S / side, lv = g0;
    while (f * (g0.w / lv.w) < 0.5 && Math.max(lv.w, lv.h) > 64) lv = resize(lv, 0.5); // зменшення без «сходинок»
    var k = g0.w / lv.w, out = new Float32Array(S * S), mean = 0, i;
    for (i = 0; i < lv.d.length; i += 7) mean += lv.d[i]; mean /= Math.ceil(lv.d.length / 7);
    for (var y = 0; y < S; y++) for (var x = 0; x < S; x++) {
      var ox = cx + (x + 0.5 - S / 2) / f, oy = cy + (y + 0.5 - S / 2) / f, lx = (ox + 0.5) / k - 0.5, ly = (oy + 0.5) / k - 0.5;
      out[y * S + x] = (lx < 0 || ly < 0 || lx > lv.w - 1 || ly > lv.h - 1 ? mean : bilin(lv, lx, ly)) / 255;
    }
    return { inp: out, f: f };
  }
  function nnPeaks(r, cx, cy, f) {
    var G = r.G, S = NN.input, st = NN.stride, pts = [], pk = [];
    for (var k = 0; k < 19; k++) {
      var b = k * G * G, bi = 0, i; for (i = 1; i < G * G; i++) if (r.hm[b + i] > r.hm[b + bi]) bi = i;
      var gy = (bi / G) | 0, gx = bi % G, sx = 0, sy = 0, A, B, C, dd, v = r.hm;
      if (gx > 0 && gx < G - 1) { A = v[b + bi - 1]; B = v[b + bi]; C = v[b + bi + 1]; dd = A - 2 * B + C; sx = dd < 0 ? 0.5 * (A - C) / dd : 0; }
      if (gy > 0 && gy < G - 1) { A = v[b + bi - G]; B = v[b + bi]; C = v[b + bi + G]; dd = A - 2 * B + C; sy = dd < 0 ? 0.5 * (A - C) / dd : 0; }
      var px = (gx + sx + 0.5) * st - 0.5, py = (gy + sy + 0.5) * st - 0.5;
      pts.push([cx + (px + 0.5 - S / 2) / f, cy + (py + 0.5 - S / 2) / f]); pk.push(r.hm[b + bi]);
    }
    return { pts: pts, peaks: pk };
  }
  // Подібність (поворот, масштаб, зсув; дзеркало дозволене) A→B за найменшими квадратами, 2D
  function p3Sim2(A, B) {
    var n = A.length, ma = [0, 0], mb = [0, 0], i;
    for (i = 0; i < n; i++) { ma[0] += A[i][0] / n; ma[1] += A[i][1] / n; mb[0] += B[i][0] / n; mb[1] += B[i][1] / n; }
    var sxx = 0, sxy = 0, syx = 0, syy = 0, aa = 0;
    for (i = 0; i < n; i++) { var ax = A[i][0] - ma[0], ay = A[i][1] - ma[1], bx = B[i][0] - mb[0], by = B[i][1] - mb[1];
      sxx += ax * bx; sxy += ax * by; syx += ay * bx; syy += ay * by; aa += ax * ax + ay * ay; }
    // без дзеркала: c=(sxx+syy), s=(sxy-syx); з дзеркалом: c=(sxx-syy), s=(sxy+syx)
    var c1 = sxx + syy, s1 = sxy - syx, c2 = sxx - syy, s2 = sxy + syx, r1 = Math.hypot(c1, s1), r2 = Math.hypot(c2, s2), refl = r2 > r1;
    var c = (refl ? c2 : c1) / aa, s = (refl ? s2 : s1) / aa;
    return function (P) { return P.map(function (p) { var x = p[0] - ma[0], y = p[1] - ma[1];
      return refl ? [c * x + s * y + mb[0], s * x - c * y + mb[1]] : [c * x - s * y + mb[0], s * x + c * y + mb[1]]; }); };
  }
  function solveLin(A, b) { // Гаусс з вибором головного елемента
    var n = b.length, M = A.map(function (r, i) { return r.slice().concat([b[i]]); }), i, j, k;
    for (i = 0; i < n; i++) { var p = i; for (j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
      var t = M[i]; M[i] = M[p]; M[p] = t;
      for (j = i + 1; j < n; j++) { var f = M[j][i] / M[i][i]; for (k = i; k <= n; k++) M[j][k] -= f * M[i][k]; } }
    var x = new Array(n); for (i = n - 1; i >= 0; i--) { var sm = M[i][n]; for (j = i + 1; j < n; j++) sm -= M[i][j] * x[j]; x[i] = sm / M[i][i]; }
    return x;
  }
  // Стійка підгонка моделі форми крила: до 4 точок, що далі ніж 4 % розмаху від моделі, замінюються реконструкцією
  function shapeFix(pts) {
    var sm = MODEL.shape, K = sm.P.length, mu = [], i, k, it, span = Math.hypot(pts[18][0] - pts[16][0], pts[18][1] - pts[16][1]);
    for (i = 0; i < 19; i++) mu.push([sm.mu[2 * i], sm.mu[2 * i + 1]]);
    var vm = sm.var.reduce(function (a, b) { return a + b; }, 0) / K, inl = pts.map(function () { return true; }), rec = pts, r = [];
    for (it = 0; it < 5; it++) {
      var shp = mu, bvec = new Array(K).fill(0), I = []; for (i = 0; i < 19; i++) if (inl[i]) I.push(i);
      for (var rep = 0; rep < 3; rep++) {
        var toM = p3Sim2(I.map(function (q) { return pts[q]; }), I.map(function (q) { return shp[q]; })), X = toM(pts);
        var AtA = [], Atb = new Array(K).fill(0);
        for (k = 0; k < K; k++) { AtA.push(new Array(K).fill(0)); AtA[k][k] = 1e-4 / sm.var[k]; }
        I.forEach(function (q) { for (var d = 0; d < 2; d++) { var y = X[q][d] - mu[q][d];
          for (var a = 0; a < K; a++) { var pa = sm.P[a][2 * q + d]; Atb[a] += pa * y; for (var b2 = 0; b2 < K; b2++) AtA[a][b2] += pa * sm.P[b2][2 * q + d]; } } });
        bvec = solveLin(AtA, Atb).map(function (v, a) { var lim = 3 * Math.sqrt(sm.var[a]); return Math.max(-lim, Math.min(lim, v)); });
        shp = mu.map(function (m, q) { var x = m[0], y = m[1]; for (var a = 0; a < K; a++) { x += sm.P[a][2 * q] * bvec[a]; y += sm.P[a][2 * q + 1] * bvec[a]; } return [x, y]; });
      }
      rec = p3Sim2(I.map(function (q) { return shp[q]; }), I.map(function (q) { return pts[q]; }))(shp);
      r = pts.map(function (p, q) { return Math.hypot(p[0] - rec[q][0], p[1] - rec[q][1]) / span; });
      var ord = r.map(function (v, q) { return q; }).sort(function (a, b) { return r[b] - r[a]; }), nw = pts.map(function () { return true; }), same = true;
      for (k = 0; k < 4; k++) if (r[ord[k]] > 0.04) nw[ord[k]] = false;
      for (i = 0; i < 19; i++) if (nw[i] !== inl[i]) same = false;
      if (same) break; inl = nw;
    }
    var fixed = pts.map(function (p, q) { return inl[q] ? p.slice() : rec[q].slice(); });
    return { pts: fixed, replaced: inl.map(function (v, q) { return v ? -1 : q + 1; }).filter(function (v) { return v > 0; }) };
  }
  // Два проходи: усе фото → грубе положення крила; вікно навколо крила (розмах точок ≈ 100 із 192) → точні точки
  function nnDetect(g0) {
    var side = Math.max(g0.w, g0.h), a = nnWindow(g0, g0.w / 2, g0.h / 2, side), ra = nnPeaks(nnForward(a.inp), g0.w / 2, g0.h / 2, a.f);
    var P = ra.pts, mx = 0, my = 0; P.forEach(function (p) { mx += p[0] / 19; my += p[1] / 19; });
    var span = Math.hypot(P[18][0] - P[16][0], P[18][1] - P[16][1]), res = ra, pass = 1;
    if (span > 8) {
      var b = nnWindow(g0, mx, my, span * 1.92), rb = nnPeaks(nnForward(b.inp), mx, my, b.f);
      if (rb.peaks.reduce(function (s, v) { return s + v; }, 0) >= ra.peaks.reduce(function (s, v) { return s + v; }, 0) * 0.8) { res = rb; pass = 2; }
    }
    var srt = res.peaks.slice().sort(function (u, v) { return u - v; });
    var fx = shapeFix(res.pts), sdFix = shapeDist(fx.pts);
    return { raw: res.pts, pts: fx.pts, replaced: fx.replaced, peaks: res.peaks, peakMean: res.peaks.reduce(function (s, v) { return s + v; }, 0) / 19, peak2: srt[1],
      sd: shapeDist(res.pts), sdFix: sdFix, pass: pass, spanPx: Math.hypot(res.pts[18][0] - res.pts[16][0], res.pts[18][1] - res.pts[16][1]) };
  }

  /* ---------- мала точна мережа для дрібних і розмитих крил (4.4.0, wing_small.json) ---------- */
  // Вхід: ділянка одного крила 256×128 (вісь крила горизонтальна, будь-який напрямок), 19 теплових карт 128×64.
  // Вантажиться лише тоді, коли звичайний пошук на ділянці не впорався.
  var SMN = null, smnLoading = null;
  function smallUrl() { if (global.BMAuto && global.BMAuto.smallUrl) return global.BMAuto.smallUrl; return modelUrl().replace(/wing_model\.json(\?.*)?$/, 'wing_small.json'); }
  function f16(b64) {
    var bin = atob(b64), n = bin.length >> 1, out = new Float32Array(n);
    for (var i = 0; i < n; i++) { var h = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8), sg = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
      out[i] = e === 0 ? sg * m * Math.pow(2, -24) : e === 31 ? (m ? NaN : sg * Infinity) : sg * (1 + m / 1024) * Math.pow(2, e - 15); }
    return out;
  }
  function smallReady() {
    if (SMN) return Promise.resolve(SMN);
    if (!smnLoading) smnLoading = fetch(smallUrl()).then(function (r) { if (!r.ok) throw new Error('wing_small.json'); return r.json(); }).then(function (j) {
      var cv = function (L) { return { cin: L.cin, cout: L.cout, s: L.s, d: L.d, W: f16(L.w), B: f16(L.b) }; };
      if (j.ciref) SCIR = cirPrep(j.ciref);
      SMN = { version: j.version, e1: j.e1.map(cv), e2: j.e2.map(cv), e3: j.e3.map(cv), ctx: j.ctx.map(cv), u2: cv(j.u2), u1: cv(j.u1), head: { cin: j.head.cin, cout: j.head.cout, W: f16(j.head.w), B: f16(j.head.b) } };
      return SMN;
    });
    return smnLoading;
  }
  function smCat(a, b) { var x = new Float32Array(a.x.length + b.x.length); x.set(a.x); x.set(b.x, a.x.length); return { x: x, C: a.C + b.C, H: a.H, W: a.W }; }
  function smUp(t) { var H = t.H * 2, W = t.W * 2, x = new Float32Array(t.C * H * W);
    for (var c = 0; c < t.C; c++) for (var y = 0; y < H; y++) { var si = c * t.H * t.W + (y >> 1) * t.W, di = c * H * W + y * W; for (var X = 0; X < W; X++) x[di + X] = t.x[si + (X >> 1)]; }
    return { x: x, C: t.C, H: H, W: W }; }
  function smallForward(inp) { // inp: Float32Array 128×256 (рядки), 0..1
    var M = SMN, run = function (t, Ls) { Ls.forEach(function (L) { t = conv3(t.x, t.C, t.H, t.W, L); }); return t; };
    var a = run({ x: inp, C: 1, H: 128, W: 256 }, M.e1), b = run(a, M.e2), c = run(run(b, M.e3), M.ctx);
    c = smUp(c); b = conv3(smCat(c, b).x, c.C + b.C, b.H, b.W, M.u2); b = smUp(b); var u = conv3(smCat(b, a).x, b.C + a.C, a.H, a.W, M.u1);
    var n = u.H * u.W, hd = M.head, out = new Float32Array(19 * n);
    for (var o = 0; o < 19; o++) { var ob = o * n; for (var q = 0; q < n; q++) out[ob + q] = hd.B[o]; for (var ci = 0; ci < hd.cin; ci++) { var w = hd.W[o * hd.cin + ci], ib = ci * n; for (q = 0; q < n; q++) out[ob + q] += w * u.x[ib + q]; } }
    return { hm: out, H: u.H, W: u.W };
  }
  // g0 — сірий знімок (Img), cd — ділянка {cx, cy, ang, len}. Повертає точки в координатах знімка.
  // Два проходи: перший — за рамкою ділянки, другий — рамка за знайденими точками (центр, вісь 19→17, масштаб як під час навчання).
  // 7.0.0: точки великої мережі (сітка 48×48) лише грубі; мала мережа (крок 2) на вирізці за ними точніша.
  function nnToSmall(g0, r) {
    var P = r.pts, mx = 0, my = 0; P.forEach(function (p) { mx += p[0] / 19; my += p[1] / 19; });
    var span = Math.hypot(P[16][0] - P[18][0], P[16][1] - P[18][1]); if (!(span > 20)) return null;
    var best = null;
    [false, true].forEach(function (m) {
      var ang = Math.atan2(P[16][1] - P[18][1], P[16][0] - P[18][0]) - (m ? -6.7 : 6.7) * Math.PI / 180;
      var q = smallDetect(g0, { cx: mx, cy: my, ang: ang, len: 2.25 * span / 1.29, mir: m });
      if (!best || q.peakMean > best.peakMean) best = q;
    });
    return best && best.peakMean >= SMACC.peakMean && best.sd <= SMACC.sd ? best : null;
  }
  function smallDetect(g0, cd) {
    var a = smallDetect1(g0, cd), P = a.pts, mx = 0, my = 0; P.forEach(function (p) { mx += p[0] / 19; my += p[1] / 19; });
    if (!(a.spanPx > 8)) return a;
    if (cd.memb && api._onePass) return a;
    var ang = Math.atan2(P[16][1] - P[18][1], P[16][0] - P[18][0]) - (cd.mir ? -6.7 : 6.7) * Math.PI / 180;
    var b = smallDetect1(g0, { cx: mx, cy: my, ang: ang, len: 2.25 * a.spanPx / 1.29, mir: cd.mir });
    b.pass = 2; return b.peakMean >= 0.9 * a.peakMean ? b : a;
  }
  function smallDetect1(g0, cd) {
    var Wc = 1.29 * cd.len, sc = Wc / 256, ca = Math.cos(cd.ang), sa = Math.sin(cd.ang), inp = new Float32Array(256 * 128);
    var mv = cd.mir ? -1 : 1, map = function (x, y) { var u = (x + 0.5 - 128) * sc, v = mv * (y + 0.5 - 64) * sc; return [cd.cx + u * ca - v * sa - 0.5, cd.cy + u * sa + v * ca - 0.5]; };
    for (var y = 0; y < 128; y++) for (var x = 0; x < 256; x++) { var p = map(x, y); inp[y * 256 + x] = bilin(g0, Math.max(0, Math.min(g0.w - 1, p[0])), Math.max(0, Math.min(g0.h - 1, p[1]))) / 255; }
    var f = smallForward(inp), H = f.H, W = f.W, pts = [], pk = [];
    for (var k = 0; k < 19; k++) {
      var off = k * H * W, bi = 0, bv = -1e9; for (var q = 0; q < H * W; q++) if (f.hm[off + q] > bv) { bv = f.hm[off + q]; bi = q; }
      var gy = Math.floor(bi / W), gx = bi - gy * W, sx = 0, sy = 0, A, B, C, d;
      if (gx > 0 && gx < W - 1) { A = f.hm[off + bi - 1]; B = bv; C = f.hm[off + bi + 1]; d = A - 2 * B + C; sx = d < 0 ? 0.5 * (A - C) / d : 0; }
      if (gy > 0 && gy < H - 1) { A = f.hm[off + bi - W]; B = bv; C = f.hm[off + bi + W]; d = A - 2 * B + C; sy = d < 0 ? 0.5 * (A - C) / d : 0; }
      var px = (gx + sx + 0.5) * 2 - 0.5, py = (gy + sy + 0.5) * 2 - 0.5, P = map(px, py); pts.push([P[0], P[1]]); pk.push(bv);
    }
    var pm = pk.reduce(function (s, v) { return s + v; }, 0) / 19;
    return { pts: pts, peaks: pk, peakMean: pm, sd: shapeDist(pts), spanPx: Math.hypot(pts[18][0] - pts[16][0], pts[18][1] - pts[16][1]) };
  }

  // 6.0.0: уточнювач точок 1, 2, 4 після малої мережі (wing_small.json → ciref). Мала мережа «стискає» КІ до середнього
  // (нахил 0,5–0,6 на відкладених сім'ях), уточнювач дивиться на вирізку 96×96 навколо цих точок у природній роздільності.
  // Перевірка на 4 незалежних наборах (Oleksa 49 / 32 / 81 сім'я, Сербія Kaur 2023 56 сімей): нахил 0,57–0,76 → 0,75–0,85,
  // похибка КІ крила медіана 5,6–6,9 → 4,4–5,5 %. Критерій (нахил ≥0,85 і p90 ≤7 %) виконано не на всіх наборах.
  var SCIR = null;
  function cirPrep(j) { var cv = function (L) { return { cin: L.cin, cout: L.cout, s: L.s, d: L.d, W: f16(L.w), B: f16(L.b) }; };
    return { fr: j.fr, iters: j.iters, n: j.input, e1: j.e1.map(cv), e2: j.e2.map(cv), e3: j.e3.map(cv), ctx: j.ctx.map(cv), u2: cv(j.u2), u1: cv(j.u1), head: { cin: j.head.cin, cout: j.head.cout, W: f16(j.head.w), B: f16(j.head.b) } }; }
  function cirForward(inp) { // inp: Float32Array 96×96, нормалізований; повертає 3 точки (x, y) у пікселях вирізки (soft-argmax)
    var M = SCIR, N = M.n, run = function (t, Ls) { Ls.forEach(function (L) { t = conv3(t.x, t.C, t.H, t.W, L); }); return t; };
    var a = run({ x: inp, C: 1, H: N, W: N }, M.e1), b = run(a, M.e2), c = run(run(b, M.e3), M.ctx);
    c = smUp(c); b = conv3(smCat(c, b).x, c.C + b.C, b.H, b.W, M.u2); b = smUp(b); var u = conv3(smCat(b, a).x, b.C + a.C, a.H, a.W, M.u1);
    var n = u.H * u.W, hd = M.head, out = [];
    for (var o = 0; o < hd.cout; o++) { var h = new Float64Array(n), q, ci; for (q = 0; q < n; q++) h[q] = hd.B[o];
      for (ci = 0; ci < hd.cin; ci++) { var w = hd.W[o * hd.cin + ci], ib = ci * n; for (q = 0; q < n; q++) h[q] += w * u.x[ib + q]; }
      var mx = -1e30; for (q = 0; q < n; q++) if (h[q] > mx) mx = h[q];
      var s = 0, sx = 0, sy = 0; for (q = 0; q < n; q++) { var e = Math.exp(h[q] - mx), y = Math.floor(q / u.W); s += e; sx += e * (q - y * u.W); sy += e * y; }
      out.push([sx / s, sy / s]); }
    return out;
  }
  function smallCi(g0, P, info) { // точки малої мережі → уточнені 1, 2, 4 (якщо уточнювач є в wing_small.json)
    if (api._noCiRef) return P; var R = null; try { R = cirRefine(g0, P); } catch (e) { R = null; }
    if (!R || R.some(function (p, i) { return p && !(isFinite(p[0]) && isFinite(p[1])); })) return P;
    if (info && info.nn) info.nn.ciRefine = true;
    if (info) { var sp = Math.hypot(P[16][0] - P[18][0], P[16][1] - P[18][1]) || 1, dm = 0; [0, 1, 3].forEach(function (k) { dm = Math.max(dm, Math.hypot(R[k][0] - P[k][0], R[k][1] - P[k][1])); }); info.refMovePct = +(100 * dm / sp).toFixed(2); }
    return R;
  }
  // 6.1.0: «нечітке» крило (info.unclear) — у середнє без підтвердження не йде. Пороги підібрано за похибкою КІ на розмічених крилах
  // (імітація фото, валідаційні сім'ї Oleksa), перевірено на інших (Сербія, Kaur 2023): відкидає ~35 % крил малої мережі,
  // у решти похибка КІ крила медіана / p90 6,2 / 15,0 → 4,9 / 12,9 %, у відкинутих 7,2 / 20,2 %; ловить 5 з 7 грубих промахів (> 25 %).
  var UNCL = { minLen: 110, minPeak: 0.90, maxMove: 1.5, maxTouch: 0.6 }; // maxTouch (6.2.0): спільна межа з сусіднім злиплим крилом, частка ширини крила
  function unclearMark(info, q, cd) {
    var why = [];
    if (info.wingLengthPx < UNCL.minLen) why.push('few_pixels');
    if (q && q.peakMean < UNCL.minPeak) why.push('blurry');
    if (info.refMovePct > UNCL.maxMove) why.push('off_veins');
    if (cd && cd.touch > UNCL.maxTouch) why.push('touching');
    info.unclear = why.length > 0; info.unclearReasons = why;
    if (why.length) info.unclearNote = 'Нечітке крило: ' + why.map(function (w) { return { few_pixels: 'замало пікселів (крило ' + Math.round(info.wingLengthPx) + ' пікс., треба від ' + UNCL.minLen + ')', blurry: 'жилки розмиті, мережа невпевнена', touching: 'крило щільно прилягає до сусіднього, жилки можуть змішатися', off_veins: 'точки 1, 2, 4 довелося сильно зсувати — ймовірно, не на перетинах' }[w]; }).join('; ') + '. У середнє не враховується без підтвердження.';
  }
  function cirRefine(g0, P) {
    if (!SCIR || !P || !P[0] || !P[1] || !P[3] || !P[16] || !P[18]) return null;
    var dx = P[16][0] - P[18][0], dy = P[16][1] - P[18][1], ang = Math.atan2(dy, dx), span = Math.hypot(dx, dy);
    if (!(span > 20)) return null;
    var vx = P[0][0] - P[18][0], vy = P[0][1] - P[18][1], mv = (dx * vy - dy * vx) > 0 ? -1 : 1, N = SCIR.n, side = SCIR.fr * span, sc = side / N, ca = Math.cos(ang), sa = Math.sin(ang);
    var cx = (P[0][0] + P[1][0] + P[3][0]) / 3, cy = (P[0][1] + P[1][1] + P[3][1]) / 3, R = null;
    for (var it = 0; it < SCIR.iters; it++) {
      var map = function (x, y) { var u = (x + 0.5 - N / 2) * sc, v = mv * (y + 0.5 - N / 2) * sc; return [cx + u * ca - v * sa - 0.5, cy + u * sa + v * ca - 0.5]; };
      var inp = new Float32Array(N * N), m = 0, sd = 0, i;
      for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) { var p = map(x, y); inp[y * N + x] = bilin(g0, p[0], p[1]) / 255; }
      for (i = 0; i < N * N; i++) m += inp[i]; m /= N * N; for (i = 0; i < N * N; i++) sd += (inp[i] - m) * (inp[i] - m); sd = Math.sqrt(sd / (N * N - 1));
      for (i = 0; i < N * N; i++) inp[i] = (inp[i] - m) / (sd + 1e-3);
      // soft-argmax дає (x, y) у вирізці; у знімок — як у навчанні: A·t − 0,5
      R = cirForward(inp).map(function (t) { var q = map(t[0], t[1]); return [q[0] - 0.5, q[1] - 0.5]; });
      cx = (R[0][0] + R[1][0] + R[2][0]) / 3; cy = (R[0][1] + R[1][1] + R[2][1]) / 3;
    }
    var out = P.map(function (p) { return p ? p.slice() : p; }); out[0] = R[0]; out[1] = R[1]; out[3] = R[2]; return out;
  }

  // Оцінка положень точок, яких немає в кадрі (vis[i] = false), за моделлю форми й видимими точками.
  // Потрібна лише для перевірки форми; назовні такі точки не віддаємо (там null).
  function modelFill(pts, vis) {
    var sm = MODEL.shape, K = sm.P.length, mu = [], i, k, I = [];
    for (i = 0; i < 19; i++) { mu.push([sm.mu[2 * i], sm.mu[2 * i + 1]]); if (vis[i]) I.push(i); }
    var shp = mu;
    for (var rep = 0; rep < 4; rep++) {
      var X = p3Sim2(I.map(function (q) { return pts[q]; }), I.map(function (q) { return shp[q]; }))(pts);
      var AtA = [], Atb = new Array(K).fill(0);
      for (k = 0; k < K; k++) { AtA.push(new Array(K).fill(0)); AtA[k][k] = 1e-4 / sm.var[k]; }
      I.forEach(function (q) { for (var d = 0; d < 2; d++) { var y = X[q][d] - mu[q][d];
        for (var a = 0; a < K; a++) { var pa = sm.P[a][2 * q + d]; Atb[a] += pa * y; for (var b2 = 0; b2 < K; b2++) AtA[a][b2] += pa * sm.P[b2][2 * q + d]; } } });
      var bv = solveLin(AtA, Atb).map(function (v, a) { var lim = 3 * Math.sqrt(sm.var[a]); return Math.max(-lim, Math.min(lim, v)); });
      shp = mu.map(function (m, q) { var x = m[0], y = m[1]; for (var a = 0; a < K; a++) { x += sm.P[a][2 * q] * bv[a]; y += sm.P[a][2 * q + 1] * bv[a]; } return [x, y]; });
    }
    var rec = p3Sim2(I.map(function (q) { return shp[q]; }), I.map(function (q) { return pts[q]; }))(shp);
    return pts.map(function (p, q) { return vis[q] ? p.slice() : rec[q]; });
  }

  /* ---------- еталон для перенавчання класифікатора без частини точок ---------- */
  var REF = null, refLoading = null, SUBM = {};
  function refUrl() {
    if (global.BMAuto && global.BMAuto.refUrl) return global.BMAuto.refUrl;
    return modelUrl().replace(/wing_model\.json(\?.*)?$/, 'wing_ref.json');
  }
  function refPrep(j) {
    var bin = atob(j.xy), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    var v = j.scale ? new Int16Array(u.buffer) : new Uint16Array(u.buffer), sc = j.scale || 1, X = [];
    for (var n = 0; n < j.n; n++) { var L = []; for (var k = 0; k < 19; k++) L.push([v[n * 38 + 2 * k] / sc, v[n * 38 + 2 * k + 1] / sc]); X.push(L); }
    return { X: X, sub: j.sub, lin: j.lin, subNames: j.subspecies, linNames: j.lineage, source: j.source, semver: j.semver };
  }
  function refReady() {
    if (REF) return Promise.resolve(REF);
    if (global.BMAuto && global.BMAuto.refData) { REF = refPrep(global.BMAuto.refData); return Promise.resolve(REF); }
    if (!refLoading) refLoading = fetch(refUrl(), { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('wing_ref.json: HTTP ' + r.status); return r.json(); })
      .then(function (j) { REF = refPrep(j); return REF; });
    return refLoading;
  }
  function procN(S) { var n = S.length, mx = 0, my = 0, i, ss = 0; for (i = 0; i < n; i++) { mx += S[i][0] / n; my += S[i][1] / n; }
    var a = S.map(function (p) { return [p[0] - mx, p[1] - my]; }); a.forEach(function (p) { ss += p[0] * p[0] + p[1] * p[1]; }); ss = Math.sqrt(ss);
    return a.map(function (p) { return [p[0] / ss, p[1] / ss]; }); }
  function unflat(f) { var o = []; for (var i = 0; i < f.length; i += 2) o.push([f[i], f[i + 1]]); return o; }
  function jacobi(A) { // власні числа й вектори симетричної матриці
    var n = A.length, a = A.map(function (r) { return r.slice(); }), V = [], i, j, k;
    for (i = 0; i < n; i++) { V.push(new Array(n).fill(0)); V[i][i] = 1; }
    for (var sw = 0; sw < 60; sw++) {
      var off = 0; for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
      if (off < 1e-30) break;
      for (var p = 0; p < n; p++) for (var q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-300) continue;
        var th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (k = 0; k < n; k++) { var akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
        for (k = 0; k < n; k++) { var apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
        for (k = 0; k < n; k++) { var vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
      }
    }
    var ev = []; for (i = 0; i < n; i++) ev.push({ val: a[i][i], vec: V.map(function (r) { return r[i]; }) });
    return ev.sort(function (x, y) { return y.val - x.val; });
  }
  function invMat(A) { var n = A.length; return A.map(function (r, i) { var e = new Array(n).fill(0); e[i] = 1; return e; })
    .map(function (e) { return solveLin(A, e); }).reduce(function (M, col, j) { col.forEach(function (v, i) { (M[i] = M[i] || [])[j] = v; }); return M; }, []); }
  // LDA на еталоні лише за точками keep (так само, як основний класифікатор: GPA + LDA на всіх ненульових компонентах)
  function subsetModel(keep) {
    var key = keep.join(','); if (SUBM[key]) return SUBM[key];
    var Xs = REF.X.map(function (L) { return keep.map(function (k) { return [L[k][0], L[k][1]]; }); }), n = keep.length, D = 2 * n, N = Xs.length, i, j, t;
    var ref = procN(Xs[0]), F;
    for (t = 0; t < 5; t++) {
      F = Xs.map(function (S) { return procrustesTo(S, ref); });
      var mean = new Array(D).fill(0); F.forEach(function (f) { for (i = 0; i < D; i++) mean[i] += f[i] / N; }); ref = procN(unflat(mean));
    }
    F = Xs.map(function (S) { return procrustesTo(S, ref); });
    var mu0 = new Array(D).fill(0); F.forEach(function (f) { for (i = 0; i < D; i++) mu0[i] += f[i] / N; });
    var Cv = []; for (i = 0; i < D; i++) Cv.push(new Array(D).fill(0));
    F.forEach(function (f) { for (i = 0; i < D; i++) { var di = f[i] - mu0[i]; for (j = i; j < D; j++) Cv[i][j] += di * (f[j] - mu0[j]); } });
    for (i = 0; i < D; i++) for (j = 0; j < i; j++) Cv[i][j] = Cv[j][i];
    var ev = jacobi(Cv), P = ev.filter(function (e) { return e.val > 1e-9 * ev[0].val; }).slice(0, Math.min(34, D - 4)).map(function (e) { return e.vec; }), k = P.length;
    var Z = F.map(function (f) { return P.map(function (pv) { var s = 0; for (var q = 0; q < D; q++) s += pv[q] * (f[q] - mu0[q]); return s; }); });
    function lda(y, names) {
      var C = names.length, means = [], cnt = new Array(C).fill(0), c, W = [];
      for (c = 0; c < C; c++) means.push(new Array(k).fill(0));
      Z.forEach(function (z, r) { cnt[y[r]]++; for (i = 0; i < k; i++) means[y[r]][i] += z[i]; });
      for (c = 0; c < C; c++) for (i = 0; i < k; i++) means[c][i] /= cnt[c];
      for (i = 0; i < k; i++) W.push(new Array(k).fill(0));
      Z.forEach(function (z, r) { var m = means[y[r]]; for (i = 0; i < k; i++) { var di = z[i] - m[i]; for (j = 0; j < k; j++) W[i][j] += di * (z[j] - m[j]); } });
      for (i = 0; i < k; i++) for (j = 0; j < k; j++) W[i][j] /= (N - C);
      return { classes: names, mu0: mu0, P: P, means: means, Wi: invMat(W) };
    }
    SUBM[key] = { keep: keep, ref: ref, lineage: lda(REF.lin, REF.linNames), subspecies: lda(REF.sub, REF.subNames), source: REF.source };
    return SUBM[key];
  }

  /* ---------- індекси ---------- */
  function dist(p, q) { return Math.hypot(p[0] - q[0], p[1] - q[1]); }
  // Похибка розстановки точок: медіана 0,154 % розміру центроїда (тест 120 крил) => sd ≈ 0,13 % CS на координату;
  // на дрібних фото не менше 0,5 пікс. (піксельна сітка, JPEG) — це припущення.
  function pointSd(L) {
    var P = L.filter(Boolean), n = P.length, mx = 0, my = 0, i; for (i = 0; i < n; i++) { mx += P[i][0] / n; my += P[i][1] / n; }
    var cs = 0; for (i = 0; i < n; i++) cs += (P[i][0] - mx) * (P[i][0] - mx) + (P[i][1] - my) * (P[i][1] - my);
    if (n < 19) cs *= 19 / n; // наближено: розмір центроїда повного крила
    return Math.max(0.5, 0.0013 * Math.sqrt(cs));
  }
  function rng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function gauss(r) { var u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }
  function jitter(L, sd, r) { return L.map(function (p) { return p ? [p[0] + sd * gauss(r), p[1] + sd * gauss(r)] : null; }); }
  var NDRAW = 300;
  function indices(L) {
    // нумерація з 1: a = 2–4, b = 1–2 (нижній край 3-ї кубітальної комірки)
    // Точки, яких немає в кадрі, — null: тоді індекс, для якого їх бракує, = null.
    var missing = []; L.forEach(function (p, i) { if (!p) missing.push(i + 1); });
    var hasCI = L[0] && L[1] && L[3], hasH = L[0] && L[2] && L[3] && L[5];
    if (!hasCI) return { ci: null, ci_a_px: null, ci_b_px: null, ci_lo: null, ci_hi: null, point_sd_px: pointSd(L), missing: missing,
      hantel: hasH ? dist(L[0], L[3]) / dist(L[2], L[5]) : null, note: 'Для CI потрібні точки 1, 2 і 4 — їх немає в кадрі' };
    var a = dist(L[1], L[3]), b = dist(L[0], L[1]);
    var sd = pointSd(L), r = rng(12345), cis = [];
    for (var t = 0; t < NDRAW; t++) { var J = jitter(L, sd, r); cis.push(dist(J[1], J[3]) / dist(J[0], J[1])); }
    cis.sort(function (x, y) { return x - y; });
    return { ci: a / b, ci_a_px: a, ci_b_px: b, ci_lo: cis[Math.floor(0.05 * NDRAW)], ci_hi: cis[Math.floor(0.95 * NDRAW)], point_sd_px: sd, missing: missing,
      hantel: hasH ? dist(L[0], L[3]) / dist(L[2], L[5]) : null, // (1–4)/(3–6), попередня формула
      note: 'CI = a/b з точок 2–4 і 1–2; ci_lo–ci_hi — 90 % межі з урахуванням похибки точок; гантельний = (1–4)/(3–6) — формула попередня' };
  }

  /* ---------- лінія / підвид (LDA на еталоні Nawrocka et al. 2018) ---------- */
  function feats(L) { return procrustesTo(L.map(function (p) { return [p[0], -p[1]]; }), MODEL.classifier.ref); } // y догори, як у TPS
  function post(m, x) {
    var k = m.P.length, z = new Float64Array(k), i, j, c;
    for (i = 0; i < k; i++) { var s = 0; for (j = 0; j < x.length; j++) s += m.P[i][j] * (x[j] - m.mu0[j]); z[i] = s; }
    var d2 = [];
    for (c = 0; c < m.classes.length; c++) { var dv = new Float64Array(k), q = 0; for (i = 0; i < k; i++) dv[i] = z[i] - m.means[c][i];
      for (i = 0; i < k; i++) { var t = 0; for (j = 0; j < k; j++) t += m.Wi[i][j] * dv[j]; q += dv[i] * t; } d2.push(q); }
    var mn = Math.min.apply(null, d2), ps = d2.map(function (d) { return Math.exp(-0.5 * (d - mn)); }), sum = ps.reduce(function (a, b) { return a + b; }, 0);
    return m.classes.map(function (name, i) { return { name: name, p: ps[i] / sum, d2: d2[i] }; }).sort(function (a, b) { return b.p - a.p; });
  }
  function meanFeat(Ls) {
    var x = new Float64Array(38);
    Ls.forEach(function (L) { var f = feats(L); for (var i = 0; i < 38; i++) x[i] += f[i] / Ls.length; });
    return x;
  }
  // Імовірності з урахуванням похибки точок: середнє апостеріорних імовірностей по NDRAW зсувах точок.
  // opts.exact = true — без урахування похибки (як було до 21.12.2026).
  function classify(Ls, opts) {
    if (!MODEL) throw new Error('BMAuto: спершу ready()');
    if (Ls.length === 19 && Ls.every(function (p) { return p === null || typeof p[0] === 'number'; })) Ls = [Ls]; // одне крило
    // Якщо якихось точок немає в кадрі (null) — класифікатор, перенавчений на еталоні без цих точок (потрібен wing_ref.json).
    var miss = {}; Ls.forEach(function (L) { L.forEach(function (p, i) { if (!p) miss[i] = 1; }); });
    var keep = []; for (var kk = 0; kk < 19; kk++) if (!miss[kk]) keep.push(kk);
    if (keep.length < 19) {
      if (!REF) throw new Error('BMAuto: для крила без частини точок спершу завантажте еталон (BMAuto.refReady())');
      var SM = subsetModel(keep), sub = function (L) { return keep.map(function (k) { return [L[k][0], -L[k][1]]; }); };
      var mf = function (Lz) { var x = new Float64Array(2 * keep.length); Lz.forEach(function (L) { var f = procrustesTo(sub(L), SM.ref); for (var i = 0; i < x.length; i++) x[i] += f[i] / Lz.length; }); return x; };
      return classifyWith(Ls, SM, mf, opts, keep);
    }
    return classifyWith(Ls, MODEL.classifier, meanFeat, opts, null);
  }
  function classifyWith(Ls, C, meanFeat, opts, keep) {
    var x = meanFeat(Ls);
    var lin = post(C.lineage, x), sub = post(C.subspecies, x);
    if (!(opts && opts.exact)) {
      var sds = Ls.map(pointSd), r = rng(777), accL = {}, accS = {}, t;
      for (t = 0; t < NDRAW; t++) {
        var xj = meanFeat(Ls.map(function (L, k) { return jitter(L, sds[k], r); }));
        post(C.lineage, xj).forEach(function (o) { accL[o.name] = (accL[o.name] || 0) + o.p / NDRAW; });
        post(C.subspecies, xj).forEach(function (o) { accS[o.name] = (accS[o.name] || 0) + o.p / NDRAW; });
      }
      var fix = function (arr, acc) { return arr.map(function (o) { return { name: o.name, p: acc[o.name], d2: o.d2, p_exact: o.p }; })
        .sort(function (a, b) { return b.p - a.p; }); };
      lin = fix(lin, accL); sub = fix(sub, accS);
    }
    return { lineage: lin, subspecies: sub, n: Ls.length, source: C.source, pointsUsed: keep ? keep.length : 19,
      method: (opts && opts.exact ? 'LDA' : 'LDA з урахуванням похибки точок (' + NDRAW + ' зсувів)') + (keep ? '; перенавчено на еталоні без точок ' + [].concat.apply([], [Array.from({ length: 19 }, function (_, i) { return i; }).filter(function (i) { return keep.indexOf(i) < 0; }).map(function (i) { return i + 1; })]).join(', ') : '') };
  }
  /* ---------- кілька крил на одному фото ---------- */
  // Ділимо фото на окремі «сітки жилок» (зв'язні області на зменшеній копії), кожну вирізаємо з оригіналу з полями
  // і розпізнаємо окремо як звичайне фото. Крила, що торкаються одне одного, потрапляють в одну область — тоді знайдеться лише одне з них.
  function wingBoxes(g0, maxN) {
    var f = 1000 / Math.max(g0.w, g0.h), g = resize(g0, f), w = g.w, h = g.h;
    var CA = candidates(g), CB = candidatesBH(g), m = new Uint8Array(w * h), i;
    for (i = 0; i < w * h; i++) m[i] = CA.mask[i] || CB.mask[i] ? 1 : 0;
    m = morph(m, w, h, true);
    var lab = new Int32Array(w * h), st = [null], stack = [], n = 0, L = Math.max(w, h), boxes = [];
    for (i = 0; i < w * h; i++) {
      if (!m[i] || lab[i]) continue; n++; var b = { x0: 1e9, y0: 1e9, x1: -1, y1: -1, a: 0 }; st.push(b); lab[i] = n; stack.push(i);
      while (stack.length) { var p = stack.pop(), x = p % w, y = (p - x) / w; b.a++; if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; var q = yy * w + xx; if (m[q] && !lab[q]) { lab[q] = n; stack.push(q); } } }
    }
    for (var k = 1; k <= n; k++) { var c = st[k], bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
      if (Math.max(bw, bh) < 0.04 * L || c.a / (bw * bh) > 0.45) continue;
      var e = 0.2 * Math.max(bw, bh);
      boxes.push({ x0: Math.max(0, Math.floor((c.x0 - e) / f)), y0: Math.max(0, Math.floor((c.y0 - e) / f)), x1: Math.min(g0.w, Math.ceil((c.x1 + 1 + e) / f)), y1: Math.min(g0.h, Math.ceil((c.y1 + 1 + e) / f)), a: c.a }); }
    boxes.sort(function (u, v) { return v.a - u.a; });
    return boxes.slice(0, maxN);
  }
  // Кандидати крил з напрямком (4.1.0): на фото скелець крила лежать як завгодно (часто вертикально), а пошук точок шукає крило
  // лише з нахилом до ±25°. Тому для кожної плями жилок беремо головну вісь (метод головних компонент) і довжину вздовж неї.
  function membraneMask(g) {
    var w = g.w, h = g.h, bg = blurExact(g, 12, 36), d = new Float32Array(w * h), i, hist = new Float64Array(64), n = 0;
    for (i = 0; i < w * h; i++) { d[i] = bg.d[i] - g.d[i]; }
    var sm = blur({ w: w, h: h, d: d }, 2, 6).d;
    // поріг: шум тла (медіана |різниці|) × 3, не менше 4 рівнів; з гістерезисом — пляма росте від упевнених пікселів до половини порогу
    // (бліде крило на просвіт ледь темніше за тло, упевнено видно лише жилки й край)
    var ab = []; for (i = 0; i < w * h; i += 7) ab.push(Math.abs(sm[i])); ab.sort(function (a, b) { return a - b; });
    var T = Math.max(4, 3 * ab[ab.length >> 1]), T2 = 0.5 * T, m = new Uint8Array(w * h), st = [];
    for (i = 0; i < w * h; i++) if (sm[i] > T) { m[i] = 1; st.push(i); }
    while (st.length) { var p = st.pop(), x = p % w, y = (p - x) / w;
      for (var k = 0; k < 4; k++) { var xx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), yy = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; var q = yy * w + xx; if (!m[q] && sm[q] > T2) { m[q] = 1; st.push(q); } } }
    m = morph(morph(m, w, h, false), w, h, true); // прибрати дрібні цятки
    return { m: m, d: sm };
  }
  function wingCands(g0, maxN) {
    var f = 1000 / Math.max(g0.w, g0.h), g = resize(g0, f), w = g.w, h = g.h;
    var CA = candidates(g), CB = candidatesBH(g), m0 = new Uint8Array(w * h), i;
    for (i = 0; i < w * h; i++) m0[i] = CA.mask[i] || CB.mask[i] ? 1 : 0;
    var L = Math.max(w, h);
    // зв'язні плями маски; only — обмежити пікселями з позначкою only[i] === onlyId
    function comps(m, minFrac, only, onlyId, maxFill) { maxFill = maxFill || 0.6;
      var lab = new Int32Array(w * h), stack = [], n = 0, res = [];
      for (var i = 0; i < w * h; i++) {
        if (!m[i] || lab[i] || (only && only[i] !== onlyId)) continue; n++; lab[i] = n; stack.push(i);
        var a = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, px = [];
        while (stack.length) { var p = stack.pop(), x = p % w, y = (p - x) / w; a++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; px.push(p);
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; var q = yy * w + xx; if (m[q] && !lab[q] && (!only || only[q] === onlyId)) { lab[q] = n; stack.push(q); } } }
        var bw = x1 - x0 + 1, bh = y1 - y0 + 1; if (Math.max(bw, bh) < minFrac * L || a < 60) continue;
        var cx = sx / a, cy = sy / a, vxx = sxx / a - cx * cx, vyy = syy / a - cy * cy, vxy = sxy / a - cx * cy, th = 0.5 * Math.atan2(2 * vxy, vxx - vyy);
        var c = Math.cos(th), sn = Math.sin(th), lo = 1e9, hi = -1e9, lo2 = 1e9, hi2 = -1e9;
        px.forEach(function (p) { var x = p % w - cx, y = (p - p % w) / w - cy, u = x * c + y * sn, v = -x * sn + y * c; if (u < lo) lo = u; if (u > hi) hi = u; if (v < lo2) lo2 = v; if (v > hi2) hi2 = v; });
        var len = hi - lo, wid = hi2 - lo2; if (len < minFrac * L || a / (len * Math.max(wid, 1)) > maxFill) continue; // суцільна пляма (тінь, крапля, тіло) — не крило
        var mu = (lo + hi) / 2, mv = (lo2 + hi2) / 2;
        res.push({ cx: (cx + mu * c - mv * sn) / f, cy: (cy + mu * sn + mv * c) / f, ang: th, len: len / f, wid: wid / f, a: a, px: px });
      }
      return res;
    }
    var m = morph(m0, w, h, true), out = comps(m, 0.04);
    // 4.4.0: на густому скельці сусідні крила зливаються в одну пляму. Пляму, удвічі довшу за типове крило, ділимо:
    // спершу без розширення маски, далі з одним стисканням; беремо частини, не коротші за половину типового крила.
    var lens = out.map(function (c) { return c.len; }).sort(function (u, v) { return u - v; }), med = lens.length >= 3 ? lens[lens.length >> 1] : 0;
    if (med > 0) {
      var res = [];
      out.forEach(function (c) {
        if (c.len <= 2 * med) { res.push(c); return; }
        var tag = new Uint8Array(w * h); c.px.forEach(function (p) { tag[p] = 1; });
        var parts = comps(m0, 0.5 * med * f / L, tag, 1);
        if (!(parts.length >= 2)) { var er = morph(m0, w, h, false); parts = comps(er, 0.5 * med * f / L, tag, 1); }
        var good = parts.filter(function (q) { return q.len <= 2 * med; });
        if (good.length >= 2) { good.forEach(function (q) { q.split = true; res.push(q); }); } else res.push(c);
      });
      out = res;
    }
    // 4.4.0: силуети крил за мембраною (крило темніше за світле тло; на просвіт це видно навіть на блідих крилах)
    var MB = membraneMask(g), mo = comps(MB.m, 0.03, null, 0, 0.78); // силует крила суцільний (заповнює ~0,6–0,7 рамки), тож межа вища, ніж для жилок if (api._dbgMemb) api._dbgMemb(MB, w, h, f);
    mo.forEach(function (q) { var t = 0; q.px.forEach(function (p) { t += MB.d[p]; }); q.memb = true; q.dk = t / q.px.length; var vn = 0; q.px.forEach(function (p) { if (m0[p]) vn++; }); q.vein = vn / q.px.length; q.fill = q.a / (q.len * f * Math.max(q.wid * f, 1)); }); if (api._dbgMo) api._dbgMo(MB, mo, w, h, f);
    // ділянка жилок усередині силуету — те саме крило: лишаємо силует (його довжина — повна довжина крила)
    // крило на просвіт — бліда пляма (цифри й чорнило значно темніші), видовжена, але не смуга (край скла, лінійка)
    var moAll = mo.slice();
    mo = mo.filter(function (q) { var r = q.len / Math.max(q.wid, 1); var ex = Math.abs(Math.cos(q.ang)) * q.len / 2 + Math.abs(Math.sin(q.ang)) * q.wid / 2, ey = Math.abs(Math.sin(q.ang)) * q.len / 2 + Math.abs(Math.cos(q.ang)) * q.wid / 2, bd = 3 / f;
      if (q.cx - ex < bd || q.cy - ey < bd || q.cx + ex > g0.w - bd || q.cy + ey > g0.h - bd) return false; // обрізане краєм кадру (рамка екрана, край столу)
      return q.dk <= 24 && r >= 1.8 && r <= 7 && q.fill >= 0.28; });
    // ще й не надто бліда відносно інших: слабкі плями (нерівність тла, пил) — у кілька разів світліші за крила на тому ж фото
    var dks = mo.map(function (q) { return q.dk; }).sort(function (u, v) { return u - v; }), dmed = dks.length ? dks[dks.length >> 1] : 0;
    mo = mo.filter(function (q) { return q.dk >= Math.max(8, 0.55 * dmed); });
    var ml = mo.map(function (q) { return q.len; }).sort(function (u, v) { return u - v; }), mmed = ml.length ? ml[ml.length >> 1] : 0;
    // лише форма (без підтвердження мережею) — коли на фото явно скельце з багатьма однаковими крилами (від 8 схожих плям);
    // на фото з хоботками й лінійкою таких плям менше, і там крило має підтвердити мала мережа
    // 6.2.0: злиплі крила (віялом, кінчик до кореня, одне на одному) — одна пляма пластинки на 2–6 крил.
    // Ділимо за картою відстаней до краю плями: стискаємо, поки пляма не розпадеться на ядра, далі ядра ростуть назад.
    // Частину беремо, лише якщо всі великі частини схожі на окреме крило типової для цього скельця довжини.
    // лише на скельці з багатьма однаковими крилами (від 8, як shapeWing): там типова довжина крила надійна
    var nSim = mo.filter(function (q) { return q.len >= 0.55 * mmed && q.len <= 1.6 * mmed; }).length;
    if (mmed > 0 && nSim >= 8 && !api._noSplit) {
      var wingOk = function (q) { var r = q.len / Math.max(q.wid, 1), ex = Math.abs(Math.cos(q.ang)) * q.len / 2 + Math.abs(Math.sin(q.ang)) * q.wid / 2, ey = Math.abs(Math.sin(q.ang)) * q.len / 2 + Math.abs(Math.cos(q.ang)) * q.wid / 2, bd = 3 / f;
        if (q.cx - ex < bd || q.cy - ey < bd || q.cx + ex > g0.w - bd || q.cy + ey > g0.h - bd) return false;
        return q.dk <= 24 && q.dk >= Math.max(8, 0.55 * dmed) && r >= 1.8 && r <= 7 && q.fill >= 0.28 && q.len >= 0.6 * mmed && q.len <= 1.45 * mmed; };
      var areas = mo.map(function (q) { return q.a; }).sort(function (u, v) { return u - v; }), amed = areas[areas.length >> 1];
      var added = [], gone = [];
      moAll.forEach(function (q) {
        var inMo = mo.indexOf(q) >= 0;
        if (q.dk > 26 || q.dk < Math.max(6, 0.45 * dmed) || q.a > 8 * amed || q.a < 1.5 * amed) return;
        if (inMo && q.len <= 1.35 * mmed && q.wid <= 0.5 * mmed) return; // звичайне окреме крило
        if (q.len < 0.8 * mmed || q.len > 6 * mmed) return;
        var parts = splitBlob(q);
        if (!parts) return;
        var big = parts.filter(function (r) { return r.a >= 0.35 * amed; });
        if (api._dbgParts) api._dbgParts(q, parts.map(function (r) { return [Math.round(r.cx), Math.round(r.cy), +(r.len / mmed).toFixed(2), +(r.len / Math.max(r.wid, 1)).toFixed(1), +r.fill.toFixed(2), +r.dk.toFixed(1), +(r.a / amed).toFixed(2), wingOk(r)]; }));
        if (big.length < 2 || !big.every(wingOk)) return;
        big.forEach(function (r) { r.split = true; r.memb = true; added.push(r); });
        if (inMo) gone.push(q);
      });
      if (added.length) { mo = mo.filter(function (q) { return gone.indexOf(q) < 0; }).concat(added); }
      if (api._dbgSplit) api._dbgSplit(added.length, gone.length, added);
    }
    function splitBlob(q) {
      var x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; q.px.forEach(function (p) { var x = p % w, y = (p - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; });
      var bw = x1 - x0 + 3, bh = y1 - y0 + 3, N = bw * bh, M = new Uint8Array(N), D = new Float32Array(N), i, x, y, k;
      q.px.forEach(function (p) { var x = p % w, y = (p - x) / w; M[(y - y0 + 1) * bw + x - x0 + 1] = 1; });
      for (i = 0; i < N; i++) D[i] = M[i] ? 1e9 : 0;
      for (y = 1; y < bh - 1; y++) for (x = 1; x < bw - 1; x++) { i = y * bw + x; if (!M[i]) continue; D[i] = Math.min(D[i], D[i - 1] + 3, D[i - bw] + 3, D[i - bw - 1] + 4, D[i - bw + 1] + 4); }
      for (y = bh - 2; y >= 1; y--) for (x = bw - 2; x >= 1; x--) { i = y * bw + x; if (!M[i]) continue; D[i] = Math.min(D[i], D[i + 1] + 3, D[i + bw] + 3, D[i + bw + 1] + 4, D[i + bw - 1] + 4); }
      var dmax = 0; for (i = 0; i < N; i++) if (D[i] > dmax) dmax = D[i];
      var lab = new Int32Array(N), best = null, bestN = 1, minA = Math.max(3, 0.02 * q.px.length), st = [];
      for (var t = 3; t < dmax; t += 1.5) {
        lab.fill(0); var nl = 0, seeds = [];
        for (i = 0; i < N; i++) { if (D[i] <= t || lab[i]) continue; nl++; lab[i] = nl; st.length = 0; st.push(i); var pix = [];
          while (st.length) { var c = st.pop(); pix.push(c); for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var j = c + dy * bw + dx; if (D[j] > t && !lab[j]) { lab[j] = nl; st.push(j); } } }
          if (pix.length >= minA) seeds.push(pix); }
        if (seeds.length > bestN) { bestN = seeds.length; best = seeds; }
      }
      if (!best) return null;
      // ядра ростуть назад по плямі (одночасно, найближче ядро забирає піксель)
      var own = new Int32Array(N), qu = [], h0 = 0;
      best.forEach(function (pix, s) { pix.forEach(function (c) { own[c] = s + 1; qu.push(c); }); });
      while (h0 < qu.length) { var c = qu[h0++]; for (k = 0; k < 4; k++) { var j = c + [1, -1, bw, -bw][k]; if (M[j] && !own[j]) { own[j] = own[c]; qu.push(j); } } }
      // дрібні шматки (кінчик, корінь, клапоть пластинки) приєднуємо до сусіда, з яким виходить крило типової довжини
      var S = best.length, nb = [];
      for (var s0 = 0; s0 <= S; s0++) nb.push({});
      for (i = 0; i < N; i++) { if (!own[i]) continue; var o1 = own[i], o2 = own[i + 1], o3 = own[i + bw]; if (o2 && o2 !== o1) { nb[o1][o2] = 1; nb[o2][o1] = 1; } if (o3 && o3 !== o1) { nb[o1][o3] = 1; nb[o3][o1] = 1; } }
      var pixOf = function (lbl) { var r = []; for (var ii = 0; ii < N; ii++) if (own[ii] === lbl) r.push(ii); return r; };
      var shape = function (pix) { var a = pix.length, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0; pix.forEach(function (c) { var xx = c % bw, yy = (c - xx) / bw; sx += xx; sy += yy; sxx += xx * xx; syy += yy * yy; sxy += xx * yy; });
        var cx = sx / a, cy = sy / a, th = 0.5 * Math.atan2(2 * (sxy / a - cx * cy), (sxx / a - cx * cx) - (syy / a - cy * cy)), co = Math.cos(th), sn = Math.sin(th), lo = 1e9, hi = -1e9, lo2 = 1e9, hi2 = -1e9;
        pix.forEach(function (c) { var xx = c % bw - cx, yy = (c - c % bw) / bw - cy, u = xx * co + yy * sn, v = -xx * sn + yy * co; if (u < lo) lo = u; if (u > hi) hi = u; if (v < lo2) lo2 = v; if (v > hi2) hi2 = v; });
        return { a: a, len: (hi - lo) / f, wid: (hi2 - lo2) / f }; };
      var alive = {}; for (s0 = 1; s0 <= S; s0++) alive[s0] = pixOf(s0).length;
      for (var it = 0; it < 4 * S; it++) {
        var sm = 0, smA = 1e9; for (var key in alive) if (alive[key] < 0.6 * amed && alive[key] < smA) { smA = alive[key]; sm = +key; }
        if (!sm) break;
        var bestNb = 0, bestSc = 1e9, smPix = pixOf(sm);
        for (var nbk in nb[sm]) { nbk = +nbk; if (!alive[nbk]) continue; var u2 = shape(smPix.concat(pixOf(nbk))); if (u2.len > 1.45 * mmed || u2.len / Math.max(u2.wid, 1) < 1.8) continue; var sc = Math.abs(u2.len / mmed - 1); if (sc < bestSc) { bestSc = sc; bestNb = nbk; } }
        if (bestNb) { smPix.forEach(function (c) { own[c] = bestNb; }); alive[bestNb] += alive[sm]; for (var z in nb[sm]) { z = +z; if (z !== bestNb) { nb[bestNb][z] = 1; nb[z][bestNb] = 1; } } }
        else smPix.forEach(function (c) { own[c] = 0; });
        delete alive[sm];
      }
      var res = [];
      for (var s = 1; s <= best.length; s++) {
        var a = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, px = [], dk = 0, vn = 0, ct = 0;
        for (i = 0; i < N; i++) { if (own[i] !== s) continue; x = i % bw + x0 - 1; y = ((i - i % bw) / bw) + y0 - 1; var p = y * w + x; px.push(p); a++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; dk += MB.d[p]; if (m0[p]) vn++; var j4 = [i + 1, i - 1, i + bw, i - bw]; for (k = 0; k < 4; k++) if (own[j4[k]] && own[j4[k]] !== s) { ct++; break; } }
        if (a < 10) continue;
        var cx = sx / a, cy = sy / a, vxx = sxx / a - cx * cx, vyy = syy / a - cy * cy, vxy = sxy / a - cx * cy, th = 0.5 * Math.atan2(2 * vxy, vxx - vyy), co = Math.cos(th), sn = Math.sin(th), lo = 1e9, hi = -1e9, lo2 = 1e9, hi2 = -1e9;
        px.forEach(function (p) { var xx = p % w - cx, yy = (p - p % w) / w - cy, u = xx * co + yy * sn, v = -xx * sn + yy * co; if (u < lo) lo = u; if (u > hi) hi = u; if (v < lo2) lo2 = v; if (v > hi2) hi2 = v; });
        var len = hi - lo, wid = hi2 - lo2, mu = (lo + hi) / 2, mv = (lo2 + hi2) / 2;
        res.push({ cx: (cx + mu * co - mv * sn) / f, cy: (cy + mu * sn + mv * co) / f, ang: th, len: len / f, wid: wid / f, a: a, px: px, dk: dk / a, vein: vn / a, fill: a / (len * Math.max(wid, 1)), touch: +(ct / Math.max(wid, 1)).toFixed(2) });
      }
      return res;
    }
    var cons = mo.filter(function (q) { return q.len >= 0.55 * mmed && q.len <= 1.6 * mmed; });
    if (cons.length >= 8) cons.forEach(function (q) { q.shapeWing = true; });
    // коли крил за пластинкою знайдено кілька, великі плями жилок (усе скельце, злиплі купи, край скла) лише забирають час
    if (ml.length >= 3) out = out.filter(function (c) { return c.len <= 2 * mmed; });
    out = out.filter(function (c) { return !mo.some(function (q) { return Math.hypot(c.cx - q.cx, c.cy - q.cy) < 0.35 * q.len && c.len < 1.3 * q.len; }); }).concat(mo);
    out.forEach(function (c) { delete c.px; }); if (api._dbgCands) api._dbgCands(out);
    out.sort(function (u, v) { return v.a - u.a; });
    if (cons.length >= 8) out.forEach(function (c) { c.onSlide = true; c.slideMed = mmed; }); // 4.4.1: скельце з багатьма крилами
    return out.slice(0, maxN);
  }
  // Повернута й збільшена ділянка навколо кандидата: крило горизонтально, ~1000 пікс. завширшки. Повертає ImageData і перетворення назад.
  function blurRGBA(id, sg) { // розмиття ділянки (смуги екрана-підсвітки, муар)
    var w = id.width, h = id.height, g = new Img(w, h), i, k;
    for (k = 0; k < 3; k++) { for (i = 0; i < w * h; i++) g.d[i] = id.data[i * 4 + k]; var b = blur(g, sg, Math.ceil(3 * sg)); for (i = 0; i < w * h; i++) id.data[i * 4 + k] = b.d[i]; }
  }
  function rotCrop(id, cd, ang) {
    var W = id.width, H = id.height, S = id.data, ow = api._ow || Math.min(1000, Math.max(600, Math.round(2.1 * cd.len))), sc = ow / (1.4 * cd.len), oh = Math.round(Math.max(0.75 * cd.len, 1.3 * cd.wid) * sc), d = new Uint8ClampedArray(ow * oh * 4);
    var c = Math.cos(ang), s = Math.sin(ang), i = 0;
    for (var y = 0; y < oh; y++) for (var x = 0; x < ow; x++, i += 4) {
      var u = (x - ow / 2) / sc, v = (y - oh / 2) / sc, X = cd.cx + u * c - v * s, Y = cd.cy + u * s + v * c;
      if (X < 0 || Y < 0 || X > W - 1 || Y > H - 1) { d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = 255; continue; } // поза фото — біле тло
      var x0 = Math.floor(X), y0 = Math.floor(Y), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), fx = X - x0, fy = Y - y0;
      for (var k = 0; k < 4; k++) { var a = S[(y0 * W + x0) * 4 + k], b = S[(y0 * W + x1) * 4 + k], e = S[(y1 * W + x0) * 4 + k], g2 = S[(y1 * W + x1) * 4 + k];
        d[i + k] = (a * (1 - fx) + b * fx) * (1 - fy) + (e * (1 - fx) + g2 * fx) * fy; }
    }
    var back = function (p) { if (!p) return null; var u = (p[0] - ow / 2) / sc, v = (p[1] - oh / 2) / sc; return [cd.cx + u * c - v * s, cd.cy + u * s + v * c]; };
    return { id: { width: ow, height: oh, data: d }, back: back, scale: sc };
  }
  // Найкраще з двох напрямків (основа зліва чи справа). Ранг: код ok > partial > uncertain, далі менше відхилення форми.
  function rotDetect(imageData, cd, sub) {
    // 5.0.1: загальний запобіжник — не більше 3 вкладених повторів і межа часу на ділянку (шаблони — лише у фоні через {thorough: true})
    sub = sub || {}; var depth = arguments[3] || 0; if (!depth) cd._t0 = Date.now();
    if (depth > 3) { cd.deep = true; return Promise.resolve(null); }
    // 4.4.0: дрібне крило, знайдене за пластинкою (скельце з багатьма крилами): шаблони тут не працюють і забирають ~10 с на крило,
    // а точного КІ на такому розмірі однаково не буде — одразу мала мережа (~1 с).
    if (cd.memb && cd.len < 400) return smallOnly(imageData, cd, sub);
    // 4.5.1: ділянка коротша за 300 пікс. — точного КІ шаблонами однаково не буде (якість «Швидка»), а кожна спроба шаблонів на ній
    // ~7–10 с (вирізка збільшується до 1000 пікс.). Одразу мала мережа (~0,3 с); точний пошук шаблонами — у фоні через {thorough: true}.
    if (cd.len < 300 && !sub.thorough && !cd.primary && sub.small !== false) { cd.deep = true; return smallOnly(imageData, cd, sub); }
    if (cd.shapeWing) cd.wingLike = true;
    // 4.4.1: на скельці з багатьма крилами ділянка, знайдена лише за жилками (не за пластинкою), — найчастіше підпис, край екрана чи сміття;
    // шаблони там марно шукали ~30 с. Спершу мала мережа (~0,3 с): немає крила — одразу відмова, є — звичайний шлях.
    // 4.4.2: так само для дрібної (< 200 пікс.) ділянки лише за жилками на будь-якому фото: шаблони там не дають точного КІ, а марно шукають ~17 с
    // 4.5.1: на будь-якому фото — ділянка лише за жилками спершу перевіряється малою мережею (~0,3 с); не крило — без шаблонів (~10–20 с марно)
    if (!cd.memb && !cd.gated && sub.small !== false && !sub.thorough) return smallReady().then(function () { // 5.0.1: cd.gated — без нескінченного повтору
      cd.gated = true;
      var q = smallDetect(grayOf(imageData), cd); if (api._dbgGate) api._dbgGate(cd, q);
      if (q.peakMean >= SMACC.findPk && q.sd <= SMACC.findSd) { cd.onSlide = false; return rotDetect(imageData, cd, sub, depth + 1); }
      cd.small = { peakMean: +q.peakMean.toFixed(3), shapeDist: +q.sd.toFixed(1) }; cd.deep = true;
      // точний пошук шаблонами можна дозапустити для цієї ділянки: manyOne(…, {thorough: true}) (поле deep у результаті)
      return null;
    }, function () { cd.onSlide = false; return rotDetect(imageData, cd, sub, depth + 1); });
    var rank = { ok: 3, partial: 2, uncertain: 1 }, best = null, ks = [0, 1];
    // 4.4.1: велике крило за пластинкою — спершу мала мережа (~1 с) визначає, де основа крила, і шаблони пробують лише цей бік
    // (кожна спроба шаблонів ~10 с). Перевірено на скельці з 23 крилами: напрям мережі збігся з тим, який обирали шаблони, у всіх.
    var pre = sub.small !== false ? smallReady().then(function () {
      var q = smallDetect(grayOf(imageData), cd); if (!(q.peakMean >= SMACC.findPk && q.sd <= SMACC.findSd)) { if (!sub.thorough) { ks = []; cd.deep = true; } return; } // 4.5.1: мережа не бачить крила — шаблони лише у фоні // 4.4.1: на скельці мережа не бачить крила взагалі (злиплі крила) — шаблони не запускаємо (~20 с марно)
      var dx = q.pts[16][0] - q.pts[18][0], dy = q.pts[16][1] - q.pts[18][1];
      ks = dx * Math.cos(cd.ang) + dy * Math.sin(cd.ang) < 0 ? [0, 1] : [1, 0]; cd.smallDir = ks[0]; cd.hint = true; // другий бік — лише якщо перший нічого не дав
    }, function () { /* без мережі — обидва боки */ }) : Promise.resolve();
    var tA = Date.now();
    var tryAng = function (i) {
      var k = ks[i];
      if (i > 0 && !sub.thorough && Date.now() - tA > 6000) { cd.deep = true; return Promise.resolve(best); } // межа часу: другий бік — лише у фоні
      if (!sub.thorough && Date.now() - cd._t0 > (api._maxCandMs || 15000)) { cd.deep = true; return Promise.resolve(best); } // 5.0.1: межа часу на ділянку
      if (sub.thorough && Date.now() - cd._t0 > (api._maxThoroughMs || 90000)) return Promise.resolve(best); // 6.0.1: межа й для фонового пошуку
      if (k === undefined || (best && (best.r.info.code === 'ok' || cd.hint))) return Promise.resolve(best); // друга орієнтація — лише коли першої не вистачило
      var rc = rotCrop(imageData, cd, cd.ang + k * Math.PI); if (api._cropBlur) blurRGBA(rc.id, api._cropBlur);
      DL = (cd._t0 || Date.now()) + (sub.thorough ? (api._maxThoroughMs || 90000) : (api._maxCandMs || 15000));
      var dp; try { dp = detect(rc.id, Object.assign({}, sub, { noRot: true, nn: false })); } catch (e) { dp = Promise.reject(e); }
      return dp.then(function (r) { DL = 0; return r; }, function (e) { DL = 0; if (e && e.bmTimeout) { cd.deep = true; cd.timedOut = true; return null; } throw e; }).then(function (r) {
        if (!r) return best; // 6.0.1: межа часу — далі мала мережа, точний пошук лише у фоні
        if (r.landmarks) {
          var sc = (rank[r.info.code] || 0) * 100 - (r.info.shapeDist || 0);
          if (!best || sc > best.sc) best = { sc: sc, r: r, rc: rc };
        } else if (r.info.code === 'not_apis' || ['unclear_wing', 'blurry', 'too_small'].indexOf(r.info.reasonCode) >= 0) cd.wingLike = true;
        return tryAng(i + 1);
      });
    };
    return pre.then(function () { return tryAng(0); }).then(function (b) {
      if (!b && sub.small !== false && cd.len >= 60) return smallReady().then(function () {
        var q = smallDetect(grayOf(imageData), cd); cd.small = { peakMean: +q.peakMean.toFixed(3), shapeDist: +q.sd.toFixed(1) };
        if (q.peakMean >= SMACC.findPk && q.sd <= SMACC.findSd) { cd.wingLike = true; cd.smallFound = true; }
      // орієнтовні точки — лише як початок для ручного виправлення на сайті, у виміри не йдуть
      if (cd.wingLike && q.peakMean >= SMACC.findPk && q.sd <= SMACC.findSd) cd.approx = q.pts.map(function (p) { return p ? [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10] : null; });
        if (!(q.peakMean >= SMACC.peakMean && q.sd <= SMACC.sd)) return null;
        var info = { code: 'uncertain', method: 'мала мережа для дрібних крил', nn: { small: true, peakMean: q.peakMean, shapeDist: q.sd }, wingLengthPx: q.spanPx,
          shapeDist: q.sd, missing: [], weakPts: [], issues: ['uncertain'], raceOk: false, version: VERSION, wingsFound: 1,
          raceNote: 'Точки поставила мала мережа для дрібних крил: лише швидка перевірка.' };
        info.rotated = { angleDeg: +(((cd.ang * 180 / Math.PI) % 360 + 360) % 360).toFixed(1), upscale: 1 };
        lowRes(info);
        var rp = smallCi(grayOf(imageData), q.pts, info);
        unclearMark(info, q, cd);
        return { landmarks: rp, landmarksMeasure: rp, raceOk: false, reliable: false, info: info, box: null };
      }, function () { return null; }).then(function (r) { return r || noPts(); });
      return b ? withPts(b) : noPts();
    });
    function noPts() {
      {
        if (cd.wingLike || sub.nn === false) return null;
        // точок немає; чи бачить крило мережа? Тоді причина — якість фото, а не «крила немає»
        return nnReady().then(function () {
          var rc0 = rotCrop(imageData, cd, cd.ang), q = nnDetect(toGray(rc0.id));
          if (q && q.peakMean >= 0.6 && q.sdFix < 300) cd.wingLike = true;
          return null;
        }, function () { return null; });
      }
    }
    function withPts(b) {
      var r = b.r, info = r.info, L = r.landmarks.map(b.rc.back), LM = info.aspectFix ? api.toMeasure(L, info) : L;
      info.rotated = { angleDeg: +(((cd.ang * 180 / Math.PI) % 360 + 360) % 360).toFixed(1), upscale: +b.rc.scale.toFixed(2) };
      if (info.wingLengthPx) info.wingLengthPx = info.wingLengthPx / b.rc.scale; // довжина в пікселях самого фото, а не збільшеної ділянки
      lowRes(info);
      return { landmarks: L, landmarksMeasure: LM, raceOk: r.raceOk, reliable: r.reliable && info.code === 'ok', info: info, box: null };
    }
  }
  var grayCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function grayOf(id) { if (!grayCache) return toGray(id); var g = grayCache.get(id); if (!g) { g = toGray(id); grayCache.set(id, g); } return g; }
  function smallOnly(imageData, cd, sub) {
    if (cd.shapeWing) cd.wingLike = true; // форма й блідість крила на просвіт — уже ознака крила (4.4.0)
    if (sub && sub.small === false) return Promise.resolve(null);
    return smallReady().then(function () {
      var q = smallDetect(grayOf(imageData), cd); cd.small = { peakMean: +q.peakMean.toFixed(3), shapeDist: +q.sd.toFixed(1) };
      if (q.peakMean >= SMACC.findPk && q.sd <= SMACC.findSd) { cd.wingLike = true; cd.smallFound = true; }
      // орієнтовні точки — лише як початок для ручного виправлення на сайті, у виміри не йдуть
      if (cd.wingLike && q.peakMean >= SMACC.findPk && q.sd <= SMACC.findSd) cd.approx = q.pts.map(function (p) { return p ? [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10] : null; });
      if (!(q.peakMean >= SMACC.peakMean && q.sd <= SMACC.sd)) return null;
      var info = { code: 'uncertain', method: 'мала мережа для дрібних крил', nn: { small: true, peakMean: q.peakMean, shapeDist: q.sd }, wingLengthPx: q.spanPx,
        shapeDist: q.sd, missing: [], weakPts: [], issues: ['uncertain'], raceOk: false, version: VERSION, wingsFound: 1,
        raceNote: 'Точки поставила мала мережа для дрібних крил: лише швидка перевірка.' };
      info.rotated = { angleDeg: +(((cd.ang * 180 / Math.PI) % 360 + 360) % 360).toFixed(1), upscale: 1 };
      lowRes(info);
      var xs = smallCi(grayOf(imageData), q.pts, info); unclearMark(info, q, cd); return { landmarks: xs, landmarksMeasure: xs, raceOk: false, reliable: false, info: info,
        box: [Math.min.apply(null, xs.map(function (p) { return p[0]; })), Math.min.apply(null, xs.map(function (p) { return p[1]; })), Math.max.apply(null, xs.map(function (p) { return p[0]; })), Math.max.apply(null, xs.map(function (p) { return p[1]; }))].map(Math.round) };
    }, function () { return null; });
  }
  // Поріг прийняття точок малої мережі (підібрано на окремому наборі крил va, не на перевірочному te і не на фото 222)
  // Пороги малої мережі (підібрано на окремому наборі va, не на перевірочному te і не на фото 222):
  // точки показуємо при peakMean ≥ 0,75 і shapeDist ≤ 6 (11 з 12 крил із точками 1, 2, 4 у межах 6 % розміру крила);
  // «це крило» (рахуємо й нумеруємо, без точок) — при peakMean ≥ 0,6 і shapeDist ≤ 20.
  var SMACC = { peakMean: 0.75, sd: 6, findPk: 0.6, findSd: 20 };
  // Замале крило на фото: точки знайдено на збільшеній ділянці, але 1 піксель фото — це вже кілька відсотків КІ.
  function lowRes(info) {
    // Імітація 24.12.2026 (40 крил бази, зменшених до потрібного розміру, + розмиття й JPEG): похибка КІ медіана / p90
    // при 150 пікс. 8,2 / 17,8 %, при 220 — 6,2 / 12,3 %, при 320 — 2,8 / 8,3 % (повний розмір — 3,6 / 9,1 %). Тож до 300 пікс. КІ лише орієнтовний.
    if (!info.wingLengthPx || info.wingLengthPx >= 300) return;
    if (info.issues && info.issues.indexOf('small') < 0) info.issues.push('small');
    info.ciReliable = false; if (info.issues && info.issues.indexOf('ci_weak') < 0) info.issues.push('ci_weak');
    var px = Math.round(info.wingLengthPx), err = px < 185 ? 18 : 12;
    info.ciNote = 'Крило на фото дрібне (' + px + ' пікс., для точного КІ потрібно від 300), тому кубітальний індекс орієнтовний: похибка може сягати ' + err + ' %. Сфотографуйте ближче, у повному розмірі камери, або через мікроскоп.';
  }
  function cropImageData(id, b) {
    var w = b.x1 - b.x0, h = b.y1 - b.y0, d = new Uint8ClampedArray(w * h * 4), W = id.width;
    for (var y = 0; y < h; y++) { var s0 = ((b.y0 + y) * W + b.x0) * 4; d.set(id.data.subarray(s0, s0 + w * 4), y * w * 4); }
    return { width: w, height: h, data: d };
  }
  // result.wings = [{ landmarks, landmarksMeasure, raceOk, info, box }] — у координатах усього фото, зліва направо, згори вниз.
  var CAND_TXT = {
    too_small: 'Точки не знайшлися: крило на фото дрібне (близько {px} пікс.), і тонкі жилки на такому знімку зливаються або зникають у відблиску. Потрібно від 250 пікс., для надійного КІ від 300. Сфотографуйте ближче, у повному розмірі, без месенджера.',
    unclear_wing: 'Схоже на крило, але жилки не читаються: відблиски, вода, розмитість або крило зігнуте. Світло знизу на просвіт, сухе скло.',
    stuck_together: 'Кілька крил злиплися в одну пляму (наприклад, переднє й заднє). Розкладіть крила окремо одне від одного.'
  };
  // Для паралельної обробки (4.2.0): сайт може роздати ділянки по Web Worker-ах.
  //   var plan = BMAuto.manyPlan(imageData)            // [{cx, cy, ang, len, wid, a}] — ділянки-кандидати
  //   BMAuto.manyOne(imageData, plan[i]) -> Promise(r)  // у кожному воркері; r = результат крила або null; plan[i].wingLike оновлюється
  //   BMAuto.manyFinish(plan, results)                 // results[i] = { r, wingLike } у тому самому порядку → те саме, що detectMany
  function manyPlan(imageData, opts) { opts = opts || {}; return wingCands(toGray(imageData), opts.maxWings || 60).map(function (c) { return { cx: c.cx, cy: c.cy, ang: c.ang, len: c.len, wid: c.wid, a: c.a, memb: !!c.memb, shapeWing: !!c.shapeWing, onSlide: !!c.onSlide, slideMed: c.slideMed || 0, primary: !!c.primary, touch: c.touch || 0 }; }); }
  function manyOne(imageData, cd, opts) {
    opts = opts || {}; var sub = {}; for (var k in opts) if (k !== 'onProgress' && k !== 'maxWings') sub[k] = opts[k];
    return ready().then(function () {
      if (cd.len < 60) return Promise.resolve(null);
      if (cd.len < 120) return smallOnly(imageData, cd, sub);
      return rotDetect(imageData, cd, sub).then(function (r) {
        if (r) { var xs = r.landmarks.filter(Boolean); r.box = [Math.min.apply(null, xs.map(function (p) { return p[0]; })), Math.min.apply(null, xs.map(function (p) { return p[1]; })), Math.max.apply(null, xs.map(function (p) { return p[0]; })), Math.max.apply(null, xs.map(function (p) { return p[1]; }))].map(Math.round); }
        return r;
      });
    }).then(function (r) { return { r: r, wingLike: !!cd.wingLike, approx: cd.approx || null, deep: !r && !!cd.deep }; });
  }
  function manyFinishApi(plan, results, t0) {
    var out = []; plan.forEach(function (c, i) { var x = results[i] || {}; c.wingLike = !!x.wingLike; c.approx = x.approx || null; c.deep = !!x.deep; if (x.r) out.push(x.r); });
    return manyFinish(plan, out, t0 || Date.now(), null);
  }
  function manyFinish(cands, out, t0, prog) {
        var boxes = cands;
        // одне крило могло потрапити у дві області: лишаємо те, де більше точок і кращий код
        var cen = function (w) { var x = 0, y = 0, n = 0; w.landmarks.forEach(function (p) { if (p) { x += p[0]; y += p[1]; n++; } }); return [x / n, y / n]; };
        var span = function (w) { var L = w.landmarks; return L[16] && L[18] ? Math.hypot(L[18][0] - L[16][0], L[18][1] - L[16][1]) : 0; };
        var rank = { ok: 3, partial: 2, uncertain: 1 }, keep = [];
        out.sort(function (a, b) { return (rank[b.info.code] || 0) - (rank[a.info.code] || 0); }).forEach(function (w) {
          var c = cen(w), sp = span(w) || 100;
          if (!keep.some(function (q) { var d = cen(q); return Math.hypot(c[0] - d[0], c[1] - d[1]) < 0.3 * sp; })) keep.push(w);
        });
        keep.sort(function (a, b) { var ca = cen(a), cb = cen(b), row = 0.5 * (span(a) || 100); return Math.abs(ca[1] - cb[1]) > row ? ca[1] - cb[1] : ca[0] - cb[0]; });
        if (prog) { try { prog('wing', 1, boxes.length, boxes.length); } catch (e) { /* */ } }
        keep.forEach(quality);
        var mi = { regions: boxes.length, wingsFound: keep.length, ms: Date.now() - t0, version: VERSION };
        // Усі ділянки-кандидати з поясненням (4.2.0): щоб сайт міг показати кожне крило на скельці — виміряне чи ні й чому.
        // Повернута рамка: 4 кути в координатах фото. status: measured (точки є), not_measurable (схоже на крило, точок немає), other.
        // кожне виміряне крило належить рівно одній ділянці — найближчій за центром (сусідні крила на скельці не отримують чужий статус)
        // власник — ділянка, у повернуту рамку якої потрапляє найбільше точок крила (за рівності — довша)
        var inBox = function (c, p) { var dx = p[0] - c.cx, dy = p[1] - c.cy, a = dx * Math.cos(c.ang) + dy * Math.sin(c.ang), b = -dx * Math.sin(c.ang) + dy * Math.cos(c.ang); return Math.abs(a) <= 0.6 * c.len && Math.abs(b) <= 0.75 * Math.max(c.wid, 0.25 * c.len); };
        var owner = keep.map(function (w) { var L = w.landmarks.filter(Boolean), bi = -1, bn = 0, sp0 = 1.8 * (span(w) || 100); // за рівності — рамка, найближча за розміром до крила (не все скельце)
          cands.forEach(function (c, ci) { var n = L.filter(function (p) { return inBox(c, p); }).length; if (n > bn || (n === bn && n > 0 && Math.abs(Math.log(c.len / sp0)) < Math.abs(Math.log(cands[bi].len / sp0)))) { bn = n; bi = ci; } }); return bn >= 10 ? bi : -1; });
        // частина вже виміряного крила (центр усередині рамки його точок) — не окреме крило
        var partOf = function (c) { return keep.some(function (w) { var L = w.landmarks.filter(Boolean), xs = L.map(function (p) { return p[0]; }), ys = L.map(function (p) { return p[1]; });
          var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys), mx = 0.1 * (x1 - x0), my = 0.1 * (y1 - y0);
          return c.cx >= x0 - mx && c.cx <= x1 + mx && c.cy >= y0 - my && c.cy <= y1 + my; }); };
        var wl = cands.filter(function (c) { return c.wingLike; }).map(function (c) { return c.len; }).sort(function (a, b) { return a - b; }), medL = wl.length ? wl[wl.length >> 1] : 0;
        mi.candidates = cands.map(function (c, ci) {
          var u = [Math.cos(c.ang), Math.sin(c.ang)], v = [-u[1], u[0]], hl = c.len / 2, hw = c.wid / 2;
          var poly = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (q) { return [Math.round(c.cx + q[0] * hl * u[0] + q[1] * hw * v[0]), Math.round(c.cy + q[0] * hl * u[1] + q[1] * hw * v[1])]; });
          var oi = owner.indexOf(ci), m = oi >= 0 ? keep[oi] : null;
          // ділянка, що вдвічі довша за звичайне крило на цьому скельці, — кілька злиплих крил
          var stuck = !m && c.wingLike && !partOf(c) && wl.length >= 3 && c.len > 2 * medL;
          var r = { poly: poly, angleDeg: Math.round(c.ang * 180 / Math.PI), lengthPx: Math.round(c.len),
            status: m ? 'measured' : c.wingLike && !partOf(c) ? 'not_measurable' : 'other', code: m ? m.info.code : null,
            reasonCode: m ? null : c.wingLike && !partOf(c) ? (stuck ? 'stuck_together' : c.len < 250 ? 'too_small' : 'unclear_wing') : null };
          r.reasonText = r.reasonCode ? CAND_TXT[r.reasonCode].replace('{px}', r.lengthPx) : null;
          if (!m && r.status === 'not_measurable' && c.approx) r.approxLandmarks = c.approx; // 4.4.0: орієнтовні точки для ручного виправлення
          if (!m && c.deep) r.deep = true; // 4.4.1: швидкий прохід пропустив шаблони; manyOne(…, {thorough: true}) дошукає (~10–20 с)
          return r;
        });
        mi.notMeasured = mi.candidates.filter(function (c) { return c.status === 'not_measurable'; }).length;
        // Сталі номери (4.2.0): крила (виміряні й невиміряні) нумеруються рядами згори вниз, у ряду зліва направо: К1, К2… (kind 'wing', n).
        // Ряд — центри, що відрізняються по вертикалі від ПЕРШОГО центру ряду менше ніж на половину медіанної висоти рамки (вертикальний розмах poly). Те саме фото й та сама версія дають ті самі номери.
        // Нова версія може знайти більше крил: збережені номери зіставляти за центром (cx, cy) — те саме крило, якщо центри ближчі за половину lengthPx.
        (function () {
          var W = mi.candidates.filter(function (c) { return c.status !== 'other'; });
          W.forEach(function (c) { var xs = c.poly.map(function (p) { return p[0]; }), ys = c.poly.map(function (p) { return p[1]; });
            c.cx = Math.round((Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2); c.cy = Math.round((Math.min.apply(null, ys) + Math.max.apply(null, ys)) / 2); c.hgt = Math.max.apply(null, ys) - Math.min.apply(null, ys); });
          var hs = W.map(function (c) { return c.hgt; }).sort(function (a, b) { return a - b; }), tol = hs.length ? 0.5 * hs[hs.length >> 1] : 0;
          W.sort(function (a, b) { return a.cy - b.cy || a.cx - b.cx; });
          var rows = []; W.forEach(function (c) { var r = rows[rows.length - 1]; if (r && Math.abs(c.cy - r.y) < tol) { r.items.push(c); } else rows.push({ y: c.cy, items: [c] }); });
          var n = 0; rows.forEach(function (r, ri) { r.items.sort(function (a, b) { return a.cx - b.cx; }).forEach(function (c) { c.n = ++n; c.kind = 'wing'; c.label = 'К' + n; c.row = ri + 1; delete c.hgt; }); });
          mi.candidates.sort(function (a, b) { return (a.n || 1e9) - (b.n || 1e9); });
          // виміряним крилам — той самий номер
          keep.forEach(function (w) { var L = w.landmarks.filter(Boolean), x = 0, y = 0; L.forEach(function (p) { x += p[0] / L.length; y += p[1] / L.length; });
            var best = null; W.forEach(function (c) { var d = Math.hypot(c.cx - x, c.cy - y); if (c.status === 'measured' && (!best || d < best.d)) best = { c: c, d: d }; });
            if (best) { w.n = best.c.n; w.label = best.c.label; } });
          mi.numbering = { rule: 'rows_top_down_left_right', version: VERSION };
        })(); mi.wingLikeNotMeasured = cands.filter(function (c) { return c.wingLike; }).length; if (mi.wingLikeNotMeasured) { var tmp = {}; wingLikeReason(tmp, cands); mi.reasonCode = tmp.reasonCode; mi.reasonText = tmp.reasonText; }
        // 4.5.0: позначка «враховано в середнє». Крило з точками, форма 19 точок якого (Прокруст, поворот і дзеркало дозволені) відходить від
        // спільної форми крил цього фото більш ніж у 2 рази від медіани, — «сумнівне» (countReason 'shape'): у середнє не йде, сайт може повернути
        // вручну. Порівнюється лише форма; за значенням індексу крило не відкидається. Потрібно від 6 крил з усіма 19 точками.
        (function () {
          var full = keep.filter(function (w) { return w.landmarks.every(Boolean); });
          keep.forEach(function (w) { w.info.counted = true; w.info.countReason = null; });
          if (full.length >= 6) {
            var nz = function (L) { var mx = 0, my = 0; L.forEach(function (p) { mx += p[0] / 19; my += p[1] / 19; }); var a = L.map(function (p) { return [p[0] - mx, p[1] - my]; }), ss = 0; a.forEach(function (q) { ss += q[0] * q[0] + q[1] * q[1]; }); ss = Math.sqrt(ss); return a.map(function (q) { return [q[0] / ss, q[1] / ss]; }); };
            var fit = function (X, R) { var best = null; [1, -1].forEach(function (m) { var p = 0, q = 0; X.forEach(function (x, k) { var xx = m * x[0]; p += xx * R[k][0] + x[1] * R[k][1]; q += xx * R[k][1] - x[1] * R[k][0]; });
              var t = Math.atan2(q, p), c = Math.cos(t), s2 = Math.sin(t), Y = X.map(function (x) { var xx = m * x[0]; return [xx * c - x[1] * s2, xx * s2 + x[1] * c]; }), d = 0; Y.forEach(function (y, k) { d += Math.pow(y[0] - R[k][0], 2) + Math.pow(y[1] - R[k][1], 2); }); if (!best || d < best.d) best = { d: d, Y: Y }; }); return best; };
            var X = full.map(function (w) { return nz(w.landmarks); }), R = X[0];
            for (var it = 0; it < 4; it++) { var A = X.map(function (x) { return fit(x, R).Y; }); R = R.map(function (_, k) { var xs = A.map(function (y) { return y[k][0]; }).sort(function (a, b) { return a - b; }), ys = A.map(function (y) { return y[k][1]; }).sort(function (a, b) { return a - b; }); return [xs[xs.length >> 1], ys[ys.length >> 1]]; }); R = nz(R); }
            var D = X.map(function (x) { return Math.sqrt(fit(x, R).d); }), Ds = D.slice().sort(function (a, b) { return a - b; }), md = Ds[Ds.length >> 1];
            full.forEach(function (w, i) { w.info.shapeRatio = +(D[i] / md).toFixed(2); if (D[i] > 2 * md) { w.info.counted = false; w.info.countReason = 'shape'; } });
          }
          mi.counted = keep.filter(function (w) { return w.info.counted; }).length;
          if (mi.candidates) mi.candidates.forEach(function (c) { if (c.status !== 'measured') return; var w = keep.filter(function (q) { return q.n === c.n; })[0]; if (w) { c.counted = w.info.counted; c.countReason = w.info.countReason; } });
        })();
        return { wings: keep, info: mi };
      }
  function detectMany(imageData, opts) {
    opts = opts || {};
    return ready().then(function () {
      var t0 = Date.now(), g0 = toGray(imageData), cands = wingCands(g0, opts.maxWings || 60), out = [], i = 0;
      var prog = typeof opts.onProgress === 'function' ? opts.onProgress : null;
      var sub = {}; for (var k in opts) if (k !== 'onProgress' && k !== 'maxWings') sub[k] = opts[k];
      var boxes = cands; // для звіту про кількість ділянок
      function next() {
        if (i >= cands.length) return finish();
        var cd = cands[i++], idx = i;
        if (prog) { try { prog('wing', (idx - 1) / cands.length, idx, cands.length); } catch (e) { /* колбек не має ламати розрахунок */ } }
        // ділянка, що лежить усередині вже знайденого крила, — це частина того самого крила
        if (out.some(function (w) { var c = w.landmarks.filter(Boolean), x = 0, y = 0; c.forEach(function (p) { x += p[0] / c.length; y += p[1] / c.length; }); return w.info.code === 'ok' && Math.hypot(cd.cx - x, cd.cy - y) < 0.35 * (w.info.wingLengthPx || 100); })) return next();
        // ділянка коротша за 120 пікс.: точок там не знайти (імітація: від 150 пікс.), тож лише швидка перевірка мережею, чи це крило (4.2.0, пришвидшення)
        if (cd.len < 60) return next();
        if (cd.len < 120) return smallOnly(imageData, cd, sub).then(function (r) { if (r) out.push(r); return next(); });
        return rotDetect(imageData, cd, sub).then(function (r) {
          if (r) { var xs = r.landmarks.filter(Boolean); r.box = [Math.min.apply(null, xs.map(function (p) { return p[0]; })), Math.min.apply(null, xs.map(function (p) { return p[1]; })), Math.max.apply(null, xs.map(function (p) { return p[0]; })), Math.max.apply(null, xs.map(function (p) { return p[1]; }))].map(Math.round); out.push(r); }
          return next();
        });
      }
      function finish() { return manyFinish(cands, out, t0, prog); }
      return next();
    });
  }

  /* ---------- висновок по сім'ї з кількох крил ---------- */
  // Пороги з власних даних (2342 крила, 258 сімей Nawrocka + Oleksa; перевірка з виключенням сім'ї, 23.12.2026):
  //  OUT = 0,034 — відстань крила до середньої форми решти крил сім'ї (Procrustes, одиничний розмір); 99,5-й процентиль чистих сімей.
  //        Ловить зсув однієї точки на 3 % розміру в 60 % випадків, на 5 % — у 100 %.
  //  TILT = 1,063 — відношення осей афінного розтягу крила відносно решти сім'ї; 99,5-й процентиль.
  //        Фото навскоси під 20° ловить у 59 %, під 25° — у 99 %; під 10–15° — майже ні (2–10 %).
  //  HYB: імовірність гілки за середньою формою < 0,8 або частка крил, що належать до тієї самої гілки, < 0,7.
  //        Чисті сім'ї: позначено 5 % (лише гілки A та O, зокрема syriaca; гілки C та M — 0 %).
  //        Синтетичні змішані сім'ї (половина крил із сім'ї іншої гілки): 96 %; синтетична проміжна форма: 66 %.
  //  ATYP = 26,5 — квадрат відстані Махаланобіса середньої форми до найближчої гілки; 99-й процентиль (чисті сім'ї: 1,2 %).
  var COL = { minFlag: 5, out: 0.034, tilt: 1.063, hybP: 0.8, hybAgree: 0.7, atyp: 26.5 };
  // Поріг ATYP залежить від кількості крил: середнє з кількох крил менш шумне. 99-й процентиль d2 для випадкових n крил
  // відкладеної сім'ї (258 сімей × 3 вибірки, 23.12.2026, thresholds/colony_atyp.py): 1 — 63,1; 2 — 42,3; 3 — 36,7; 4 — 31,7; 5 — 29,8; 7 — 28,4; 10 — 27,0.
  var ATYPN = [[1, 63.1], [2, 42.3], [3, 36.7], [4, 31.7], [5, 29.8], [7, 28.4], [10, 27.0]];
  function atypTh(n) { if (n <= 1) return ATYPN[0][1]; for (var i = 1; i < ATYPN.length; i++) if (n <= ATYPN[i][0]) { var a = ATYPN[i - 1], b = ATYPN[i]; return a[1] + (b[1] - a[1]) * (n - a[0]) / (b[0] - a[0]); } return ATYPN[ATYPN.length - 1][1]; }
  function normS(S) { var n = S.length, mx = 0, my = 0, ss = 0, i; for (i = 0; i < n; i++) { mx += S[i][0] / n; my += S[i][1] / n; }
    var a = S.map(function (p) { return [p[0] - mx, p[1] - my]; }); a.forEach(function (p) { ss += p[0] * p[0] + p[1] * p[1]; }); ss = Math.sqrt(ss);
    return a.map(function (p) { return [p[0] / ss, p[1] / ss]; }); }
  function affStretch(ref, W) { // афінна підгонка ref -> W, відношення сингулярних чисел лінійної частини
    var n = ref.length, M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], R = [[0, 0], [0, 0], [0, 0]], i, j;
    for (i = 0; i < n; i++) { var v = [ref[i][0], ref[i][1], 1]; for (j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) M[j][k] += v[j] * v[k]; R[j][0] += v[j] * W[i][0]; R[j][1] += v[j] * W[i][1]; } }
    var X = solve3(M, R), a = X[0][0], b = X[1][0], c = X[0][1], d = X[1][1]; // x' = a x + b y; y' = c x + d y
    var s1 = a * a + b * b + c * c + d * d, det = Math.abs(a * d - b * c), q = Math.sqrt(Math.max(0, s1 * s1 / 4 - det * det));
    var l1 = Math.sqrt(s1 / 2 + q), l2 = Math.sqrt(Math.max(1e-12, s1 / 2 - q)); return l1 / l2;
  }
  // wings: масив крил; кожне — 19 точок [x, y] (координати для вимірів, null — точки немає) або { landmarks, name }.
  function colony(wings, opts) {
    if (!MODEL) throw new Error('BMAuto: спершу ready()');
    opts = opts || {};
    var W = wings.map(function (w, i) { var L = Array.isArray(w) ? w : (w.landmarksMeasure || w.landmarks); return { i: i, name: (w && w.name) || String(i + 1), L: L }; })
      .filter(function (w, i) { return w.L && w.L.length === 19 && !(opts.skipDoubtful && wings[i] && wings[i].info && wings[i].info.counted === false); }); // 4.5.0: {skipDoubtful: true} — без «сумнівних»
    if (!W.length) throw new Error('BMAuto.colony: немає крил з точками');
    var full = W.filter(function (w) { return w.L.every(function (p) { return p; }); });
    var perWing = W.map(function (w) { return { index: w.i, name: w.name, ci: null, outlier: false, tilted: false, dist: null, stretch: null, lineage: null }; });
    var byI = {}; perWing.forEach(function (p) { byI[p.index] = p; });
    W.forEach(function (w) { byI[w.i].ci = indices(w.L).ci; });
    // 1) крила, що випадають, і фото навскоси — лише якщо повних крил не менше 5
    if (full.length >= COL.minFlag) {
      var ref = MODEL.classifier.ref, A = full.map(function (w) { return unflat(procrustesTo(w.L, ref)); });
      full.forEach(function (w, k) {
        var o = [], j, q; for (q = 0; q < 19; q++) o.push([0, 0]);
        for (j = 0; j < A.length; j++) if (j !== k) for (q = 0; q < 19; q++) { o[q][0] += A[j][q][0]; o[q][1] += A[j][q][1]; }
        o = normS(o); var a = unflat(procrustesTo(A[k], o)), d = 0; for (q = 0; q < 19; q++) d += Math.pow(a[q][0] - o[q][0], 2) + Math.pow(a[q][1] - o[q][1], 2);
        var pw = byI[w.i]; pw.dist = Math.sqrt(d); pw.stretch = affStretch(o, a);
        pw.tilted = pw.stretch > COL.tilt; pw.outlier = !pw.tilted && pw.dist > COL.out;
      });
    }
    // 2) висновок — з крил, що не випадають (якщо таких лишилось хоча б 5; інакше з усіх)
    var used = W.filter(function (w) { var p = byI[w.i]; return !(p.outlier || p.tilted); });
    if (used.length < COL.minFlag) used = W;
    var Ls = used.map(function (w) { return w.L; }), cls = classify(Ls, opts), clsX = classify(Ls, { exact: true });
    // 3) гілка кожного крила окремо (повні крила)
    var cnt = {}, nf = 0;
    used.forEach(function (w) { if (!w.L.every(function (p) { return p; })) return; var t = post(MODEL.classifier.lineage, feats(w.L))[0].name; byI[w.i].lineage = t; cnt[t] = (cnt[t] || 0) + 1; nf++; });
    var top = cls.lineage[0], agree = nf ? (cnt[top.name] || 0) / nf : null;
    var minD2 = Math.min.apply(null, clsX.lineage.map(function (o) { return o.d2; }));
    var flags = [], notes = [];
    var hybrid = top.p < COL.hybP || (agree !== null && nf >= COL.minFlag && agree < COL.hybAgree);
    if (hybrid) { flags.push('possible_hybrid');
      notes.push('Можлива помісь: ' + (agree !== null && agree < COL.hybAgree ? 'крила сім\'ї належать до різних гілок (' + Object.keys(cnt).map(function (k) { return k + ' — ' + cnt[k]; }).join(', ') + ')' : 'середня форма крила між гілками (' + top.name + ' ' + Math.round(top.p * 100) + ' %)') + '.'); }
    // однакові крила (те саме фото кілька разів) — не незалежні: для порогу рахуємо лише різні
    var seen = {}, nDist = 0; used.forEach(function (w) { var k = w.L.map(function (p) { return p ? Math.round(p[0] * 10) + ',' + Math.round(p[1] * 10) : '-'; }).join(';'); if (!seen[k]) { seen[k] = 1; nDist++; } });
    if (nDist < used.length) { flags.push('duplicates'); notes.push('Однакових крил: ' + (used.length - nDist) + ' (те саме фото кілька разів?). Для висновку потрібні різні крила сім\'ї.'); }
    var atTh = atypTh(nDist);
    if (minD2 > atTh) { flags.push('atypical'); notes.push('Форма крил сім\'ї не схожа на жодну расу з еталонної бази: можлива місцева форма або помісь.'); }
    var nOut = perWing.filter(function (p) { return p.outlier; }).length, nTilt = perWing.filter(function (p) { return p.tilted; }).length;
    if (nOut) { flags.push('outliers'); notes.push('Крил, що відрізняються від решти сім\'ї: ' + nOut + ' (не враховано). Перевірте точки або чи це крило з тієї самої сім\'ї.'); }
    if (nTilt) { flags.push('tilted'); notes.push('Схоже, ' + nTilt + ' фото знято навскоси (крило розтягнуте в одному напрямку) — не враховано. Кладіть крило рівно під об\'єктив.'); }
    if (full.length < COL.minFlag) notes.push('Менше 5 повних крил: крила, що випадають, і фото навскоси не перевірялись.');
    if (used.length < 10) { flags.push('few_wings'); notes.push('Для висновку по сім\'ї бажано 10–20 крил (зараз ' + used.length + ').'); }
    // назви — за порогами BeeMorf: гілка >= 0,6 для сім'ї; підвид >= 0,7 для середнього з >= 10 крил; не при можливій помісі
    var lineageName = !hybrid && top.p >= 0.6 ? top.name : null, s0 = cls.subspecies[0];
    var subName = lineageName && used.length >= 10 && s0.p >= 0.7 && s0.name !== 'macedonica' ? s0.name : null;
    var cis = used.map(function (w) { return byI[w.i].ci; }).filter(function (v) { return v != null; }), ciS = null;
    if (cis.length) { var m = cis.reduce(function (a, b) { return a + b; }, 0) / cis.length, sd = cis.length > 1 ? Math.sqrt(cis.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / (cis.length - 1)) : null;
      ciS = { mean: m, sd: sd, se: sd !== null ? sd / Math.sqrt(cis.length) : null, n: cis.length, min: Math.min.apply(null, cis), max: Math.max.apply(null, cis) }; }
    return { n: W.length, used: used.length, usedIdx: used.map(function (w) { return w.i; }), lineage: lineageName, subspecies: subName,
      classification: cls, lineageAgree: agree, lineageCounts: cnt, d2: minD2, ci: ciS, flags: flags, notes: notes, wings: perWing,
      thresholds: COL, atypThreshold: atTh, version: VERSION };
  }
  function analyze(imageData) {
    return detect(imageData).then(function (r) {
      if (!(r.landmarks && r.raceOk)) return r;
      var LM = r.landmarksMeasure || r.landmarks; // для вимірів — точки після виправлення пропорцій кадру
      var go = function () { r.indices = indices(LM); r.classification = classify(LM); return r; };
      return r.landmarks.some(function (p) { return !p; }) ? refReady().then(go) : go();
    });
  }

  var api = global.BMAuto || {};
  api._nn = { sd: function (p) { return shapeDist(p); }, fix: function (p) { return shapeFix(p); }, ready: nnReady, detect: function (imageData) { return ready().then(nnReady).then(function () { return nnDetect(toGray(imageData)); }); } };
  api.version = VERSION; api.versions = versions;
  // Точки для вимірів: якщо кадр мав неправильні пропорції (info.aspectFix), переводимо точки зображення в виправлені координати.
  // Потрібно, коли користувач пересунув точки на зображенні: індекси й расу рахувати з toMeasure(L, info).
  api.toMeasure = function (L, info) { var a = info && info.aspectFix; if (!a) return L;
    var fx = a.axis === 'x' ? 1 / a.factor : 1, fy = a.axis === 'y' ? 1 / a.factor : 1;
    return L.map(function (p) { return p ? [(p[0] + 0.5) * fx - 0.5, (p[1] + 0.5) * fy - 0.5] : null; }); };
  api._diag = function (imageData) { return ready().then(nnReady).then(function () { var g0 = toGray(imageData); return diagMetrics(g0, nnDetect(g0)); }); };
  api._cirRefine = function (id, P) { return ready().then(smallReady).then(function () { return cirRefine(toGray(id), P); }); }; api._uncl = UNCL; api._smacc = SMACC; api._smallDetect = function (id, cd) { return ready().then(smallReady).then(function () { return smallDetect(toGray(id), cd); }); }; api.manyPlan = manyPlan; api.manyOne = manyOne; api.manyFinish = manyFinishApi; api.refReady = refReady; api._sub = function (keep) { return subsetModel(keep); };
  api._smallReady = function () { return smallReady(); }; api._smallForward = function (i) { return smallForward(i); };
  api._wingCands = function (id) { return ready().then(function () { return wingCands(toGray(id), 60); }); }; api._rotDetect = function (id, cd, o) { return ready().then(function () { return rotDetect(id, cd, o || {}); }); };
  api._rotCrop = function (id, cd, a) { return rotCrop(id, cd, a); };
  api.ready = ready; api.detect = detect; api.indices = indices; api.classify = classify; api.analyze = analyze; api.colony = colony; api.detectMany = detectMany;
  // для діаграми канонічних змінних на сайті
  api.features = function (Ls) { if (typeof Ls[0][0] === 'number') Ls = [Ls]; return Ls.map(function (L) { return Array.prototype.slice.call(feats(L)); }); };
  api.classifier = function () { return MODEL ? MODEL.classifier : null; };
  api._refineCI = function (id, P) { return ready().then(function () { return refineCI(toGray(id), P); }); }; // для перевірки
  global.BMAuto = api;
})(typeof window !== 'undefined' ? window : globalThis);
