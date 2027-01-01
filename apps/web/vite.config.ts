import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import corecatUi from '@corecat/ui/vite'
import { defineConfig, type Plugin, type PluginOption } from 'vite'

// The published page may connect nowhere but its own site, and to where references are looked up (see src/references/lookup.ts; only
// when that's asked for): the files opened in it can't leave the browser. The one frame of another site it puts in is the hub (src/hub.ts:
// the user's CSW Studio server is reached through it, by messages, never by this page itself): hubcat.ghyeok.com, or at a server's own
// site the hub that site names, an address not known as this is built (https:). (And a hub on this computer, for the tests: *.localhost)
// (Only in the build: the dev server's live reload needs scripts and connections this forbids.)
const CSP = [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:", "font-src 'self' blob: data:", "connect-src 'self' blob: https://api.crossref.org https://api.datacite.org https://api.semanticscholar.org", "worker-src 'self' blob:",
  "frame-src 'self' blob: https: http://*.localhost:*", "object-src 'none'", "base-uri 'self'", "form-action 'none'",
].join('; ')

const csp: Plugin = {
  name: 'pdfcat-csp',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
  ],
}

// What has it work without a network (see src/offline.js): told all the scripts and styles there are, and called anew with each build
const offline: Plugin = {
  name: 'pdfcat-offline',
  apply: 'build',
  generateBundle(_, bundle) {
    // (the text reader's engine is fetched packed, from ocr/)
    for (const file of Object.keys(bundle)) if (/ort-wasm.*\.wasm$/.test(file)) delete bundle[file]
    const core = ['./', 'privacy.html', 'app.webmanifest', 'logo.svg', 'app-logo.js', ...Object.keys(bundle).filter((f) => /\.(m?js|css)$/.test(f))]
    this.emitFile({ type: 'asset', fileName: 'offline.js', source: readFileSync(here('src/offline.js'), 'utf8').replace('__VERSION__', createHash('sha256').update(core.join()).update(built).digest('hex').slice(0, 12)).replace('__CORE__', JSON.stringify(core)) })
  },
}

// What the page fetches as it needs it, copied from the packages into public/ (ignored by git)
const packageDir = (name: string) => dirname(fileURLToPath(import.meta.resolve(`${name}/package.json`)))
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
// (when this build was made, as the time of the commit it's built from: the same code builds the same bytes, here and in CI's release
// check; outside git, SOURCE_DATE_EPOCH, else now)
const built = (() => {
  try { return new Date(execFileSync('git', ['log', '-1', '--format=%cI'], { encoding: 'utf8' }).trim()).toISOString() } catch { /* (no git) */ }
  const epoch = Number(process.env.SOURCE_DATE_EPOCH)
  return new Date(epoch ? epoch * 1000 : Date.now()).toISOString()
})()

// pdf.js: CJK character maps, the standard fonts, image decoders, colour profiles
const pdfjs = packageDir('pdfjs-dist')
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  cpSync(`${pdfjs}/${dir}`, here(`public/pdfjs/${dir}`), { recursive: true })
}
// The worker pages are drawn in, as pdf.js has it, but for one thing: their canvases may be see-through. Of an opaque one, the browser draws letters for the
// screen's red, green and blue each (LCD text), which, the page being moved or made smaller by a part of a pixel, or the screen another, looks blurred and coloured.
const renderer = readFileSync(`${pdfjs}/legacy/build/pdf.renderer.min.mjs`, 'utf8'), opaque = 'getNoAlphaContext(t){return t.getContext("2d",{alpha:!1,'
if (!renderer.includes(opaque)) throw new Error('pdf.js draws pages otherwise now: see vite.config.ts')
writeFileSync(here('public/pdfjs/renderer.mjs'), renderer.replace(opaque, opaque.replace('alpha:!1', 'alpha:!0')))

