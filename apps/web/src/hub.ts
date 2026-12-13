// The server, through the hub (hubcat.ghyeok.com's hidden iframe: @corecat/client), as every CSW Studio app has it: whether this
// browser is connected, to which server and as whom, and why the server can't be reached (`problem`). What pdfcat keeps there is
// account.ts's and shelf.ts's. Connected, the other apps can be reached through it (family.find in bibcat.tsx),
// and they can ask pdfcat to open a PDF (`open`, answered in App.tsx). Each pdfcat page open here has its own iframe.
//
// The hub's address is corecat's to say (@corecat/client's hubOrigin): hubcat.ghyeok.com at *.ghyeok.com; at a server's own site, the
// hub its /_corecat/site.json names (read as the page runs, nothing built in); elsewhere none ("web only"). Only on this computer
// (localhost, *.localhost: a test or development build) another may be given, in localStorage 'pdfcat:hub' (the tests' own hub).
import { useSyncExternalStore } from 'react'
import { HUB, hub, HubError, type HubState, type Reason } from '@corecat/client'
import { hubOrigin as siteHub } from '@corecat/client/site'

export type Me = { id: number; username: string; name: string; avatar: string | null; color?: string; admin?: boolean }
/** What the page shows of the connection. `loaded`: the hub was looked for (it may not have come: `hub.hub` false, "web only") */
export type Conn = { loaded: boolean; hub: HubState; me: Me | null }

const local = () => ['localhost', '127.0.0.1'].includes(location.hostname) || location.hostname.endsWith('.localhost')
/** The hub given for trying things out on this computer (localStorage 'pdfcat:hub'), or null */
function triedHub() {
  if (!local()) return null
  try { const h = localStorage.getItem('pdfcat:hub'); return h ? new URL(h).origin : null } catch { return null }
}
/** The hub for this page (null: none, "web only"), asked once */
let hubAt: Promise<string | null> | null = null
// (at localhost itself, nothing: no server's own site is there, and asking for its site.json would only be a 404. A server's own site
// tried on this computer is at <name>.<anything>.localhost, which is asked as any other)
export const hubOrigin = () => (hubAt ??= (async () => triedHub() ?? (['localhost', '127.0.0.1'].includes(location.hostname) ? null : await siteHub().catch(() => null)))())
let hubKnown: string | null = null

let conn: Conn = { loaded: false, hub: hub.state, me: null }
const listeners = new Set<() => void>()
let lastKey = ''
/** Whose the account's data here is: its server and id, now or (signed out just now) last ('' : none yet) */
export const accountKey = () => lastKey
function set(patch: Partial<Conn>) {
  conn = { ...conn, ...patch }
  if (conn.hub.server && conn.hub.user) lastKey = `${conn.hub.server} ${conn.hub.user.id}`
  for (const l of listeners) l()
}
export const state = () => conn
export const onConn = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
export const useConn = () => useSyncExternalStore(onConn, state)

/** GET /api/core/me: who's connected (the hub lets an app ask that, and its own /api/pdfcat/..., nothing else) */
let meFor = 0
async function lookMeUp() {
  const id = conn.hub.user?.id ?? 0
  if (!conn.hub.server || !id) { meFor = 0; if (conn.me) set({ me: null }); return }
  if (meFor === id && conn.me) return
  meFor = id
  try {
    const r = await hub.api('GET', '/api/core/me')
    if (meFor === id && r.status < 300) set({ me: r.body as Me })
    else if (meFor === id) meFor = 0
  } catch { if (meFor === id) meFor = 0 } // (tried again at the next change)
}

let started: Promise<Conn> | null = null
/** The hub's iframe put in (once), and followed from then on */
export function startHub(): Promise<Conn> {
  started ??= (async () => {
    hubKnown = await hubOrigin()
    if (!hubKnown) { set({ loaded: true }); return conn }
    hub.on('change', (s) => { set({ hub: s }); void lookMeUp() })
    const s = await hub.ready({ hub: hubKnown, wait: 8000 }).catch(() => hub.state)
    set({ loaded: true, hub: s })
    await lookMeUp()
    return conn
  })()
  return started
}

/** To the hub's /connect (the server's address is given there), and back to this page once connected */
export const connect = () => hub.connect(location.href)
/** The hub's own page for the connection: disconnecting, or another account (for every app at once) */
export const manageUrl = () => `${hubKnown ?? HUB}/account/`
/** The hub's address as a person reads it (hubcat.ghyeok.com, or a server's own site's) */
export const hubName = () => new URL(hubKnown ?? HUB).host

/** Why it failed, for a person: the hub's reason */
export const reasonOf = (e: unknown): Reason | 'server' => (e instanceof HubError ? e.reason ?? 'unreachable' : 'server')

/** The account's photo, as an address this page can show (fetched through the hub); null: none */
const photos = new Map<string, Promise<string | null>>()
export function photo(me: Me | null): Promise<string | null> {
  if (!me?.avatar) return Promise.resolve(null)
  if (!photos.has(me.avatar)) photos.set(me.avatar, hub.download(me.avatar).then((r) => (r.status < 300 && r.body instanceof Blob ? URL.createObjectURL(r.body) : null), () => null))
  return photos.get(me.avatar)!
}

export { hub, HubError }
