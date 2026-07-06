const CACHE_NAME = 'actimap-v1-offline';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './manifest.json',
  './icon.svg',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.css',
  'https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.Default.css',
  'https://unpkg.com/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js'
];

// Install Event - Precache core app shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[ServiceWorker] Precaching App Shell');
      return cache.addAll(ASSETS_TO_CACHE);
    }).then(() => self.skipWaiting())
  );
});

// Activate Event - Clean up old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keyList) => {
      return Promise.all(
        keyList.map((key) => {
          if (key !== CACHE_NAME && key.startsWith('actimap-')) {
            console.log('[ServiceWorker] Removing old cache', key);
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event - Dynamic offline caching for map tiles and network fallback for app shell
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // 1. Cache-First / Stale-While-Revalidate for Map Tiles and external GIS layers
  if (
    url.hostname.includes('openstreetmap.org') ||
    url.hostname.includes('opentopomap.org') ||
    url.hostname.includes('cartocdn.com') ||
    url.hostname.includes('cyclosm.openstreetmap.fr') ||
    url.hostname.includes('waymarkedtrails.org') ||
    url.hostname.includes('nationalmap.gov') ||
    url.hostname.includes('arcgisonline.com')
  ) {
    event.respondWith(
      caches.open('actimap-tiles-cache').then((cache) => {
        return cache.match(event.request).then((cachedResponse) => {
          const fetchPromise = fetch(event.request).then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              cache.put(event.request, networkResponse.clone());
            }
            return networkResponse;
          }).catch(() => {
            // Ignore offline fetch errors for tiles
          });
          return cachedResponse || fetchPromise;
        });
      })
    );
    return;
  }

  // 2. Ignore Python backend API queries and BRouter live queries (handled by IndexedDB/app logic)
  if (url.pathname.startsWith('/api/') || url.hostname.includes('brouter.de') || url.hostname.includes('overpass-api.de')) {
    event.respondWith(
      fetch(event.request).catch(() => {
        return new Response(JSON.stringify({ error: "Offline" }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      })
    );
    return;
  }

  // 3. App Shell & General requests - Network first, fallback to cache
  event.respondWith(
    fetch(event.request).then((response) => {
      if (response && response.status === 200 && event.request.method === 'GET') {
        const responseClone = response.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, responseClone);
        });
      }
      return response;
    }).catch(() => {
      return caches.match(event.request).then((response) => {
        if (response) {
          return response;
        }
        // Fallback to index.html if navigating offline
        if (event.request.mode === 'navigate') {
          return caches.match('./index.html');
        }
      });
    })
  );
});
