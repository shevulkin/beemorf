// Автотест правила позначки підсумку: node bin/test-hdrule.js
const path = require('path');
const ctx = {};
new Function('root', require('fs').readFileSync(path.join(__dirname, '../assets/js/hdrule.js'), 'utf8').replace('})(this);', '})(root);'))(ctx);
const V = ctx.BMHdRule.verdict;
let fail = 0;
const check = (n, ok, v) => { console.log((ok ? 'OK   ' : 'FAIL ') + n + ' = ' + JSON.stringify(v)); if (!ok) fail++; };
let r = V({ meanOk: true, inN: 0, n: 30 });
check('0 з 30 у нормі - не «проходить»', !r.pass && r.badge.indexOf('проходить') < 0, r);
r = V({ meanOk: true, inN: 14, n: 30 });
check('14 з 30 - не «проходить»', !r.pass, r);
r = V({ meanOk: true, inN: 15, n: 30 });
check('15 з 30 і середнє в нормі - «проходить»', r.pass && r.kl === 'ok', r);
r = V({ meanOk: false, inN: 20, n: 30 });
check('середнє поза нормою - «не проходить»', !r.pass && r.kl === 'low', r);
r = V({ meanOk: true, inN: 1, n: 1 });
check('одне крило в нормі - «проходить», певність нижча', r.pass && r.kl === 'mid', r);
r = V({ meanOk: true, inN: 30, n: 30, quick: true });
check('орієнтовні точки - лише «попередньо»', !r.pass && r.badge === 'попередньо', r);
r = V({ meanOk: true, inN: 30, n: 30, hits: 2 });
check('дві раси - «норми перекриваються»', !r.pass, r);
const R = ctx.BMHdRule;
// Середнє завжди в межах мінімуму й максимуму тих самих крил (у т. ч. на штучній пробі з 5 повторюваних крил).
const demo = [3.888, 1.966, 2.134, 1.966, 3.465, 3.888, 1.922, 2.134, 1.966, 3.888];
for (const vals of [demo, [2.47], [2.1, 2.2, 2.3], Array.from({ length: 200 }, (_, i) => 1.5 + (i * 7919 % 211) / 100)]) {
  const s = R.span(vals);
  check('середнє в межах крил (' + vals.length + ')', s.mean >= s.min - 1e-12 && s.mean <= s.max + 1e-12, s);
}
check('порожній набір - без середнього', R.span([]) === null, null);
check('0 з 30 у нормі - певність не «висока»', R.certainty({ n: 30, inN: 0 }) === 'низька', R.certainty({ n: 30, inN: 0 }));
check('30 з 30 - певність висока', R.certainty({ n: 30, inN: 30 }) === 'висока', R.certainty({ n: 30, inN: 30 }));
check('0 з 30 - розкидані', R.spread({ n: 30, inN: 0 }) === true, true);
const names = (m) => R.ciRaces(m).map((o) => o.name).join(' або ');
check('КІ 2,59 - дві раси (карпатська або карніка), як у сліпому тесті', R.ciRaces(2.59).length === 2 && /карпатська/.test(names(2.59)) && /карніка/.test(names(2.59)), names(2.59));
check('КІ 3,1 - одна раса (карніка)', names(3.1) === 'карніка', names(3.1));
check('КІ 1,7 - одна раса (поліська)', names(1.7) === 'поліська', names(1.7));
check('КІ 2,3 - українська перша', R.ciRaces(2.3)[0].name === 'українська', names(2.3));
process.exit(fail ? 1 : 0);
