// Opens the PDF being looked at, or a link to one, in pdfcat: to be read, or (by the menu) to be changed.
//
// No site's pages can be read without being asked to: a click on the menu allows the tab it's in (activeTab),
// and the PDF is read from within that tab, as whoever is signed in there. Only for a link to another site is that site
// asked for, once.
import { isAlways, putInPages, setAlways } from '../always'
import { EDITOR_URL, type Mode, type ToEditor, type Trouble } from '../editor'

const PIECE = 3 * 2 ** 20 // (bytes; a multiple of three, so the pieces' base64 needs no padding in between)

export default defineBackground(() => {
  const say = (name: string) => browser.i18n.getMessage(name as never), MODES = [['view', 'openView'], ['edit', 'openEdit']] as const
  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    if (reason === 'install' && import.meta.env.MODE !== 'test') void setUp()
    await browser.contextMenus.removeAll()
    // (more than one for the same place, the browser puts them under the extension's name)
    for (const [mode, title] of MODES) {
      browser.contextMenus.create({ id: `link ${mode}`, contexts: ['link'], title: say(mode === 'view' ? 'openLinkView' : 'openLinkEdit') })
      browser.contextMenus.create({ id: `page ${mode}`, contexts: ['page', 'frame'], documentUrlPatterns: ['*://*/*.pdf*', 'file:///*.pdf'], title: say(title) })
      browser.contextMenus.create({ id: `button ${mode}`, contexts: ['action'], title: say(title) })
    }
    const always = await isAlways()
    await putInPages(always)
    browser.contextMenus.create({ id: 'always', contexts: ['action'], type: 'checkbox', checked: always, title: say('always') })
  })
  // (PDFs come to the viewer by themselves, or by the menus: the button is for how)
  browser.action.onClicked.addListener(() => void setUp())
  async function setUp() {
    const url = browser.runtime.getURL('/setup.html'), [there] = await browser.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [url] })
    if (!there) return void (await browser.tabs.create({ url }))
    await browser.tabs.update(there.tabId, { active: true })
    await browser.windows.update(there.windowId, { focused: true })
  }
  browser.contextMenus.onClicked.addListener((info, tab) => {
    const [what, mode = 'view'] = String(info.menuItemId).split(' ') as [string, Mode?]
    if (what === 'always') void setAlways(!!info.checked)
      .finally(() => void tick())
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

  /** A PDF's page with the viewer in it wants its file */
  async function replace(tab: Browser.tabs.Tab) {
    const id = tab.id!, url = tab.url ?? '', name = nameOf(url)
    let read_ = false
    try {
      const coming = comesUp(id, undefined, 10_000), pieces = url.startsWith('file:') ? read(url) : readInTab(id, url)
      coming.catch(() => {})
      const first = await pieces.next()
      if (first.done || !isPdfAt(first.value)) throw new Error('not a PDF')
      read_ = true
      await hand({ tabId: id, frameId: (await coming).frameId }, name, 'view', first.value, pieces)
      await browser.tabs.sendMessage(id, { type: 'shown', name }, { frameId: 0 })
    } catch (e) {
      console.error(e)
      await browser.tabs.sendMessage(id, { type: 'not shown' }, { frameId: 0 }).catch(() => {})
      // (read, but the page lets nothing be shown in it: the tab itself is the viewer then)
      if (read_) await send(() => read(url), url, 'view', id)
    }
  }

  // ---- reading

  async function openTab(tab: Browser.tabs.Tab, mode: Mode) {
    const url = tab.url ?? ''
    if (!(await isPdf(tab))) return void (await editor(mode)) // (nothing to open: pdfcat itself)
    if (url.startsWith('file:')) return readHere(url, mode)
    await send(() => readInTab(tab.id!, url), url, mode)
  }

  async function openLink(url: string, tab?: Browser.tabs.Tab, mode: Mode = 'view') {
    if (url.startsWith('file:')) return readHere(url, mode)
    if (!/^https?:/.test(url)) return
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
    const response = await fetch(url, { credentials: 'include' })
    if (!response.ok && !url.startsWith('file:')) throw new Error(String(response.status))
    const bytes = new Uint8Array(await response.arrayBuffer())
    for (let at = 0; at < bytes.length; at += PIECE) {
      let text = ''
      for (let i = at; i < Math.min(at + PIECE, bytes.length); i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, at + PIECE)))
      yield btoa(text)
    }
  }

  /** The same from within a tab: read there once, then handed over piece by piece */
  async function* readInTab(tabId: number, url: string) {
    const key = `pdfcat-${crypto.randomUUID()}`
    const run = async <A extends unknown[], R>(func: (...args: A) => R, ...args: A) =>
      (await browser.scripting.executeScript({ target: { tabId }, func: func as never, args: args as never }))[0]?.result as Awaited<R> | null | undefined
    const size = await run(async (key: string, url: string) => {
      try {
        const response = await fetch(url, { credentials: 'include' })
        if (!response.ok) return -1
        const blob = await response.blob()
        ;(globalThis as unknown as Record<string, Blob>)[key] = blob
        return blob.size
      } catch {
        return -1
      }
    }, key, url)
    if (!size || size < 0) throw new Error('not read')
    for (let at = 0; at < size; at += PIECE) {
      const piece = await run((key: string, at: number, length: number) => new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve((reader.result as string).split(',')[1]!)
        reader.readAsDataURL((globalThis as unknown as Record<string, Blob>)[key]!.slice(at, at + length))
      }), key, at, PIECE)
      if (!piece) throw new Error('not read')
      yield piece
    }
    await run((key: string) => { delete (globalThis as unknown as Record<string, Blob>)[key] }, key)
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
      if (into === undefined) await trouble('failed', url, mode)
    }
  }
  const isPdfAt = (data: string) => atob(data.slice(0, 1368)).includes('%PDF-')
  async function hand(to: Where, name: string, mode: Mode, first: string, rest: AsyncGenerator<string>) {
    const id = crypto.randomUUID()
    await tell(to, { type: 'start', id, name, mode })
    await tell(to, { type: 'piece', id, data: first })
    for await (const data of rest) await tell(to, { type: 'piece', id, data })
    await tell(to, { type: 'end', id })
  }
  const trouble = async (what: Trouble, url: string, mode: Mode = 'edit') => void (await tell(await editor(mode), { type: 'trouble', trouble: what, name: nameOf(url) }))
  type Where = { tabId: number; /** (a page within another) */ frameId: number }
  const tell = ({ tabId, frameId }: Where, message: ToEditor) => browser.tabs.sendMessage(tabId, message, { frameId })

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
  async function comesUp(tabId: number, start?: () => Promise<unknown>, within = 25_000): Promise<Where> {
    const ready = new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the editor did not come up')), within)
      waiting.set(tabId, (frameId) => {
        clearTimeout(timer)
        if (frameId === null) reject(new Error('the page lets nothing be shown in it'))
        else resolve(frameId)
      })
    })
    try {
      await start?.()
      return { tabId, frameId: await ready }
    } finally {
      waiting.delete(tabId)
    }
  }
  const waiting = new Map<number, (frameId: number | null) => void>()
  browser.runtime.onMessage.addListener((message, sender, answer) => {
    // (asked by the viewer, which offers it)
    if (message?.type === 'default?') return void isAlways().then(answer, () => answer(true)), true
    if (message?.type === 'replace' && sender.tab?.id !== undefined) return void replace(sender.tab)
    if (message?.type === 'blocked' && sender.tab?.id !== undefined) return void waiting.get(sender.tab.id)?.(null)
    if (message?.type === 'setup') return void setUp()
    if ((message?.type !== 'editor' && message?.type !== 'viewer') || sender.tab?.id === undefined) return
    if (message.type === 'editor' && !sender.frameId) void browser.storage.session.set({ editorTab: sender.tab.id })
    waiting.get(sender.tab.id)?.(sender.frameId ?? 0)
  })

  /** What a file at an address is called */
  function nameOf(url: string) {
    let name = ''
    try {
      name = decodeURIComponent(new URL(url).pathname.split('/').at(-1) ?? '')
    } catch { /* not an address, or oddly written */ }
    return /\.pdf$/i.test(name) ? name : `${name || 'document'}.pdf`
  }

  // (for the tests, which can't click the menus)
  if (import.meta.env.MODE === 'test') Object.assign(globalThis, { openTab, openLink, always: async () => { await browser.storage.local.set({ always: true }); await putInPages(true) } })
})
