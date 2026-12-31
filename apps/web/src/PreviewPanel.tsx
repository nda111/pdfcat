import { cn } from 'cn'
import { CrossFade } from '@corecat/ui/components/cross-fade'
import { GlideList, type GlideListHandle, type Placed } from '@corecat/ui/components/glide-list'
import { ChangingText } from '@corecat/ui/components/changing-text'
import { ScrollArea, type ScrollAreaHandle } from '@corecat/ui/components/scroll-area'
import { ActionMenu, type MenuItem } from '@corecat/ui/components/action-menu'
import { Segmented } from '@corecat/ui/components/segmented'
import { Shelf } from '@corecat/ui/components/shelf'
import { SidePanel } from '@corecat/ui/components/side-panel'
import { ZoomControl } from '@corecat/ui/components/zoom-control'
import { isTyping } from '@corecat/ui/lib/keys'
import { usePixels } from '@corecat/ui/lib/pixels'
import { press } from '@corecat/ui/lib/press'
import { useWheelZoom } from '@corecat/ui/lib/wheel-zoom'
import { easeOutSoft, fade, stillNow, transitions } from '@corecat/ui/motion'
import { Copy, ExternalLink, Highlighter, Info, Link2, MoveHorizontal, MoveVertical, Scaling, Search, Strikethrough, Underline } from 'lucide-react'
import { animate, AnimatePresence, motion, motionValue, type MotionValue } from 'motion/react'
import { flushSync } from 'react-dom'
import { setControls } from './view-control'
import { useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { toast } from 'sonner'
import { useOcrReview } from './OcrReview'
import { allText, useAllText } from './all-text'
import { COMMANDS, commandItems, moreTools, paperMenu, sub, usable, type Actions, type CommandId } from './commands'
import { controlsWidth, levelFor, type Level } from './Controls'
import { SaveRoom } from './SaveButton'
import { sizeOf } from './crop'
import { useCropping } from './Cropping'
import type { Crop, OpenDocument, Page } from './documents'
import { FoundLayer, useFinding } from './Finding'
import type { FieldValue } from './form'
import { useMarkingUp } from './MarkingUp'
import { turnedOn, type Markup } from './markup'
import { useMarking, type MarkKind } from './Marking'
import { numbersOf, type Counted, type Marks } from './marks'
import { t } from './i18n'
import { Jobs } from './Jobs'
import { LinkPopup, type Target } from './LinkPopup'
import { Minimap, MINIMAP } from './Minimap'
import { CodeLayer, FlashLayer, LinkLayer, SpotLayer, TextLayer, type Spot } from './page-layers'
import { addressIn, type Code } from './pdf/codes'
import { useKept } from './kept'
import { crisp, CROPS, fit, FittedPage, type Fitted } from './PageView'
import { entryParts, doiOf, referenceOf, referenceWith } from './pdf/cited'
import { useLookForMarks } from './pdf/marked'
import { placeOf } from './pdf/place'
import { whereTo } from './pdf/lost'
import { setSight, type Spread } from './reading'
import { VIEWING } from './windows'
import { getSource, type PageLink, type Source } from './pdf/source'
import { askUnread, mayBeUnread, useUnread } from './pdf/unread'
import { formatRanges } from './ranges'
import { selectTo } from './text-selection'
import { useTurnAgain } from './TurnAgain'
import { isCompact, useCompact, useHeld } from './compact'
import { nearBar } from './near-bar'
import { usePicking } from './Picking'
import { useAsking } from './Asking'
import { useTranslating } from './Translating'
import { useSuggesting } from './Suggesting'

const PREVIEW_ZOOM = { min: 10, max: 400 }
/** Ctrl and +/-: the next of these */
const ZOOM_STEPS = [10, 25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400]
/** How far from the middle the pages were moved sideways, the last time: where they are when they're shown again */
let keptAside = 0
const PILL = 100 // (px, the choice of fits)
const REAL = 96 / 72 // (px for a point, at 100%: as big as on paper)

/** Each page as wide as the panel, or as high; or all at one zoom, whatever the panel's size */
export type Fit = 'width' | 'height' | 'free'

/** A page to go to (`time` tells one request from the next for the same page) */
export type Reveal = { pageId: string; /** how far down it (0 to 1) */ down?: number; /** that place is to be well in sight, not at the top */ within?: boolean; /** it's there at once, not slid to */ still?: boolean; /** marked there for a moment, in parts of the page */ flash?: Spot['parts']; time: number }

/** The pages to read: those selected, or with none selected all of them */
/** `room`: the width there is for it and the workspace together, which they share half and half to begin with */
export function PreviewPanel({ layout, level, leave, controls, docs, room, reveal, spots, onSpotGone, tool, onLay, actionsFor, onLink, onCode, onGo, onCrop, onMark, onMarkup, signing, onFill, onProperties, onNeeded, onClearMarks, onToolEnd, reading }: {
  /** it's the viewer: what's over and under the pages there, and how they're laid out */
  reading?: { head: ReactNode; /** at the start of the line under the pages, and in its middle */ foot: ReactNode; middle: ReactNode; spread: Spread; /** (the document is another, or turned: they're there at once) */ about: string }
  actionsFor: (picked: ReadonlySet<string>) => Actions
  /** 'view': there's nothing beside it; what else is needed is here then */
  layout: 'workspace' | 'both' | 'view'
  /** (how much of them there's room for over the workspace) */
  level: Level
  controls: (level: Level) => ReactNode
  /** what's to be called before another tool is taken up; it tells whether something was done */
  leave: RefObject<(() => boolean) | undefined>
  docs: OpenDocument[]
  room: number
  reveal: Reveal | null
  /** pointed out, until they're taken off */
  spots: Spot[]
  onSpotGone: (id: string) => void
  /** what's being done to the pages here */
  tool: 'crop' | 'markup' | 'ocrReview' | 'images' | 'ask' | MarkKind | null
  /** what was read on a page is written anew, in that file */
  onLay: (pageId: string, over: NonNullable<Page['over']>, made: Source) => void
  onMarkup: (pageId: string, markups: Markup[], without: string[]) => void
  /** a signature's asked for (each time another number) */
  signing: number
  onFill: (pageId: string, name: string, value: FieldValue) => void
  onProperties: (doc: OpenDocument) => void
  /** it's needed, though only the workspace is there */
  onNeeded: () => void
  onClearMarks: (without: ReadonlyMap<string, string[]>) => void
  onMark: (ids: ReadonlySet<string>, marks: Marks) => void
  onCrop: (crops: ReadonlyMap<string, Crop | null>) => void
  onToolEnd: () => void
  /** a link to another site was clicked */
  onLink: (url: string) => void
  /** a code with something else than an address in it was clicked */
  onCode: (code: Code) => void
  /** a link to a page of these documents was; null: it isn't in them any more */
  onGo: (pageId: string | null, down: number, /** that's to be well in sight, not at the top */ within?: boolean, flash?: Spot['parts']) => void
}) {
  // (the viewer has its own, and starts with pages as big as on paper)
  // (and on a phone, as wide as the screen: one of its own, for the fingers' pinch rather than a choice of fits, which a tap twice goes back to)
  const compact = useCompact(), [small] = useState(isCompact), kept = small ? 'small' : VIEWING ? 'view' : 'preview'
  const [fitTo, setFitTo] = useKept<Fit>(`${kept}-fit`, VIEWING && !small ? 'free' : 'width')
  const [free, setFree] = useKept<number>(`${kept}-scale`, 100)
  const FADE = 200 // (ms: the page view fading in or out over the page grid, on a small screen)
  const pill = compact ? 0 : PILL
  // On a small screen the page view is over the page grid, the whole of it: it fades in over it, and out before it's gone (the user's
  // 82, 11; 84, 7: laid over it, not beside it, which left the grid no width, and nothing to be seen through it), rather than being there
  // or not at once. (`fadedIn`: seen; `kept`: still there while it fades out, as it was)
  const wanted = layout !== 'workspace'
  const [staying, setStaying] = useState(wanted), [fadedIn, setFadedIn] = useState(wanted), lastLayout = useRef(layout)
  if (wanted) lastLayout.current = layout
  useEffect(() => {
    if (!compact) { setStaying(wanted); setFadedIn(wanted); return }
    if (wanted) { setStaying(true); const f = requestAnimationFrame(() => requestAnimationFrame(() => setFadedIn(true))); return () => cancelAnimationFrame(f) }
    setFadedIn(false)
    const t = setTimeout(() => setStaying(false), FADE)
    return () => clearTimeout(t)
  }, [wanted, compact])
  const shownLayout = compact && !wanted && staying ? lastLayout.current : layout
  const saveRoom = useContext(SaveRoom)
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
    const to = await whereTo(source, dest).catch(() => null)
    const leadsTo = (p: Page) => p.sourceId === source.id && p.index === to?.index
    // (in the same document, if it's there; a page turned since is gone to from its top)
    const page = [...docs].sort((a, b) => Number(b.pages.includes(from)) - Number(a.pages.includes(from))).flatMap((d) => d.pages).find(leadsTo)
    const { top, height } = page?.crop ?? { top: 0, height: 1 }
    let down = to?.down ?? 0
    let parts: Spot['parts'] = []
    const go = () => {
      if (!page || page.rotation % 360 === 0) return onGo(page?.id ?? null, Math.max(0, Math.min(1, (down - top) / height)), false, parts)
      // (on one that's turned, how far down the place itself is)
      const crop = turnedOn(page.crop ?? { left: 0, top: 0, width: 1, height: 1 }, page.rotation), at = turnedOn(parts[0] ?? { left: 0, top: down, width: 1, height: 0.02 }, page.rotation)
      onGo(page.id, Math.max(0, Math.min(1, (at.top - crop.top) / crop.height)), false, parts)
    }
    const text = await referenceOf(source, dest)
    // (a figure's place in the file is often its caption's, which is below it: gone to from its top)
    if (open || text) {
      const at = text ? null : await placeOf(source, dest).catch(() => null)
      if (at) down = Math.min(down, at.top)
      // (of a section, its heading)
      if (to) parts = text ? await entryParts(source, to.index, to.down, to.x).catch(() => []) : at ? [{ ...at, height: typeof dest === 'string' && /^(?:sub)*(section|chapter|appendix)|footnote/i.test(dest) ? Math.min(at.height, 24 / source.sizes[at.index]!.height) : at.height }] : []
    }
    if (!text && open) {
      setTarget(null)
      return go()
    }
    const place = text ? null : await placeOf(source, dest).catch((e) => void console.error(e))
    if (mine !== asked.current) return
    const within = frame.current?.getBoundingClientRect()
    if (!within) return
    if (text) setTarget({ of: { text, at, within, go }, open })
    else if (place) {
      const sheet = frame.current!.querySelector<HTMLElement>(`[data-preview="${from.id}"] [data-sheet]`)
      setTarget({ of: { source, place, at, within, go, scale: (sheet?.offsetWidth ?? 600) / sizeOf(from, source).width }, open })
    }
  }
  /** A link to a work itself: as a citation of it would be */
  async function lookAt({ url, parts }: PageLink, from: Page, source: Source, at: DOMRect) {
    const mine = ++asked.current, text = await referenceWith(source, from.index, parts[0]!).catch((e) => void console.error(e)), within = frame.current?.getBoundingClientRect()
    if (mine === asked.current && within) setTarget({ of: { at, within, go: () => {}, url: url!, ...(text ? { text } : { doi: doiOf(url!)! }) }, open: true })
  }
  const close = () => {
    asked.current++
    setTarget(null)
  }
  useHeld(!!target?.open, close)
  const links: LinkHandlers = {
    onCode: (code) => { const url = addressIn(code.text); if (url) onLink(url); else onCode(code) },
    onFollow: (link, from, source, at) => (link.url ? (doiOf(link.url) ? void lookAt(link, from, source, at) : onLink(link.url)) : void look(link, from, source, at, true)),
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
  const review = useOcrReview({ on: tool === 'ocrReview', pages: here, onFix: onLay, onReveal: (pageId) => onGo(pageId, 0, true), onEnd: onToolEnd })
  const { bar, loupe, frame: cropFrame, leave: leaveCrop } = useCropping({ on: cropping, pages: here, onApply: onCrop, onEnd: onToolEnd })
  const { bar: markBar, marked, surface: markSurface, leave: leaveMark } = useMarking({ kind: tool === 'watermark' || tool === 'numbering' ? tool : null, pages: here, onApply: onMark, onEnd: onToolEnd })
  const pick = usePicking({ on: tool === 'images', docs, onEnd: onToolEnd })
  const translating = useTranslating({ docs })
  const suggesting = useSuggesting({ on: tool === 'ask', docs })
  const asking = useAsking({ on: tool === 'ask', docs, onEnd: onToolEnd, more: <>{translating.button}{suggesting.button}</> })
  const up = useMarkingUp({ on: tool === 'markup', signing, pages: docs.flatMap((d) => d.pages), here, onChange: onMarkup, onClear: onClearMarks, onEnd: onToolEnd })
  useEffect(() => { leave.current = () => leaveCrop() || leaveMark() || up.leave() })
  const [shelf, setShelf] = useState(0)
  const finding = useFinding({ pages: docs.flatMap((d) => d.pages), onOpen: onNeeded, onShow: (pageId, down) => onGo(pageId, down, true) })
  // (lent to askcat's view tools, view-control.ts: the zoom, the fit and find, as they are now)
  const lent = useRef({ zoom, fitTo, finding })
  lent.current = { zoom, fitTo, finding }
  useEffect(() => setControls({
    zoom: (to) => setZoom(to), fit: (to) => setFitTo(to), zoomNow: () => lent.current.zoom, fitNow: () => lent.current.fitTo,
    seek: (words) => lent.current.finding.seek(words), step: (by) => lent.current.finding.step(by), found: () => lent.current.finding.found(),
  }), [])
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
      pageId, text: allText() || (getSelection()?.toString().trim() ?? ''),
      url: target.closest<HTMLElement>('[data-url]')?.dataset.url,
    })
  }
  useUnread()
  const docUnder = docs.find((d) => d.pages.some((p) => p.id === under.pageId)) ?? (docs.length === 1 ? docs[0] : undefined)
  const pageUnder = docs.flatMap((d) => d.pages).find((p) => p.id === under.pageId)
  const copy = (text: string) => () => void navigator.clipboard.writeText(text).then(() => toast.success(t('copied')), () => toast.error(t('copyFailed')))
  const { turns, buttons } = useTurnAgain()
  const actions = turns(actionsFor(new Set(under.pageId ? [under.pageId] : [])))
  if (!pageUnder || !mayBeUnread([pageUnder])) delete actions.ocr
  // (csw-studio task 07: what's under the pointer first, opened or looked up; then made or changed, the less used in submenus; copied
  // or sent; deleting last)
  const page = !!under.pageId, text = !!under.text
  const items: MenuItem[][] = usable([
    [
      ...(under.url ? [{ label: t('openLinkItem'), icon: ExternalLink, run: () => onLink(under.url!) }] : []),
      ...(text ? [{ label: t('searchText'), icon: Search, run: () => onLink(`https://www.google.com/search?q=${encodeURIComponent(under.text.replace(/\s+/g, ' ').slice(0, 300))}`) }] : []),
      ...[translating.item(under)].filter((i) => !!i),
      ...commandItems(['toView', 'toEdit'], actions),
      ...(docUnder ? [{ label: t('properties'), icon: Info, shortcut: 'I', key: { key: 'i' }, run: () => onProperties(docUnder) }] : []),
    ],
    [
      ...(text ? [sub('markup', Highlighter, (['highlight', 'underline', 'strike'] as const).map((kind) => ({ label: t(`markup_${kind}`), icon: { highlight: Highlighter, underline: Underline, strike: Strikethrough }[kind], run: () => up.onSelection(kind) })))] : []),
      ...(page && !text ? commandItems(['rotateRight', 'rotateLeft'], actions) : []),
      ...(page ? [paperMenu(actions), moreTools(['tilt', 'markup', 'crop', 'watermark', 'numbering', 'ocr', 'images'], actions)] : []),
    ],
    [
      // (with text selected, Ctrl+C is for that)
      ...(text ? [{ label: t('copyText'), icon: Copy, shortcut: 'Ctrl+C', key: { key: 'c', ctrl: true }, run: copy(under.text) }] : []),
      ...(under.url ? [{ label: t('copyLink'), icon: Link2, run: copy(under.url) }] : []),
      ...(page ? commandItems(['copyImage', 'saveAsFile', 'extract'], actions).map((i) => (text && i.key?.key === 'c' ? { ...i, shortcut: undefined, key: undefined } : i)) : []),
      ...commandItems(['print'], actions),
    ],
    page ? commandItems(['remove'], actions) : [],
  ])

  return (
    <>
      <SidePanel
        id="preview" side="right" title={t('preview')} heading={reading ? docs[0]?.name : heading} head={reading?.head ?? <ChangingText text={heading} />}
        width={{ initial: room / 2, min: 240, max: Math.max(240, room - 280) }} open={compact ? wanted || staying : wanted} full={shownLayout === 'view' ? room : undefined} raised instant={compact} className={cn('bg-muted', compact && 'absolute inset-y-0 right-0 z-10 transition-opacity duration-200 ease-out', compact && !fadedIn && 'pointer-events-none opacity-0')}
        // (the room what's at the end of it takes up: see below)
        actions={(width) => <span aria-hidden className="shrink-0" style={{ width: pill + (layout === 'view' ? 8 + controlsWidth(levelFor(width, docs.length, 90, 0, 140, saveRoom), docs.length, saveRoom) : 0) }} />}
        // What's at the end of the heads is there once, over them: with another layout, each goes from where it was to where it's to be
        over={(width, glides) => (
          <div className="pointer-events-none absolute top-0 right-0 z-20 h-12">
            <motion.div
              initial={false} animate={{ x: -(layout === 'workspace' ? 12 : layout === 'both' ? width + 12 : pill + 14) }} transition={glides && !compact ? transitions.panel : { duration: 0 }}
              className="pointer-events-auto absolute top-0 right-0 flex h-full items-center"
            >
              {controls(layout === 'view' ? levelFor(room, docs.length, 90, 0, 140, saveRoom) : level)}
            </motion.div>
            <AnimatePresence initial={false}>
              {layout !== 'workspace' && !compact && (
                <motion.div key="fit" variants={fade} initial="hidden" animate="shown" exit="gone" className="pointer-events-auto absolute top-0 right-1.5 flex h-full items-center">
                  <Segmented
                    label={t('fit')} value={fitTo} onChange={(to) => { if (to === 'free') setFree(zoom); setFitTo(to) }}
                    options={[
                      { value: 'width', label: t('fitWidth'), icon: MoveHorizontal }, { value: 'height', label: t('fitHeight'), icon: MoveVertical },
                      { value: 'free', label: t('fitFree'), icon: Scaling },
                    ]}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
        text={{ resize: t('resize') }}
      >
        {(width) => (
          <>
            <Shelf onHeight={setShelf}>{bar || markBar || up.bar || review.bar || pick.bar || suggesting.bar || asking.bar}</Shelf>
            {review.menu}
            {pick.dialog}
            {asking.box}
            {translating.view}
            <CrossFade of={reading?.about.split(' ')[0] ?? ''} without="[data-text]" ready={drawnIn} className="relative flex min-h-0 flex-1 flex-col">
              <Pages alone={layout === 'view'} review={review.layer} groups={seen} named={docs.length > 1} panelWidth={width} fitTo={fitTo} spread={reading?.spread ?? 'one'} about={reading?.about ?? ''} zoom={zoom} reveal={reveal} spots={spots} onSpotGone={onSpotGone} onZoom={setZoom} onFitted={setFitted} links={links} cropping={cropping} shelf={shelf} up={up} filling={!tool} onFill={onFill} finding={finding} frame={(page) => cropFrame(page) || markSurface(page) || up.surface(page) || pick.surface(page) || suggesting.surface(page) || asking.surface(page)} menu={(pages) => <><ActionMenu groups={items}><div ref={frame} className="min-w-0 flex-1" onContextMenuCapture={menu} onDoubleClick={compact ? () => setFitTo('width') : undefined}>{pages}</div></ActionMenu>{finding.bar}</>} />
              {suggesting.card}
            </CrossFade>
            {layout === 'view' && <Jobs />}
            {<footer className={cn('bg-card text-muted-foreground grid h-9 shrink-0 items-center gap-3 border-t px-3 text-xs', compact && width < 600 ? 'grid-cols-[0_auto_minmax(0,1fr)] gap-2' : 'grid-cols-[minmax(0,1fr)_auto_minmax(min-content,1fr)]')}>
              <div className="flex min-w-0 items-center gap-3 overflow-hidden">{(!compact || width >= 600) && reading?.foot}</div>
              <div data-foot-middle>{reading?.middle}</div>
              {/* (as wide as its column, its slider shorter when that's narrow: never over what's in the middle) */}
              {<ZoomControl zoom={zoom} {...PREVIEW_ZOOM} label={t('previewSize')} text={{ zoom: t('zoom'), reset: t('zoomReset') }} className="w-full min-w-0 justify-end justify-self-end" onChange={setZoom} />}
            </footer>}
          </>
        )}
      </SidePanel>
      {buttons}
      {loupe}
      {up.writing}
      {up.signing}
      <LinkPopup target={target?.of ?? null} open={!!target?.open} onClose={close} />
    </>
  )
}

function LooksForMarks({ source, index }: { source: Source; index: number }) {
  useLookForMarks(source, index)
  return null
}

type LinkHandlers = {
  /** a QR code, or a barcode */
  onCode: (code: Code) => void
  onFollow: (link: PageLink, from: Page, source: Source, at: DOMRect) => void
  /** null: the pointer left it */
  onPeek: (link: PageLink | null, from: Page, source: Source, at?: DOMRect) => void
}
type Group = { doc: OpenDocument; pages: { page: Page; number: number; counted?: Counted }[] }
/** Whether the pages in sight there are drawn */
const drawnIn = (box: HTMLElement) => { const at = box.getBoundingClientRect(), seen = [...box.querySelectorAll('[data-preview]')].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > at.top && r.top < at.bottom }); return seen.length > 0 && seen.every((e) => e.querySelector('canvas')) }
type Item = Placed & { heading?: string; page?: Page; number?: number; counted?: Counted; fitted?: Fitted; zoom?: number }

const GAP = 16, SIDE = 16, HEADING = 16, CAPTION = 22
/** (between two of the screen's pixels, all that's drawn would be blurred) */
const onPixel = (v: number) => Math.round(v * devicePixelRatio) / devicePixelRatio

type PagesProps = { /** there's nothing else beside them */ alone: boolean; /** what was read on a page, to be looked over */ review: (page: Page) => ReactNode; spread: Spread; about: string; groups: Group[]; named: boolean; panelWidth: number; fitTo: Fit; zoom: number; reveal: Reveal | null; spots: Spot[]; onSpotGone: (id: string) => void; onZoom: (zoom: number) => void; onFitted: (zoom: number) => void; links: LinkHandlers; up: ReturnType<typeof useMarkingUp>; finding: ReturnType<typeof useFinding>; /** forms can be filled in */ filling: boolean; onFill: (pageId: string, name: string, value: FieldValue) => void; /** how high what's over them is to be */ shelf: number; /** whole pages are shown then, each with its frame */ cropping: boolean; frame: (page: Page) => ReactNode; /** puts the pages where the menu is */ menu: (pages: ReactNode) => ReactNode }

/** Whether there's room for the small pages beside them */
const hasMap = (width: number) => width >= 440
/** How far across it's to be scrolled for what's there to be in sight; null: it is */
function acrossTo({ page, x, fitted }: Item, parts: Spot['parts'] | undefined, element: HTMLElement): number | null {
  const room = element.clientWidth
  if (!page || !fitted || !parts?.length || element.scrollWidth <= room + 1) return null
  const crop = turnedOn(page.crop ?? { left: 0, top: 0, width: 1, height: 1 }, page.rotation), all = parts.map((p) => turnedOn(p, page.rotation)), at = (part: number) => x + ((part - crop.left) / crop.width) * fitted.box.width, SPACE = 20
  const from = at(Math.min(...all.map((p) => p.left))), to = at(Math.max(...all.map((p) => p.left + p.width)))
  if (from > element.scrollLeft + 4 && to < element.scrollLeft + room - 4) return null
  // (wider than there's room for: from where it starts)
  return Math.max(0, Math.min(element.scrollWidth - room, to - from > room - 2 * SPACE ? from - SPACE : (from + to - room) / 2))
}

function Pages({ alone, review, spread, about, groups, named, panelWidth: whole, fitTo, zoom, reveal, spots, onSpotGone, onZoom, onFitted, links, up, filling, onFill, finding, shelf, cropping, frame: frameOn, menu }: PagesProps) {
  usePixels()
  // (in the viewer the map is there only while the pointer is at that edge: what it shows takes as much room in memory as all the rest)
  const mapped = hasMap(whole), beside = mapped && !VIEWING, panelWidth = whole - (beside ? MINIMAP : 0), [mapOpen, setMapOpen] = useState(false), closing = useRef(0)
  useEffect(() => () => clearTimeout(closing.current), [])
  const wanted = useRef(false), overMap = (on: boolean) => {
    if (wanted.current === on) return // (on its way already)
    wanted.current = on
    clearTimeout(closing.current)
    closing.current = window.setTimeout(() => setMapOpen(on), on ? 80 : 280)
  }
  const area = useRef<ScrollAreaHandle>(null)
  const frame = useRef<HTMLDivElement>(null)
  useAllText(frame, groups.flatMap((g) => g.pages.map((p) => p.page)), !up.bar && !cropping)
  const endPress = useRef<() => void>(undefined)
  useEffect(() => () => endPress.current?.(), [])

  const [viewHeight, setViewHeight] = useState(0)
  useLayoutEffect(() => {
    // (as high as it'll be: what's over it may be on its way)
    const measure = () => setViewHeight(Math.round(frame.current!.clientHeight + (frame.current!.parentElement!.querySelector('[data-shelf]')?.getBoundingClientRect().height ?? 0) - shelf))
    const resized = new ResizeObserver(measure)
    resized.observe(frame.current!)
    measure()
    return () => resized.disconnect()
  }, [shelf])

  const spot = useRef<{ key: string; across: number; down: number; x: number; y: number } | null>(null)

  // Everything's place, one under another
  const sized = groups.map(({ doc, pages }) => ({
    doc,
    pages: pages.flatMap(({ page: given, number, counted }) => {
      const page = cropping ? { ...given, crop: undefined, watermark: undefined, numbering: undefined } : given
      const source = getSource(page.sourceId)
      if (!source) return []
      return [{ page, source, number, counted, real: fit(page, source, Infinity, Infinity, REAL).box }] // (as big as on paper)
    }),
  })).map(({ doc, pages }) => {
    // Beside each other, two have a row, as big as each other; one by itself in it is as big as in one of two, on its own side
    const rows: (typeof pages)[] = []
    if (spread === 'cover' && pages.length) rows.push(pages.slice(0, 1))
    for (let i = rows.length; i < pages.length; i += spread === 'one' ? 1 : 2) rows.push(pages.slice(i, i + (spread === 'one' ? 1 : 2)))
    return {
      doc, rows: rows.map((row, n) => {
        const alone = spread !== 'one' && row.length === 1, real = row.reduce((sum, p) => sum + p.real.width, 0) * (alone ? 2 : 1), between = spread === 'one' ? 0 : GAP
        const across = (panelWidth - 2 * SIDE - between) / real, high = Math.max(80, viewHeight - CAPTION - 16) / Math.max(...row.map((p) => p.real.height))
        const scale = fitTo === 'width' ? across : fitTo === 'height' ? (spread === 'one' ? high : Math.min(high, across)) : zoom / 100 // (two are to be seen whole)
        return { right: alone && spread === 'cover' && !n, alone, wide: real * scale + between, pages: row.map(({ page, source, number, counted }) => ({ page, number, counted, zoom: scale * 100, fitted: crisp(fit(page, source, Infinity, Infinity, REAL * scale)) })) }
      }),
    }
  })
  // (wider than the view: there's room beside for either edge of a page to come as far as the middle of it)
  const widest = Math.max(0, ...sized.flatMap((g) => g.rows.map((row) => row.wide)))
  const width = widest + 2 * SIDE > panelWidth ? Math.round(widest + panelWidth) : panelWidth
  const items: Item[] = []
  let y = 4
  for (const { doc, rows } of sized) {
    if (named) {
      items.push({ key: doc.id, heading: doc.name, x: SIDE, y, width: panelWidth - 2 * SIDE, height: HEADING })
      y += HEADING + GAP
    }
    for (const row of rows) {
      const high = Math.max(...row.pages.map((p) => p.fitted.box.height))
      let x = (width - row.wide) / 2 + (row.right ? (row.wide + GAP) / 2 : 0)
      for (const each of row.pages) {
        const { box } = each.fitted
        items.push({ key: `${doc.id} ${each.page.id}`, ...each, x: onPixel(x), y: onPixel(y), width: box.width, height: box.height + CAPTION })
        x += box.width + GAP
      }
      y += high + CAPTION + GAP
    }
  }
  const height = y + 8
  const crops = JSON.stringify(items.map((i) => i.page?.crop)), cropped = useRef(crops)
  useEffect(() => { cropped.current = crops })
  // (its scrollbar comes as the pointer nears it; with the pages small beside it, there's none)
  useEffect(() => (beside ? undefined : nearBar(area.current!)), [beside])
  // (as laid out now, before it's painted: a zoom's next step, coming before the effects after painting, is about this layout)
  const latest = useRef(items)
  useLayoutEffect(() => { latest.current = items })

  // What a fit comes to is told for the page in the middle (pages may be of different sizes)
  const tell = () => {
    if (fitTo === 'free') return
    const { scrollTop, clientHeight } = area.current!.element
    const pages = latest.current.filter((i) => i.page), middle = pages.findLast((i) => i.y <= scrollTop + clientHeight / 2) ?? pages[0]
    if (middle) onFitted(Math.round(middle.zoom!))
  }
  // (and which page that is, and where exactly: for what's beside it, and to be there again)
  const see = () => {
    const { scrollTop, clientHeight } = area.current!.element, pages = latest.current.filter((i) => i.page), at = pages.findLast((i) => i.y <= scrollTop + clientHeight * 0.4) ?? pages[0], row = at && pages.find((i) => i.y === at.y), first = pages.findLast((i) => i.y <= scrollTop + 10) ?? pages[0] /* (gone to, it's there but for a fraction of a pixel) */, top = first && pages.find((i) => i.y === first.y)
    setSight(row && top ? { pageId: row.page!.id, top: { pageId: top.page!.id, down: Math.max(0, Math.min(1, (scrollTop + 8 - top.y) / top.fitted!.box.height)) } } : null)
  }
  useEffect(() => { see() })
  const latestTell = useRef(tell)
  useEffect(() => {
    latestTell.current = tell
    tell()
  })
  useEffect(() => {
    const { element } = area.current!
    const listen = () => {
      see()
      if (element.clientWidth) keptAside = aside.current = element.scrollLeft - (element.scrollWidth - element.clientWidth) / 2
      latestTell.current()
    }
    element.addEventListener('scroll', listen, { passive: true })
    return () => element.removeEventListener('scroll', listen)
  }, [])

  // Changed to another fit, all of it grows or shrinks to that, from the page at the top, which stays there
  const before = useRef({ fitTo, shelf, viewHeight, items })
  useLayoutEffect(() => {
    const was = before.current
    before.current = { fitTo, shelf: was.viewHeight === viewHeight ? was.shelf : shelf, viewHeight, items }
    // (or fitted to the height, which is another once there's a tool's line over them)
    const other = fitTo === 'height' && was.viewHeight !== viewHeight && was.shelf !== shelf
    if ((was.fitTo === fitTo && !other) || fitTo === 'free') return
    const { element } = area.current!
    const top = was.items.findLast((i) => i.page && i.y <= element.scrollTop + 8) ?? was.items.find((i) => i.page)
    const now = top && items.find((i) => i.key === top.key)
    if (!now || now.width === top.width || (other && JSON.stringify(now.page!.crop) !== JSON.stringify(top.page!.crop))) return // (cropped, each goes there by itself)
    element.scrollTo({ left: (width - panelWidth) / 2, top: now.y + ((element.scrollTop - top.y) / top.height) * now.height, behavior: 'instant' })
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const transformOrigin = `${element.scrollLeft + panelWidth / 2}px ${element.scrollTop}px`
    element.querySelector('ul')!.animate(
      [{ transform: `scale(${top.width / now.width})`, transformOrigin }, { transform: 'none', transformOrigin }],
      other ? { duration: 280, easing: `cubic-bezier(${transitions.panel.ease})` } : { duration: 320, easing: `cubic-bezier(${easeOutSoft})` }, // (along with that line)
    )
  })

  // With a page wider than the panel among them, the others are in the middle of that: what's in sight stays the middle of
  // the whole when its width changes (a page turned on its side, say), and the page at the top stays there
  const aside = useRef(fitTo === 'free' ? keptAside : 0), list = useRef<GlideListHandle>(null)
  // (scrolled to keep a place where it was as the pages are laid out anew, a zoom's step: what's in sight there is put in the page before
  // it's painted (told only by the scroll event, a frame later, the pages coming into sight were missing for that frame); and as a jump,
  // so one that was out of sight a moment (on its way out still) doesn't glide in from where it was before the zoom)
  const [rezoomed, setRezoomed] = useState(0)
  const laid = `${Math.round(zoom * 100)}-${rezoomed}`
  // (laid out then and there, not when React gets to it: told from a microtask, that may be after the next painting, with the pages now in
  // sight not there yet)
  const settled = () => queueMicrotask(() => flushSync(() => { list.current?.look(); setRezoomed((n) => n + 1) }))
  // (shown again, or come back to: where it was sideways, from the middle; else the middle, not its left end)
  useLayoutEffect(() => {
    const { element } = area.current!
    const place = () => { if (element.clientWidth && element.scrollWidth > element.clientWidth) element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2 + aside.current }
    place()
    let seen = element.clientWidth > 0
    const watch = new ResizeObserver(() => { const now = element.clientWidth > 0; if (now && !seen) place(); seen = now })
    watch.observe(element)
    return () => watch.disconnect()
  }, [])
  const widths = useRef({ width, panelWidth, fitTo, items, reveal, zoom })
  // (where it was scrolled to, as it was seen: laid out smaller, the browser has already moved it back by the time it's laid out)
  const scrolled = useRef({ left: 0, top: 0 })
  useEffect(() => {
    const { element } = area.current!, keep = () => { scrolled.current = { left: element.scrollLeft, top: element.scrollTop } }
    keep()
    element.addEventListener('scroll', keep, { passive: true })
    return () => element.removeEventListener('scroll', keep)
  }, [])
  useLayoutEffect(() => {
    const was = widths.current, { element } = area.current!
    widths.current = { width, panelWidth, fitTo, items, reveal, zoom }
    // Zoomed with no pointer to zoom about (the slider, the size typed in, back to 100%, Ctrl and +/-): the middle of the view stays
    // where it is, as the wheel's place under the pointer does (the top of the page there moved instead, the rest of it went elsewhere)
    if (!spot.current && fitTo === 'free' && was.zoom !== zoom && was.items !== items) {
      const x = element.clientWidth / 2, y = element.clientHeight / 2, at = y + scrolled.current.top
      const item = was.items.findLast((i) => i.page && i.y <= at) ?? was.items.find((i) => i.page)
      if (item) spot.current = { key: item.key, across: (x + scrolled.current.left - item.x) / item.width, down: (at - item.y) / tall(item), x, y }
    }
    // (gone to at once, with the room for it still changing: it's there when that's done, too)
    const there = reveal?.still && performance.now() - reveal.time < 900 && (was.items !== items || was.reveal !== reveal) && items.find((i) => i.page?.id === reveal.pageId)
    if (there) {
      if (was.width !== width) element.scrollLeft = (width - panelWidth) / 2 + (fitTo === 'free' ? aside.current : 0)
      element.scrollTop = there.y + (reveal.down ?? 0) * there.fitted!.box.height - 8
      return list.current?.look()
    }
    if ((was.items === items && was.width === width && was.panelWidth === panelWidth) || spot.current) return
    // (fitted, it's always the middle; at a zoom of one's own, as far from it as it was moved by hand: also as a zoom's
    // typed in or slid to, from a fit, and as the panel's room changes)
    if (was.width !== width || was.panelWidth !== panelWidth) element.scrollLeft = (width - panelWidth) / 2 + (fitTo === 'free' ? aside.current : 0)
    if (was.items === items || was.panelWidth !== panelWidth || was.fitTo !== fitTo) return
    const top = was.items.findLast((i) => i.page && i.y <= element.scrollTop + 8), now = top && items.find((i) => i.key === top.key)
    if (now && was.items.length === items.length && now.y !== top.y) {
      const from = element.scrollTop
      element.scrollTop += now.y - top.y
      list.current?.shift(element.scrollTop - from) // (and go on from where they're seen to be)
      settled() // (and what's in sight there, before it's painted)
    }
  })

  // Slides to the page asked for (there by now: what was clicked is selected, so shown)
  useEffect(() => {
    if (!reveal || performance.now() - reveal.time > 1000) return // (asked long ago: the panel was only folded since)
    const item = latest.current.find((i) => i.page?.id === reveal.pageId)
    const behavior = reveal.still || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    if (!item) return
    const { element } = area.current!, at = item.y + (reveal.down ?? 0) * item.fitted!.box.height
    // (in sight already, it stays where it is)
    if (reveal.within && at > element.scrollTop + 70 && at < element.scrollTop + element.clientHeight - 60) return
    const left = acrossTo(item, reveal.flash, element)
    const top = Math.max(0, Math.min(element.scrollHeight - element.clientHeight, reveal.within ? at - element.clientHeight * 0.35 : at - 8)), far = top - element.scrollTop, near = element.clientHeight * 0.8
    // (from far away only the last of the way is slid: all of it takes the browser more than a second)
    if (behavior === 'smooth' && Math.abs(far) > near * 2) element.scrollTo({ top: top - Math.sign(far) * near, behavior: 'instant' })
    element.scrollTo({ top, ...(left !== null && { left }), behavior })
  }, [reveal])

  // Zoomed with the wheel, the spot under the pointer stays there
  // (how far down a page a place is: of the page itself, not its number under it, which doesn't grow with it)
  const tall = (item: Item) => item.fitted?.box.height ?? item.height
  useWheelZoom(frame, {
    ...PREVIEW_ZOOM, zoom, onChange: onZoom, freely: true,
    before: (clientX, clientY, toX = clientX, toY = clientY) => {
      const { element } = area.current!, view = element.getBoundingClientRect()
      const x = clientX - view.left, y = clientY - view.top, at = y + element.scrollTop
      const item = latest.current.findLast((i) => i.y <= at) ?? latest.current[0]
      spot.current = item ? { key: item.key, across: (x + element.scrollLeft - item.x) / item.width, down: (at - item.y) / tall(item), x: toX - view.left, y: toY - view.top } : null
    },
  })
  useLayoutEffect(() => {
    const s = spot.current, item = s && items.find((i) => i.key === s.key)
    spot.current = null
    if (s && item) {
      const { element } = area.current!
      element.scrollTo({ left: item.x + s.across * item.width - s.x, top: item.y + s.down * tall(item) - s.y, behavior: 'instant' })
      scrolled.current = { left: element.scrollLeft, top: element.scrollTop }
      // (what's in sight there, in the page before it's painted: told only by the scroll event, a frame later, the pages coming into
      // sight would be missing for that frame, at each step of a zoom. Once this layout is the list's last, so they're there at once)
      settled()
    }
  }, [zoom, fitTo])

  // Dragged from its text, that's selected
  // With the space bar held, they're moved by hand, up and down and sideways, whatever the tool is
  // ←/→: a page at a time (the user's 83): to the next page's (or two pages side by side: the next pair's) top, or back to this one's
  // if it's begun, else the one before, at the zoom shown. Gliding, presses adding up as it goes; at the first or last, a bounce. In the
  // editor with the grid beside it, only once the page view was the last pressed (the grid's own ←/→ otherwise); not while typing, nor
  // in a dialog or a menu. Zoomed wider than the view, sideways instead
  // (the user's, 2026-12-15): the rest of a wide page is seen so, and Ctrl+←/→ goes by page, as it does at any zoom
  const pressedHere = useRef(false), aim = useRef<number | null>(null), side = useRef({ to: 0, time: 0 }), glide = useRef<{ stop: () => void } | null>(null), pos = useRef<MotionValue<number> | null>(null)
  useEffect(() => {
    const listening = new AbortController(), on = { signal: listening.signal, capture: true }
    // (a press anywhere, or another way to a page (a reveal: below), takes over from the glide)
    const stop = () => { glide.current?.stop(); glide.current = null; aim.current = null }
    window.addEventListener('pointerdown', (e) => { stop(); pressedHere.current = !!frame.current?.contains(e.target as Node) }, on)
    window.addEventListener('keydown', (e) => {
      const way = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0, target = e.target as Element
      if (!way || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented || isTyping(target) || target.closest?.('[role=dialog], [role=menu], [role=listbox][aria-orientation=horizontal], [role=tablist], [contenteditable]')) return
      const own = target.closest?.('[data-own-keys]'), here = !!frame.current && (frame.current.contains(target) || (target === document.body && (alone || pressedHere.current)))
      if (!here || (own && own !== frame.current)) return
      const element = area.current?.element
      if (!element) return
      e.preventDefault()
      e.stopPropagation()
      const wide = element.scrollWidth - element.clientWidth
      if (wide > 2 && !e.ctrlKey) {
        // (a press while it's still moving goes on from where that one was to end)
        stop()
        const from = performance.now() - side.current.time < 400 ? side.current.to : element.scrollLeft, to = Math.max(0, Math.min(wide, from + way * Math.max(40, element.clientWidth * 0.15)))
        side.current = { to, time: performance.now() }
        element.scrollTo({ left: to, behavior: stillNow() ? 'instant' : 'smooth' })
        return
      }
      // (each row's top: a page's, or two side by side, once)
      const tops = [...new Set(latest.current.filter((i) => i.page).map((i) => i.y))].sort((a, b) => a - b), at = (y: number) => Math.max(0, Math.min(element.scrollHeight - element.clientHeight, y - 8))
      if (!tops.length) return
      const now = glide.current && aim.current !== null ? aim.current : element.scrollTop
      const here2 = tops.findLastIndex((y) => at(y) <= now + 2)
      let next = way > 0 ? here2 + 1 : at(tops[Math.max(0, here2)]!) < now - 2 ? here2 : here2 - 1
      if (next < 0 || next >= tops.length || (way > 0 && at(tops[next]!) <= now + 2)) {
        area.current!.feel.bounce(way < 0 ? -1 : 1)
        return
      }
      next = Math.max(0, Math.min(tops.length - 1, next))
      const to = at(tops[next]!)
      if (stillNow()) { element.scrollTop = to; return }
      aim.current = to
      // (on from where it is and as fast as it goes, a press while it's gliding: not begun again)
      if (!glide.current || !pos.current) { pos.current = motionValue(element.scrollTop); pos.current.on('change', (v) => { element.scrollTop = v }) }
      glide.current?.stop()
      glide.current = animate(pos.current, to, { type: 'spring', stiffness: 260, damping: 34, restDelta: 0.5, onComplete: () => { glide.current = null; aim.current = null } })
    }, on)
    // (scrolled by other means meanwhile: that's where it goes on from)
    area.current?.element.addEventListener('wheel', stop, { signal: listening.signal, passive: true })
    return () => { listening.abort(); stop() }
  }, [alone])
  useEffect(() => { glide.current?.stop(); glide.current = null; aim.current = null }, [reveal])
  // Ctrl (⌘) and + or -: the pages a step bigger or smaller, not the browser's page; and 0, back to 100%. Where the arrows are pages' too
  const zoomNow = useRef(zoom)
  zoomNow.current = zoom
  useEffect(() => {
    const listening = new AbortController()
    window.addEventListener('keydown', (e) => {
      const way = ['=', '+'].includes(e.key) || e.code === 'NumpadAdd' ? 1 : e.key === '-' || e.code === 'NumpadSubtract' ? -1 : e.key === '0' || e.code === 'Numpad0' ? 0 : null, target = e.target as Element
      if (way === null || !(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented || target.closest?.('[role=dialog], [contenteditable], input, textarea, select')) return
      const own = target.closest?.('[data-own-keys]'), here = !!frame.current && (frame.current.contains(target) || (target === document.body && (alone || pressedHere.current)))
      if (!here || (own && own !== frame.current)) return
      e.preventDefault()
      e.stopPropagation()
      const now = zoomNow.current, to = way === 0 ? 100 : way > 0 ? ZOOM_STEPS.find((z) => z > now + 0.5) : ZOOM_STEPS.findLast((z) => z < now - 0.5)
      if (to !== undefined && to !== now) onZoom(to)
    }, { signal: listening.signal, capture: true })
    return () => listening.abort()
  }, [alone])

  const [hand, setHand] = useState<'ready' | 'held' | null>(null), moved = useRef(false)
  useEffect(() => {
    const listening = new AbortController(), on = { signal: listening.signal, capture: true }
    let tabbed = false // (gone to by the keyboard, a button is pressed by it; clicked before, it isn't again)
    window.addEventListener('pointerdown', () => { tabbed = false }, on)
    window.addEventListener('keydown', (e) => {
      const target = e.target as Element
      if (e.key === 'Tab') tabbed = true
      if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey || (isTyping(target) && !target.matches('[type=range]')) || target.closest?.('[role=dialog], [role=menu]') || (tabbed && target.closest?.('input, button, a, [role=checkbox]'))) return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) setHand((now) => now ?? 'ready')
    }, on)
    // (let go of, a button the pointer was used on last isn't pressed by it)
    window.addEventListener('keyup', (e) => {
      if (e.code !== 'Space') return
      setHand((now) => {
        if (now) e.preventDefault()
        return null
      })
    }, on)
    window.addEventListener('blur', () => setHand(null), on)
    return () => listening.abort()
  }, [])
  useEffect(() => { if (!hand) endPress.current?.() }, [hand])
  function grab(e: PointerEvent) {
    moved.current = false
    if (!hand || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const { element } = area.current!, from = { left: element.scrollLeft, top: element.scrollTop }
    endPress.current?.()
    endPress.current = press(e, {
      slack: 1, start: () => { moved.current = true; setHand('held') },
      move: ({ x, y }) => element.scrollTo({ left: from.left + e.clientX - x, top: from.top + e.clientY - y, behavior: 'instant' }),
      end: () => setHand((now) => now && 'ready'),
    })
  }

  function down(e: PointerEvent) {
    if (e.button !== 0 || up.bandFrom(e)) return
    up.unpick()
    const { element } = area.current!
    endPress.current?.()
    if ((e.target as Element).closest('[data-text] span, [data-link]')) {
      const anchor = document.caretPositionFromPoint(e.clientX, e.clientY)
      if (anchor) endPress.current = press(e, { slack: 2, scroller: element, move: ({ x, y }) => selectTo(anchor, x, y, element) })
      return
    }
    getSelection()?.empty()
  }

  // (the small pages come as soon as the pointer is where their left edge will be, not only at the view's very edge; and stay while it's over them)
  const atEdge = (e: PointerEvent) => { if (e.pointerType === 'mouse' && !e.buttons) overMap(e.clientX > e.currentTarget.getBoundingClientRect().right - MINIMAP) }
  const foundAt = () => items.flatMap((i) => (i.page && i.fitted ? finding.on(i.page.id).matches.map((m) => { const c = turnedOn(i.page!.crop ?? { left: 0, top: 0, width: 1, height: 1 }, i.page!.rotation), b = turnedOn(m.parts[0]!, i.page!.rotation); return { key: m.key, at: i.y + ((b.top + b.height / 2 - c.top) / c.height) * i.fitted!.box.height } }) : []))
  return (
    <div
      ref={frame} data-own-keys data-alone={alone || undefined} className="relative flex min-h-0 flex-1"
      // (told by where the pointer is, not by its coming onto the map or leaving that, which is on its way then; held, it stays)
      onPointerMove={VIEWING && mapped ? atEdge : undefined} onPointerUp={VIEWING && mapped ? atEdge : undefined}
      onPointerLeave={VIEWING && mapped ? (e) => { if (e.buttons) window.addEventListener('pointerup', () => overMap(false), { once: true }); else overMap(false) } : undefined}
    >
      {menu(
        <div className="h-full select-none" data-hand={hand ?? undefined} onPointerDownCapture={grab} onClickCapture={(e) => { if (hand || moved.current) { moved.current = false; e.stopPropagation(); e.preventDefault() } }} onPointerDown={down}>
          <style>{`ul[data-laid="${laid}"] > li:not([data-laid="${laid}"]) { visibility: hidden }`}</style>
          <ScrollArea ref={area} label={t('preview')} sideways bar={!beside} settle={about ? undefined : items.map((i) => i.key).join()} className="h-full">
            <GlideList
              key={about.split(' ')[0]} // (another file isn't what this one turns into: it's there at once)
              ref={list} glide={crops !== cropped.current ? CROPS : undefined}
              items={items} width={width} height={height} jump={`${about} ${panelWidth} ${viewHeight} ${fitTo} ${fitTo === 'free' ? zoom : ''} ${rezoomed}`}
              // (each as it's laid out now: one on its way out (out of range at a zoom's step) is still drawn for a frame where it was, at the
              // size it was, over those in its place now; hidden at once, by the rule below)
              list={{ 'data-laid': laid }} item={({ page }) => (page ? { 'data-preview': page.id, 'data-laid': laid } : { 'data-laid': laid })}
            >
              {({ heading, page, number, counted, fitted }) => {
                if (!page || !fitted) return <h3 className="truncate text-xs leading-4 font-semibold">{heading}</h3>
                const source = getSource(page.sourceId)!, over = page.over && getSource(page.over.sourceId), wide = fitted.sheet.width / (page.crop?.width ?? 1)
                return (
                  <figure className="flex flex-col items-center gap-1.5">
                    <div className="relative">
                      <LooksForMarks source={source} index={page.index} />
                      <FittedPage main page={page} source={source} fitted={fitted} counted={counted} markup={cropping ? { markups: [] } : up.layer(page)} onFill={filling ? (name, value) => onFill(page.id, name, value) : undefined} onSign={filling ? (field) => up.sign(page, field) : undefined} spinner reading>
                        {!cropping && (
                          <>
                            <FoundLayer {...finding.on(page.id)} />
                            <FlashLayer parts={reveal?.pageId === page.id ? reveal.flash : undefined} time={reveal?.time} />
                            <TextLayer source={source} index={page.index} width={wide} />
                            {over && <TextLayer source={over} index={page.over!.index} width={wide} />}
                            <LinkLayer source={source} index={page.index} onFollow={(link, at) => links.onFollow(link, page, source, at)} onPeek={(link, at) => links.onPeek(link, page, source, at)} />
                            <CodeLayer source={source} index={page.index} onOpen={links.onCode} />
                            <SpotLayer spots={spots.filter((p) => p.pageId === page.id)} onRemove={onSpotGone} />
                            {review(page)}
                          </>
                        )}
                      </FittedPage>
                      <AnimatePresence>{frameOn(page)}</AnimatePresence>
                    </div>
                    <figcaption data-caption className="text-muted-foreground text-xs leading-4 tabular-nums">{number}</figcaption>
                  </figure>
                )
              }}
            </GlideList>
          </ScrollArea>
        </div>,
      )}
      {beside && viewHeight > 0 && <Minimap area={area} found={foundAt()} items={items} width={width} height={height} viewHeight={viewHeight} />}
      {mapped && VIEWING && viewHeight > 0 && (
        <>
          {/* (where it's found is told without it) */}
          {!mapOpen && foundAt().map((f) => <div key={f.key} aria-hidden data-found-at className="pointer-events-none absolute right-0 z-10 h-[3px] w-1.5 rounded-l-sm bg-[#ff9a3c]" style={{ top: `${(f.at / Math.max(1, height)) * 100}%` }} />)}
          <AnimatePresence>
            {mapOpen && (
              <motion.div
                key="map" data-map-open initial={{ x: MINIMAP, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: MINIMAP, opacity: 0 }} transition={transitions.base} className="absolute inset-y-0 right-0 z-20 shadow-lg"
              >
                <Minimap area={area} found={foundAt()} items={items} width={width} height={height} viewHeight={viewHeight} />
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
    </div>
  )
}
