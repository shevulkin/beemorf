"use strict";
var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
// @ts-nocheck
(function () {
    'use strict';
    var HTML = "<div class=\"bmt-nav\" id=\"bmt-nav\" role=\"group\" aria-label=\"Вимір\"></div><div class=\"bmt-g\"><div class=\"bmt-w\"><svg id=\"bmt-v\" role=\"group\" aria-label=\"Переднє крило бджоли з 19 точками. Корінь праворуч, кінчик ліворуч.\"></svg></div><div class=\"bmt-s\"><section id=\"bmt-ms\" aria-live=\"polite\"></section><section id=\"bmt-pt\" aria-live=\"polite\"></section></div></div><details><summary>Усі 19 точок списком</summary><ol id=\"bmt-all\"></ol></details><p class=\"bmt-src\">Крило намальовано за справжнім правим крилом робочої бджоли з відкритої бази (Молдова, проба MD-0001; <a target=\"_blank\" rel=\"noopener\" href=\"https://doi.org/10.5281/zenodo.7244070\">Zenodo 7244070</a>, <a target=\"_blank\" rel=\"noopener\" href=\"https://doi.org/10.1093/gigascience/giad019\">Oleksa 2023</a>). Нумерація і форма: <a target=\"_blank\" rel=\"noopener\" href=\"https://doi.org/10.1007/s13592-017-0538-y\">Nawrocka 2018</a>. Дискоїдальне зміщення: <a target=\"_blank\" rel=\"noopener\" href=\"https://doi.org/10.1051/apido:2006041\">McMullan, Brown 2006</a>. Формули: методичка 09 і код BeeMorf.</p>";
    var focus = function (e) { if (e)
        try {
            e.focus({ preventScroll: true });
        }
        catch (x) {
            e.focus();
        } };
    function mount(root) {
        root.classList.add('bmt');
        root.innerHTML = HTML;
        var $ = function (i) { return root.querySelector('#bmt-' + i); };
        // координати точок на зображенні MD-0001
        var P = [0, [422.5, 306.5], [466.5, 310.5], [568.5, 130.5], [560.5, 252.5], [590.5, 422.5], [706.5, 116.5], [822.5, 46.5], [788.5, 94.5], [862.5, 168.5], [812.5, 210.5], [900.5, 280.5], [920.5, 364.5], [956.5, 434.5], [950.5, 64.5], [1042.5, 146.5], [1204.5, 226.5], [1278.5, 236.5], [1290.5, 304.5], [172.5, 160.5]];
        var d = function (a, b) { return Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]); }, n = function (x, k) { return x.toFixed(k).replace('.', ','); };
        // дискоїдальне зміщення: як у wing.js сайту
        var L = d(7, 19), u = [(P[19][0] - P[7][0]) / L, (P[19][1] - P[7][1]) / L], q = [-u[1], u[0]].map(function (t) { return -t; });
        var v5 = [P[5][0] - P[3][0], P[5][1] - P[3][1]], al = v5[0] * u[0] + v5[1] * u[1], ac = v5[0] * q[0] + v5[1] * q[1];
        var ang = Math.atan2(al, Math.abs(ac)) * 180 / Math.PI;
        var up = (P[19][0] - P[3][0]) * q[0] + (P[19][1] - P[3][1]) * q[1];
        var at = function (t) { return [P[3][0] + q[0] * t, P[3][1] + q[1] * t]; };
        var M = {
            ki: { t: 'Кубітальний індекс', p: [1, 2, 4], w: 'Показує, у скільки разів довгий відрізок a (2–4) більший за короткий b (1–2).', y: 'Навіщо: це головний класичний показник раси. У поліської він менший, у карпатської більший.', f: "\u0434\u043E\u0432\u0436\u0438\u043D\u0430 a : \u0434\u043E\u0432\u0436\u0438\u043D\u0430 b<br><b>\u041D\u0430 \u0446\u044C\u043E\u043C\u0443 \u043A\u0440\u0438\u043B\u0456 ".concat(n(d(2, 4) / d(1, 2), 2), "</b>, \u0430\u0431\u043E ").concat(n(100 * d(1, 2) / d(2, 4), 0), " % \u0437\u0430 \u0410\u043B\u043F\u0430\u0442\u043E\u0432\u0438\u043C") },
            ds: { t: 'Дискоїдальне зміщення', p: [3, 5, 7, 19], w: 'Показує, у який бік від перпендикуляра зміщена точка 5: до кінчика крила це «+», до кореня «−».', y: 'Навіщо: у карпатської та української зміщення зазвичай «+», у поліської «−».', f: "\u043B\u0456\u043D\u0456\u044F 19\u20137, \u043F\u0435\u0440\u043F\u0435\u043D\u0434\u0438\u043A\u0443\u043B\u044F\u0440 \u0447\u0435\u0440\u0435\u0437 3, \u0431\u0456\u043A \u0442\u043E\u0447\u043A\u0438 5<br><b>\u041D\u0430 \u0446\u044C\u043E\u043C\u0443 \u043A\u0440\u0438\u043B\u0456 ".concat(ang > 0 ? '+' : '−').concat(n(Math.abs(ang), 1), "\u00B0</b>"), s: 'На сайті поки попередньо: автоматичне значення у висновок про расу не входить.' },
            ha: { t: 'Гантельний індекс', p: [1, 3, 4, 6], w: 'Порівнює ширину 3-ї кубітальної комірки знизу (1–4) і зверху (3–6).', y: 'Навіщо: допомагає відрізнити темну лісову бджолу, у неї він нижчий (до 0,923).', f: "\u0432\u0456\u0434\u0441\u0442\u0430\u043D\u044C 1\u20134 : \u0432\u0456\u0434\u0441\u0442\u0430\u043D\u044C 3\u20136<br><b>\u041D\u0430 \u0446\u044C\u043E\u043C\u0443 \u043A\u0440\u0438\u043B\u0456 ".concat(n(d(1, 4) / d(3, 6), 2), "</b>"), s: 'Формула попередня: джерела по-різному нумерують його точки. У висновок не входить.' },
            le: { t: 'Довжина крила', p: [17, 19], w: 'Справжню довжину міряють від кореня до кінчика крила, у міліметрах (пунктир).', y: 'Навіщо: показує розмір бджоли. Він залежить також від комірки стільника й сезону.', f: 'Між точками 17 і 19 лише частина крила', s: 'За відстанню 17–19 програма перевіряє, чи крило на фото досить велике. Як довжину крила її записувати не можна.' },
            fo: { t: 'Форма, усі 19', p: P.map(function (_, i) { return i; }).slice(1), w: 'Порівнює взаємне розташування всіх 19 точок. Розмір і поворот крила не враховуються.', y: 'Навіщо: це найточніша ознака за крилом. За нею визначають еволюційну лінію і підвид.', f: 'усі 19 точок разом, після суміщення крил', s: 'З тих самих точок рахується і загальний розмір крила (розмір центроїда).' }
        };
        var D = [0,
            'Нижній кут 3-ї кубітальної комірки з боку кінчика. Сюди спускається жилка від точки 3.',
            'Нижній край 3-ї кубітальної комірки. Звідси вниз іде жилка до точки 5.',
            'Нижня жилка радіальної комірки. Звідси вниз відходить жилка до точки 1.',
            'Низ межі між 2-ю і 3-ю кубітальними комірками. Сюди спускається жилка від точки 6.',
            'Нижній кут дискоїдальної комірки. Тут сходяться жилки від точок 2 і 12.',
            'Нижня жилка радіальної комірки. Звідси вниз відходить жилка до точки 4.',
            'Кінець радіальної комірки з боку кореня, на товстій жилці переднього краю.',
            'Нижній кут радіальної комірки, одразу під точкою 7. Звідси вниз відходить жилка до точки 9.',
            'Низ межі між 1-ю і 2-ю кубітальними комірками. Тут сходяться жилки від точок 8, 10 і 15.',
            'Верхній кут дискоїдальної комірки з боку кореня. Тут сходяться жилки від точок 4, 9 і 11.',
            'Бік дискоїдальної комірки, звернений до кореня. Тут сходяться жилки від точок 10, 12 і 16.',
            'Нижній кут дискоїдальної комірки з боку кореня. Тут сходяться жилки від точок 5, 11 і 13.',
            'Біля нижнього краю крила. Тут жилка від точки 12 сходиться з довгою жилкою від точки 18.',
            'Товста жилка переднього краю. Звідси вниз відходить жилка до точки 15.',
            'Нижній кут 1-ї кубітальної комірки з боку кореня. Тут сходяться жилки від точок 9, 14 і 16.',
            'Середня частина крила ближче до кореня. Тут сходяться жилки від точок 11, 15 і 17.',
            'Поздовжня жилка біля кореня. Звідси вниз іде коротка перемичка до точки 18.',
            'Нижня поздовжня жилка біля кореня, під точкою 17. Звідси жилка йде до точки 13.',
            'Кінець радіальної комірки з боку кінчика крила.'];
        var R = { ki: { 1: 'кінець b', 2: 'спільна для a і b', 4: 'кінець a' }, ds: { 3: 'перпендикуляр', 5: 'з якого боку', 7: 'кінець лінії', 19: 'кінець лінії' }, ha: { 1: 'нижня відстань', 4: 'нижня відстань', 3: 'верхня відстань', 6: 'верхня відстань' }, le: { 17: 'перевірка фото', 19: 'перевірка фото' } };
        // жилки: проміжні точки між вузлами
        var V = [[19, [185, 174], [215, 175], [300, 158], [400, 137], [500, 126], 3], [3, [640, 118], 6], [6, [750, 106], 8], [8, 7], [3, [545, 165], [480, 202], [430, 250], [416, 285], 1], [1, 2], [6, [670, 145], [600, 195], [570, 225], 4], [4, [510, 281], 2], [4, [640, 227], [730, 211], 10], [2, [490, 345], [540, 385], 5], [5, [720, 398], [850, 376], 12], [8, [802, 113], [840, 142], 9], [9, 10], [9, [950, 158], [1015, 153], 15], [10, [822, 235], [835, 258], [865, 272], 11], [11, [900, 310], [910, 340], 12], [12, [935, 400], 13], [13, [1085, 385], [1220, 330], 18], [18, [1400, 270], [1660, 203]], [14, [975, 95], 15], [15, [1130, 180], [1180, 208], 16], [11, [980, 264], [1080, 245], 16], [16, 17], [17, [1400, 212], [1660, 151]], [17, 18], [13, [935, 450], [918, 470]]];
        var T = [[1, [340, 350], [265, 390]], [5, [530, 485], [462, 535]]];
        var c = function (a0) { var a = a0.map(function (e) { return e.length ? e : P[e]; }); var s = 'M' + a[0].join(','); for (var i = 0; i < a.length - 1; i++) {
            var p_1 = a[i - 1] || a[i], x = a[i], y = a[i + 1], z = a[i + 2] || y;
            s += 'C' + __spreadArray([x[0] + (y[0] - p_1[0]) / 6, x[1] + (y[1] - p_1[1]) / 6, y[0] - (z[0] - x[0]) / 6, y[1] - (z[1] - x[1]) / 6], y, true).map(function (t) { return t.toFixed(1); }).join(',');
        } return s; };
        var top = [[22, 285], [38, 228], [100, 168], [185, 118], [300, 70], [450, 37], [600, 27], [760, 24], [822, 30], [960, 50], [1180, 70], [1660, 82]];
        var bot = [[1660, 253], [1390, 350], [1280, 385], [1145, 415], [1010, 455], [918, 474]], lob = [[918, 474], [850, 515], [760, 583], [670, 643], [600, 657], [520, 640], [440, 605], [300, 540], [145, 448], [60, 365], [22, 285]];
        var j = function (a, b) { return c(a) + c(b).replace(/^M/, 'L'); };
        var out = j(top, bot) + c(lob).replace(/^M/, 'L') + 'Z';
        var cos = j([P[19], [180, 133], [215, 100], [300, 70], [450, 37], [600, 27], [760, 24], [822, 30], [960, 50], [1180, 70], [1660, 82]], [[1660, 113], [1200, 105], [1060, 97], [950, 80], [880, 64], [822, 62], [780, 47], [700, 39], [600, 38], [430, 50], [300, 79], [215, 110], [185, 136], P[19]]) + 'Z';
        // куди зсунути номер (у пікселях екрана)
        var O = [0, [-13, 13], [6, 18], [-4, -13], [17, 3], [16, 12], [2, -13], [0, -15], [-3, 18], [11, 16], [-11, 15], [15, 13], [15, 5], [15, 14], [4, -15], [12, -10], [-5, -13], [9, -13], [14, 15], [-15, -5]];
        var W = [[400, 98, 'радіальна'], [912, 122, '1-ша куб.'], [735, 172, '2-га куб.'], [553, 196, '3-тя'], [715, 315, 'дискоїдальна']];
        var m = 'ki', p = 2;
        var ln = function (a, b, col, w, x) {
            if (x === void 0) { x = ''; }
            return "<line x1=\"".concat(a[0], "\" y1=\"").concat(a[1], "\" x2=\"").concat(b[0], "\" y2=\"").concat(b[1], "\" stroke=\"").concat(col, "\" stroke-width=\"").concat(w, "\" stroke-linecap=\"round\" ").concat(x, "/>");
        };
        function draw() {
            var el = $('v'), cw = el.clientWidth || 800, ph = cw < 560, vw = ph ? 1390 : 1660, k = vw / cw;
            el.setAttribute('viewBox', "0 ".concat(-26 * k, " ").concat(vw, " ").concat(670 + 26 * k));
            var G = 'var(--accent,#e08b00)', B = 'var(--bmt-blue)', z = function (t) { return t * k; };
            var tx = function (x, y, s, sz, col, an) {
                if (an === void 0) { an = 'middle'; }
                return "<text x=\"".concat(x, "\" y=\"").concat(y, "\" font-size=\"").concat(z(sz), "\" stroke-width=\"").concat(z(4), "\" fill=\"").concat(col, "\" text-anchor=\"").concat(an, "\">").concat(s, "</text>");
            };
            var o = '';
            if (m == 'ki')
                o = ln(P[2], P[4], G, z(5)) + ln(P[1], P[2], B, z(5)) + tx(ph ? 570 : 525, ph ? 335 : 325, 'a', 17, G) + tx(442, ph ? 270 : 290, 'b', 17, B);
            if (m == 'ds') {
                var f = at(ac + 45), h = at(up - 15);
                o = ln(P[19], P[7], G, z(3)) + ln(h, f, B, z(3), "stroke-dasharray=\"".concat(z(8), " ").concat(z(6), "\"")) + ln(P[3], P[5], G, z(4)) + tx(f[0] + z(14), f[1] + z(14), '−', 22, B) + tx(P[5][0] - z(20), f[1] + z(14), '+', 22, G);
            }
            if (m == 'ha')
                o = ln(P[1], P[4], G, z(5)) + ln(P[3], P[6], B, z(5));
            if (m == 'le')
                o = ln(P[17], P[19], G, z(4)) + ln([22, 285], [vw - z(10), ph ? 205 : 185], B, z(3), "stroke-dasharray=\"".concat(z(9), " ").concat(z(7), "\""));
            if (m == 'fo')
                o = V.filter(function (e) { return !e[e.length - 1].length; }).map(function (e) { return ln(P[e[0]], P[e[e.length - 1]], G, z(2.5)); }).join('') + ln(P[7], P[14], G, z(2.5)) + ln(P[19], P[7], G, z(2.5));
            var cell = c(__spreadArray([3], V[1].slice(1), true)) + c(__spreadArray([6], V[6].slice(1), true)).replace(/^M/, 'L') + c(__spreadArray([4], V[7].slice(1), true)).replace(/^M/, 'L') + 'L' + P[1] + c([1, [416, 285], [430, 250], [480, 202], [545, 165], 3]).replace(/^M/, 'L') + 'Z';
            el.innerHTML = "<path d=\"".concat(out, "\" fill=\"var(--bmt-wing)\" stroke=\"var(--bmt-vein)\" stroke-width=\"3\"/>") +
                (m == 'ki' || m == 'ha' ? "<path d=\"".concat(cell, "\" fill=\"var(--accent,#e08b00)\" opacity=\".18\"/>") : '') +
                "<g fill=\"none\" stroke=\"var(--bmt-vein)\" stroke-width=\"8\" stroke-linecap=\"round\"><path d=\"".concat(V.map(c).join(''), "\"/><path d=\"").concat(T.map(c).join(''), "\" stroke-width=\"5\" opacity=\".55\"/></g><path d=\"").concat(cos, "\" fill=\"var(--bmt-vein)\"/>") +
                (ph ? '' : W.filter(function (e) { return !(e[2][0] == '3' && 'ha ds le'.indexOf(m) >= 0); }).map(function (e) { return "<text x=\"".concat(e[0], "\" y=\"").concat(e[1], "\" font-size=\"").concat(z(13), "\" text-anchor=\"middle\" fill=\"var(--muted,#625d55)\" style=\"stroke:none;font-weight:600\">").concat(e[2], "</text>"); }).join('')) +
                "<g font-size=\"".concat(z(13), "\" fill=\"var(--muted,#625d55)\"><text x=\"").concat(z(4), "\" y=\"620\" style=\"font-weight:600;stroke:none\">\u2190 \u043A\u0456\u043D\u0447\u0438\u043A</text><text x=\"").concat(vw - z(8), "\" y=\"").concat(ph ? 470 : 345, "\" text-anchor=\"end\" style=\"font-weight:600;stroke:none\">\u043A\u043E\u0440\u0456\u043D\u044C \u2192</text></g>") + o +
                P.map(function (e, i) { if (!i)
                    return ''; var on = M[m].p.indexOf(i) >= 0, s = i == p, Q = m == 'ds' && i == 5 ? [-14, -6] : m == 'ds' && i == 3 ? [-13, 17] : O[i]; return "<g class=\"pt\" data-i=\"".concat(i, "\" tabindex=\"0\" role=\"button\" aria-label=\"\u0422\u043E\u0447\u043A\u0430 ").concat(i, "\">").concat(s ? "<circle class=\"ring\" cx=\"".concat(e[0], "\" cy=\"").concat(e[1], "\" r=\"").concat(z(10), "\" fill=\"none\" stroke=\"var(--ink,#1a1a1a)\" stroke-width=\"").concat(z(2.5), "\"/>") : "<circle class=\"ring\" cx=\"".concat(e[0], "\" cy=\"").concat(e[1], "\" r=\"").concat(z(10), "\" fill=\"transparent\"/>"), "<circle cx=\"").concat(e[0], "\" cy=\"").concat(e[1], "\" r=\"").concat(z(on ? 5.5 : ph ? 3 : 4), "\" fill=\"").concat(on ? G : 'var(--ink,#1a1a1a)', "\" stroke=\"var(--card,#fff)\" stroke-width=\"").concat(z(1.5), "\"/>").concat(tx(e[0] + z(Q[0] * (ph ? .85 : 1)), e[1] + z(Q[1]), i, ph ? 13 : 15, on || s ? 'var(--ink,#1a1a1a)' : 'var(--muted,#625d55)'), "</g>"); }).join('');
        }
        var roles = function (i) { return Object.keys(R).filter(function (x) { return R[x][i]; }); };
        function show() {
            $('nav').innerHTML = Object.keys(M).map(function (x) { return "<button type=\"button\" id=\"bmt-m-".concat(x, "\" data-m=\"").concat(x, "\" aria-pressed=\"").concat(x == m, "\">").concat(M[x].t.replace(/( індекс| зміщення| крила|, усі 19)$/, "<i>$1</i>"), "</button>"); }).join('');
            var e = M[m];
            $('ms').innerHTML = "<h3>".concat(e.t, "</h3><p>").concat(e.w, "</p><p>").concat(e.y, "</p><p class=\"f\">").concat(e.f, "</p>").concat(e.s ? "<p class=\"n\">".concat(e.s, "</p>") : '');
            var r = roles(p), only = !r.some(function (x) { return x != 'le'; });
            $('pt').innerHTML = "<div class=\"h\"><h3>\u0422\u043E\u0447\u043A\u0430 ".concat(p, "</h3><span><button type=\"button\" id=\"bmt-prev\" aria-label=\"\u041F\u043E\u043F\u0435\u0440\u0435\u0434\u043D\u044F \u0442\u043E\u0447\u043A\u0430\">\u2039</button><button type=\"button\" id=\"bmt-next\" aria-label=\"\u041D\u0430\u0441\u0442\u0443\u043F\u043D\u0430 \u0442\u043E\u0447\u043A\u0430\">\u203A</button></span></div><p>").concat(D[p], "</p>") +
                (r.length ? "<div class=\"r\">".concat(r.map(function (x) { return "<button type=\"button\" data-m=\"".concat(x, "\" aria-pressed=\"").concat(x == m, "\">").concat(M[x].t, ": ").concat(R[x][p], "</button>"); }).join(''), "</div>") : '') +
                "<p class=\"n\">".concat(only ? 'В жоден індекс окремо не входить. Потрібна для форми крила, разом з усіма 19.' : 'І, як усі 19, потрібна для форми крила.', "</p>");
            draw();
        }
        $('all').innerHTML = D.slice(1).map(function (t, i) { var r = roles(i + 1).filter(function (x) { return x != 'le'; }).map(function (x) { return M[x].t.toLowerCase(); }); return "<li>".concat(t, " <i>\u0414\u043B\u044F \u0447\u043E\u0433\u043E: ").concat(r.length ? r.join(', ') + ', форма' : 'лише форма', ".</i></li>"); }).join('');
        root.addEventListener('click', function (e) {
            var b = e.target.closest('button');
            if (b) {
                var id = b.id.replace('bmt-', '');
                if (b.dataset.m)
                    m = b.dataset.m;
                else if (id == 'prev')
                    p = p > 1 ? p - 1 : 19;
                else if (id == 'next')
                    p = p < 19 ? p + 1 : 1;
                else
                    return;
                show();
                if (id)
                    focus($(id));
                return;
            }
            var s = $('v');
            if (!s.contains(e.target))
                return;
            // найближча точка до дотику
            var o = s.createSVGPoint();
            o.x = e.clientX;
            o.y = e.clientY;
            var t = o.matrixTransform(s.getScreenCTM().inverse());
            var g = 0, h = 1e9;
            P.forEach(function (a, i) { if (i) {
                var x = Math.hypot(a[0] - t.x, a[1] - t.y);
                if (x < h) {
                    h = x;
                    g = i;
                }
            } });
            if (h < 30 * s.viewBox.baseVal.width / s.clientWidth) {
                p = g;
                show();
            }
        });
        $('v').addEventListener('keydown', function (e) { var g = e.target.closest('.pt'); if (g && (e.key == 'Enter' || e.key == ' ')) {
            e.preventDefault();
            p = +g.dataset.i;
            show();
            $('v').querySelector("[data-i=\"".concat(p, "\"]")).focus();
        } });
        show();
        var lw = 0;
        var fit = function () { var v = $('v'); if (!v || !v.clientWidth)
            return; if (v.clientWidth != lw) {
            lw = v.clientWidth;
            draw();
        } };
        if (window.ResizeObserver)
            new window.ResizeObserver(fit).observe($('v'));
        else
            window.addEventListener('resize', function f() { if (!document.body.contains(root))
                window.removeEventListener('resize', f);
            else
                fit(); });
    }
    window.BMPoints = { version: '1.0.0', mount: mount };
})();
