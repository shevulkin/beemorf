/*
 * Службовий процес PWA. Лежить у корені, бо область дії = його тека.
 *
 * Кешуємо оболонку застосунку і статику: оболонка не містить персональних даних
 * (усе приходить з API), тож її можна тримати в кеші. Завдяки цьому швидкий
 * розрахунок крила працює й без мережі: уся математика виконується на пристрої.
 * API ніколи не кешується: там пасіки, проби й координати господарств.
 *
 * Змінили список SHELL чи логіку - піднімайте VERSION.
 */
const VERSION = 'beemorf-v3';
const SHELL = ['./', 'manifest.webmanifest', 'assets/css/app.css', 'assets/js/wing.js', 'assets/js/api.js', 'assets/js/editor.js',
  'assets/js/xlsx.js', 'assets/js/app.js', 'assets/data/forms.json', 'assets/icons/icon-192.png',
  'assets/demo/AT-0001-031-003678-R.png', 'assets/demo/landmarks.png'];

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

  // Сторінка: спершу мережа (щоб бачити оновлення), без мережі - збережена оболонка.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone();
      if (res.ok) caches.open(VERSION).then((c) => c.put('./', copy));
      return res;
    }).catch(() => caches.match('./')));
    return;
  }

  // Статика: одразу з кешу, у фоні оновлюємо. Адреси css/js мають ?v=час зміни.
  e.respondWith(caches.open(VERSION).then((cache) => cache.match(req, { ignoreSearch: true }).then((hit) => {
    const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  })));
});
