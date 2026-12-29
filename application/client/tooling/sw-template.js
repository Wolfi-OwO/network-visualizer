/* global self, caches, fetch, URL */
const CACHE = 'netviz-__VERSION__'
const FILES = __FILES__

// Never answered from a cache: what the server says depends on who is signed in.
const PRIVATE = /^\/(api|auth|health|\.well-known)(\/|$)/

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('netviz-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

// The page asks for this when the user accepts the update.
self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || PRIVATE.test(url.pathname)) return
  if (request.mode === 'navigate') {
    // The server renders the page head per route, so it is asked first; the kept shell is for offline.
    event.respondWith(fetch(request).catch(() => caches.match('/index.html', { ignoreVary: true })))
    return
  }
  // Only this build's files. Their names change with their content, so a kept copy is never stale.
  if (FILES.includes(url.pathname)) {
    event.respondWith(caches.match(url.pathname, { ignoreVary: true }).then((hit) => hit ?? fetch(request)))
  }
})
