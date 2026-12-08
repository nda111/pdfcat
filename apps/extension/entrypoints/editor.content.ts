// In the editor's page: hands it the files the background reads, and tells the background the editor is there.
import { EDITOR_MATCH, type Mode, type ToEditor } from '../editor'

export default defineContentScript({
  matches: [EDITOR_MATCH],
  runAt: 'document_start',
  allFrames: true, // (within a PDF's page, too: see replace.ts)
  main() {
    let ready = false
    const coming = new Map<string, { name: string; mode: Mode; pieces: Uint8Array<ArrayBuffer>[] }>()
    const tell = (message: object) => window.postMessage({ from: 'pdfcat-extension', ...message }, location.origin)

    // (the page says when it can take files; another page at this address never does, and is told nothing)
    window.addEventListener('message', (e) => {
      if (e.source !== window || e.origin !== location.origin || e.data?.from !== 'pdfcat-editor') return
      if (e.data.type === 'version?') return tell({ type: 'version', version: browser.runtime.getManifest().version })
      if (e.data.type === 'setup') return void browser.runtime.sendMessage({ type: 'setup' }).catch(() => {})
      if (e.data.type === 'default?') return void browser.runtime.sendMessage({ type: 'default?' }).then((on) => tell({ type: 'default', on: !!on }), () => {})
      if (e.data.type !== 'ready') return
      ready = true
      tell({ type: 'version', version: browser.runtime.getManifest().version })
      void browser.runtime.sendMessage({ type: location.hash.startsWith('#view') ? 'viewer' : 'editor' }).catch(() => {})
    })
    browser.runtime.onMessage.addListener((message: ToEditor, _sender, answer) => {
      if (message.type === 'there?') answer(ready)
      else if (message.type === 'start') coming.set(message.id, { name: message.name, mode: message.mode, pieces: [] })
      else if (message.type === 'piece') coming.get(message.id)?.pieces.push(Uint8Array.from(atob(message.data), (c) => c.charCodeAt(0)))
      else if (message.type === 'trouble') tell({ type: 'trouble', trouble: message.trouble, name: message.name })
      else {
        const file = coming.get(message.id)
        coming.delete(message.id)
        if (file) tell({ type: 'file', mode: file.mode, file: new File(file.pieces, file.name, { type: 'application/pdf' }) })
      }
      if (message.type !== 'there?') answer(true)
    })
  },
})
