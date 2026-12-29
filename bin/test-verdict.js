/* Наскрізний тест висновку за нормами (1.44.0). Виконується в браузері на сторінці http://localhost/beemorf/?bmtest#/quick
   (наприклад, через CDP Runtime.evaluate); повертає рядок з OK/FAIL. Сімʼя з 25 крил, КІ навколо заданого середнього. */
(() => {
  const D = BMWing.DEMO, out = []; let fail = 0;
  const fam = (ci, ds) => Array.from({ length: 25 }, (_, i) => { const v = ci + ((i % 5) - 2) * 0.02;
    return { id: i + 1, file: 't' + i, st: 'ok', landmarks: D.landmarks.map(p => p.slice()), r: { ci_goetze: v, ci_alpatov: 100 / v, ds_sign: ds, ds_angle: ds * 5 } }; });
  const title = (d) => { const h = document.createElement('div'); h.innerHTML = BMT.hdBox(d, {}); const t = h.querySelector('.hd-top h3'); return t ? t.textContent.trim() : '(немає)'; };
  const check = (n, d, want) => { const t = title(d), ok = want.test(t); if (!ok) fail++; out.push((ok ? 'OK   ' : 'FAIL ') + n + ' = ' + t); };
  check('КІ 2,30 ДЗ+ → українська', fam(2.30, 1), /^Українська$/i);
  check('КІ 2,55 ДЗ+ → карпатська', fam(2.55, 1), /^Карпатська$/i);
  check('КІ 1,70 ДЗ− → поліська', fam(1.70, -1), /^Поліська$/i);
  check('КІ 2,45 ДЗ+ → українська або карпатська', fam(2.45, 1), /^(українська або карпатська|карпатська або українська)$/i);
  check('КІ 2,05 → не відповідає', fam(2.05, 1), /не відповідає/i);
  return out.join(' | ') + ' | FAIL ' + fail;
})()
