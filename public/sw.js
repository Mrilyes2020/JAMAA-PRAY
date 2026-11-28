const CACHE = 'jamaa-assets-v1'
const OFFLINE = '/offline.html'
const STATIC = [OFFLINE, '/icons/logo.svg', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable.png', '/manifest.webmanifest']
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(STATIC)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('jamaa-assets-') && k !== CACHE)
    .map(k => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', event => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin) return
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(async () => await caches.match(OFFLINE) || Response.error()))
  } else if (STATIC.includes(url.pathname) || url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cached = await caches.match(req)
      if (cached) return cached
      const response = await fetch(req)
      if (response.ok && response.type === 'basic') {
        const cache = await caches.open(CACHE)
        await cache.put(req, response.clone())
      }
      return response
    })())
  }
})
self.addEventListener('push', event => {
  let payload = {}
  try { payload = event.data?.json() || {} } catch { /* Use the generic notification. */ }
  event.waitUntil(self.registration.showNotification('جماعة', {
    body: 'لديك إشعار جديد. افتح جماعة للاطلاع عليه.',
    icon: '/icons/icon-192.png', tag: typeof payload.tag === 'string' ? payload.tag : 'jamaa',
  }))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/app/notifications'))
})
