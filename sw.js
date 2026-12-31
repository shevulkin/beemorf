/*
 * Службовий процес PWA. Лежить у корені, бо область дії = його тека.
 *
 * Кешуємо оболонку застосунку і статику: оболонка не містить персональних даних
 * (усе приходить з API), тож її можна тримати в кеші. Завдяки цьому швидкий
 * розрахунок крила працює й без мережі: уся математика виконується на пристрої.
 * API тут ніколи не кешується: там пасіки, проби й координати господарств. Роботу без мережі з даними
 * (збережені відповіді й черга змін) веде сторінка в IndexedDB, окремо для кожного користувача (api.js).
 *
 * Змінили список SHELL чи логіку - піднімайте VERSION.
 */
const VERSION = 'beemorf-v141';
const SHELL = ['./', 'manifest.webmanifest', 'assets/css/app.css', 'assets/js/wing.js', 'assets/js/api.js', 'assets/js/editor.js',
  'assets/js/xlsx.js', 'assets/js/qr.js', 'assets/js/hdrule.js', 'assets/js/points.js', 'assets/demo/wing-points.webp', 'assets/js/app.js', 'assets/js/objects.js', 'assets/js/objects-worker.js', 'assets/js/number.js', 'assets/js/number-worker.js', 'assets/data/forms.json', 'assets/data/doc_forms.json', 'assets/icons/icon-192-4.png', 'assets/brand/logo-inline.svg', 'assets/brand/logo-inline-dark.svg', 'assets/brand/logo.svg', 'assets/brand/logo-dark.svg', 'assets/fonts/Montserrat-cyr.woff2', 'assets/fonts/Montserrat-lat.woff2',
  'assets/demo/AT-0001-031-003678-R.png', 'assets/demo/landmarks.webp', 'assets/demo/good_wing.webp', 'assets/demo/skelce.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

/* Нова версія вмикається лише після того, як УСЯ оболонка завантажилась (addAll атомарний: обрив зв'язку = стара лишається).
   Перед видаленням старого кешу переносимо з нього все, чого в новому немає: моделі розпізнавання, auto.js, воркери,
   збережені сторінки. Інакше оновлення з мережею стерло б моделі, і без мережі розпізнавання вже не працювало б. (сайт 1.24.1) */
async function carryOver() {
  const cur = await caches.open(VERSION);
  for (const k of await caches.keys()) {
    if (k === VERSION || !/^beemorf-/.test(k)) continue;
    try {
      const old = await caches.open(k);
      for (const r of await old.keys()) {
        if (await cur.match(r)) continue;
        const res = await old.match(r);
        if (res) await cur.put(r, res);
      }
    } catch (er) { /* копіювання не вдалось - видаляємо як раніше */ }
    await caches.delete(k);
  }
}
self.addEventListener('activate', (e) => { e.waitUntil(carryOver().then(() => self.clients.claim())); });
/* Поганий зв'язок: мережа ніби є, але не відповідає. Сторінку з копії віддаємо вже через 4 с, а не після хвилини очікування. */
function timed(p, ms) { return new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout')), ms); p.then((v) => { clearTimeout(t); res(v); }, (er) => { clearTimeout(t); rej(er); }); }); }

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const scope = new URL('./', self.registration.scope).pathname;
  const rel = url.pathname.slice(scope.length);
  if (rel.startsWith('api/') || rel.startsWith('auth/')) return;   // лише мережа
  // Моделі розпізнавання (wing_*): доступ перевіряє сервер (закритий тест), тому завжди спершу мережа.
  // Збережену копію беремо лише без мережі, щоб розпізнавання працювало офлайн у того, хто вже мав доступ на цьому пристрої.
  // При виході з облікового запису сторінка стирає ці копії (BMApi.clear).
  if (/^assets\/data\/wing_/.test(rel)) {
    const net = fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    });
    const saved = () => caches.open(VERSION).then((c) => c.match(req, { ignoreSearch: true }));
    e.respondWith(saved().then((hit) => timed(net, hit ? 8000 : 120000).catch(() => hit || net).then((r) => r || Response.error())));
    return;
  }

  // Сторінка: спершу мережа (щоб бачити оновлення), без мережі - збережена оболонка.
  // Кожну сторінку зберігаємо за її адресою (без параметрів): без мережі відкривається та сама, а якщо її ще не відкривали - головна.
  if (req.mode === 'navigate') {
    const key = url.origin + url.pathname;
    const net = fetch(req).then((res) => {
      if (res.ok && !res.redirected) { const a = res.clone(), b = res.clone(); caches.open(VERSION).then((c) => { c.put(key, a); if (rel === '') c.put('./', b); }); }
      return res;
    });
    const fromCache = () => caches.open(VERSION).then((c) => c.match(key).then((hit) => hit || c.match('./')));
    e.respondWith(caches.open(VERSION).then((c) => c.match(key)).then((saved) => timed(net, saved ? 4000 : 30000)
      .catch(() => fromCache().then((hit) => hit || net))));
    return;
  }

  // Статика. Адреси css/js мають ?v=час зміни, тож точний збіг адреси = актуальна версія:
  // беремо з кешу лише точний збіг, інакше мережа; стару версію (без урахування ?v) лише без мережі.
  e.respondWith(caches.open(VERSION).then((cache) => cache.match(req).then((hit) => {
    if (hit) return hit;
    return fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; })
      .catch(() => cache.match(req, { ignoreSearch: true }));
  })));
});
