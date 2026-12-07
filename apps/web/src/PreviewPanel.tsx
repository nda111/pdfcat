import { GlideList, type Placed } from '@pdfcat/ui/components/glide-list'
import { ChangingText } from '@pdfcat/ui/components/changing-text'
import { ScrollArea, type ScrollAreaHandle } from '@pdfcat/ui/components/scroll-area'
import { ActionMenu, type MenuItem } from '@pdfcat/ui/components/action-menu'
import { Segmented } from '@pdfcat/ui/components/segmented'
import { SidePanel } from '@pdfcat/ui/components/side-panel'
import { ZoomControl } from '@pdfcat/ui/components/zoom-control'
import { press } from '@pdfcat/ui/lib/press'
import { useWheelZoom } from '@pdfcat/ui/lib/wheel-zoom'
import { easeOutSoft } from '@pdfcat/ui/motion'
import { Copy, ExternalLink, Link2, MoveHorizontal, MoveVertical, Scaling, Search } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { commandItems, type Actions } from './commands'
import { levelFor, type Level } from './Controls'
import { useCropping } from './Cropping'
import type { Crop, OpenDocument, Page } from './documents'
import { useMarking, type MarkKind } from './Marking'
import { numbersOf, type Counted, type Marks } from './marks'
import { t } from './i18n'
import { Jobs } from './Jobs'
import { LinkPopup, type Target } from './LinkPopup'
import { Minimap, MINIMAP } from './Minimap'
import { LinkLayer, TextLayer } from './page-layers'
import { useKept } from './kept'
import { fit, FittedPage, type Fitted } from './PageView'
import { referenceOf } from './pdf/cited'
import { placeOf } from './pdf/place'
import { destination, getSource, type PageLink, type Source } from './pdf/source'
import { askUnread, mayBeUnread, useUnread } from './pdf/unread'
import { formatRanges } from './ranges'
import { selectTo } from './text-selection'
import { useTurnAgain } from './TurnAgain'

const PREVIEW_ZOOM = { min: 10, max: 400 }
const REAL = 96 / 72 // (px for a point, at 100%: as big as on paper)

/** Each page as wide as the panel, or as high; or all at one zoom, whatever the panel's size */
type Fit = 'width' | 'height' | 'free'

/** A page to go to (`time` tells one request from the next for the same page) */
export type Reveal = { pageId: string; /** how far down it (0 to 1) */ down?: number; time: number }

