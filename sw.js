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
const VERSION = 'beemorf-v91';
const SHELL = ['./', 'manifest.webmanifest', 'assets/css/app.css', 'assets/js/wing.js', 'assets/js/api.js', 'assets/js/editor.js',
  'assets/js/xlsx.js', 'assets/js/app.js', 'assets/js/objects.js', 'assets/js/objects-worker.js', 'assets/data/forms.json', 'assets/data/doc_forms.json', 'assets/icons/icon-192-2.png', 'assets/brand/logo-inline.svg', 'assets/brand/logo-inline-dark.svg', 'assets/brand/logo.svg', 'assets/brand/logo-dark.svg', 'assets/fonts/Montserrat-cyr.woff2', 'assets/fonts/Montserrat-lat.woff2',
  'assets/demo/AT-0001-031-003678-R.png', 'assets/demo/landmarks.webp', 'assets/demo/good_wing.webp'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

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
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.open(VERSION).then((c) => c.match(req, { ignoreSearch: true })).then((hit) => hit || Response.error())));
    return;
  }

  // Сторінка: спершу мережа (щоб бачити оновлення), без мережі - збережена оболонка.
  // Кожну сторінку зберігаємо за її адресою (без параметрів): без мережі відкривається та сама, а якщо її ще не відкривали - головна.
  if (req.mode === 'navigate') {
    const key = url.origin + url.pathname;
    e.respondWith(fetch(req).then((res) => {
      if (res.ok && !res.redirected) { const a = res.clone(), b = res.clone(); caches.open(VERSION).then((c) => { c.put(key, a); if (rel === '') c.put('./', b); }); }
      return res;
    }).catch(() => caches.open(VERSION).then((c) => c.match(key).then((hit) => hit || c.match('./')))));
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
