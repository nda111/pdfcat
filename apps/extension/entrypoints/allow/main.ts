// "Allow pdfcat on this site?": pdfcat's page at a server's own site opens this (web accessible: family.allow in @corecat/client, with
// ?site=<its origin>). Any page could open it, so the site is shown as it is, and nothing happens until the person clicks Allow here, in
// a page of the extension's own; the browser then asks for that site itself (an optional host permission). Allowed: corecat's connection
// script goes in that site's pages (entrypoints/corecat-bridge.content.ts), and its pages open now load again with it.
import { allowedSites, allowSite, siteAsked } from '@corecat/extension/sites'

const say = (name: string, ...subs: string[]) => browser.i18n.getMessage(name as never, subs)
document.documentElement.lang = browser.i18n.getUILanguage()
for (const e of document.querySelectorAll<HTMLElement>('[data-say]')) e.textContent = say(e.dataset.say!)
document.title = say('allowTitle')

const site = siteAsked(), go = document.querySelector<HTMLButtonElement>('#allow')!, cancel = document.querySelector<HTMLButtonElement>('#cancel')!
const close = document.querySelector<HTMLButtonElement>('#close')!, result = document.querySelector<HTMLElement>('#result')!
/** What came of it: done (allowed, now or before) leaves only Close */
function told(text: string, ok: boolean) {
  result.textContent = text
  result.dataset.ok = String(ok)
  if (!ok) return
  go.hidden = cancel.hidden = true
  document.querySelector<HTMLElement>('#next')!.hidden = true
  close.hidden = false
  close.focus()
}
if (site) Object.assign(document.querySelector<HTMLElement>('#site')!, { hidden: false, textContent: site })
else { told(say('allowNoSite'), false); go.disabled = true }
if (site) void allowedSites().then((sites) => { if (sites.includes(site)) told(say('allowedBefore'), true) })
go.focus()
go.addEventListener('click', () => {
  if (!site) return
  go.disabled = true
  // (straight from the click: the browser's prompt needs its moment)
  void allowSite(site).then(async (ok) => {
    if (!ok) return told(say('allowDenied'), false)
    told(say('allowed'), true)
    for (const tab of await browser.tabs.query({})) { // (the site's pages open now: loaded again, the connection script in them)
      try { if (tab.id != null && tab.url && new URL(tab.url).origin === site) await browser.tabs.reload(tab.id) } catch { /* not an address */ }
    }
  }, (e) => told(say('allowFailed', e instanceof Error ? e.message : String(e)), false)).finally(() => { go.disabled = false })
})
for (const b of [cancel, close]) b.addEventListener('click', () => window.close())
addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close() })