/** The pages to read: those selected, or with none selected all of them */
/** `room`: the width there is for it and the workspace together, which they share half and half to begin with */
export function PreviewPanel({ layout, controls, docs, room, reveal, tool, actionsFor, onLink, onGo, onCrop, onMark, onToolEnd }: {
  actionsFor: (picked: ReadonlySet<string>) => Actions
  /** 'view': there's nothing beside it; what else is needed is here then */
  layout: 'workspace' | 'both' | 'view'
  controls: (level: Level) => ReactNode
  docs: OpenDocument[]
  room: number
  reveal: Reveal | null
  /** what's being done to the pages here */
  tool: 'crop' | MarkKind | null
  onMark: (ids: ReadonlySet<string>, marks: Marks) => void
  onCrop: (crops: ReadonlyMap<string, Crop | null>) => void
  onToolEnd: () => void
  /** a link to another site was clicked */
  onLink: (url: string) => void
  /** a link to a page of these documents was; null: it isn't in them any more */
  onGo: (pageId: string | null, down: number) => void
}) {
  const [fitTo, setFitTo] = useKept<Fit>('preview-fit', 'width')
  const [free, setFree] = useKept<number>('preview-scale', 100)
  const [fitted, setFitted] = useState(100) // what the fit comes to, for the page in the middle
  const zoom = fitTo === 'free' ? free : fitted
  const setZoom = (to: number) => {
    setFree(to)
    setFitTo('free')
  }
  const some = docs.some((d) => d.selected.size)
  // What a link leads to is shown by it: with the pointer on it at once, clicked it's gone to, but for an entry of the list of references
  const frame = useRef<HTMLDivElement>(null)
  const [target, setTarget] = useState<{ of: Target; open: boolean } | null>(null)
  const asked = useRef(0) // (the pointer may be elsewhere by the time it's found)
  async function look({ dest }: PageLink, from: Page, source: Source, at: DOMRect, open: boolean) {
    const mine = ++asked.current
    if (!open) await new Promise((rested) => setTimeout(rested, 120))
    if (mine !== asked.current) return
    const to = await destination(source, dest).catch(() => null)
    const leadsTo = (p: Page) => p.sourceId === source.id && p.index === to?.index
    // (in the same document, if it's there; a page turned since is gone to from its top)
    const page = [...docs].sort((a, b) => Number(b.pages.includes(from)) - Number(a.pages.includes(from))).flatMap((d) => d.pages).find(leadsTo)
    const { top, height } = page?.crop ?? { top: 0, height: 1 }
    const go = () => onGo(page?.id ?? null, page && page.rotation % 360 === 0 ? Math.max(0, Math.min(1, (to!.down - top) / height)) : 0)
    const text = await referenceOf(source, dest)
    if (!text && open) {
      setTarget(null)
      return go()
    }
    const place = text ? null : await placeOf(source, dest).catch((e) => void console.error(e))
    if (mine !== asked.current) return
    const within = frame.current?.getBoundingClientRect()
    if (!within) return
    if (text) setTarget({ of: { text, at, within, go }, open })
    else if (place) setTarget({ of: { source, place, at, within, go }, open })
  }
  const close = () => {
    asked.current++
    setTarget(null)
  }
  const links: LinkHandlers = {
    onFollow: (link, from, source, at) => (link.url ? onLink(link.url) : void look(link, from, source, at, true)),
    onPeek: (link, from, source, at) => {
      if (target?.open) return
      if (link) void look(link, from, source, at!, false)
      else close()
    },
  }
  const groups = docs
    .map((doc) => ({ doc, pages: doc.pages.map((page, i) => ({ page, number: i + 1 })).filter(({ page }) => !some || doc.selected.has(page.id)) }))
    .filter((g) => g.pages.length)
  const ranges = groups.map(({ doc, pages }) => `${docs.length > 1 ? `${doc.name} ` : ''}${formatRanges(pages.map((p) => p.number))}`).join(' · ')
  const heading = !some ? t('viewAll') : docs.length > 1 ? ranges : t('viewPages', { range: ranges })
  const cropping = tool === 'crop', here = groups.flatMap((g) => g.pages.map((p) => p.page))
  const { bar, loupe, frame: cropFrame } = useCropping({ on: cropping, pages: here, onApply: onCrop, onEnd: onToolEnd })
  const { bar: markBar, marked } = useMarking({ kind: cropping ? null : tool, pages: here, onApply: onMark, onEnd: onToolEnd })
  const seen = groups.map(({ doc, pages }) => {
    const numbers = numbersOf(doc.pages.map(marked))
    return { doc, pages: pages.map(({ page, number }) => ({ page: marked(page), number, counted: numbers.get(page.id) })) }
  })

  // The menu: for what's under the pointer (text selected, a link, the page)
  const [under, setUnder] = useState<{ pageId?: string; text: string; url?: string }>({ text: '' })
  function menu(e: MouseEvent) {
    const target = e.target as Element, pageId = target.closest<HTMLElement>('[data-preview]')?.dataset.preview
    askUnread(docs.flatMap((d) => d.pages).filter((p) => p.id === pageId))
    setUnder({
      pageId, text: getSelection()?.toString().trim() ?? '',
      url: target.closest<HTMLElement>('[data-url]')?.dataset.url,
    })
  }
  useUnread()
  const pageUnder = docs.flatMap((d) => d.pages).find((p) => p.id === under.pageId)
  const copy = (text: string) => () => void navigator.clipboard.writeText(text).then(() => toast.success(t('copied')), () => toast.error(t('copyFailed')))
  const { turns, buttons } = useTurnAgain()
  const actions = turns(actionsFor(new Set(under.pageId ? [under.pageId] : [])))
  if (!pageUnder || !mayBeUnread([pageUnder])) delete actions.ocr
  const items: MenuItem[][] = [
    under.text ? [
      { label: t('copyText'), icon: Copy, shortcut: 'Ctrl+C', key: { key: 'c', ctrl: true }, run: copy(under.text) },
      { label: t('searchText'), icon: Search, run: () => onLink(`https://www.google.com/search?q=${encodeURIComponent(under.text.replace(/\s+/g, ' ').slice(0, 300))}`) },
    ] : [],
    under.url ? [{ label: t('openLinkItem'), icon: ExternalLink, run: () => onLink(under.url!) }, { label: t('copyLink'), icon: Link2, run: copy(under.url) }] : [],
    under.pageId ? commandItems(['rotateLeft', 'rotateRight'], actions) : [],
    under.pageId ? commandItems(['crop', 'watermark', 'numbering'], actions) : [],
    // (with text selected, Ctrl+C is for that)
    under.pageId ? commandItems(['copyImage', 'saveAsFile', 'extract', 'ocr'], actions, ['ocr']).map((i) => (under.text && i.key?.key === 'c' ? { ...i, shortcut: undefined, key: undefined } : i)) : [],
    commandItems(['print'], actions),
    under.pageId ? commandItems(['remove'], actions) : [],
  ]

  return (
    <>
      <SidePanel
        id="preview" side="right" title={t('preview')} heading={heading} head={<ChangingText text={heading} />}
        width={{ initial: room / 2, min: 240, max: Math.max(240, room - 280) }} open={layout !== 'workspace'} full={layout === 'view' ? room : undefined} raised className="bg-muted"
        actions={(width) => (
          <>
          {layout === 'view' && controls(levelFor(width, docs.length, 90, 0, 140))}
          <Segmented
            label={t('fit')} value={fitTo} onChange={(to) => { if (to === 'free') setFree(zoom); setFitTo(to) }}
            options={[
              { value: 'width', label: t('fitWidth'), icon: MoveHorizontal }, { value: 'height', label: t('fitHeight'), icon: MoveVertical },
              { value: 'free', label: t('fitFree'), icon: Scaling },
            ]}
          />
          </>
        )}
        text={{ resize: t('resize') }}
      >
        {(width) => (
          <>
            <AnimatePresence initial={false}>{bar || markBar}</AnimatePresence>
            <Pages groups={seen} named={docs.length > 1} panelWidth={width} fitTo={fitTo} zoom={zoom} reveal={reveal} onZoom={setZoom} onFitted={setFitted} links={links} cropping={cropping} frame={cropFrame} menu={(pages) => <ActionMenu groups={items}><div ref={frame} className="min-w-0 flex-1" onContextMenuCapture={menu}>{pages}</div></ActionMenu>} />
            {layout === 'view' && <Jobs />}
            <footer className="bg-card text-muted-foreground flex h-9 shrink-0 items-center justify-end border-t px-3 text-xs">
              <ZoomControl zoom={zoom} {...PREVIEW_ZOOM} label={t('previewSize')} text={{ zoom: t('zoom'), reset: t('zoomReset') }} onChange={setZoom} />
            </footer>
          </>
        )}
      </SidePanel>
      {buttons}
      {loupe}
      <LinkPopup target={target?.of ?? null} open={!!target?.open} onClose={close} />
    </>
  )
}

