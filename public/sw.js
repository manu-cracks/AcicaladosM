const CACHE_VERSION = 'v1';
const SHELL_CACHE = `acicalados-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE = `acicalados-runtime-${CACHE_VERSION}`;

const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/pwa-192x192.png',
  '/icons/pwa-512x512.png',
  '/icons/apple-touch-icon.png',
  '/icons/favicon-32x32.png',
];

const BYPASS_HOSTS = [
  'supabase.co',
  'supabase.in',
  'apisperu.com',
  'generativelanguage.googleapis.com',
];

const FONT_HOSTS = [
  'fonts.googleapis.com',
  'fonts.gstatic.com',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => {
        // Activar de inmediato solo en la primera instalación; las actualizaciones esperan confirmación
        if (!self.registration.active) {
          return self.skipWaiting();
        }
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if (self.registration.navigationPreload) {
        try {
          await self.registration.navigationPreload.enable();
        } catch {
          // Ignorar si el navegador no soporta navigationPreload en este contexto
        }
      }

      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      );

      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function shouldBypassRequest(request, url) {
  if (request.method !== 'GET') return true;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;

  // No interceptar peticiones parciales (video streaming mp4) ni archivos multimedia pesados
  if (request.headers.has('range')) return true;
  if (/\.(mp4|webm|ogg|mov)$/i.test(url.pathname)) return true;

  // No interceptar rutas de API, callbacks OAuth ni módulos de desarrollo de Vite
  if (url.origin === self.location.origin) {
    if (
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/auth/callback') ||
      url.pathname.startsWith('/@') ||
      url.pathname.startsWith('/src/') ||
      url.pathname.startsWith('/node_modules/')
    ) {
      return true;
    }
  }

  // No interceptar llamadas a Supabase, APIs externas ni servicios de IA
  if (BYPASS_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
    return true;
  }

  return false;
}

async function networkFirstNavigation(event) {
  try {
    const preload = await event.preloadResponse;
    if (preload) {
      return preload;
    }

    const networkResponse = await fetch(event.request);
    if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
      const cache = await caches.open(SHELL_CACHE);
      cache.put('/index.html', networkResponse.clone());
    }
    return networkResponse;
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    const cachedIndex = (await cache.match('/index.html')) || (await cache.match('/'));
    if (cachedIndex) {
      return cachedIndex;
    }
    const offlinePage = await cache.match('/offline.html');
    return (
      offlinePage ||
      new Response('Sin conexión a internet.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    );
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }
  const response = await fetch(request);
  if (response && response.ok) {
    cache.put(request, response.clone());
  }
  return response;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  const networkPromise = fetch(request)
    .then((response) => {
      if (response && response.ok) {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => cached);

  return cached || networkPromise;
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  if (shouldBypassRequest(event.request, url)) {
    return;
  }

  if (event.request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(event));
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;
  const isFont = FONT_HOSTS.includes(url.hostname);

  if (isSameOrigin && url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(event.request, RUNTIME_CACHE));
    return;
  }

  if (isFont || (isSameOrigin && (url.pathname.startsWith('/icons/') || url.pathname === '/LogoAcicalados.svg'))) {
    event.respondWith(staleWhileRevalidate(event.request, RUNTIME_CACHE));
    return;
  }

  if (isSameOrigin) {
    event.respondWith(staleWhileRevalidate(event.request, RUNTIME_CACHE));
  }
});
