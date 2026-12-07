import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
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
// The fonts for PDFs made of other files (see src/pdf/fonts.ts), packed, each with its licence
mkdirSync(here('public/fonts'), { recursive: true })
for (const name of ['carlito', 'caladea', 'arimo', 'tinos', 'cousine', 'noto-sans-kr', 'nanum-myeongjo', 'noto-sans-symbols-2']) {
  const dir = packageDir(`@expo-google-fonts/${name}`)
  for (const [face, as] of [['400Regular', 'Regular'], ['700Bold', 'Bold'], ['400Regular_Italic', 'Italic'], ['700Bold_Italic', 'BoldItalic']] as const) {
    const file = existsSync(`${dir}/${face}`) && readdirSync(`${dir}/${face}`).find((f) => f.endsWith('.ttf'))
    if (!file) continue
    const family = file.split('_')[0], to = here(`public/fonts/${family}-${as}.ttf.gz`)
    if (!existsSync(to)) writeFileSync(to, gzipSync(readFileSync(`${dir}/${face}/${file}`), { level: 9 }))
    cpSync(`${dir}/LICENSE_FONT`, here(`public/fonts/${family}-LICENSE.txt`))
  }
}

export default defineConfig({
  define: { __VERSION__: JSON.stringify(JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')).version) },
  base: './', // works at a domain's root and under /pdfcat/ alike
  plugins: [react(), tailwindcss(), csp],
  // (found only once a file is saved, it would be prepared then, and the page loaded again: the changes lost)
  optimizeDeps: { include: ['@cantoo/pdf-lib', 'tesseract.js', 'pptxgenjs', 'marked', 'docx-preview', '@aiden0z/pptx-renderer', 'echarts/core', 'echarts/renderers', 'jszip', 'numfmt'] },
  server: { port: 5173, strictPort: true }, // (the extension's development build opens this address)
})
