// The tests' hub (tests/test_hub.py): corecat's own hub code (@corecat/client's src/hub), built as corecat's client tests build it
// (client/test), served at http://hub.csw.localhost:<port>. One thing differs: it takes http://localhost:<any port> for pdfcat too
// (the test editor's address), besides http://pdfcat.<anything>.localhost.
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const SRC = fileURLToPath(new URL('../../node_modules/@corecat/client/src/', import.meta.url)) // (corecat's release, as installed)
const LOCAL = '\0pdfcat-test-apps'

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  logLevel: 'warn',
  plugins: [{
    name: 'pdfcat-test-apps',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === '../apps' && importer?.replaceAll('\\', '/').endsWith('/client/src/hub/index.ts')) return LOCAL
    },
    load(id) {
      if (id !== LOCAL) return
      const apps = JSON.stringify(SRC + 'apps.ts')
      return `export * from ${apps}
import { appAt as theirs } from ${apps}
export function appAt(origin, local, extra) { return theirs(origin, local, extra) ?? (local && /^http:\\/\\/localhost:\\d+$/.test(origin) ? 'pdfcat' : null) }`
    },
  }],
  resolve: { alias: { '@hub': SRC + 'hub/index.ts' } },
  build: {
    outDir: process.env.HUB_OUT, emptyOutDir: true,
    rolldownOptions: { input: { hub: 'hub/index.html', connect: 'connect/index.html', connected: 'connected/index.html' } },
  },
})
