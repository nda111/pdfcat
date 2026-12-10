// The family's apps at addresses of the user's own (a server of one's own, say), which can't be named in the manifest as *.ghyeok.com is
// (see family.ts): each is linked by the user, in link.html, once. It's allowed then, and bridge.ts is put in its pages, which hands on
// what they ask (the same as what *.ghyeok.com asks directly) and the answers.

/** An address's origin, if it's one that may be linked: a web page's, and not *.ghyeok.com's (which needs no link) */
export function originOf(address: string) {
  try {
    const { protocol, origin } = new URL(address)
    return /^https?:$/.test(protocol) && !/^https:\/\/([a-z0-9-]+\.)*ghyeok\.com$/.test(origin) ? origin : ''
  } catch { return '' }
}
/** (match patterns have no port: the bridge is in all of that host's pages, and says what's asked only for an origin linked) */
const patternOf = (origin: string) => { const { protocol, hostname } = new URL(origin); return `${protocol}//${hostname}/*` }

export const linkedIn = async () => (await browser.storage.local.get<{ linked?: string[] }>('linked')).linked ?? []

export async function putBridges(origins: string[]) {
  const id = 'bridge'
  if ((await browser.scripting.getRegisteredContentScripts({ ids: [id] })).length) await browser.scripting.unregisterContentScripts({ ids: [id] })
  if (origins.length) await browser.scripting.registerContentScripts([{ id, js: ['bridge.js'], matches: [...new Set(origins.map(patternOf))], runAt: 'document_start', persistAcrossSessions: true }])
}
/** (right after a click: the browser asks then) */
export async function link(origin: string) {
  if (!origin || !(await browser.permissions.request({ origins: [patternOf(origin)] }))) return false
  const all = [...new Set([...(await linkedIn()), origin])]
  await browser.storage.local.set({ linked: all, ignored: (await ignoredIn()).filter((o) => o !== origin) })
  await putBridges(all)
  return true
}
export async function unlink(origin: string) {
  const all = (await linkedIn()).filter((o) => o !== origin)
  await browser.storage.local.set({ linked: all })
  await putBridges(all)
  // (the site isn't given up while another of its ports is linked, or everything is allowed for "Always open PDFs in pdfcat")
  if (!all.some((o) => patternOf(o) === patternOf(origin))) await browser.permissions.remove({ origins: [patternOf(origin)] }).catch(() => {})
}

// ---- finding them: each server of the family's apps says which of them are on its computer, at /.well-known/csw-studio.json
// (each app writes itself into ~/.csw-studio/apps/ as it starts; any of them serves all that's there: see bibcat's .claude/tasks/12_family_find.md).
// Asked of the servers known already (the linked ones), so one that's linked shows the rest on its computer.
export type Found = { origin: string; app: string; version?: string }
type Said = { apps?: { app?: string; version?: string; address?: string; port?: number; scheme?: string }[] }

export const ignoredIn = async () => (await browser.storage.local.get<{ ignored?: string[] }>('ignored')).ignored ?? []
export async function ignore(origin: string) {
  await browser.storage.local.set({ ignored: [...new Set([...(await ignoredIn()), origin])] })
}
export async function find(): Promise<Found[]> {
  const [linked, ignored] = await Promise.all([linkedIn(), ignoredIn()]), found = new Map<string, Found>()
  await Promise.all([...new Set(linked)].map(async (asked) => {
    try {
      const said = (await (await fetch(new URL('/.well-known/csw-studio.json', asked), { signal: AbortSignal.timeout(4000), cache: 'no-store' })).json()) as Said
      for (const one of said.apps ?? []) {
        // (where it says it is, if it knows (behind a proxy it may not); else at a port of the same host)
        const there = one.address ?? (one.port ? `${one.scheme ?? new URL(asked).protocol.slice(0, -1)}://${new URL(asked).hostname}:${one.port}` : '')
        const origin = originOf(there)
        if (origin && one.app && !linked.includes(origin) && !ignored.includes(origin)) found.set(origin, { origin, app: String(one.app), version: one.version })
      }
    } catch { /* not there, or not one that says */ }
  }))
  return [...found.values()]
}
