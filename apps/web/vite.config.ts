import { cpSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// The published page may connect nowhere but its own site: the files opened in it can't leave the browser.
// (Only in the build: the dev server's live reload needs scripts and connections this forbids.)
const CSP = [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:", "font-src 'self' blob: data:", "connect-src 'self' blob:", "worker-src 'self' blob:",
  "frame-src 'self' blob:", "object-src 'none'", "base-uri 'self'", "form-action 'none'",
].join('; ')

const csp: Plugin = {
  name: 'pdfcat-csp',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
  ],
}

// What the page fetches as it needs it, copied from the packages into public/ (ignored by git)
const packageDir = (name: string) => dirname(fileURLToPath(import.meta.resolve(`${name}/package.json`)))
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// pdf.js: CJK character maps, the standard fonts, image decoders, colour profiles
const pdfjs = packageDir('pdfjs-dist')
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  cpSync(`${pdfjs}/${dir}`, here(`public/pdfjs/${dir}`), { recursive: true })
}
// Tesseract (reading text in images): its worker, the engine (one of three, as the browser can), Korean (across and downwards) and English
mkdirSync(here('public/ocr'), { recursive: true })
const ocr: [string, string][] = [
  ['tesseract.js', 'dist/worker.min.js'],
  ...['', '-simd', '-relaxedsimd'].map((kind): [string, string] => ['tesseract.js-core', `tesseract-core${kind}-lstm.wasm.js`]),
  ...['eng', 'kor', 'kor_vert'].map((lang): [string, string] => [`@tesseract.js-data/${lang}`, `4.0.0_best_int/${lang}.traineddata.gz`]),
]
for (const [name, file] of ocr) cpSync(`${packageDir(name)}/${file}`, here(`public/ocr/${file.split('/').at(-1)}`))

export default defineConfig({
  define: { __VERSION__: JSON.stringify(JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')).version) },
  base: './', // works at a domain's root and under /pdfcat/ alike
  plugins: [react(), tailwindcss(), csp],
  // (found only once a file is saved, it would be prepared then, and the page loaded again: the changes lost)
  optimizeDeps: { include: ['@cantoo/pdf-lib', 'tesseract.js'] },
  server: { port: 5173, strictPort: true }, // (the extension's development build opens this address)
})
