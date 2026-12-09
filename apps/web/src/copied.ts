// Marks copied from a page, to be put on another: in this window, or in another of pdfcat's. The browser's own clipboard has only which ones they are
// (and their text, for other programs); the marks themselves, with their pictures, are asked for from the window they were copied in.
import type { Markup } from './markup'

/** `size`: their page's (pt), as it is in its file; `rotation`: how far it was turned */
export type Copied = { id: string; markups: Markup[]; size: { width: number; height: number }; rotation: number }
const TYPE = 'application/x-pdfcat-marks', channel = new BroadcastChannel('pdfcat-marks')
let here: Copied | null = null

channel.addEventListener('message', ({ data }: MessageEvent<{ ask?: string; give?: Copied }>) => { if (data.ask && data.ask === here?.id) channel.postMessage({ give: here }) })

export function copyMarks(to: DataTransfer, marks: Omit<Copied, 'id'>) {
  here = { ...marks, id: crypto.randomUUID() }
  to.setData(TYPE, here.id)
  to.setData('text/plain', marks.markups.flatMap((m) => ('text' in m && m.text ? [m.text] : [])).join('\n'))
}
export const hasMarks = (from: DataTransfer) => from.types.includes(TYPE)
/** (null: that window is gone) */
export function pasteMarks(from: DataTransfer): Promise<Copied | null> {
  const id = from.getData(TYPE)
  if (here?.id === id) return Promise.resolve(here)
  return new Promise((resolve) => {
    const end = (found: Copied | null) => { clearTimeout(timer); channel.removeEventListener('message', hear); resolve(found) }, timer = setTimeout(() => end(null), 1500)
    const hear = ({ data }: MessageEvent<{ give?: Copied }>) => { if (data.give?.id === id) end(data.give) }
    channel.addEventListener('message', hear)
    channel.postMessage({ ask: id })
  })
}
