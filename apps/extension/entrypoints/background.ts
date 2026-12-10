// Opens the PDF being looked at, or a link to one, in pdfcat: to be read, or (by the menu) to be changed.
//
// No site's pages can be read without being asked to: a click on the menu allows the tab it's in (activeTab),
// and the PDF is read from within that tab, as whoever is signed in there. Only for a link to another site is that site
// asked for, once.
import { isAlways, putInPages, setAlways } from '../always'
import { packPage } from '../page'
import { originsOf } from '../web'
import { CAPS, hello, isFamily } from '../family'
import { link, linkedIn, originOf } from '../linked'
import { EDITOR_URL, nameOf, PIECE, type Moved, type Mode, type ToEditor, type Trouble } from '../editor'


class Blocked extends Error {}
/** pdfcat's site didn't come up in time */
class NotThere extends Error {}

export default defineBackground(() => {
  const say = (name: string) => browser.i18n.getMessage(name as never), MODES = [['view', 'openView'], ['edit', 'openEdit']] as const
  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    if (reason === 'install' && import.meta.env.MODE !== 'test') void setUp()
    await browser.contextMenus.removeAll()
    // (more than one for the same place, the browser puts them under the extension's name)
    for (const [mode, title] of MODES) {
      browser.contextMenus.create({ id: `link ${mode}`, contexts: ['link'], title: say(mode === 'view' ? 'openLinkView' : 'openLinkEdit') })
      browser.contextMenus.create({ id: `page ${mode}`, contexts: ['page', 'frame'], documentUrlPatterns: ['*://*/*.pdf*', '*://*/*.PDF*', 'file:///*.pdf', 'file:///*.PDF', '*://arxiv.org/pdf/*', '*://*.arxiv.org/pdf/*', '*://openreview.net/pdf*'], title: say(title) })
      browser.contextMenus.create({ id: `button ${mode}`, contexts: ['action'], title: say(title) })
    }
    browser.contextMenus.create({ id: 'web', contexts: ['page', 'action'], documentUrlPatterns: ['http://*/*', 'https://*/*'], title: say('webMenu') })
    const always = await isAlways()
    await putInPages(always)
    browser.contextMenus.create({ id: 'always', contexts: ['action'], type: 'checkbox', checked: always, title: say('always') })
    // (the family's apps on servers of one's own: see linked.ts)
    browser.contextMenus.create({ id: 'linked', contexts: ['action'], title: say('menuLinked') })
    browser.contextMenus.create({ id: 'linked here', parentId: 'linked', contexts: ['action'], title: say('menuLinkHere') })
    browser.contextMenus.create({ id: 'linked find', parentId: 'linked', contexts: ['action'], title: say('menuFind') })
    browser.contextMenus.create({ id: 'linked manage', parentId: 'linked', contexts: ['action'], title: say('menuManage') })
  })
  // (PDFs come to the viewer by themselves, or by the menus: the button is for how)
  browser.action.onClicked.addListener(() => void setUp())
  async function setUp(part = '') {
    const url = browser.runtime.getURL('/setup.html'), [there] = await browser.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [url] })
    if (!there) return void (await browser.tabs.create({ url: url + part }))
    await browser.tabs.update(there.tabId, { active: true, ...(part && { url: url + part }) })
    await browser.windows.update(there.windowId, { focused: true })
  }
  browser.contextMenus.onClicked.addListener((info, tab) => {
    const [what, mode = 'view'] = String(info.menuItemId).split(' ') as [string, Mode?]
    // (the site in front linked, asked right away (only right after a click can it be): then where they're listed. One that can't be is shown there too.)
    if (what === 'linked') {
      const origin = mode === ('here' as Mode) ? originOf(tab?.url ?? '') : ''
      if (origin) return void link(origin).finally(() => void setUp('#linked'))
      return void setUp(mode === ('find' as Mode) ? '#find' : '#linked')
    }
    if (what === 'always') void setAlways(!!info.checked)
      .finally(() => void tick())
    else if (what === 'web' && tab?.id !== undefined) void pack(tab.id, tab.url ?? '')
    else if (what === 'page' && info.frameId && info.frameUrl) void openLink(info.frameUrl, tab, mode) // (one within the page)
    else if ((what === 'page' || what === 'button') && tab) void openTab(tab, mode)
    else if (what === 'link' && info.linkUrl) void openLink(info.linkUrl, tab, mode)
  })

  // ---- every PDF, if that's switched on (see always.ts): typed into the address bar, followed to, or a file on this computer
  const tick = async () => {
    const on = await isAlways()
    await browser.contextMenus.update('always', { checked: on }).catch(() => {})
    return on
  }
  browser.permissions.onRemoved.addListener(() => void tick().then((on) => { if (!on) return putInPages(false) }))
  browser.storage.onChanged.addListener(() => void tick())
  // (an update of the extension takes the script out)
  browser.runtime.onStartup.addListener(() => void tick().then(putInPages))

  /**
   * A PDF's page with the viewer in it wants its file. (`page`: that very page. Loaded again, there's another in the tab, which asks for itself: nothing is done for the one
   * before any more.) `inner`: it's a frame within the tab's page, whose PDF is at that address; it's read there, and called as the page is
   */
  async function replace(tab: Browser.tabs.Tab, page: string, frame: string, inner?: { url: string; frameId: number }) {
    const id = tab.id!, url = inner?.url ?? tab.url ?? '', name = inner && tab.title?.trim() ? `${tab.title.trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 120)}.pdf` : nameOf(url), say = (message: object) => browser.tabs.sendMessage(id, message, { documentId: page })
    latest.set(id, page)
    try {
      const coming = comesUp(id, undefined, 20_000, frame), pieces = url.startsWith('file:') ? read(url) : readInTab(id, url, inner?.frameId)
      coming.catch(() => {})
      const first = await pieces.next()
      if (first.done || !isPdfAt(first.value)) throw new Error('not a PDF')
      await hand({ tabId: id, frameId: (await coming).frameId }, name, 'view', first.value, pieces)
      await say({ type: 'shown', name })
    } catch (e) {
      if (latest.get(id) !== page) return
      console.error(e)
      await say({ type: 'not shown' }).catch(() => {})
      // (only where the site lets nothing be shown in its page, the tab itself is the viewer: its address is another then)
      if (e instanceof Blocked && !url.startsWith('file:')) await send(() => read(url), url, 'view', id)
    } finally {
      if (latest.get(id) === page) latest.delete(id)
    }
  }
  const latest = new Map<number, string>()

  // ---- a web page as a PDF: read as it's shown, in its tab, and laid out on paper by pdfcat
  async function pack(tabId: number, url: string) {
    try {
      const tab = await browser.tabs.get(tabId)
      if (await isPdf(tab)) return void (await openTab(tab, 'edit'))
      packing.add(tabId)
      const key = `pdfcat-${crypto.randomUUID()}`, [made] = await browser.scripting.executeScript({ target: { tabId }, func: packPage, args: [key] }), result = made?.result
      if (!result?.size) throw new Error('not read')
      const pieces = piecesIn(tabId, key, result.size), first = await pieces.next(), name = `${(result.title.trim() || new URL(url).hostname).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 80)}.html`
      if (first.done) throw new Error('not read')
      await hand(await editor('edit'), name, 'edit', first.value, pieces, true)
    } catch (e) {
      console.error(e)
      await trouble('web', url)
    } finally {
      packing.delete(tabId)
    }
  }
  // What pdfcat's site asks to be read by its address is read only once the user has said so, in the extension's own window, each time: were the
  // site ever not what it should be, it couldn't have the user's other sites read for it, as they're signed in there.
  const confirm = (query: Record<string, string>) => browser.windows.create({ url: browser.runtime.getURL(`/web.html?${new URLSearchParams(query)}`), type: 'popup', width: 600, height: 440 })
  /** One that's asked for by its address: opened, read, and closed again (`confirmed`: the user has said so, and allowed its site) */
  async function packAt(url: string, confirmed = false) {
    const origins = originsOf(url)
    if (!origins) return trouble('web', url)
    if (!confirmed || !(await browser.permissions.contains({ origins }))) return void (await confirm({ url }))
    const tab = await browser.tabs.create({ url, active: false }) // (behind the editor: it's only there to be read)
    await new Promise<void>((loaded) => {
      const timer = setTimeout(done, 30_000), changed = (id: number, to: { status?: string }) => { if (id === tab.id && to.status === 'complete') done() }
      function done() { clearTimeout(timer); browser.tabs.onUpdated.removeListener(changed); loaded() }
      browser.tabs.onUpdated.addListener(changed)
    })
    await new Promise((go) => setTimeout(go, 800)) // (what its scripts put there)
    await pack(tab.id!, url)
    await browser.tabs.remove(tab.id!).catch(() => {})
  }
  /** A PDF asked for by its address, for the viewer that asked: one more of its files (`confirmed`: as above) */
  async function openAt(url: string, to: Where, confirmed = false) {
    const origins = originsOf(url), failed = (what: Trouble) => tell(to, { type: 'trouble', trouble: what, name: nameOf(url) }).catch(() => {})
    if (!origins) return failed('failed')
    if (!confirmed || !(await browser.permissions.contains({ origins }))) return void (await confirm({ url, tab: String(to.tabId), frame: String(to.frameId) }))
    try {
      const pieces = read(url), first = await pieces.next()
      if (first.done || !isPdfAt(first.value)) return void (await failed(first.done ? 'failed' : 'notPdf'))
      await hand(to, nameOf(url), 'view', first.value, pieces, false, {})
    } catch (e) {
      console.error(e)
      await failed('failed')
    }
  }
  /** A picture or a style for such a page, from another site: only where that's been allowed */
  async function resource(url: string): Promise<string | null> {
    try {
      if (!/^https?:$/.test(new URL(url).protocol) || nearby(new URL(url).hostname)) return null
      const answer = await fetch(url, { signal: AbortSignal.timeout(8000) }), blob = answer.ok ? await answer.blob() : null
      if (!blob || blob.size > 12_000_000) return null
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let text = ''
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return `data:${blob.type || 'application/octet-stream'};base64,${btoa(text)}`
    } catch { return null }
  }
  /** (what's on this computer, or its own network: a page that's read gets nothing of those through the extension) */
  const nearby = (host: string) => /^(localhost|.*\.local|.*\.internal|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[)/i.test(host) || !host.includes('.')
  // (a page may ask only while it's being read)
  const packing = new Set<number>()

  // ---- reading

  async function openTab(tab: Browser.tabs.Tab, mode: Mode) {
    const url = tab.url ?? ''
    if (!(await isPdf(tab))) return void (await editor(mode)) // (nothing to open: pdfcat itself)
    if (url.startsWith('file:')) return readHere(url, mode)
    await send(() => readInTab(tab.id!, url), url, mode)
  }

  async function openLink(url: string, tab?: Browser.tabs.Tab, mode: Mode = 'view') {
    if (url.startsWith('file:')) return readHere(url, mode)
    if (!/^https?:/.test(url)) return notice('failed')
    const { origin } = new URL(url)
    if (tab?.url && tab.id !== undefined && new URL(tab.url).origin === origin) return send(() => readInTab(tab.id!, url), url, mode)
    // (asked before anything else: it's allowed only right after the click)
    if (await browser.permissions.request({ origins: [`${origin}/*`] })) await send(() => read(url), url, mode)
  }

  /** A file on this computer: the user has to allow the extension those, in its settings */
  async function readHere(url: string, mode: Mode) {
    if (await browser.extension.isAllowedFileSchemeAccess()) await send(() => read(url), url, mode)
    else await trouble('fileAccess', url, mode)
  }

  async function isPdf(tab: Browser.tabs.Tab) {
    try {
      const [result] = await browser.scripting.executeScript({ target: { tabId: tab.id! }, func: () => document.contentType })
      return result?.result === 'application/pdf'
    } catch {
      return /\.pdf$/i.test(nameOf(tab.url ?? '')) // (a page that can't be looked into)
    }
  }

  async function* read(url: string) {
    const response = await fetch(url, { credentials: 'include' }).catch(() => fetch(url, { credentials: 'omit' }))
    if (!response.ok && !url.startsWith('file:')) throw new Error(String(response.status))
    const bytes = new Uint8Array(await response.arrayBuffer())
    for (let at = 0; at < bytes.length; at += PIECE) {
      let text = ''
      for (let i = at; i < Math.min(at + PIECE, bytes.length); i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, at + PIECE)))
      yield btoa(text)
    }
  }

  /** The same from within a tab: read there once, then handed over piece by piece */
  /** (`frameId`: in that frame of it, where what's signed in for the file is) */
  async function* readInTab(tabId: number, url: string, frameId?: number) {
    const key = `pdfcat-${crypto.randomUUID()}`, target = frameId ? { tabId, frameIds: [frameId] } : { tabId }
    const run = async <A extends unknown[], R>(func: (...args: A) => R, ...args: A) =>
      (await browser.scripting.executeScript({ target, func: func as never, args: args as never }))[0]?.result as Awaited<R> | null | undefined
    const size = await run(async (key: string, url: string) => {
      try {
        // (as the browser had it already, if it can: a link that works once has been used; moved to another site, without what's signed in)
        const response = await fetch(url, { credentials: 'include', cache: 'force-cache' }).catch(() => fetch(url, { credentials: 'omit', cache: 'force-cache' }))
        if (!response.ok) return -1
        const blob = await response.blob()
        ;(globalThis as unknown as Record<string, Blob>)[key] = blob
        return blob.size
      } catch {
        return -1
      }
    }, key, url)
    if (!size || size < 0) throw new Error('not read')
    yield* piecesIn(tabId, key, size, frameId)
  }
  /** What's kept in a tab under that name, piece by piece; then it's gone there */
  async function* piecesIn(tabId: number, key: string, size: number, frameId?: number) {
    const target = frameId ? { tabId, frameIds: [frameId] } : { tabId }
    const run = async <A extends unknown[], R>(func: (...args: A) => R, ...args: A) =>
      (await browser.scripting.executeScript({ target, func: func as never, args: args as never }))[0]?.result as Awaited<R> | null | undefined
    try {
      for (let at = 0; at < size; at += PIECE) {
        const piece = await run((key: string, at: number, length: number) => new Promise<string>((resolve) => {
          const reader = new FileReader()
          reader.onload = () => resolve((reader.result as string).split(',')[1]!)
          reader.readAsDataURL((globalThis as unknown as Record<string, Blob>)[key]!.slice(at, at + length))
        }), key, at, PIECE)
        if (!piece) throw new Error('not read')
        yield piece
      }
    } finally {
      await run((key: string) => { delete (globalThis as unknown as Record<string, Blob>)[key] }, key).catch(() => {})
    }
  }

  // ---- handing over

  /** `into`: the tab that's to be pdfcat then; without one, the one there is */
  async function send(pieces: () => AsyncGenerator<string>, url: string, mode: Mode, into?: number) {
    const name = nameOf(url)
    try {
      const reading = pieces()
      const first = await reading.next() // (read, or not, before the editor comes up)
      const isOne = !first.done && isPdfAt(first.value)
      if (!isOne && into !== undefined) return
      if (first.done) return trouble('failed', url, mode)
      if (!isOne) return trouble('notPdf', url, mode)
      const to = into === undefined ? await editor(mode) : await comesUp(into, () => browser.tabs.update(into, { url: `${EDITOR_URL}#${mode}/${crypto.randomUUID()}` }))
      await hand(to, name, mode, first.value, reading)
    } catch (e) {
      console.error(e)
      if (into === undefined) await trouble('failed', url, mode, e)
    }
  }
  const isPdfAt = (data: string) => atob(data.slice(0, 1368)).includes('%PDF-')
  async function hand(to: Where, name: string, mode: Mode, first: string, rest: Iterable<string> | AsyncIterable<string>, page = false, moved?: Moved) {
    const id = crypto.randomUUID()
    await tell(to, { type: 'start', id, name, mode, page, moved })
    await tell(to, { type: 'piece', id, data: first })
    for await (const data of rest) await tell(to, { type: 'piece', id, data })
    await tell(to, { type: 'end', id })
  }
  /** What went wrong, told in pdfcat. Where pdfcat isn't there to tell it (its tab was closed, or its site didn't come up), on the toolbar button instead: not in more tabs that don't come up either. */
  async function trouble(what: Trouble, url: string, mode: Mode = 'edit', cause?: unknown) {
    if (cause instanceof NotThere || /Receiving end does not exist|No tab with id|Could not establish connection/i.test(String(cause))) return notice(what)
    try {
      await tell(await editor(mode), { type: 'trouble', trouble: what, name: what === 'web' ? url : nameOf(url) })
    } catch (e) {
      console.error(e)
      notice(what)
    }
  }
  /** A mark on the toolbar button for a while, and what it's about in its tooltip */
  function notice(what: Trouble) {
    void browser.action.setBadgeBackgroundColor({ color: '#d31510' })
    void browser.action.setBadgeText({ text: '!' })
    void browser.action.setTitle({ title: say(`trouble_${what}`) || say('settings') })
    setTimeout(() => { void browser.action.setBadgeText({ text: '' }); void browser.action.setTitle({ title: say('settings') }) }, 12_000)
  }
  type Where = { tabId: number; /** (a page within another) */ frameId: number }
  const tell = ({ tabId, frameId }: Where, message: ToEditor) => browser.tabs.sendMessage(tabId, message, { frameId })

  // ---- a viewer in a PDF's own page that's to have more files: that address is of the one, so the tab goes on at pdfcat's own, with all of them
  const moving = new Map<number, { name: string; moved: Moved; pieces: string[] }[]>()
  async function moveOn(tabId: number) {
    const files = moving.get(tabId) ?? []
    moving.delete(tabId)
    if (!files.length) return
    const to = await comesUp(tabId, () => browser.tabs.update(tabId, { url: `${EDITOR_URL}#view/${crypto.randomUUID()}` }))
    for (const { name, moved, pieces } of files) await hand(to, name, 'view', pieces[0]!, pieces.slice(1), false, { ...moved, of: files.length })
  }

  /** Where a file goes, in front: a viewer, always a new one (each has one file); or the editor, the one there is or a new one. Once it's ready. */
  async function editor(mode: Mode): Promise<Where> {
    if (mode === 'view') return comesUp((await browser.tabs.create({ url: `${EDITOR_URL}#view/${crypto.randomUUID()}` })).id!)
    const { editorTab } = await browser.storage.session.get<{ editorTab?: number }>('editorTab')
    if (editorTab !== undefined && (await tell({ tabId: editorTab, frameId: 0 }, { type: 'there?' }).catch(() => false))) {
      const tab = await browser.tabs.update(editorTab, { active: true })
      if (tab?.windowId !== undefined) await browser.windows.update(tab.windowId, { focused: true })
      return { tabId: editorTab, frameId: 0 }
    }
    const tab = await browser.tabs.create({ url: `${EDITOR_URL}#${mode}` })
    return comesUp(tab.id!)
  }
  /** Once it's ready for files there */
  async function comesUp(tabId: number, start?: () => Promise<unknown>, within = 25_000, frame = ''): Promise<Where> {
    const key = `${tabId} ${frame}`
    let mine: (frameId: number | null) => void
    const ready = new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new NotThere('the editor did not come up')), within)
      waiting.set(key, mine = (frameId) => {
        clearTimeout(timer)
        if (frameId === null) reject(new Blocked('the page lets nothing be shown in it'))
        else resolve(frameId)
      })
    })
    try {
      await start?.()
      return { tabId, frameId: await ready }
    } finally {
      if (waiting.get(key) === mine!) waiting.delete(key) // (not another's, that came since)
    }
  }
  // ---- the family's apps (see family.ts): what one of them may ask, from its page at *.ghyeok.com, or through bridge.ts at an address the user has linked (linked.ts)
  async function asked(message: { type?: unknown; url?: unknown; mode?: unknown }): Promise<object> {
    const type = String(message?.type ?? '')
    if (type === 'hello') return { ...hello(browser.runtime.getManifest().version), editor: EDITOR_URL }
    if (!(CAPS as readonly string[]).includes(type)) return { ok: false, reason: 'unknown' }
    // (a PDF at an address, read as the user, into pdfcat: only where reading that site is already allowed, as no one has clicked here)
    const url = String(message.url ?? ''), mode: Mode = message.mode === 'edit' ? 'edit' : 'view', origins = originsOf(url)
    if (!origins) return { ok: false, reason: 'address' }
    if (!(await browser.permissions.contains({ origins }))) return { ok: false, reason: 'permission' }
    void send(() => read(url), url, mode)
    return { ok: true }
  }
  browser.runtime.onMessageExternal.addListener((message, sender, answer) => {
    const origin = sender.origin ?? (sender.url ? new URL(sender.url).origin : '')
    const here = (import.meta.env.MODE === 'test' || import.meta.env.DEV) && /^http:\/\/localhost(:\d+)?$/.test(origin) // (see wxt.config.ts)
    if (!isFamily(origin) && !here) return void answer({ ok: false, reason: 'origin' })
    return void asked(message).then(answer), true
  })
  const waiting = new Map<string, (frameId: number | null) => void>()
  browser.runtime.onMessage.addListener((message, sender, answer) => {
    // (asked by the viewer, which offers it)
    if (message?.type === 'default?') return void isAlways().then(answer, () => answer(true)), true
    if (message?.type === 'replace' && sender.tab?.id !== undefined && sender.documentId) return void replace(sender.tab, sender.documentId, String(message.frame ?? ''), sender.frameId && message.url ? { url: String(message.url), frameId: sender.frameId } : undefined)
    // (a frame with a PDF in it is the page's own PDF if it's most of the tab: half of it, and most of its width)
    if (message?.type === 'big frame?' && sender.tab?.id !== undefined) {
      const { width = 0, height = 0 } = sender.tab, w = Number(message.width) || 0, h = Number(message.height) || 0
      return answer(width > 0 && height > 0 && w * h >= 0.5 * width * height && w >= 0.6 * width), true
    }
    if (message?.type === 'blocked' && sender.tab?.id !== undefined) return void waiting.get(`${sender.tab.id} ${message.frame}`)?.(null)
    if (message?.type === 'resource' && sender.id === browser.runtime.id && sender.tab?.id !== undefined && packing.has(sender.tab.id)) return void resource(String(message.url)).then(answer), true
    // (it comes back to the editor that asked)
    if (message?.type === 'web' && sender.url?.startsWith(EDITOR_URL) && sender.tab?.id !== undefined) return void browser.storage.session.set({ editorTab: sender.tab.id }).then(() => packAt(String(message.url)))
    if (message?.type === 'pdf' && sender.url?.startsWith(EDITOR_URL) && sender.tab?.id !== undefined) return void openAt(String(message.url), { tabId: sender.tab.id, frameId: sender.frameId ?? 0 })
    if (message?.type === 'pdf allowed' && sender.url?.startsWith(browser.runtime.getURL('/web.html'))) return answer(true), void openAt(String(message.url), { tabId: Number(message.tab), frameId: Number(message.frame) }, true)
    if (message?.type === 'web allowed' && sender.url?.startsWith(browser.runtime.getURL('/web.html'))) return answer(true), void packAt(String(message.url), true)
    if (message?.type === 'setup') return void setUp()
    if (message?.type === 'family' && sender.id === browser.runtime.id && sender.tab && sender.origin) {
      const origin = sender.origin
      return void linkedIn().then((all) => (all.includes(origin) ? asked(message.message) : { ok: false, reason: 'origin' })).then(answer), true
    }
    if (sender.tab?.id !== undefined && sender.url?.startsWith(EDITOR_URL)) {
      const id = sender.tab.id
      if (message?.type === 'move begins') return void moving.set(id, []), answer(true)
      if (message?.type === 'move file') return void moving.get(id)?.push({ name: String(message.name), moved: message.moved, pieces: [] }), answer(true)
      if (message?.type === 'move piece') return void moving.get(id)?.at(-1)?.pieces.push(String(message.data)), answer(true)
      if (message?.type === 'move ends') return answer(true), void moveOn(id).catch(console.error)
    }
    if ((message?.type !== 'editor' && message?.type !== 'viewer') || sender.tab?.id === undefined) return
    if (message.type === 'editor' && !sender.frameId) void browser.storage.session.set({ editorTab: sender.tab.id })
    waiting.get(`${sender.tab.id} ${message.frame ?? ''}`)?.(sender.frameId ?? 0)
  })

  // (for the tests, which can't click the menus)
  if (import.meta.env.MODE === 'test') Object.assign(globalThis, { openTab, openLink, pack, always: async () => { await browser.storage.local.set({ always: true }); await putInPages(true) } })
})
