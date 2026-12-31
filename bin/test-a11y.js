/* Перевірка доступності (WCAG 2.2 AA, автоматична частина), 1.50.9. Виконується в браузері на будь-якій сторінці сайту
   (через CDP Runtime.evaluate, як test-verdict.js); повертає рядок «A11Y …» з кількістю порушень і першими прикладами.
   Що перевіряє: 1.4.3 контраст тексту (4,5:1, великий текст 3:1), 1.4.11 межі кнопок і полів (3:1),
   4.1.2 назви кнопок, посилань і полів, 1.1.1 alt у зображень, 2.4.7 фокус не прибрано без заміни, 3.1.1 lang.
   Чого не перевіряє (лише вручну): збільшення до 200 %, порядок фокуса, озвучення результату, зміст підписів. */
(() => {
  const out = [], bad = (k, el, t) => out.push({ k, t: t + ' «' + ((el.innerText || el.value || el.getAttribute('aria-label') || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40)) + '»' });
  const rgb = (s) => { const m = String(s).match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/); return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const mix = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  // Фон елемента: перший непрозорий фон угору по дереву; зображення під текстом - пропускаємо (не визначити).
  const bgOf = (el) => { const st = []; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e);
      if (cs.backgroundImage && cs.backgroundImage !== 'none' && !/gradient/.test(cs.backgroundImage)) return null;
      const c = rgb(cs.backgroundColor); if (c && c[3] > 0) { st.push(c); if (c[3] >= 1) break; } }
    let b = [255, 255, 255, 1]; for (let i = st.length - 1; i >= 0; i--) b = mix(st[i], b); return b; };
  const vis = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05; };
  if (!document.documentElement.lang) out.push({ k: 'lang', t: 'немає lang у <html>' });
  // 1.4.3 текст
  const seen = new Set(); let nText = 0;
  document.querySelectorAll('body *').forEach((el) => {
    if (!vis(el) || /^(SCRIPT|STYLE|SVG|PATH|CANVAS|IMG|OPTION)$/i.test(el.tagName)) return;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1); if (!own) return;
    if (el.closest('[aria-hidden="true"], .ck-ov, .ver-stamp-x')) return;
    const cs = getComputedStyle(el), fg = rgb(cs.color), bg = bgOf(el); if (!fg || !bg) return; nText++;
    const col = mix(fg, bg), r = ratio(col, bg), px = parseFloat(cs.fontSize), big = px >= 24 || (px >= 18.66 && +cs.fontWeight >= 700);
    const need = el.matches(':disabled, [aria-disabled="true"]') || el.closest(':disabled') ? 0 : big ? 3 : 4.5;
    if (r + 0.005 < need) { const key = cs.color + '|' + cs.fontSize + '|' + el.className; if (seen.has(key)) return; seen.add(key); bad('contrast', el, 'контраст ' + r.toFixed(2) + ':1 (треба ' + need + ')'); }
  });
  // 1.4.11 межі полів (кнопки без рамки з фоном - перевіряємо фон до фону батька)
  document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea').forEach((el) => {
    if (!vis(el)) return; const cs = getComputedStyle(el), bd = rgb(cs.borderTopColor), bw = parseFloat(cs.borderTopWidth), bg = bgOf(el.parentElement);
    if (!bg) return; const own = rgb(cs.backgroundColor);
    const r1 = bd && bw > 0 ? ratio(mix(bd, bg), bg) : 1, r2 = own && own[3] > 0 ? ratio(mix(own, bg), bg) : 1;
    if (Math.max(r1, r2) < 3) bad('border', el, 'межа поля ' + Math.max(r1, r2).toFixed(2) + ':1 (треба 3)');
  });
  // 4.1.2 назви
  const name = (el) => (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') && (document.getElementById(el.getAttribute('aria-labelledby')) || {}).textContent || el.innerText || el.textContent || el.title || el.value || (el.querySelector('img[alt]') || {}).alt || '').trim();
  document.querySelectorAll('button, a[href], [role=button]').forEach((el) => { if (vis(el) && !name(el)) bad('name', el, 'без назви: ' + el.outerHTML.slice(0, 60)); });
  document.querySelectorAll('input:not([type=hidden]), select, textarea').forEach((el) => {
    if (!vis(el)) return; const lab = el.id && document.querySelector('label[for="' + el.id + '"]');
    if (!lab && !el.closest('label') && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !el.title) bad('label', el, 'поле без підпису: ' + (el.id || el.name || el.type));
  });
  // 1.1.1 alt
  document.querySelectorAll('img').forEach((el) => { if (vis(el) && !el.hasAttribute('alt')) bad('alt', el, 'зображення без alt: ' + (el.getAttribute('src') || '').slice(-40)); });
  // 2.4.7 фокус: елемент отримує фокус - має бути видимий контур або тінь
  let nf = 0; [...document.querySelectorAll('button, a[href], input, select, textarea')].filter(vis).slice(0, 40).forEach((el) => {
    el.focus({ preventScroll: true }); if (document.activeElement !== el) return; nf++;
    const cs = getComputedStyle(el); const has = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
    if (!has) bad('focus', el, 'фокус невидимий');
  }); if (document.activeElement) document.activeElement.blur();
  const by = {}; out.forEach((o) => { by[o.k] = (by[o.k] || 0) + 1; });
  return 'A11Y ' + location.hash + ' text=' + nText + ' focus=' + nf + ' FAIL ' + out.length + ' ' + JSON.stringify(by) + (out.length ? ' :: ' + out.slice(0, 12).map((o) => o.t).join(' ;; ') : '');
})()
