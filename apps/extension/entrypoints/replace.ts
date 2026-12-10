// In every page, once the user has made pdfcat what PDFs are opened with (see always.ts): where the page is a PDF, pdfcat's viewer is shown in place of the
// browser's own. The address stays what it is, and so do going back, loading again and what's signed in. The file is read by the background, from here.
// What can't be shown so is left as the browser shows it.
import { EDITOR_URL, nameOf } from '../editor'

// (Not a content script by name: the build would have the extension ask for all sites as it's installed.)
export default defineUnlistedScript({
  async main() {
    if (document.contentType !== 'application/pdf') return
    // (in a frame: only one that's most of the page, as some sites show their PDFs (IEEE, say), and not one shown small within it)
    const inner = window.top !== window
    if (inner && !(await browser.runtime.sendMessage({ type: 'big frame?', width: innerWidth, height: innerHeight }).catch(() => false))) return
    // (it couldn't be shown a moment ago: the browser's own viewer has it, this once)
    const not = `pdfcat not ${location.href}`
    try {
      if (sessionStorage.getItem(not)) return sessionStorage.removeItem(not)
    } catch { /* not allowed there */ }
    // (loaded again, the same viewer: with what wasn't saved in it)
    const key = `pdfcat ${location.href}`
    let id: string = crypto.randomUUID()
    try {
      const kept = sessionStorage.getItem(key)
      sessionStorage.setItem(key, (id = kept && /^[\w-]+$/.test(kept) ? kept : id)) // (the page could have put anything there)
    } catch { /* not allowed there */ }
    // (what tells this page's viewer from the one before it was loaded again, which may speak up late)
    const frame = document.createElement('iframe'), mine = (frame.name = `pdfcat ${crypto.randomUUID()}`)
    frame.src = `${EDITOR_URL}#view/${id}`
    frame.allow = 'clipboard-read; clipboard-write; fullscreen'
    frame.style.cssText = 'position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; width: 100% !important; height: 100% !important; border: 0 !important; margin: 0 !important; background: light-dark(#f4f2ef, #18171a); color-scheme: light dark'
    // (a page may let nothing from elsewhere be shown in it: that's told at once, rather than waited for)
    document.addEventListener('securitypolicyviolation', (e) => { if (EDITOR_URL.startsWith(e.blockedURI) || e.blockedURI.startsWith(EDITOR_URL)) void browser.runtime.sendMessage({ type: 'blocked', frame: mine }).catch(() => {}) })
    // (the file's name, as it is there; the browser's own viewer gives the title in the file once it has read it)
    let original: HTMLElement | null = null
    const empty = document.createElement('body'), name = nameOf(location.href), called = () => { if (document.title !== name) document.title = name }, titles = new MutationObserver(() => {
      // (and it isn't to begin with it at all: it would give the page another name, and read the file a second time)
      if (document.body && document.body !== empty) { original ??= document.body; document.body.replaceWith(empty) } // (it's in there, where it can't be seen from here)
      called()
    })
    titles.observe(document, { childList: true, subtree: true, characterData: true })
    const put = () => {
      called()
      if (!document.documentElement) return false
      document.documentElement.append(frame)
      return true
    }
    if (!put()) {
      const waiting = new MutationObserver(() => { if (put()) waiting.disconnect() })
      waiting.observe(document, { childList: true })
    }
    browser.runtime.onMessage.addListener((message: { type: string }) => {
      if (message.type === 'shown') {
        called()
        frame.focus()
      }
      // (it couldn't be read: the browser's own viewer, as it was, rather than nothing. Where that's gone, the page is loaded again with it, once.)
      if (message.type === 'not shown') {
        titles.disconnect()
        frame.remove()
        if (original) return void empty.replaceWith(original)
        try {
          sessionStorage.setItem(not, '1')
          location.reload()
        } catch { /* not allowed there: as it is */ }
      }
    })
    void browser.runtime.sendMessage({ type: 'replace', frame: mine, ...(inner && { url: location.href }) }).catch(() => frame.remove())
  },
})