type LinkHandlers = {
  onFollow: (link: PageLink, from: Page, source: Source, at: DOMRect) => void
  /** null: the pointer left it */
  onPeek: (link: PageLink | null, from: Page, source: Source, at?: DOMRect) => void
}
type Group = { doc: OpenDocument; pages: { page: Page; number: number; counted?: Counted }[] }
type Item = Placed & { heading?: string; page?: Page; number?: number; counted?: Counted; fitted?: Fitted; zoom?: number }

const GAP = 16, SIDE = 16, HEADING = 16, CAPTION = 22

type PagesProps = { groups: Group[]; named: boolean; panelWidth: number; fitTo: Fit; zoom: number; reveal: Reveal | null; onZoom: (zoom: number) => void; onFitted: (zoom: number) => void; links: LinkHandlers; /** whole pages are shown then, each with its frame */ cropping: boolean; frame: (page: Page) => ReactNode; /** puts the pages where the menu is */ menu: (pages: ReactNode) => ReactNode }

/** Whether there's room for the small pages beside them */
const hasMap = (width: number) => width >= 440

function Pages({ groups, named, panelWidth: whole, fitTo, zoom, reveal, onZoom, onFitted, links, cropping, frame: frameOn, menu }: PagesProps) {
  const mapped = hasMap(whole), panelWidth = whole - (mapped ? MINIMAP : 0)
  const area = useRef<ScrollAreaHandle>(null)
  const frame = useRef<HTMLDivElement>(null)
  const endPress = useRef<() => void>(undefined)
  useEffect(() => () => endPress.current?.(), [])

  const [viewHeight, setViewHeight] = useState(0)
  useLayoutEffect(() => {
    const measure = () => setViewHeight(frame.current!.clientHeight)
    const resized = new ResizeObserver(measure)
    resized.observe(frame.current!)
    measure()
    return () => resized.disconnect()
  }, [])

  const spot = useRef<{ key: string; across: number; down: number; x: number; y: number } | null>(null)

  // Everything's place, one under another
  const sized = groups.map(({ doc, pages }) => ({
    doc,
    pages: pages.flatMap(({ page: given, number, counted }) => {
      const page = cropping ? { ...given, crop: undefined, watermark: undefined, numbering: undefined } : given
      const source = getSource(page.sourceId)
      if (!source) return []
      const real = fit(page, source, Infinity, Infinity, REAL) // (as big as on paper)
      const scale = fitTo === 'width' ? (panelWidth - 2 * SIDE) / real.box.width : fitTo === 'height' ? Math.max(80, viewHeight - CAPTION - 16) / real.box.height : zoom / 100
      return [{ page, number, counted, zoom: scale * 100, fitted: fit(page, source, Infinity, Infinity, REAL * scale) }]
    }),
  }))
  const width = Math.max(panelWidth, ...sized.flatMap((g) => g.pages.map((p) => p.fitted.box.width + 2 * SIDE)))
  const items: Item[] = []
  let y = 4
  for (const { doc, pages } of sized) {
    if (named) {
      items.push({ key: doc.id, heading: doc.name, x: SIDE, y, width: panelWidth - 2 * SIDE, height: HEADING })
      y += HEADING + GAP
    }
    for (const each of pages) {
      const { box } = each.fitted
      items.push({ key: `${doc.id} ${each.page.id}`, ...each, x: (width - box.width) / 2, y, width: box.width, height: box.height + CAPTION })
      y += box.height + CAPTION + GAP
    }
  }
  const height = y + 8
  const latest = useRef(items)
  useEffect(() => { latest.current = items })

  // What a fit comes to is told for the page in the middle (pages may be of different sizes)
  const tell = () => {
    if (fitTo === 'free') return
    const { scrollTop, clientHeight } = area.current!.element
    const pages = latest.current.filter((i) => i.page), middle = pages.findLast((i) => i.y <= scrollTop + clientHeight / 2) ?? pages[0]
    if (middle) onFitted(Math.round(middle.zoom!))
  }
  const latestTell = useRef(tell)
  useEffect(() => {
    latestTell.current = tell
    tell()
  })
  useEffect(() => {
    const { element } = area.current!
    const listen = () => {
      aside.current = element.scrollLeft - (element.scrollWidth - element.clientWidth) / 2
      latestTell.current()
    }
    element.addEventListener('scroll', listen, { passive: true })
    return () => element.removeEventListener('scroll', listen)
  }, [])

  // Changed to another fit, all of it grows or shrinks to that, from the page at the top, which stays there
  const before = useRef({ fitTo, items })
  useLayoutEffect(() => {
    const was = before.current
    before.current = { fitTo, items }
    if (was.fitTo === fitTo || fitTo === 'free') return
    const { element } = area.current!
    const top = was.items.findLast((i) => i.page && i.y <= element.scrollTop + 8) ?? was.items.find((i) => i.page)
    const now = top && items.find((i) => i.key === top.key)
    if (!now || now.width === top.width) return
    element.scrollTo({ left: (width - panelWidth) / 2, top: now.y + ((element.scrollTop - top.y) / top.height) * now.height, behavior: 'instant' })
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const transformOrigin = `${element.scrollLeft + panelWidth / 2}px ${element.scrollTop}px`
    element.querySelector('ul')!.animate(
      [{ transform: `scale(${top.width / now.width})`, transformOrigin }, { transform: 'none', transformOrigin }],
      { duration: 320, easing: `cubic-bezier(${easeOutSoft})` },
    )
  })

  // With a page wider than the panel among them, the others are in the middle of that: what's in sight stays the middle of
  // the whole when its width changes (a page turned on its side, say), and the page at the top stays there
  const aside = useRef(0)
  const widths = useRef({ width, panelWidth, fitTo, items })
  useLayoutEffect(() => {
    const was = widths.current, { element } = area.current!
    widths.current = { width, panelWidth, fitTo, items }
    if (was.items === items || was.panelWidth !== panelWidth || was.fitTo !== fitTo || spot.current) return
    // (fitted, it's always the middle; at a zoom of one's own, as far from it as it was moved by hand)
    if (was.width !== width) element.scrollLeft = (width - panelWidth) / 2 + (fitTo === 'free' ? aside.current : 0)
    const top = was.items.findLast((i) => i.page && i.y <= element.scrollTop + 8), now = top && items.find((i) => i.key === top.key)
    if (now && was.items.length === items.length && now.y !== top.y) element.scrollTop += now.y - top.y
  })

  // Slides to the page asked for (there by now: what was clicked is selected, so shown)
  useEffect(() => {
    if (!reveal || performance.now() - reveal.time > 1000) return // (asked long ago: the panel was only folded since)
    const item = latest.current.find((i) => i.page?.id === reveal.pageId)
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    if (item) area.current!.element.scrollTo({ top: item.y - 8 + (reveal.down ?? 0) * item.fitted!.box.height, behavior })
  }, [reveal])

  // Zoomed with the wheel, the spot under the pointer stays there
  useWheelZoom(frame, {
    ...PREVIEW_ZOOM, zoom, onChange: onZoom,
    before: (clientX, clientY) => {
      const { element } = area.current!, view = element.getBoundingClientRect()
      const x = clientX - view.left, y = clientY - view.top, at = y + element.scrollTop
      const item = latest.current.findLast((i) => i.y <= at) ?? latest.current[0]
      spot.current = item ? { key: item.key, across: (x + element.scrollLeft - item.x) / item.width, down: (at - item.y) / item.height, x, y } : null
    },
  })
  useLayoutEffect(() => {
    const s = spot.current, item = s && items.find((i) => i.key === s.key)
    spot.current = null
    if (s && item) area.current!.element.scrollTo({ left: item.x + s.across * item.width - s.x, top: item.y + s.down * item.height - s.y, behavior: 'instant' })
  }, [zoom, fitTo])

  // Dragged from its text, that's selected
  function down(e: PointerEvent) {
    if (e.button !== 0) return
    const { element } = area.current!
    endPress.current?.()
    if ((e.target as Element).closest('[data-text] span, [data-link]')) {
      const anchor = document.caretPositionFromPoint(e.clientX, e.clientY)
      if (anchor) endPress.current = press(e, { slack: 2, scroller: element, move: ({ x, y }) => selectTo(anchor, x, y, element) })
      return
    }
    getSelection()?.empty()
  }

  return (
    <div ref={frame} data-own-keys className="flex min-h-0 flex-1">
      {menu(
        <div className="h-full select-none" onPointerDown={down}>
          <ScrollArea ref={area} label={t('preview')} sideways bar={!mapped} settle={items.map((i) => i.key).join()} className="h-full">
            <GlideList
              items={items} width={width} height={height} jump={`${panelWidth} ${viewHeight} ${fitTo} ${fitTo === 'free' ? zoom : ''}`}
              item={({ page }) => (page ? { 'data-preview': page.id } : {})}
            >
              {({ heading, page, number, counted, fitted }) => {
                if (!page || !fitted) return <h3 className="truncate text-xs leading-4 font-semibold">{heading}</h3>
                const source = getSource(page.sourceId)!, over = page.over && getSource(page.over.sourceId), wide = fitted.sheet.width / (page.crop?.width ?? 1)
                return (
                  <figure className="flex flex-col items-center gap-1.5">
                    <div className="relative">
                      <FittedPage page={page} source={source} fitted={fitted} counted={counted} spinner reading>
                        {!cropping && (
                          <>
                            <TextLayer source={source} index={page.index} width={wide} />
                            {over && <TextLayer source={over} index={page.over!.index} width={wide} />}
                            <LinkLayer source={source} index={page.index} onFollow={(link, at) => links.onFollow(link, page, source, at)} onPeek={(link, at) => links.onPeek(link, page, source, at)} />
                          </>
                        )}
                      </FittedPage>
                      {frameOn(page)}
                    </div>
                    <figcaption className="text-muted-foreground text-xs leading-4 tabular-nums">{number}</figcaption>
                  </figure>
                )
              }}
            </GlideList>
          </ScrollArea>
        </div>,
      )}
      {mapped && viewHeight > 0 && <Minimap area={area} items={items} width={width} height={height} viewHeight={viewHeight} />}
    </div>
  )
}
