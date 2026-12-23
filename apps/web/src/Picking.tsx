// Taking pictures out of a document (the "images" tool): on the pages, each picture found is framed as the pointer comes over it, and
// clicked, it's shown on its own, to be cut down to a part and saved or copied. All the document's images at once: a ZIP.
import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { Spinner } from '@corecat/ui/components/spinner'
import { fade } from '@corecat/ui/motion'
import { cn } from 'cn'
import { Check, Copy, Download, FileArchive, RotateCcw } from 'lucide-react'
import { motion } from 'motion/react'
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { toast } from 'sonner'
import type { OpenDocument, Page } from './documents'
import { t } from './i18n'
import { isAbort, job } from './jobs'
import { turnedOn } from './markup'
import { figurePicture, figuresOn, imagesZip, type Figure } from './pdf/figures'
import { download, fileName } from './pdf/save'
import { getSource, type Source } from './pdf/source'

type Part = { left: number; top: number; width: number; height: number }
const WHOLE: Part = { left: 0, top: 0, width: 1, height: 1 }
const stemOf = (doc: OpenDocument | undefined) => fileName(doc?.name ?? 'pdfcat').replace(/\.pdf$/, '')

/** Where a figure is on the page as it's shown (turned, cut), in parts of it; null if it's cut off there */
function shownPart(page: Page, source: Source, box: Figure['box']): Part | null {
  const size = source.sizes[page.index]!, c = turnedOn(page.crop ?? WHOLE, page.rotation)
  const b = turnedOn({ left: box.x0 / size.width, top: box.y0 / size.height, width: (box.x1 - box.x0) / size.width, height: (box.y1 - box.y0) / size.height }, page.rotation)
  const left = (b.left - c.left) / c.width, top = (b.top - c.top) / c.height, width = b.width / c.width, height = b.height / c.height
  return left + width <= 0 || top + height <= 0 || left >= 1 || top >= 1 ? null : { left, top, width, height }
}

type Picked = { page: Page; source: Source; figure: Figure; doc?: OpenDocument }

export function usePicking({ on, docs, onEnd }: { on: boolean; docs: OpenDocument[]; onEnd: () => void }) {
  const [picked, setPicked] = useState<Picked | null>(null)
  const docOf = (page: Page) => docs.find((d) => d.pages.some((p) => p.id === page.id))
  const all = async () => {
    const doc = docs.find((d) => d.pages.length) ?? docs[0], source = doc && getSource(doc.baseId)
    if (!doc || !source) return
    try {
      const made = await job('export', doc.name, (progress, signal) => imagesZip(source, stemOf(doc), progress, signal))
      if (!made) return void toast.info(t('imagesNone'))
      download(made.zip, `${stemOf(doc)}-images.zip`)
      toast.success(t('imagesSaved', { n: String(made.count) }))
    } catch (e) {
      if (isAbort(e)) return
      console.error(e)
      toast.error(t('imagesTakeFailed'))
    }
  }
  return {
    bar: on && (
      <div key="images" data-images-bar role="group" aria-label={t('images')} className="bg-card flex h-11 shrink-0 items-center gap-2 overflow-hidden border-y px-3 text-sm">
        <span title={t('imagesHint')} className="text-muted-foreground min-w-0 flex-1 truncate">{t('imagesHint')}</span>
        <Button variant="outline" size="sm" onClick={() => void all()}><FileArchive /> {t('imagesAll')}</Button>
        <Button size="sm" onClick={onEnd}><Check /> {t('done')}</Button>
      </div>
    ),
    /** over a page: its pictures, framed as they're pointed at */
    surface: (page: Page) => {
      const source = getSource(page.sourceId)
      if (!on || !source) return null
      return <FiguresLayer key={`figures ${page.id}`} page={page} source={source} onPick={(figure) => setPicked({ page, source, figure, doc: docOf(page) })} />
    },
    dialog: <FigureDialog picked={picked} onClose={() => setPicked(null)} />,
  }
}

