// The other end of the extension's content script (apps/extension/entrypoints/editor.content.ts), if it's installed: PDFs
// opened from other pages come in here.
import { useSyncExternalStore } from 'react'

/** Not saved yet, and where it was being read */
export type Moved = { unsaved?: boolean; place?: { page: number; down: number }; /** how many come together */ of?: number }
type Message = { from: 'pdfcat-extension' } & ({ type: 'version'; version: string } | { type: 'default'; on: boolean } | { type: 'not moved' } | { type: 'coming' } | { type: 'heard' } | { type: 'file'; file: File; /** it comes from a viewer that goes on here: one more of those there are */ moved?: Moved; /** to be read, or changed (an older extension doesn't say) */ mode?: 'view' | 'edit' } | { type: 'trouble'; trouble: 'failed' | 'notPdf' | 'fileAccess' | 'web'; name: string })

/** Says the editor is ready for files; returns what ends it */
export function takeFromExtension(take: (message: Exclude<Message, { type: 'version' | 'default' | 'heard' }>) => void) {
  const listen = (e: MessageEvent<Message>) => {
    if (e.source !== window || e.origin !== location.origin || e.data?.from !== 'pdfcat-extension') return
    if (e.data.type === 'default' || e.data.type === 'heard') return
    if (e.data.type !== 'version') return take(e.data)
    version = e.data.version
    listeners.forEach((tell) => tell())
  }
  window.addEventListener('message', listen)
  window.postMessage({ from: 'pdfcat-editor', type: 'ready' }, location.origin)
  return () => window.removeEventListener('message', listen)
}

// (it tells which one it is when the editor is ready)
let version: string | null = null
const listeners = new Set<() => void>()
/** Where the extension is to be had (the Chrome Web Store's page, once it's there) */
export const EXTENSION_PAGE = 'https://chromewebstore.google.com/detail/pdfcat/bpbdkmakflggdmadmhpgodbfncgbfacb'

export const useExtensionVersion = () => useSyncExternalStore((tell) => {
  listeners.add(tell)
  window.postMessage({ from: 'pdfcat-editor', type: 'version?' }, location.origin) // (installed since, or the page was there first)
  return () => void listeners.delete(tell)
}, () => version)

/** Whether PDFs opened in the browser come here (if the extension's there to tell) */
export const isDefault = () => new Promise<boolean>((resolve) => {
  const listen = (e: MessageEvent<Message>) => {
    if (e.source !== window || e.origin !== location.origin || e.data?.from !== 'pdfcat-extension' || e.data.type !== 'default') return
    window.removeEventListener('message', listen)
    resolve(e.data.on)
  }
  window.addEventListener('message', listen)
  window.postMessage({ from: 'pdfcat-editor', type: 'default?' }, location.origin)
})
/** The extension's page for that */
export const setUpDefault = () => window.postMessage({ from: 'pdfcat-editor', type: 'setup' }, location.origin)
/** Has the extension read a web page, which comes here as a file then */
export const readWeb = (url: string) => window.postMessage({ from: 'pdfcat-editor', type: 'web', url }, location.origin)
/** Asks it for something; false: it says nothing to that (it isn't there, or an older one, or it was loaded anew since this page was) */
const ask = (what: object) => new Promise<boolean>((resolve) => {
  const done = (heard: boolean) => { clearTimeout(timer); window.removeEventListener('message', listen); resolve(heard) }, timer = window.setTimeout(() => done(false), 1500)
  const listen = (e: MessageEvent<Message>) => { if (e.source === window && e.origin === location.origin && e.data?.from === 'pdfcat-extension' && e.data.type === 'heard') done(true) }
  window.addEventListener('message', listen)
  window.postMessage({ from: 'pdfcat-editor', ...what }, location.origin)
})
/** A viewer in a PDF's own page has the tab go on at pdfcat's address, with these files (that page's address is of one file) */
export const moveOn = (files: { blob: Blob; name: string; moved: Moved }[]) => ask({ type: 'move', files })
/** Has it read a PDF on the web, which comes here as one more file then */
export const readPdf = (url: string) => ask({ type: 'pdf', url })
