/*
 * Service Worker de Mi Organizador.
 * Incrementar CACHE_VERSION al publicar cambios en el shell o sus recursos.
 */
const CACHE_PREFIX = 'mi-organizador-static-';
const CACHE_VERSION = '2026-12-31-5';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;
const APP_SHELL_FILES = [
  '/index.html',
  '/manifest.json',
  '/offline.html',
  '/styles/style.css',
  '/icons/favicon.ico',
  '/icons/icon-180x180.png',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-512x512-maskable.png',
  '/src/main.js',
  '/src/router.js',
  '/src/components/app-layout.js',
  '/src/components/app-navigation.js',
  '/src/services/event-service.js',
  '/src/services/firebase-init.js',
  '/src/services/firestore-service.js',
  '/src/services/inventory-service.js',
  '/src/services/materials-service.js',
  '/src/services/pricing-service.js',
  '/src/services/reminder-notification-service.js',
  '/src/services/sales-service.js',
  '/src/services/storage-service.js',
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

const FIREBASE_CDN_ORIGIN = 'https://www.gstatic.com';
const FIREBASE_CDN_MODULE_PATH = /^\/firebasejs\/10\.8\.0\/.+\.js$/;

const getExpectedContentType = (pathname) => {
  if (pathname.endsWith('.js')) return /(?:java|ecma)script/i;
  if (pathname.endsWith('.css')) return /text\/css/i;
  if (pathname.endsWith('.html')) return /text\/html/i;
  if (pathname.endsWith('.json')) return /(?:application|text)\/(?:manifest\+)?json/i;
  if (pathname.endsWith('.png')) return /^image\/png/i;
  if (pathname.endsWith('.ico')) return /^image\/(?:x-icon|vnd\.microsoft\.icon|ico)/i;
  return null;
};

const hasExpectedContentType = (response, pathname) => {
  const expectedType = getExpectedContentType(pathname);
  const contentType = response?.headers.get('content-type') || '';
  return Boolean(expectedType && expectedType.test(contentType));
};

const isCacheableLocalResponse = (response, pathname) => (
  response &&
  response.status === 200 &&
  response.type === 'basic' &&
  hasExpectedContentType(response, pathname)
);

const isAppStaticAsset = (url) => (
  url.origin === self.location.origin &&
  (
    /^\/src\/.+\.js$/.test(url.pathname) ||
    /^\/styles\/.+\.css$/.test(url.pathname) ||
    url.pathname === '/manifest.json' ||
    url.pathname === '/offline.html' ||
    /^\/icons\/.+\.(?:ico|png)$/.test(url.pathname)
  )
);

const isFirebaseStaticModule = (request, url) => (
  request.method === 'GET' &&
  request.destination === 'script' &&
  url.origin === FIREBASE_CDN_ORIGIN &&
  FIREBASE_CDN_MODULE_PATH.test(url.pathname)
);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const responses = await Promise.all(APP_SHELL_FILES.map(async (path) => {
        const response = await fetch(new Request(path, { cache: 'reload' }));
        if (!isCacheableLocalResponse(response, new URL(path, self.location.origin).pathname)) {
          throw new Error(`Recurso de shell inválido: ${path}`);
        }
        return [path, response];
      }));

      await Promise.all(responses.map(([path, response]) => cache.put(path, response)));

      // La primera instalación se activa para controlar la página de entrada.
      // Las actualizaciones esperan la aceptación explícita desde la aplicación.
      if (!self.registration.active) await self.skipWaiting();
    } catch (error) {
      await caches.delete(CACHE_NAME);
      throw error;
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const oldCacheNames = (await caches.keys())
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME);
    await self.clients.claim();

    if (oldCacheNames.length > 0) {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      await Promise.all(windows.map(async (client) => {
        try {
          await client.navigate(client.url);
        } catch (error) {
          console.warn('No se pudo recargar una pestaña tras actualizar:', error);
        }
      }));
    }

    await Promise.all(oldCacheNames.map((name) => caches.delete(name)));
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const requestUrl = new URL(request.url);

  // Firebase's version-pinned ESM files are code, not API responses or user data.
  if (isFirebaseStaticModule(request, requestUrl)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cachedResponse = await cache.match(request);
      if (cachedResponse && hasExpectedContentType(cachedResponse, requestUrl.pathname)) {
        return cachedResponse;
      }

      try {
        const response = await fetch(request);
        if (
          response.status === 200 &&
          response.type === 'cors' &&
          hasExpectedContentType(response, requestUrl.pathname)
        ) {
          await cache.put(request, response.clone());
        }
        return response;
      } catch {
        return cachedResponse || new Response(
          'throw new Error("Firebase no está disponible sin conexión.");',
          {
            status: 503,
            headers: { 'Content-Type': 'text/javascript; charset=utf-8' }
          }
        );
      }
    })());
    return;
  }

  if (request.mode === 'navigate' && requestUrl.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (isCacheableLocalResponse(response, '/index.html')) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put('/index.html', response.clone());
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match('/index.html')) ||
            (await cache.match('/offline.html')) ||
            new Response('La aplicación no está disponible sin conexión.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            });
        })
    );
    return;
  }

  if (!isAppStaticAsset(requestUrl)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cachedResponse = await cache.match(request);
    if (cachedResponse && hasExpectedContentType(cachedResponse, requestUrl.pathname)) {
      return cachedResponse;
    }

    if (cachedResponse) await cache.delete(request);

    try {
      const response = await fetch(request);
      if (isCacheableLocalResponse(response, requestUrl.pathname)) {
        await cache.put(request, response.clone());
      } else if (
        response.status === 200 &&
        response.type === 'basic' &&
        !hasExpectedContentType(response, requestUrl.pathname)
      ) {
        return new Response('El recurso solicitado no existe o tiene un tipo de contenido inesperado.', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
      return response;
    } catch {
      return new Response('Recurso no disponible sin conexión.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});