function FiguresLayer({ page, source, onPick }: { page: Page; source: Source; onPick: (f: Figure) => void }) {
  const [figures, setFigures] = useState<Figure[] | null>(null)
  useEffect(() => {
    let gone = false
    figuresOn(source, page.index).then((f) => { if (!gone) setFigures(f) }, (e) => { console.error(e); if (!gone) setFigures([]) })
    return () => { gone = true }
  }, [source, page.index])
  // (the bigger first, so that one within another is on top of it)
  const shown = (figures ?? []).map((f) => ({ f, at: shownPart(page, source, f.box) })).filter((x) => x.at).reverse()
  return (
    <motion.div data-figures={page.id} variants={fade} initial="hidden" animate="shown" exit="gone" className="pointer-events-none absolute inset-0">
      {shown.map(({ f, at }, i) => (
        <button
          key={i} type="button" data-figure aria-label={t('imagesTake')} title={t('imagesTake')} onClick={() => onPick(f)}
          style={{ left: `${at!.left * 100}%`, top: `${at!.top * 100}%`, width: `${at!.width * 100}%`, height: `${at!.height * 100}%` }}
          className="hover:bg-primary/8 hover:ring-primary focus-visible:ring-primary focus-visible:bg-primary/8 pointer-events-auto absolute cursor-pointer rounded-[3px] ring-0 ring-transparent outline-none transition-[box-shadow,background-color] duration-150 ease-out hover:ring-2 focus-visible:ring-2"
        />
      ))}
    </motion.div>
  )
}

const HANDLES = ['nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e'] as const
const LEAST = 0.02 // (a part's smallest side, of the whole)

