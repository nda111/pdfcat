// Put into a web page that's to be a PDF: all it takes to look as it does, in one HTML text, which pdfcat lays out on paper itself. Its scripts aren't in it.
// (It's run in the page by itself: nothing from outside of it can be used here.)
export async function packPage(key: string) {
  const wait = (ms: number) => new Promise((go) => setTimeout(go, ms)), MOST = 12_000_000, until = Date.now() + 60_000
  let missing = 0
  // (pictures that are fetched once they're near to being seen)
  const at = [scrollX, scrollY] as const
  for (const image of document.images) image.loading = 'eager'
  // (in a tab that isn't seen nothing comes near to it, and each wait takes a second)
  if (!document.hidden) for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 60_000) && Date.now() < until - 45_000; y += innerHeight * 0.9) { scrollTo({ top: y, behavior: 'instant' }); await wait(60) }
  scrollTo({ left: at[0], top: at[1], behavior: 'instant' })
  await Promise.race([Promise.all([...document.images].map((i) => i.decode().catch(() => {}))), wait(6000)])

  const known = new Map<string, Promise<string | null>>(), asData = (blob: Blob) => new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.readAsDataURL(blob) })
  /** What's at an address: asked for by the page itself, or else by the extension (which may only where it's been allowed) */
  const get = (url: string): Promise<string | null> => {
    if (url.startsWith('data:')) return Promise.resolve(url)
    if (!/^(https?|blob):/.test(url)) return Promise.resolve(null)
    if (!known.has(url)) known.set(url, (async () => {
      if (Date.now() > until) return null
      try {
        const answer = await fetch(url, { credentials: new URL(url).origin === location.origin ? 'include' : 'omit', signal: AbortSignal.timeout(8000) }), blob = answer.ok ? await answer.blob() : null
        if (blob && blob.size < MOST) return await asData(blob)
      } catch { /* not for this page */ }
      return (await (globalThis as unknown as { chrome: typeof browser }).chrome.runtime.sendMessage({ type: 'resource', url }).catch(() => null)) as string | null
    })())
    return known.get(url)!
  }
  const inlined = async (css: string, base: string) => {
    const found = [...css.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)], data = await Promise.all(found.map(async ([, , url]) => { if (!url || url.startsWith('#') || url.startsWith('data:')) return url ?? ''; try { return (await get(new URL(url, base).href)) ?? '' } catch { return '' } }))
    let i = 0
    return css.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/g, () => `url("${data[i++]}")`)
  }
  const rulesOf = async (sheet: CSSStyleSheet): Promise<string> => {
    const base = sheet.href ?? document.baseURI
    let rules: CSSRule[]
    try { rules = [...sheet.cssRules] } catch {
      // (another site's: its text is asked for)
      const data = sheet.href ? await get(sheet.href) : null
      return data ? inlined(new TextDecoder().decode(Uint8Array.from(atob(data.split(',')[1] ?? ''), (c) => c.charCodeAt(0))).replace(/@import[^;]+;|@font-face\s*\{[^}]*\}/g, ''), base) : ''
    }
    const out: string[] = []
    for (const r of rules) {
      if (r instanceof CSSImportRule) { if (r.styleSheet) out.push(r.media.mediaText ? `@media ${r.media.mediaText} { ${await rulesOf(r.styleSheet)} }` : await rulesOf(r.styleSheet)) }
      else if (!(r instanceof CSSFontFaceRule)) out.push(r.cssText)
    }
    return inlined(out.join('\n'), base)
  }
  const styles: string[] = []
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) if (!sheet.disabled) { const css = await rulesOf(sheet), media = sheet.media.mediaText; styles.push(media ? `@media ${media} { ${css} }` : css) }

  const root = document.documentElement.cloneNode(true) as HTMLElement, real = [document.documentElement, ...document.documentElement.querySelectorAll('*')], copy = [root, ...root.querySelectorAll<HTMLElement>('*')] as HTMLElement[]
  await Promise.all(real.map(async (from, i) => {
    const to = copy[i]!
    if (from instanceof HTMLImageElement) {
      const data = from.currentSrc || from.src ? await get(from.currentSrc || from.src) : null
      for (const name of ['srcset', 'sizes', 'loading', 'src']) to.removeAttribute(name)
      if (data) to.setAttribute('src', data)
      else if (from.getBoundingClientRect().width > 3) missing++
      const { width, height } = from.getBoundingClientRect()
      if (width && !to.hasAttribute('width')) to.style.aspectRatio = `${width} / ${height}`
    } else if (from instanceof HTMLCanvasElement) {
      try { const image = document.createElement('img'); image.src = from.toDataURL(); image.style.cssText = `width: ${from.clientWidth}px; height: ${from.clientHeight}px`; to.replaceWith(image) } catch { missing++ }
    } else if (from instanceof HTMLInputElement && !/password|hidden/.test(from.type)) { to.setAttribute('value', from.value); to.toggleAttribute('checked', from.checked) }
    else if (from instanceof HTMLTextAreaElement) to.textContent = from.value
    if (to.getAttribute('style')?.includes('url(')) to.setAttribute('style', await inlined(to.getAttribute('style')!, document.baseURI))
    if (from instanceof HTMLElement) {
      const how = getComputedStyle(from)
      // (what stays in the window while it's scrolled would lie over the text)
      const box = from.getBoundingClientRect(), shut = how.overflow !== 'visible' && (box.width <= 1 || box.height <= 1)
      // (nor is what's folded away, or only there for a screen reader, on paper)
      if (how.position === 'fixed' || !from.checkVisibility() || shut) to.style.setProperty('display', 'none', 'important')
      else if (!from.checkVisibility({ opacityProperty: true }) || how.visibility === 'hidden') to.style.setProperty('visibility', 'hidden', 'important')
      else if (how.position === 'sticky') to.style.setProperty('position', 'static', 'important')
      if (from instanceof HTMLAnchorElement && from.hasAttribute('href')) to.setAttribute('href', from.href)
    }
  }))
  for (const gone of root.querySelectorAll('script, noscript, style, link, base, meta, iframe, object, embed, video, audio, template')) gone.remove()
  for (const e of root.querySelectorAll('*')) for (const { name } of [...e.attributes]) if (/^on/i.test(name)) e.removeAttribute(name)
  const doc = document.implementation.createHTMLDocument(document.title), meta = (name: string, content: string) => { const m = doc.createElement('meta'); m.name = name; m.content = content; return m }, style = doc.createElement('style'), head = root.querySelector('head') ?? root.insertBefore(doc.createElement('head'), root.firstChild)
  // (all of it, not what's in the window)
  styles.push('html, body { height: auto !important; min-height: 0 !important; max-height: none !important; overflow: visible !important; position: static !important }')
  style.textContent = styles.join('\n').replace(/<\/style/gi, '<\\/style')
  head.prepend(meta('pdfcat-page', String(Math.max(760, Math.min(1280, innerWidth)))), meta('pdfcat-missing', String(missing)), style)
  const blob = new Blob(['<!doctype html><meta charset="utf-8">', root.outerHTML], { type: 'text/html' })
  ;(globalThis as unknown as Record<string, Blob>)[key] = blob
  return { size: blob.size, title: document.title }
}
