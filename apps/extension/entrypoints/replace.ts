// In every page, once the user has made pdfcat what PDFs are opened with (see always.ts): where the page is a PDF, pdfcat's viewer is shown in place of the
// browser's own. The address stays what it is, and so do going back, loading again and what's signed in. The file is read by the background, from here.
// What can't be shown so is left as the browser shows it.
import { EDITOR_URL } from '../editor'

// (Not a content script by name: the build would have the extension ask for all sites as it's installed.)
export default defineUnlistedScript({
  main() {
    if (document.contentType !== 'application/pdf' || window.top !== window) return
    // (loaded again, the same viewer: with what wasn't saved in it)
    const key = `pdfcat ${location.href}`
    let id: string = crypto.randomUUID()
    try {
      sessionStorage.setItem(key, (id = sessionStorage.getItem(key) ?? id))
    } catch { /* not allowed there */ }
    const frame = document.createElement('iframe')
    frame.src = `${EDITOR_URL}#view/${id}`
    frame.allow = 'clipboard-read; clipboard-write; fullscreen'
    frame.style.cssText = 'position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; width: 100% !important; height: 100% !important; border: 0 !important; margin: 0 !important; background: light-dark(#f4f2ef, #18171a); color-scheme: light dark'
    // (a page may let nothing from elsewhere be shown in it: that's told at once, rather than waited for)
    document.addEventListener('securitypolicyviolation', (e) => { if (EDITOR_URL.startsWith(e.blockedURI) || e.blockedURI.startsWith(EDITOR_URL)) void browser.runtime.sendMessage({ type: 'blocked' }).catch(() => {}) })
    const put = () => {
      if (!document.documentElement) return false
      document.documentElement.append(frame)
      return true
    }
    if (!put()) {
      const waiting = new MutationObserver(() => { if (put()) waiting.disconnect() })
      waiting.observe(document, { childList: true })
    }
    browser.runtime.onMessage.addListener((message: { type: string; name?: string }) => {
      if (message.type === 'shown') {
        document.body?.remove() // (with the browser's own viewer, which would go on under it)
        document.title = message.name ?? document.title
        frame.focus()
      }
      if (message.type === 'not shown') frame.remove()
    })
    void browser.runtime.sendMessage({ type: 'replace' }).catch(() => frame.remove())
  },
})
