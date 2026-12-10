// pdfcat without a network (a service worker, put beside the page by vite.config.ts, which fills in what it's made of and when): the page
// itself is asked for anew as long as there's a network, so that there's never an old one; what it's made of is named by what's in it, and
// kept. What's only needed at times (fonts, the text reader) is kept once it has been. Other sites' answers are never touched.
const NAME = 'pdfcat-5c2e7c274e65', CORE = ["./","privacy.html","app.webmanifest","logo.svg","assets/index-NbqX_E8T.js","assets/privacy-tH4BGw5D.js","assets/__vite-browser-external-gCPtBKrI.js","assets/aiden0z-pptx-renderer.es-ChgbKWy2.js","assets/core-DJXSGFrD.js","assets/docx-COedojfz.js","assets/docx-preview-F1ZUEAVT.js","assets/drag-measure-d0PUGpHf.js","assets/graphic-DEFyxMrf.js","assets/jszip.min-f2hzF8XV.js","assets/layout-fetched-B0adUGRn.js","assets/look-BnbeBgPq.js","assets/marked.esm-B9cKl2Pt.js","assets/measure-B0wfHd7r.js","assets/office-CtGWbOuc.js","assets/ooxml-Be7yYMg4.js","assets/path-bool-C3_qx32Y.js","assets/pptx-BZQUaG--.js","assets/pptxgen.es-Bs2fLTLV.js","assets/renderers-DRC31OPK.js","assets/report-docx-9LgV43gd.js","assets/report-hidden-DJgLefbP.js","assets/report-pdf-CpIBTRlz.js","assets/report-text-DIpRGu26.js","assets/report-xlsx-DQ2Xwf6k.js","assets/scroll-feel-CuN9Z_dC.js","assets/sheets-D6Wstu1i.js","assets/xlsx-DAQ94aV9.js","assets/arrange.worker-BXtwnWD0.js","assets/codes.worker-Btt25qPT.js","assets/encode.worker-Dm8NnAew.js","assets/ghost.worker-B9gkxL0n.js","assets/index-B0u6iqX9.css","assets/ocr.worker-BWfSUm-Z.js","assets/pdf.worker.min-B5Yc7dP4.mjs","assets/pdfium.worker-C_OpxasV.js","assets/scan.worker-DSm1Tioh.js","assets/shrink.worker-CDa1adzV.js","assets/__vite-browser-external-BIPuzA63.js","assets/fix-DErdufmH.js","assets/flatten-B3wdaLSR.js","assets/mend-yeWbpV4x.js","assets/ocr-words-DK5h6TeA.js","assets/protect-DznJSVrR.js","assets/signs-B7WO0xTN.js"]

// (what's under assets/ is named by what's in it: one an earlier version kept is the same, and isn't fetched again, which on a phone is
// most of what a new version would cost)
const SAME = (url) => new URL(url).pathname.includes('/assets/')
const earlier = async () => (await caches.keys()).filter((name) => name.startsWith('pdfcat-') && name !== NAME)
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(NAME), before = await Promise.all((await earlier()).map((name) => caches.open(name)))
  // (on a phone or a tablet, where data may cost: only what the page starts with; the rest is kept as it's used, above)
  let core = CORE
  if (/Android|iPhone|iPad|Mobile|SamsungBrowser/.test(self.navigator.userAgent)) {
    const page = await (await fetch(self.registration.scope, { cache: 'no-cache' })).text()
    const used = new Set([...page.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map((m) => m[1]))
    core = CORE.filter((path) => !path.startsWith('assets/') || used.has(path))
  }
  await Promise.all(core.map(async (path) => {
    const url = new URL(path, self.registration.scope).href
    if (SAME(url)) for (const old of before) { const there = await old.match(url); if (there) return cache.put(url, there) }
    const answer = await fetch(url, { cache: 'no-cache' })
    if (!answer.ok) throw new Error(`${url}: ${answer.status}`)
    await cache.put(url, answer)
  }))
  await self.skipWaiting()
})()))
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // (what was kept once it was needed, too: the engines, the fonts' pieces)
  const cache = await caches.open(NAME)
  for (const name of await earlier()) {
    const old = await caches.open(name)
    // (not those the site has no more, which would pile up with each version: asked about, which costs next to nothing)
    for (const request of await old.keys()) {
      if (!SAME(request.url) || (await cache.match(request))) continue
      const still = await fetch(request.url, { method: 'HEAD' }).then((a) => a.ok, () => true) // (without a network: kept)
      if (still) await cache.put(request, await old.match(request))
    }
    await caches.delete(name)
  }
  await self.clients.claim()
})()))
self.addEventListener('fetch', (e) => {
  const { request } = e, url = new URL(request.url), scope = new URL(self.registration.scope)
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname) || request.headers.has('range')) return
  const keep = async (answer) => { if (answer.ok && answer.status === 200 && answer.type === 'basic') await (await caches.open(NAME)).put(request, answer.clone()); return answer }
  if (request.mode === 'navigate') return e.respondWith(fetch(request).then(keep).catch(async () => (await caches.match(request, { ignoreSearch: true })) ?? (await caches.match(scope.href)) ?? Response.error()))
  e.respondWith(caches.match(request).then((there) => there ?? fetch(request).then(keep)))
})
