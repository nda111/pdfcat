// In the editor's page: hands it the files the background reads, and tells the background the editor is there.
import { EDITOR_MATCH, PIECE, type Mode, type Moved, type ToEditor } from '../editor'

export default defineContentScript({
  matches: [EDITOR_MATCH],
  runAt: 'document_start',
  allFrames: true, // (within a PDF's page, too: see replace.ts)
  main() {
    let ready = false
    const frame = window.top !== window && window.name.startsWith('pdfcat ') ? window.name : '' // (see replace.ts)
    const coming = new Map<string, { name: string; mode: Mode; page?: boolean; moved?: Moved; pieces: Uint8Array<ArrayBuffer>[] }>()
    const tell = (message: object) => window.postMessage({ from: 'pdfcat-extension', ...message }, location.origin)

    /** All it has, to the background, which hands it on once the tab is at pdfcat's own address */
    async function move(files: { blob: Blob; name: string; moved: Moved }[]) {
      const say = (message: object) => browser.runtime.sendMessage(message)
      await say({ type: 'move begins' })
      for (const { blob, name, moved } of files) {
        await say({ type: 'move file', name, moved })
        for (let at = 0; at < blob.size; at += PIECE) {
          const reader = new FileReader(), read = new Promise<string>((done, failed) => { reader.onload = () => done(String(reader.result).split(',')[1]!); reader.onerror = failed })
          reader.readAsDataURL(blob.slice(at, at + PIECE))
          await say({ type: 'move piece', data: await read })
        }
      }
      await say({ type: 'move ends' })
    }

    // (the page says when it can take files; another page at this address never does, and is told nothing)
    window.addEventListener('message', (e) => {
      if (e.source !== window || e.origin !== location.origin || e.data?.from !== 'pdfcat-editor') return
      if (e.data.type === 'version?') return tell({ type: 'version', version: browser.runtime.getManifest().version })
      if (e.data.type === 'setup') return void browser.runtime.sendMessage({ type: 'setup' }).catch(() => {})
      if (e.data.type === 'web') return void browser.runtime.sendMessage({ type: 'web', url: String(e.data.url) }).catch(() => {})
      // (told that it's on its way: an older one of these says nothing)
      if (e.data.type === 'move' || e.data.type === 'pdf') tell({ type: 'heard' })
      if (e.data.type === 'pdf') return void Promise.resolve().then(() => browser.runtime.sendMessage({ type: 'pdf', url: String(e.data.url) })).catch(() => {})
      if (e.data.type === 'move') return void move(e.data.files as { blob: Blob; name: string; moved: Moved }[]).catch(() => tell({ type: 'not moved' }))
      if (e.data.type === 'default?') return void browser.runtime.sendMessage({ type: 'default?' }).then((on) => tell({ type: 'default', on: !!on }), () => {})
      if (e.data.type !== 'ready') return
      ready = true
      tell({ type: 'version', version: browser.runtime.getManifest().version })
      void browser.runtime.sendMessage({ type: location.hash.startsWith('#view') ? 'viewer' : 'editor', frame }).catch(() => {})
    })
    browser.runtime.onMessage.addListener((message: ToEditor, _sender, answer) => {
      if (message.type === 'there?') answer(ready)
      else if (message.type === 'start') tell({ type: 'coming' }), coming.set(message.id, { name: message.name, mode: message.mode, page: message.page, moved: message.moved, pieces: [] })
      else if (message.type === 'piece') coming.get(message.id)?.pieces.push(Uint8Array.from(atob(message.data), (c) => c.charCodeAt(0)))
      else if (message.type === 'trouble') tell({ type: 'trouble', trouble: message.trouble, name: message.name })
      else {
        const file = coming.get(message.id)
        coming.delete(message.id)
        if (file) tell({ type: 'file', mode: file.mode, moved: file.moved, file: new File(file.pieces, file.name, { type: file.page ? 'text/html' : 'application/pdf' }) })
      }
      if (message.type !== 'there?') answer(true)
    })
  },
})
