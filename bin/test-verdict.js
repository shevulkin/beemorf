/* Наскрізний тест висновку за нормами (1.44.0, 1.46.0). Виконується в браузері на сторінці http://localhost/beemorf/?bmtest#/quick
   (наприклад, через CDP Runtime.evaluate); повертає рядок з OK/FAIL. Сімʼя з 25 крил, КІ навколо заданого середнього. */
(() => {
  const D = BMWing.DEMO, out = []; let fail = 0;
  const fam = (ci, ds) => Array.from({ length: 25 }, (_, i) => { const v = ci + ((i % 5) - 2) * 0.02;
    return { id: i + 1, file: 't' + i, st: 'ok', landmarks: D.landmarks.map(p => p.slice()), r: { ci_goetze: v, ci_alpatov: 100 / v, ds_sign: ds, ds_angle: ds * 5 } }; });
  const title = (d) => { const h = document.createElement('div'); h.innerHTML = BMT.hdBox(d, {}); const t = h.querySelector('.hd-top h3'); return t ? t.textContent.trim() : '(немає)'; };
  const check = (n, d, want) => { const t = title(d), ok = want.test(t); if (!ok) fail++; out.push((ok ? 'OK   ' : 'FAIL ') + n + ' = ' + t); };
  check('КІ 2,30 ДЗ+ → найближче українська', fam(2.30, 1), /^Найближче: Українська$/i);
  check('КІ 2,55 ДЗ+ → найближче карпатська', fam(2.55, 1), /^Найближче: Карпатська$/i);
  check('КІ 1,70 ДЗ− → найближче поліська', fam(1.70, -1), /^Найближче: Поліська$/i);
  check('КІ 2,45 ДЗ+ → українська або карпатська', fam(2.45, 1), /^Найближче: (українська або карпатська|карпатська або українська)$/i);
  check('КІ 2,05 → найближча інша раса або «не визначаємо»', fam(2.05, 1), /^(Найближче: |Расу не визначаємо)/i);
  // 1.46.0: «Українським нормам не відповідає» більше не пишемо; українські раси - щонайбільше рекомендація.
  const bd = (d) => { const h = document.createElement('div'); h.innerHTML = BMT.hdBox(d, {}); return (h.querySelector('.hd-bd') || {}).textContent || ''; };
  { const t = BMT.hdBox(fam(2.05, 1), {}), b = bd(fam(2.30, 1)), ok = !/не відповідає/i.test(t) && /рекомендація/.test(b); if (!ok) fail++; out.push((ok ? 'OK   ' : 'FAIL ') + 'немає «не відповідає», українська - рекомендація (' + b + ')'); }
  // 1.46.2: менше 10 крил - підвид не називаємо (лише лінія або «не визначаємо»).
  { const f5 = fam(2.05, 1).slice(0, 5), t = title(f5), ok = !/A\. m\./.test(t); if (!ok) fail++; out.push((ok ? 'OK   ' : 'FAIL ') + '5 крил, КІ 2,05 → без підвиду = ' + t); }
  return out.join(' | ') + ' | FAIL ' + fail;
})()
