// Opens the PDF being looked at, or a link to one, in the editor.
//
// No site's pages can be read without being asked to: a click on the button or the menu allows the tab it's in (activeTab),
// and the PDF is read from within that tab, as whoever is signed in there. Only for a link to another site is that site
// asked for, once.
import { EDITOR_URL, type ToEditor, type Trouble } from '../editor'

const PIECE = 3 * 2 ** 20 // (bytes; a multiple of three, so the pieces' base64 needs no padding in between)

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => {
    browser.contextMenus.create({ id: 'link', contexts: ['link'], title: browser.i18n.getMessage('openLink') })
    browser.contextMenus.create({ id: 'page', contexts: ['page', 'frame'], documentUrlPatterns: ['*://*/*.pdf*', 'file:///*.pdf'], title: browser.i18n.getMessage('openPage') })
  })
  browser.action.onClicked.addListener((tab) => void openTab(tab))
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'page' && tab) void openTab(tab)
    if (info.menuItemId === 'link' && info.linkUrl) void openLink(info.linkUrl, tab)
  })

  // ---- reading

  async function openTab(tab: Browser.tabs.Tab) {
    const url = tab.url ?? ''
    if (!(await isPdf(tab))) return void (await editor()) // (nothing to open: the editor itself)
    if (url.startsWith('file:')) return readHere(url)
    await send(() => readInTab(tab.id!, url), url)
  }

  async function openLink(url: string, tab?: Browser.tabs.Tab) {
    if (url.startsWith('file:')) return readHere(url)
    if (!/^https?:/.test(url)) return
    const { origin } = new URL(url)
    if (tab?.url && tab.id !== undefined && new URL(tab.url).origin === origin) return send(() => readInTab(tab.id!, url), url)
    // (asked before anything else: it's allowed only right after the click)
    if (await browser.permissions.request({ origins: [`${origin}/*`] })) await send(() => read(url), url)
  }

  /** A file on this computer: the user has to allow the extension those, in its settings */
  async function readHere(url: string) {
    if (await browser.extension.isAllowedFileSchemeAccess()) await send(() => read(url), url)
    else await trouble('fileAccess', url)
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

  async function send(pieces: () => AsyncGenerator<string>, url: string) {
    const name = nameOf(url), id = crypto.randomUUID()
    try {
      const reading = pieces()
      const first = await reading.next() // (read, or not, before the editor comes up)
      if (first.done) return trouble('failed', url)
      if (!atob(first.value.slice(0, 1368)).includes('%PDF-')) return trouble('notPdf', url)
      const tabId = await editor()
      await tell(tabId, { type: 'start', id, name })
      await tell(tabId, { type: 'piece', id, data: first.value })
      for await (const data of reading) await tell(tabId, { type: 'piece', id, data })
      await tell(tabId, { type: 'end', id })
    } catch (e) {
      console.error(e)
      await trouble('failed', url)
    }
  }
  const trouble = async (what: Trouble, url: string) => void (await tell(await editor(), { type: 'trouble', trouble: what, name: nameOf(url) }))
  const tell = (tabId: number, message: ToEditor) => browser.tabs.sendMessage(tabId, message)

  /** The editor's tab, in front: the one there is, or a new one once it's ready */
  async function editor(): Promise<number> {
    const { editorTab } = await browser.storage.session.get<{ editorTab?: number }>('editorTab')
    if (editorTab !== undefined && (await tell(editorTab, { type: 'there?' }).catch(() => false))) {
      const tab = await browser.tabs.update(editorTab, { active: true })
      if (tab?.windowId !== undefined) await browser.windows.update(tab.windowId, { focused: true })
      return editorTab
    }
    const tab = await browser.tabs.create({ url: EDITOR_URL })
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the editor did not come up')), 25_000)
      waiting.set(tab.id!, () => {
        clearTimeout(timer)
        resolve()
      })
    }).finally(() => waiting.delete(tab.id!))
    return tab.id!
  }
  const waiting = new Map<number, () => void>()
  browser.runtime.onMessage.addListener((message, sender) => {
    if (message?.type !== 'editor' || sender.tab?.id === undefined) return
    void browser.storage.session.set({ editorTab: sender.tab.id })
    waiting.get(sender.tab.id)?.()
  })

  /** What a file at an address is called */
  function nameOf(url: string) {
    let name = ''
    try {
      name = decodeURIComponent(new URL(url).pathname.split('/').at(-1) ?? '')
    } catch { /* not an address, or oddly written */ }
    return /\.pdf$/i.test(name) ? name : `${name || 'document'}.pdf`
  }

  // (for the tests, which can't click the button)
  if (import.meta.env.MODE === 'test') Object.assign(globalThis, { openTab, openLink })
})
