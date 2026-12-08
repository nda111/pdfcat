// The other end of the extension's content script (apps/extension/entrypoints/editor.content.ts), if it's installed: PDFs
// opened from other pages come in here.
import { useSyncExternalStore } from 'react'

type Message = { from: 'pdfcat-extension' } & ({ type: 'version'; version: string } | { type: 'default'; on: boolean } | { type: 'file'; file: File; /** to be read, or changed (an older extension doesn't say) */ mode?: 'view' | 'edit' } | { type: 'trouble'; trouble: 'failed' | 'notPdf' | 'fileAccess'; name: string })

/** Says the editor is ready for files; returns what ends it */
export function takeFromExtension(take: (message: Exclude<Message, { type: 'version' | 'default' }>) => void) {
  const listen = (e: MessageEvent<Message>) => {
    if (e.source !== window || e.origin !== location.origin || e.data?.from !== 'pdfcat-extension') return
    if (e.data.type === 'default') return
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
