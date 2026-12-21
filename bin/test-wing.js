// Та сама перевірка для браузерної версії розрахунків: node bin/test-wing.js
const path = require('path');
const ctx = {};
new Function('root', require('fs').readFileSync(path.join(__dirname, '../assets/js/wing.js'), 'utf8').replace('})(this);', '})(root);'))(ctx);
const W = ctx.BMWing, D = W.DEMO;
const r = W.compute(D.landmarks, D.pxPerMm);
let fail = 0;
const check = (n, ok, v) => { console.log((ok ? 'OK   ' : 'FAIL ') + n + ' = ' + JSON.stringify(v)); if (!ok) fail++; };
check('a (2-4)', Math.abs(r.ci_a - 51.9) < 0.05, r.ci_a);
check('b (1-2)', Math.abs(r.ci_b - 21.0) < 0.05, r.ci_b);
check('КІ Гетце', Math.abs(r.ci_goetze - 2.47) < 0.005, r.ci_goetze);
check('КІ Алпатов', Math.abs(r.ci_alpatov - 40.5) < 0.05, r.ci_alpatov);
check('ДЗ знак', r.ds_sign === 1, r.ds_sign);
const m = W.compute(D.landmarks.map(p => [953 - p[0], p[1]]), D.pxPerMm);
check('ДЗ не залежить від дзеркала', m.ds_sign === 1 && Math.abs(m.ds_angle - r.ds_angle) < 1e-9, m.ds_angle);
console.log('ДЗ кут =', r.ds_angle, '°, центроїд =', r.centroid_mm, 'мм');
process.exit(fail ? 1 : 0);
