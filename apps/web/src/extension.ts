// The other end of the extension's content script (apps/extension/entrypoints/editor.content.ts), if it's installed: PDFs
// opened from other pages come in here.
type Message = { from: 'pdfcat-extension' } & ({ type: 'file'; file: File } | { type: 'trouble'; trouble: 'failed' | 'notPdf' | 'fileAccess'; name: string })

/** Says the editor is ready for files; returns what ends it */
export function takeFromExtension(take: (message: Message) => void) {
  const listen = (e: MessageEvent<Message>) => { if (e.source === window && e.origin === location.origin && e.data?.from === 'pdfcat-extension') take(e.data) }
  window.addEventListener('message', listen)
  window.postMessage({ from: 'pdfcat-editor', type: 'ready' }, location.origin)
  return () => window.removeEventListener('message', listen)
}
