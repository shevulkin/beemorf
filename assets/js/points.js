/*
 * «19 точок на крилі»: фото справжнього крила, точки й виміри поверх нього. Версія 2.0.0.
 * BMPoints.mount(el[, {wing: {...}}])  інтерактивний блок;
 * BMPoints.mini(el[, {wing: {...}}])   мале крило з точками, без номерів і без дій.
 * Щоб поставити інше крило, замініть лише WING (див. README.md). ES5.
 */
(function (root) {
  'use strict';
  var me = document.currentScript, BASE = me && me.src ? me.src.replace(/[^\/]*(\?.*)?$/, '') : '';

  var WING = {
    img: BASE + '../demo/wing-points.webp', // фото: корінь праворуч, товста жилка зверху
    w: 942, h: 348,                         // розмір, у якому подано координати (саме фото вдвічі більше)
    // точки 1-19 у порядку IdentiFly, y згори вниз
    points: [[206, 183], [228, 182], [268, 93], [270, 153], [291, 233], [341, 81], [403, 41], [385, 67], [430, 98], [396, 127],
      [443, 154], [454, 198], [468, 232], [468, 46], [510, 80], [599, 115], [637, 114], [646, 147], [71, 115]],
    tip: [5, 168], base: [872, 54],         // кінчик і корінь, лише для пунктиру довжини
    about: 'Праве переднє крило робочої бджоли, Угорщина, 2018. Раса в джерелі не вказана.',
    link: 'https://doi.org/10.5281/zenodo.7244070', linkText: 'Відкрита база крил, HU-0019-000940-R'
  };

  var D = ['',
    'Нижній кут 3-ї кубітальної комірки з боку кінчика. Сюди спускається жилка від точки 3.',
    'Нижній край 3-ї кубітальної комірки. Звідси вниз іде жилка до точки 5.',
    'Нижня жилка радіальної комірки. Звідси вниз відходить жилка до точки 1.',
    'Низ межі між 2-ю і 3-ю кубітальними комірками. Сюди спускається жилка від точки 6.',
    'Нижній кут дискоїдальної комірки. Тут сходяться жилки від точок 2 і 12.',
    'Нижня жилка радіальної комірки. Звідси вниз відходить жилка до точки 4.',
    'Кінець радіальної комірки з боку кореня, на товстій жилці переднього краю.',
    'Нижній кут радіальної комірки, під точкою 7. Звідси вниз відходить жилка до точки 9.',
    'Низ межі між 1-ю і 2-ю кубітальними комірками. Тут сходяться жилки від точок 8, 10 і 15.',
    'Верхній кут дискоїдальної комірки з боку кореня. Тут сходяться жилки від точок 4, 9 і 11.',
    'Бік дискоїдальної комірки, звернений до кореня. Тут сходяться жилки від точок 10, 12 і 16.',
    'Нижній кут дискоїдальної комірки з боку кореня. Тут сходяться жилки від точок 5, 11 і 13.',
    'Біля нижнього краю крила. Тут жилка від точки 12 сходиться з довгою жилкою від точки 18.',
    'Товста жилка переднього краю. Звідси вниз відходить жилка до точки 15.',
    'Нижній кут 1-ї кубітальної комірки з боку кореня. Тут сходяться жилки від точок 9, 14 і 16.',
    'Середня частина крила ближче до кореня. Тут сходяться жилки від точок 11, 15 і 17.',
    'Поздовжня жилка ближче до кореня. Звідси вниз іде коротка перемичка до точки 18.',
    'Нижня поздовжня жилка, під точкою 17. Звідси жилка йде до точки 13.',
    'Кінець радіальної комірки з боку кінчика крила.'];
  // роль точки у вимірі
  var R = {
    ki: { 1: 'кінець b', 2: 'спільна для a і b', 4: 'кінець a' },
    ds: { 3: 'перпендикуляр', 5: 'з якого боку', 7: 'кінець лінії', 19: 'кінець лінії' },
    ha: { 1: 'нижня відстань', 4: 'нижня відстань', 3: 'верхня відстань', 6: 'верхня відстань' }
  };
  var ORDER = ['ki', 'ds', 'ha', 'le', 'fo'];
  var NAME = { ki: ['Кубітальний', ' індекс'], ds: ['Дискоїдальне', ' зміщення'], ha: ['Гантельний', ' індекс'], le: ['Довжина', ' крила'], fo: ['Форма', ' крила'] };
  // куди зсунути номер від точки, пікселі екрана
  var OFF = [0, [-9, 4], [4, 15], [-2, -7], [10, 10], [10, 11], [-1, -7], [0, -8], [-3, 16], [7, 14], [-7, 14], [-9, 12], [12, 4], [10, 12], [2, -8], [8, -4], [-3, -7], [7, -7], [9, 12], [-10, -1]];
  var CELLS = [[190, 82, 'радіальна'], [462, 74, '1-ша'], [362, 111, '2-га'], [268, 126, '3-тя'], [350, 186, 'дискоїдальна']];
  var NET = [[19, 3], [3, 6], [6, 8], [8, 7], [3, 1], [1, 2], [2, 4], [4, 6], [4, 10], [2, 5], [5, 12], [8, 9], [9, 10], [9, 15], [10, 11], [11, 12], [12, 13], [13, 18], [17, 18], [16, 17], [15, 16], [14, 15], [11, 16], [7, 14], [19, 7]];
  var GOLD = '#d97a00', BLUE = '#0a6f94', INK = '#1a1a1a', SOFT = '#5d564b', UID = 0;

  function dist(a, b) { return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1])); }
  function num(x, k) { return x.toFixed(k).replace('.', ','); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function wingOf(o) { var w = {}, k; for (k in WING) w[k] = WING[k]; if (o && o.wing) for (k in o.wing) w[k] = o.wing[k]; return w; }

  /* Ті самі формули, що в assets/js/wing.js. */
  function calc(W) {
    var P = [null].concat(W.points), L = dist(P[7], P[19]) || 1;
    var u = [(P[19][0] - P[7][0]) / L, (P[19][1] - P[7][1]) / L], q = [u[1], -u[0]];
    if (q[1] < 0) q = [-q[0], -q[1]];
    var v = [P[5][0] - P[3][0], P[5][1] - P[3][1]], al = v[0] * u[0] + v[1] * u[1], ac = v[0] * q[0] + v[1] * q[1];
    return { P: P, q: q, ac: ac, up: (P[19][0] - P[3][0]) * q[0] + (P[19][1] - P[3][1]) * q[1],
      ang: Math.atan2(al, Math.abs(ac)) * 180 / Math.PI, a: dist(P[2], P[4]), b: dist(P[1], P[2]), h: dist(P[1], P[4]) / dist(P[3], P[6]) };
  }

  // 1.48.1: для іншої країни приклади з відомих у світі рас; відсоток за Алпатовим - лише з налаштуванням (як у результаті).
  function intl() { try { return !!(window.BMCountry && window.BMCountry() !== 'UA'); } catch (e) { return false; } }
  function pctOn() { try { return !!(window.BMPct && window.BMPct()); } catch (e) { return false; } }
  function texts(C) {
    var I = intl();
    return {
      ki: { p: [1, 2, 4], w: 'У скільки разів відрізок a (2–4) довший за b (1–2).', y: I ? 'Головний класичний показник раси: у темної лісової бджоли менший, у карніки й італійської більший.' : 'Головний класичний показник раси: у поліської менший, у карпатської більший.',
        v: num(C.a / C.b, 2), x: pctOn() ? ' (за Алпатовим ' + num(100 * C.b / C.a, 0) + '\u00a0%)' : '' },
      ds: { p: [3, 5, 7, 19], w: 'З якого боку від перпендикуляра до лінії 19–7 лежить точка 5: до кінчика «+», до кореня «−».', y: I ? 'У карніки й італійської зазвичай «+», у темної лісової «−».' : 'У карпатської та української зазвичай «+», у поліської «−».',
        v: (C.ang > 0 ? '+' : '−') + num(Math.abs(C.ang), 1) + '°', n: 'Поки попередньо: автоматичне значення у висновок про расу не входить.' },
      ha: { p: [1, 3, 4, 6], w: 'Відстань 1–4 поділити на відстань 3–6.', y: 'Допомагає відрізнити темну лісову бджолу: у неї нижчий за 0,923.',
        v: num(C.h, 2), n: 'Формула попередня, у висновок не входить.' },
      le: { p: [], w: 'Відстань від кореня до кінчика крила, у міліметрах.', y: 'Показує розмір бджоли. Залежить також від комірки стільника й сезону.',
        n: 'Міряють окремо: серед 19 точок кореня й кінчика немає.' },
      fo: { p: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19], w: 'Взаємне розташування всіх 19 точок, без урахування розміру й повороту крила.', y: 'Найточніша ознака за крилом: визначає еволюційну лінію і підвид.' }
    };
  }

  function mount(el, opts) {
    var W = wingOf(opts), C = calc(W), P = C.P, T = texts(C), m = 'ki', p = 2, id = 'bmt' + (++UID), lw = 0;
    el.classList.add('bmt');
    el.innerHTML = '<div class="bmt-nav" role="group" aria-label="Вимір"></div>' +
      '<div class="bmt-g"><div class="bmt-w"><svg role="group" aria-label="Фото переднього крила бджоли з 19 точками. Корінь праворуч, кінчик ліворуч."></svg></div>' +
      '<div class="bmt-s"><div class="bmt-c bmt-ms" aria-live="polite"></div><div class="bmt-c bmt-pt" aria-live="polite"></div></div></div>' +
      '<p class="bmt-form"><b>Форма крила</b> - це взаємне розташування всіх 19 точок разом, без розміру й повороту крила. Сайт порівнює його з еталонними крилами і так визначає лінію: ' + (intl() ? 'наприклад, темна лісова бджола (лінія M) чи карніка й італійська (лінія C)' : 'поліська бджола (лінія M) чи українська й карпатська (лінія C)') + '. <button type="button" class="hd-i" data-hdi="form" aria-label="Докладніше про форму крила">i</button></p>' +
      '<details><summary>Усі 19 точок і джерела</summary><ol>' + D.slice(1).map(function (t, i) {
        var r = roles(i + 1).map(function (x) { return (NAME[x][0] + NAME[x][1]).toLowerCase(); });
        return '<li>' + t + ' <i>' + (r.length ? 'Для чого: ' + r.join(', ') + ' і форма крила.' : 'Для чого: форма крила.') + '</i></li>';
      }).join('') + '</ol><p class="bmt-src">Фото: ' + esc(W.about) + ' <a target="_blank" rel="noopener" href="' + esc(W.link) + '">' + esc(W.linkText) + '</a>. ' +
      'Нумерація і форма: <a target="_blank" rel="noopener" href="https://doi.org/10.1007/s13592-017-0538-y">Nawrocka 2018</a>. ' +
      'Дискоїдальне зміщення: <a target="_blank" rel="noopener" href="https://doi.org/10.1051/apido:2006041">McMullan, Brown 2006</a>.</p></details>';
    var svg = el.querySelector('svg'), nav = el.querySelector('.bmt-nav'), ms = el.querySelector('.bmt-ms'), pt = el.querySelector('.bmt-pt');

    function roles(i) { return ['ki', 'ds', 'ha'].filter(function (x) { return R[x][i]; }); }

    function draw() {
      var cw = svg.clientWidth || 340, small = cw < 520, H = m === 'ki' ? W.h + 32 : W.h, k = W.w / cw, fs = small ? 11 : 13;
      function z(t) { return +(t * k).toFixed(2); }
      function line(a, b, col, w, dash) { return '<line x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '" stroke="' + col + '" stroke-width="' + w + '" stroke-linecap="round"' + (dash ? ' stroke-dasharray="' + dash + '"' : '') + '/>'; }
      function text(x, y, s, size, col, an) { return '<text x="' + x + '" y="' + y + '" font-size="' + size + '" stroke-width="' + (size * .28).toFixed(2) + '" fill="' + col + '" text-anchor="' + (an || 'middle') + '">' + s + '</text>'; }
      svg.setAttribute('viewBox', '0 ' + (-z(4)) + ' ' + W.w + ' ' + (H + z(4)));
      var image = '<image href="' + esc(W.img) + '" width="' + W.w + '" height="' + W.h + '" preserveAspectRatio="none"/>';
      var o = image, lw2 = z(small ? 1.6 : 2), i;
      if (cw >= 640) CELLS.forEach(function (c) { if (m === 'ds' && c[2] !== 'дискоїдальна' || m === 'ha' && c[2] === '3-тя' || m === 'le' || m === 'ki' && c[2] === '3-тя') return; o += text(c[0], c[1], c[2], z(11.5), SOFT); });
      if (m === 'ki') o += line(P[2], P[4], GOLD, lw2) + line(P[1], P[2], BLUE, lw2);
      if (m === 'ds') {
        var f = [P[3][0] + C.q[0] * (C.ac + 22), P[3][1] + C.q[1] * (C.ac + 22)], t = [P[3][0] + C.q[0] * (C.up - 8), P[3][1] + C.q[1] * (C.up - 8)];
        o += line(P[19], P[7], GOLD, lw2) + line(t, f, BLUE, lw2, z(5) + ' ' + z(4)) + line(P[3], P[5], GOLD, lw2) +
          text(P[5][0] - z(10), f[1] + z(8), '+', z(17), GOLD) + text(f[0] + z(10), f[1] + z(8), '−', z(17), BLUE);
      }
      if (m === 'ha') o += line(P[1], P[4], GOLD, lw2) + line(P[3], P[6], BLUE, lw2);
      if (m === 'le') o += line(W.tip, W.base, BLUE, lw2, z(6) + ' ' + z(5));
      if (m === 'fo') NET.forEach(function (e) { o += line(P[e[0]], P[e[1]], GOLD, z(1)); });
      o += text(W.w - z(4), 118 + z(2), 'корінь', z(fs), SOFT, 'end') + text(z(4), W.h - z(4), 'кінчик', z(fs), SOFT, 'start');
      for (i = 1; i < P.length; i++) {
        var on = T[m].p.indexOf(i) >= 0, sel = i === p, f2 = OFF[i];
        if (m === 'ds' && i === 5) f2 = [17, 1]; if (m === 'ds' && i === 4) f2 = [14, 4]; if (m === 'ds' && i === 3) f2 = [-10, 13];
        o += '<g class="pt" data-i="' + i + '" tabindex="0" role="button" aria-label="Точка ' + i + '"><circle class="ring" cx="' + P[i][0] + '" cy="' + P[i][1] + '" r="' + z(small ? 6 : 8) + '" fill="transparent" stroke="' + (sel ? INK : 'none') + '" stroke-width="' + z(1.3) + '"/>' +
          '<circle cx="' + P[i][0] + '" cy="' + P[i][1] + '" r="' + z((on ? 2.6 : 1.9) + (sel ? .7 : 0) + (small ? 0 : .6)) + '" fill="' + (on ? GOLD : INK) + '" stroke="#fff" stroke-width="' + z(.8) + '"/>' +
          text(P[i][0] + z(f2[0]), P[i][1] + z(f2[1]), i, z(fs), on || sel ? INK : SOFT) + '</g>';
      }
      if (m === 'ki') {
        // збільшення: відрізки a і b на телефоні інакше завбільшки з точку
        var bx = 596, by = 216, bw = W.w - bx - 3, bh = H - by - 3, s = 3.5, cx = (P[1][0] + P[4][0]) / 2, cy = (P[1][1] + P[4][1]) / 2 + (small ? 5 : 1);
        var g = function (q) { return [+(bx + bw / 2 + (q[0] - cx) * s).toFixed(1), +(by + bh / 2 + (q[1] - cy) * s).toFixed(1)]; }, A = g(P[1]), B = g(P[2]), E = g(P[4]);
        var sw = bw / s, sh = bh / s;
        o += '<rect x="' + (cx - sw / 2) + '" y="' + (cy - sh / 2) + '" width="' + sw + '" height="' + sh + '" rx="4" fill="none" stroke="' + SOFT + '" stroke-width="' + z(.8) + '"/>' +
          '<clipPath id="' + id + 'c"><rect x="' + bx + '" y="' + by + '" width="' + bw + '" height="' + bh + '" rx="12"/></clipPath><g clip-path="url(#' + id + 'c)"><rect x="' + bx + '" y="' + by + '" width="' + bw + '" height="' + bh + '" fill="#fff"/>' +
          '<g transform="translate(' + (bx + bw / 2 - cx * s) + ' ' + (by + bh / 2 - cy * s) + ') scale(' + s + ')">' + image + '</g></g>' +
          '<rect x="' + bx + '" y="' + by + '" width="' + bw + '" height="' + bh + '" rx="12" fill="none" stroke="' + SOFT + '" stroke-width="' + z(.8) + '"/>' +
          line(B, E, GOLD, z(2)) + line(A, B, BLUE, z(2)) +
          [A, B, E].map(function (q) { return '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="' + z(3) + '" fill="' + GOLD + '" stroke="#fff" stroke-width="' + z(.8) + '"/>'; }).join('') +
          text(A[0] - z(9), A[1] + z(4), 1, z(fs), INK) + text(B[0] + z(1), B[1] + z(14), 2, z(fs), INK) + text(E[0] + z(10), E[1] + z(2), 4, z(fs), INK) +
          text((A[0] + B[0]) / 2, A[1] - z(5), 'b', z(fs + 3), BLUE) + text((B[0] + E[0]) / 2 + z(8), (B[1] + E[1]) / 2 + z(10), 'a', z(fs + 3), GOLD);
      }
      svg.innerHTML = o;
    }

    function show() {
      nav.innerHTML = ORDER.map(function (x) { return '<button type="button" data-m="' + x + '" aria-pressed="' + (x === m) + '">' + NAME[x][0] + '<i>' + NAME[x][1] + '</i></button>'; }).join('');
      var e = T[m], r = roles(p);
      ms.innerHTML = '<h3>' + NAME[m][0] + NAME[m][1] + '</h3><p>' + e.w + ' ' + e.y + '</p>' + (e.v ? '<p class="f">На цьому крилі <b>' + e.v + '</b>' + (e.x || '') + '</p>' : '') + (e.n ? '<p class="n">' + e.n + '</p>' : '');
      pt.innerHTML = '<div class="h"><h3>Точка ' + p + '</h3><span><button type="button" data-go="-1" aria-label="Попередня точка">‹</button><button type="button" data-go="1" aria-label="Наступна точка">›</button></span></div><p>' + D[p] + '</p>' +
        (r.length ? '<div class="r">' + r.map(function (x) { return '<button type="button" data-m="' + x + '" aria-pressed="' + (x === m) + '">' + NAME[x][0] + NAME[x][1] + ': ' + R[x][p] + '</button>'; }).join('') + '</div>' : '<p class="n">В індекси не входить, потрібна для форми крила.</p>');
      draw();
    }
    function focus(e) { if (e) try { e.focus({ preventScroll: true }); } catch (x) { e.focus(); } }

    el.addEventListener('click', function (e) {
      var b = e.target; while (b && b !== el && b.nodeName !== 'BUTTON') b = b.parentNode;
      if (b && b !== el) {
        var go = b.getAttribute('data-go'), mm = b.getAttribute('data-m');
        if (mm) { var inNav = nav.contains(b); m = mm; show(); focus((inNav ? nav : pt).querySelector('[data-m="' + mm + '"]')); }
        else if (go) { p = (p - 1 + (+go) + 19) % 19 + 1; show(); focus(pt.querySelector('[data-go="' + go + '"]')); }
        return;
      }
      if (!svg.contains(e.target)) return;
      // найближча точка до дотику: на телефоні точки дрібні
      var c = svg.getBoundingClientRect(), v = svg.viewBox.baseVal, x = (e.clientX - c.left) * v.width / c.width + v.x, y = (e.clientY - c.top) * v.height / c.height + v.y, g = 0, h = 1e9, i, d;
      for (i = 1; i < P.length; i++) { d = dist(P[i], [x, y]); if (d < h) { h = d; g = i; } }
      if (h < 26 * v.width / c.width) { p = g; show(); }
    });
    svg.addEventListener('keydown', function (e) {
      var g = e.target, i = g.getAttribute && g.getAttribute('data-i');
      if (i && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); p = +i; show(); focus(svg.querySelector('[data-i="' + i + '"]')); }
    });
    function fit() {
      // за шириною самого блока, а не екрана: у вікні 720 пікселів і на ноутбуці потрібна одна колонка
      var w = el.clientWidth; if (!w) return;
      el.classList.toggle('bmt-1', w < 780); el.classList.toggle('bmt-xs', w < 480);
      if (svg.clientWidth && svg.clientWidth !== lw) { lw = svg.clientWidth; draw(); } }
    fit(); show();
    if (root.ResizeObserver) new root.ResizeObserver(fit).observe(el);
    else root.addEventListener('resize', function f() { if (document.body.contains(el)) fit(); else root.removeEventListener('resize', f); });
  }

  /* Мале крило для головної: фото, 19 точок і лінії кубітального індексу. Для екранних читачів приховане. */
  function mini(el, opts) {
    var W = wingOf(opts), P = [null].concat(W.points), on = { 1: 1, 2: 1, 4: 1 };
    function l(a, b, c) { return '<line x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '" stroke="' + c + '" stroke-width="5" stroke-linecap="round"/>'; }
    el.classList.add('bmt-mini');
    el.innerHTML = '<svg viewBox="0 0 ' + W.w + ' ' + W.h + '" aria-hidden="true" focusable="false"><image href="' + esc(W.img) + '" width="' + W.w + '" height="' + W.h + '"/>' + l(P[2], P[4], GOLD) + l(P[1], P[2], BLUE) +
      P.slice(1).map(function (p, i) { return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="8" fill="' + (on[i + 1] ? GOLD : INK) + '" stroke="#fff" stroke-width="2.5"/>'; }).join('') + '</svg>';
  }

  root.BMPoints = { version: '2.0.0', mount: mount, mini: mini, WING: WING };
})(window);
