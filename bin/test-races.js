/* 1.50.13 (Євген): висновок називає лише раси, які є на графіку поруч. Виконується на сторінці результату (як test-a11y.js). */
(() => {
  const card = document.querySelector('.q-cmp'); if (!card) return 'RACES skip (немає графіка)';
  const names = [...card.querySelectorAll('.cg-n')].map((n) => (n.childNodes[0].textContent || '').trim().toLowerCase()).filter(Boolean);
  const all = ['українська', 'карпатська', 'поліська', 'карніка', 'македонська', 'італійська', 'темна лісова', 'кавказька', 'бакфаст', 'середньоросійська'];
  const txt = [...document.querySelectorAll('.cg-vrd, .q1-h, .q-sum > .hd .hd-top')].map((x) => x.textContent.toLowerCase()).join(' ');
  const bad = all.filter((r) => txt.indexOf(r) >= 0 && names.indexOf(r) < 0);
  const step = /степов/i.test(document.body.innerText);
  return 'RACES graph=' + names.join(',') + ' FAIL ' + (bad.length + (step ? 1 : 0)) + (bad.length ? ' не на графіку: ' + bad.join(',') : '') + (step ? ' слово «степова»' : '');
})()
