import * as ort from 'onnxruntime-web/wasm'
import type { OcrFiles } from './files'
import { findLines, inked, laidOut, readLine, stacked, type Pixels, type Quad, type ReadLine, type Run } from './lines'

/** A line as it may be read. `way`: how it's turned; 'down': its letters are upright, one under another */
export type Way = { way: 0 | 90 | 270 | 'down'; picture: Pixels }
export type Found = { quad: Quad; ways: Way[] }
export type OcrJob = { id: number } & ({ files: OcrFiles } | { find: ImageBitmap } | { read: Pixels[] })
/** How a line was read, and where in it there's ink (across, and from top to bottom) */
export type Read = ReadLine & { ink: ReturnType<typeof inked> }

let files: OcrFiles
async function open(name: 'find' | 'read'): Promise<Run> {
  ort.env.wasm.numThreads = 1 // (more take what a page of its own server's choosing may have only)
  ort.env.wasm.wasmBinary ??= await files.engine.arrayBuffer()
  ort.env.logLevel = 'error'
  const session = await ort.InferenceSession.create(await files[name].arrayBuffer(), { executionProviders: ['wasm'], logSeverityLevel: 3 })
  return async (input, dims) => {
    const given = new ort.Tensor('float32', input, dims), out = (await session.run({ [session.inputNames[0]!]: given }))[session.outputNames[0]!]!
    return { data: out.data as Float32Array, dims: out.dims }
  }
}
let finder: Promise<Run> | undefined, reader: Promise<[Run, string[]]> | undefined
const LONG = 1920 // (px: how big a page is looked at for where there's text)

/** The same line, read from another of its corners on */
const from = (q: Quad, i: number) => [0, 1, 2, 3].map((k) => q[(i + k) % 4]) as Quad
function waysOf(page: Pixels, q: Quad): Way[] {
  const wide = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), high = Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]), level: Way = { way: 0, picture: laidOut(page, q) }
  if (high < wide * 1.5) return [level]
  const down = stacked(page, q)
  return [...(high < wide * 3 ? [level] : []), { way: 90, picture: laidOut(page, from(q, 1)) }, { way: 270, picture: laidOut(page, from(q, 3)) }, ...(down ? [{ way: 'down' as const, picture: down }] : [])]
}

self.onmessage = async ({ data: job }: MessageEvent<OcrJob>) => {
  try {
    if ('files' in job) {
      files = job.files
      return self.postMessage({ id: job.id })
    }
    if ('find' in job) {
      const run = await (finder ??= open('find')), { width, height } = job.find, pen = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
      pen.drawImage(job.find, 0, 0)
      job.find.close()
      const page = pen.getImageData(0, 0, width, height), found: Found[] = (await findLines(page, run, LONG)).map(({ quad }) => ({ quad, ways: waysOf(page, quad) }))
      return self.postMessage({ id: job.id, found }, { transfer: found.flatMap((f) => f.ways.map((w) => w.picture.data.buffer as ArrayBuffer)) })
    }
    const [run, letters] = await (reader ??= Promise.all([open('read'), files.letters.text().then((all) => ['', ...all.split('\n'), ' '])])), read: Read[] = []
    for (const line of job.read) read.push({ ...(await readLine(line, run, letters)), ink: inked(line) })
    self.postMessage({ id: job.id, read })
  } catch (e) {
    self.postMessage({ id: job.id, error: String(e) })
  }
}
