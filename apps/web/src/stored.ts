// What pdfcat keeps in this browser (see privacy.html), as it can be let go of from the About dialog: one kind at a time, or all of it
const KEYS = { signatures: 'pdfcat:signatures', places: 'pdfcat:places', pipelines: 'pdfcat:workflows' } as const
export type Kept = keyof typeof KEYS | 'ocr'

const local = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }

/** How many of each there are (the text reader's files: whether they're there) */
export async function keptNow(): Promise<Record<Kept, number>> {
  const count = (key: string) => { try { const all: unknown = JSON.parse(local(key) ?? '[]'); return Array.isArray(all) ? all.length : all && typeof all === 'object' ? Object.keys(all).length : 0 } catch { return 0 } }
  let ocr = 0
  try { ocr = (await (await caches.open('ocr-files')).keys()).length } catch { /* none kept */ }
  return { signatures: count(KEYS.signatures), places: count(KEYS.places), pipelines: count(KEYS.pipelines), ocr }
}

/** How much room this site takes in the browser, in bytes (if it's told) */
export async function roomTaken() {
  try { return (await navigator.storage.estimate()).usage ?? null } catch { return null }
}

export async function forget(what: Kept) {
  if (what === 'ocr') {
    try { await caches.delete('ocr-files') } catch { /* none kept */ }
    return
  }
  try { localStorage.removeItem(KEYS[what]) } catch { /* not allowed */ }
}

/** All of it: the documents kept open and their copies too, the settings, pdfcat's own files; then it starts anew */
export async function forgetAll() {
  try { for (const key of Object.keys(localStorage)) if (key.startsWith('pdfcat:')) localStorage.removeItem(key) } catch { /* not allowed */ }
  try { sessionStorage.clear() } catch { /* not allowed */ }
  try { for (const name of await caches.keys()) await caches.delete(name) } catch { /* none */ }
  // (those open here go once the page is left, which it is at once)
  try { for (const { name } of await indexedDB.databases()) if (name === 'pdfcat' || name?.startsWith('pdfcat-')) indexedDB.deleteDatabase(name) } catch { /* not told */ }
}