function FigureDialog({ picked, onClose }: { picked: Picked | null; onClose: () => void }) {
  const [last, setLast] = useState(picked), which = picked ?? last
  if (picked && picked !== last) setLast(picked)
  const [picture, setPicture] = useState<{ canvas: OffscreenCanvas; url: string } | null>(null), [failed, setFailed] = useState(false)
  const [part, setPart] = useState<Part>(WHOLE), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!picked) return
    let gone = false, url = ''
    setPicture(null)
    setFailed(false)
    setPart(WHOLE)
    figurePicture(picked.source, picked.page.index, picked.figure).then(async (canvas) => {
      url = URL.createObjectURL(await canvas.convertToBlob({ type: 'image/png' }))
      if (gone) URL.revokeObjectURL(url)
      else setPicture({ canvas, url })
    }, (e) => { console.error(e); if (!gone) setFailed(true) })
    return () => { gone = true; if (url) URL.revokeObjectURL(url) }
  }, [picked])

  const cut = async () => {
    const { canvas } = picture!, x = Math.round(part.left * canvas.width), y = Math.round(part.top * canvas.height)
    const w = Math.max(1, Math.round(part.width * canvas.width)), h = Math.max(1, Math.round(part.height * canvas.height))
    const out = new OffscreenCanvas(w, h)
    out.getContext('2d')!.drawImage(canvas, x, y, w, h, 0, 0, w, h)
    return out.convertToBlob({ type: 'image/png' })
  }
  const name = which ? `${stemOf(which.doc)}-p${which.page.index + 1}-figure.png` : 'figure.png'
  const save = async () => { download(await cut(), name); onClose() }
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': cut() })])
      toast.success(t('imagesCopied'))
    } catch (e) {
      console.error(e)
      toast.error(t('imagesCopyFailed'))
    }
  }

  /** A handle (or the part itself, `move`) dragged: the part follows, within the picture */
  const drag = (how: (typeof HANDLES)[number] | 'move') => (e: ReactPointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const r = box.current!.getBoundingClientRect(), from = part, x0 = e.clientX, y0 = e.clientY, target = e.currentTarget as HTMLElement
    target.setPointerCapture(e.pointerId)
    const move = (m: PointerEvent) => {
      const dx = (m.clientX - x0) / r.width, dy = (m.clientY - y0) / r.height
      let { left, top } = from, right = from.left + from.width, bottom = from.top + from.height
      if (how === 'move') {
        left = Math.min(Math.max(0, from.left + dx), 1 - from.width)
        top = Math.min(Math.max(0, from.top + dy), 1 - from.height)
        return setPart({ ...from, left, top })
      }
      if (how.includes('w')) left = Math.min(Math.max(0, from.left + dx), right - LEAST)
      if (how.includes('e')) right = Math.max(Math.min(1, right + dx), left + LEAST)
      if (how.includes('n')) top = Math.min(Math.max(0, from.top + dy), bottom - LEAST)
      if (how.includes('s')) bottom = Math.max(Math.min(1, bottom + dy), top + LEAST)
      setPart({ left, top, width: right - left, height: bottom - top })
    }
    const stop = new AbortController()
    target.addEventListener('pointermove', move, { signal: stop.signal })
    for (const end of ['pointerup', 'pointercancel'] as const) target.addEventListener(end, () => stop.abort(), { signal: stop.signal })
  }
  const whole = part.left === 0 && part.top === 0 && part.width === 1 && part.height === 1
  const size = picture && `${Math.max(1, Math.round(part.width * picture.canvas.width))} × ${Math.max(1, Math.round(part.height * picture.canvas.height))} px`

  return (
    <Dialog open={!!picked} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent showCloseButton={false} data-figure-dialog className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('imagesFigure')}</DialogTitle>
          <DialogDescription className="truncate">{which ? t('imagesFrom', { name: which.doc?.name ?? '', n: String(which.page.index + 1) }) : ''}{size ? ` · ${size}` : ''}</DialogDescription>
        </DialogHeader>
        <div className="bg-muted/50 grid min-h-48 place-items-center rounded-md p-3">
          {picture ? (
            <div ref={box} data-figure-picture className="relative max-h-[60vh] select-none" style={{ aspectRatio: `${picture.canvas.width} / ${picture.canvas.height}`, width: `min(100%, calc(60vh * ${picture.canvas.width / picture.canvas.height}))` }}>
              <img src={picture.url} alt={t('imagesFigure')} draggable={false} className="block size-full [image-rendering:auto]" />
              {/* (what's left out, dimmed; the part kept, framed, moved by itself or by its handles) */}
              <div aria-hidden className="pointer-events-none absolute inset-0 bg-black/45" style={{ clipPath: `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${part.left * 100}% ${part.top * 100}%, ${(part.left + part.width) * 100}% ${part.top * 100}%, ${(part.left + part.width) * 100}% ${(part.top + part.height) * 100}%, ${part.left * 100}% ${(part.top + part.height) * 100}%, ${part.left * 100}% ${part.top * 100}%)` }} />
              <div
                data-figure-part onPointerDown={drag('move')}
                className="absolute cursor-move touch-none ring-2 ring-white outline outline-1 outline-black/40"
                style={{ left: `${part.left * 100}%`, top: `${part.top * 100}%`, width: `${part.width * 100}%`, height: `${part.height * 100}%` }}
              >
                {HANDLES.map((h) => (
                  <span
                    key={h} data-handle={h} onPointerDown={drag(h)}
                    className={cn(
                      'absolute size-3 touch-none rounded-full border border-black/40 bg-white shadow',
                      h.includes('n') ? '-top-1.5' : h.includes('s') ? '-bottom-1.5' : 'top-1/2 -mt-1.5',
                      h.includes('w') ? '-left-1.5' : h.includes('e') ? '-right-1.5' : 'left-1/2 -ml-1.5',
                      { nw: 'cursor-nwse-resize', se: 'cursor-nwse-resize', ne: 'cursor-nesw-resize', sw: 'cursor-nesw-resize', n: 'cursor-ns-resize', s: 'cursor-ns-resize', w: 'cursor-ew-resize', e: 'cursor-ew-resize' }[h],
                    )}
                  />
                ))}
              </div>
            </div>
          ) : failed ? <p className="text-muted-foreground text-sm">{t('imagesTakeFailed')}</p> : <Spinner />}
        </div>
        <DialogFooter className="sm:justify-between">
          <Button variant="ghost" size="sm" disabled={whole || !picture} onClick={() => setPart(WHOLE)}><RotateCcw /> {t('imagesWhole')}</Button>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>{t('cancel')}</Button>
            <Button variant="outline" size="sm" disabled={!picture} onClick={() => void copy()}><Copy /> {t('imagesCopy')}</Button>
            <Button size="sm" disabled={!picture} onClick={() => void save()}><Download /> {t('imagesSave')}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