// Reading text in images: the engine, and what it reads with (models/README.md tells where that's from), packed. What each is recognised by is told the page (src/ocr/files.ts).
mkdirSync(here('public/ocr'), { recursive: true })
const ocr: Record<string, { size: number; hash: string }> = {}, reads = { letters: here('models/letters.txt'), words: here('models/words.txt'), engine: fileURLToPath(import.meta.resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm')), find: here('models/find.onnx'), read: here('models/read.onnx') }
for (const [name, from] of Object.entries(reads)) {
  const bytes = readFileSync(from), mark = here(`public/ocr/${name}.from`), of = createHash('sha256').update(bytes).digest('hex'), to = here(`public/ocr/${name}.bin`)
  if (!existsSync(to) || !existsSync(mark) || readFileSync(mark, 'utf8') !== of) { writeFileSync(to, gzipSync(bytes, { level: 9 })); writeFileSync(mark, of) }
  const packed = readFileSync(to)
  ocr[name] = { size: packed.length, hash: createHash('sha256').update(packed).digest('hex') }
}
for (const old of readdirSync(here('public/ocr')).filter((f) => !/\.(bin|from)$/.test(f))) rmSync(here(`public/ocr/${old}`))
// The fonts for PDFs made of other files (see src/pdf/fonts.ts), packed, each with its licence
mkdirSync(here('public/fonts'), { recursive: true })
for (const name of ['carlito', 'caladea', 'arimo', 'tinos', 'cousine', 'noto-sans-kr', 'nanum-myeongjo', 'noto-sans-symbols-2', 'nanum-pen-script', 'nanum-brush-script', 'great-vibes', 'dancing-script',
  // (for the scripts those haven't, when they're written: see src/pdf/pieces.ts)
  'noto-sans-jp', 'noto-sans-sc', 'noto-sans-tc', 'noto-sans-hk', 'noto-sans-arabic', 'noto-sans-hebrew', 'noto-sans-thaana', 'noto-sans-thai', 'noto-sans-lao',
  'noto-sans-khmer', 'noto-sans-myanmar', 'noto-sans-devanagari', 'noto-sans-bengali', 'noto-sans-gurmukhi', 'noto-sans-gujarati', 'noto-sans-oriya', 'noto-sans-tamil',
  'noto-sans-telugu', 'noto-sans-kannada', 'noto-sans-malayalam', 'noto-sans-sinhala', 'noto-sans-mongolian', 'noto-sans-georgian', 'noto-sans-armenian',
  'noto-sans-ethiopic', 'noto-sans-symbols', 'noto-sans-math']) {
  const dir = packageDir(`@expo-google-fonts/${name}`)
  for (const [face, as] of [['400Regular', 'Regular'], ['700Bold', 'Bold'], ['400Regular_Italic', 'Italic'], ['700Bold_Italic', 'BoldItalic']] as const) {
    const file = existsSync(`${dir}/${face}`) && readdirSync(`${dir}/${face}`).find((f) => f.endsWith('.ttf'))
    if (!file) continue
    const family = file.split('_')[0], to = here(`public/fonts/${family}-${as}.ttf.gz`)
    if (!existsSync(to)) writeFileSync(to, gzipSync(readFileSync(`${dir}/${face}/${file}`), { level: 9 }))
    cpSync(`${dir}/LICENSE_FONT`, here(`public/fonts/${family}-LICENSE.txt`))
  }
}

// What others wrote that's in the page: each package it's made of, with its licence (who wrote it has to be told, by most of them)
type Package = { name: string; version: string; license?: string; dependencies?: Record<string, string> }
const notices = new Map<string, string>()
function note(dir: string, name: string) {
  let at = dir
  while (!existsSync(`${at}/node_modules/${name}/package.json`)) {
    if (dirname(at) === at) return
    at = dirname(at)
  }
  const there = realpathSync(`${at}/node_modules/${name}`), about = JSON.parse(readFileSync(`${there}/package.json`, 'utf8')) as Package, key = `${about.name} ${about.version}`
  if (notices.has(key)) return
  const texts = readdirSync(there, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.name).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && !/\.(js|ts|json)$/i.test(f)).map((f) => readFileSync(`${there}/${f}`, 'utf8').trim())
  notices.set(key, name.startsWith('@corecat/') ? '' : `${key}${about.license ? ` (${about.license})` : ''}\n\n${texts.join('\n\n')}`)
  for (const next of Object.keys(about.dependencies ?? {})) note(there, next)
}
for (const name of Object.keys((JSON.parse(readFileSync(here('package.json'), 'utf8')) as Package).dependencies ?? {})) note(here('.'), name)
// (the fonts corecat keeps: every page's letters)
const fonts = realpathSync(['.', '..', '../..'].map((up) => here(`${up}/node_modules/@corecat/ui`)).find((at) => existsSync(at))!) + '/src/fonts'
notices.set('fonts', [['archivo', 'Archivo: Latin letters'], ['pretendard', 'Pretendard: Korean']].map(([dir, what]) => `${what} (OFL-1.1)\n\n${readFileSync(`${fonts}/${dir}/OFL.txt`, 'utf8').trim()}`).join('\n\n'))
for (const dir of ['wasm', 'standard_fonts', 'iccs', 'cmaps']) for (const f of readdirSync(`${pdfjs}/${dir}`).filter((f) => /^LICENSE/.test(f))) notices.set(`pdfjs-dist ${dir}/${f}`, `pdfjs-dist: ${dir}/${f}\n\n${readFileSync(`${pdfjs}/${dir}/${f}`, 'utf8').trim()}`)
notices.set('paddleocr', `PP-OCR models: PP-OCRv6_small_det, korean_PP-OCRv5_mobile_rec (Apache-2.0)\n\nhttps://github.com/PaddlePaddle/PaddleOCR, by the PaddlePaddle authors. The files are as published, but packed (gzip).\n\n${readFileSync(here('models/LICENSE'), 'utf8').trim()}`)
notices.set('frequencywords', 'Word frequencies, Korean and English, which corrections of text read in scans are chosen by (CC-BY-SA-4.0)\\n\\nhttps://github.com/hermitdave/FrequencyWords, by Hermit Dave, from OpenSubtitles (http://www.opensubtitles.org). Licensed under the Creative Commons Attribution-ShareAlike 4.0 International License: https://creativecommons.org/licenses/by-sa/4.0/. models/words.txt is the 50,000 most frequent words of each, as they are.')
// (the package comes without its licence, and without those of what its engine is made of)
for (const key of [...notices.keys()].filter((k) => /^onnxruntime-/.test(k))) notices.set(key, `${key} (MIT)\n\n${readFileSync(here('models/onnxruntime-LICENSE'), 'utf8').trim()}`)
notices.set('onnxruntime: third parties', `ONNX Runtime: what it's made of\n\n${readFileSync(here('models/onnxruntime-ThirdPartyNotices.txt'), 'utf8').trim()}`)
notices.set('simple-icons', 'Simple Icons: the marks of Word, PowerPoint, Excel, Markdown and HTML (CC0-1.0)\n\nhttps://github.com/simple-icons/simple-icons. The marks are their owners\' trademarks.')
// (in the repository, where what's changed is seen; and beside the page, with which it has to come)
const told = `THIRD-PARTY NOTICES\n\npdfcat is made with the software, fonts and data below, each under its own licence.\npdfcat's own licence is another: the GNU Affero General Public License, version 3 (the file LICENSE).\nThis file is written by the build (apps/web/vite.config.ts).\n\n${[...notices].sort(([a], [b]) => a.localeCompare(b)).flatMap(([, text]) => text || []).join(`\n\n${'-'.repeat(80)}\n\n`)}\n`
for (const to of [here('../../THIRD_PARTY_NOTICES.txt'), here('public/licenses.txt')]) if (!existsSync(to) || readFileSync(to, 'utf8') !== told) writeFileSync(to, told)

export default defineConfig({
  define: { __OCR__: JSON.stringify(ocr), __VERSION__: JSON.stringify(JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version), __BUILT__: JSON.stringify(built) },
  worker: { format: 'es' },
  build: { rollupOptions: { input: [here('index.html'), here('privacy.html')] } },
  base: './', // works at a domain's root and under /pdfcat/ alike
  // (corecatUi first: React loaded once, the app's; and corecat's loading between pages in each)
  // (corecat's plugin typed against its own copy of vite while it's from its folder (v2.1-dev): taken as pdfcat's)
  plugins: [corecatUi() as unknown as PluginOption, react(), tailwindcss(), csp, offline],
  // (corecat from its folder next to this one while it's being made (v2.1-dev): its own copies of what it shares with pdfcat aren't
  // used, pdfcat's are, so there's one React, one motion)
  resolve: { dedupe: ['react', 'react-dom', 'radix-ui', 'motion', 'motion-dom', 'sonner', 'lucide-react', '@corecat/client'] },
  // (found only once a file is saved, it would be prepared then, and the page loaded again: the changes lost)
  optimizeDeps: { exclude: ['@okathira/ghostpdl-wasm', 'zxing-wasm', 'onnxruntime-web'], include: ['@cantoo/pdf-lib', 'fflate', '@embedpdf/pdfium', 'pptxgenjs', 'marked', 'docx-preview', '@aiden0z/pptx-renderer', 'echarts/core', 'echarts/renderers', 'jszip', 'numfmt', 'path-bool', 'node-forge', '@noble/post-quantum/ml-kem.js', '@noble/hashes/scrypt.js', '@noble/hashes/hkdf.js', '@noble/hashes/sha2.js'] },
  server: { port: 5173, strictPort: true }, // (the extension's development build opens this address)
})
