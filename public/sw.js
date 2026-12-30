/*
 * Service Worker de Mi Organizador.
 * IMPORTANTE: incrementar CACHE_VERSION cada vez que se publique una
 * actualización de archivos estáticos de la aplicación.
 */
const CACHE_PREFIX = 'mi-organizador-static-';
const CACHE_VERSION = '2026-12-29-2';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;

// Recursos propios de la aplicación. No incluir endpoints ni datos privados.
const APP_SHELL_FILES = [
  '/',
  '/index.html',
  '/manifest.json',
  '/styles/style.css',
  '/src/main.js',
  '/src/app.js',
  '/src/router.js',
  '/src/components/app-layout.js',
  '/src/components/app-navigation.js',
  '/src/components/footer.js',
  '/src/models/event.js',
  '/src/models/product.js',
  '/src/models/reminder.js',
  '/src/models/sale.js',
  '/src/models/user-settings.js',
  '/src/services/auth-service.js',
  '/src/services/event-service.js',
  '/src/services/firebase-init.js',
  '/src/services/firestore-service.js',
  '/src/services/inventory-service.js',
  '/src/services/materials-service.js',
  '/src/services/pricing-service.js',
  '/src/services/sales-service.js',
  '/src/services/storage-service.js',
  '/src/store/actions.js',
  '/src/store/state.js',
  '/src/utils/date-helpers.js',
  '/src/utils/dom-helpers.js',
  '/src/utils/theme.js',
  '/src/utils/validators.js',
  '/src/views/calendar.js',
  '/src/views/dashboard.js',
  '/src/views/home.js',
  '/src/views/inventory.js',
  '/src/views/login.js',
  '/src/views/materials.js',
  '/src/views/metrics.js',
  '/src/views/prices.js',
  '/src/views/register.js',
  '/src/views/reminders.js',
  '/src/views/sales.js',
  '/src/views/settings.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      ))
      .then(() => self.clients.claim())
  );
});

const isAppStaticAsset = (url) => {
  if (url.origin !== self.location.origin) return false;

  return (
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/styles/') ||
    url.pathname === '/manifest.json' ||
    url.pathname.startsWith('/icons/')
  );
};

const isCacheableResponse = (response) => (
  response &&
  response.status === 200 &&
  response.type === 'basic'
);

self.addEventListener('fetch', (event) => {
  const request = event.request;

  if (request.method !== 'GET') return;

  const requestUrl = new URL(request.url);

  // No interceptar Firebase, Cloudinary, CDN ni otros dominios externos.
  if (requestUrl.origin !== self.location.origin) return;

  // Las navegaciones usan red primero para recibir la versión más reciente.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (isCacheableResponse(response)) {
            const responseCopy = response.clone();
            const cache = await caches.open(CACHE_NAME);
            await cache.put('/index.html', responseCopy);
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match('/index.html')) ||
            (await cache.match('/')) ||
            new Response('La aplicación no está disponible sin conexión.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            });
        })
    );
    return;
  }

  // Solo cachear archivos estáticos propios, nunca datos o respuestas de API.
  if (!isAppStaticAsset(requestUrl)) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cachedResponse = await cache.match(request);
      if (cachedResponse) return cachedResponse;

      try {
        const networkResponse = await fetch(request);
        if (isCacheableResponse(networkResponse)) {
          await cache.put(request, networkResponse.clone());
        }
        return networkResponse;
      } catch {
        return new Response('Recurso no disponible sin conexión.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })
  );
});
