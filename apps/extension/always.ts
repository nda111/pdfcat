// Whether every PDF opened in the browser is opened in pdfcat: the user's choice, for which (and only then) all sites are asked for
const EVERYWHERE = { origins: ['https://*/*', 'http://*/*'] }
export const isAlways = async () => !!(await browser.storage.local.get<{ always?: boolean }>('always')).always && (import.meta.env.MODE === 'test' || (await browser.permissions.contains(EVERYWHERE)))
/** The script that does it (entrypoints/replace.ts) is in pages only while it's switched on (in their frames too: a PDF may be shown in one that's most of the page) */
export async function putInPages(on: boolean) {
  const id = 'replace', there = (await browser.scripting.getRegisteredContentScripts({ ids: [id] })).length > 0
  if (there) await browser.scripting.unregisterContentScripts({ ids: [id] })
  if (on) await browser.scripting.registerContentScripts([{ id, js: ['replace.js'], matches: ['http://*/*', 'https://*/*', 'file:///*'], allFrames: true, runAt: 'document_start', persistAcrossSessions: true }])
}
/** (right after a click: the browser asks then) */
export async function setAlways(on: boolean): Promise<boolean> {
  const allowed = on && (await browser.permissions.request(EVERYWHERE))
  await browser.storage.local.set({ always: allowed })
  await putInPages(allowed)
  if (!on) await browser.permissions.remove(EVERYWHERE).catch(() => {})
  return allowed
}
