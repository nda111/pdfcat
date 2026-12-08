// pdfcat without a network (a service worker, put beside the page by vite.config.ts, which fills in what it's made of and when): the page
// itself is asked for anew as long as there's a network, so that there's never an old one; what it's made of is named by what's in it, and
// kept. What's only needed at times (fonts, the text reader) is kept once it has been. Other sites' answers are never touched.
const NAME = 'pdfcat-__VERSION__', CORE = __CORE__

self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())))
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('pdfcat-') && name !== NAME) await caches.delete(name)
  await self.clients.claim()
})()))
self.addEventListener('fetch', (e) => {
  const { request } = e, url = new URL(request.url), scope = new URL(self.registration.scope)
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname) || request.headers.has('range')) return
  const keep = async (answer) => { if (answer.ok && answer.status === 200 && answer.type === 'basic') await (await caches.open(NAME)).put(request, answer.clone()); return answer }
  if (request.mode === 'navigate') return e.respondWith(fetch(request).then(keep).catch(async () => (await caches.match(request, { ignoreSearch: true })) ?? (await caches.match(scope.href)) ?? Response.error()))
  e.respondWith(caches.match(request).then((there) => there ?? fetch(request).then(keep)))
})
