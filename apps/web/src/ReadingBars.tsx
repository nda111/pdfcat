import { useDrive } from './drive'
import { NO_EXTENSIONS } from './compact'
import { ButtonMenu } from '@corecat/ui/components/button-menu'
import { Button } from '@corecat/ui/components/button'
import { Segmented } from '@corecat/ui/components/segmented'
import { BookOpen, ChevronLeft, ChevronRight, File as OnePage, FileUp, HardDrive, LibraryBig, Link2, Moon, NotebookText, Plus, RotateCcw, RotateCw, Sun, SunDim } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Fading } from './Fading'
import type { OpenDocument } from './documents'
import { t } from './i18n'
import { usePageInSight, type Paper, type Spread } from './reading'

/** The viewer's +: a file from this computer; from the bookshelf (connected); a PDF at an address (with the extension) */
export type More = { file: () => void; address: () => void; shelf?: () => void }
/** Another file beside what's read: one of this computer's, or one on the web */
// (where the browser takes no extension, which reads one from the web, it's only one of the device's)
export const OpenMore = ({ more, size, className }: { more: More; size: 'icon-xs' | 'icon-sm'; className?: string }) => {
  const drive = useDrive()
  // (in this order: a file, My files on the server (an older one: its bookshelf), an address; on a phone, no address: there's no extension there)
  const items = [{ label: t('open'), icon: FileUp, shortcut: 'Ctrl+O', run: more.file }, ...(more.shelf ? [{ label: t(drive === false ? 'shelfOpenFrom' : 'driveOpenFrom'), icon: drive === false ? LibraryBig : HardDrive, run: more.shelf }] : []), ...(NO_EXTENSIONS ? [] : [{ label: t('address'), icon: Link2, focuses: true, run: more.address }])]
  if (items.length === 1) return <Button variant="ghost" size={size} className={className} aria-label={t('open')} title={t('open')} onClick={more.file}><Plus /></Button>
  return (
    <ButtonMenu label={t('viewerTabOpen')} items={items}>
      <Button variant="ghost" size={size} className={className} aria-label={t('viewerTabOpen')} title={t('viewerTabOpen')}><Plus /></Button>
    </ButtonMenu>
  )
}
export const ReadingHead = ({ doc, more }: { doc: OpenDocument; more?: More }) => (
  <span className="flex min-w-0 items-center gap-1">
    <Fading data-reading-name title={doc.name} className="text-foreground text-sm font-semibold">{doc.name}</Fading>
    {more && <OpenMore more={more} size="icon-xs" className="text-muted-foreground shrink-0" />}
  </span>
)

/** Under it, in the middle: which page it is */
export function PageNumber({ doc, spread, onGo }: { doc: OpenDocument; spread: Spread; onGo: (number: number) => void }) {
  const id = usePageInSight(), now = Math.max(0, doc.pages.findIndex((p) => p.id === id)) + 1, [text, setText] = useState<string | null>(null), step = spread === 'one' ? 1 : 2
  useEffect(() => { setText(null) }, [now])
  const commit = () => {
    const n = Number.parseInt(text ?? '', 10)
    setText(null)
    if (Number.isFinite(n)) onGo(Math.max(1, Math.min(doc.pages.length, n)))
  }
  return (
    <div role="group" aria-label={t('pageGroup')} className="flex shrink-0 items-center">
      <Button variant="ghost" size="icon-xs" aria-label={t('pageBefore')} title={`${t('pageBefore')} (←)`} disabled={now <= 1} onClick={() => onGo(Math.max(1, now - step))}><ChevronLeft className="size-4" /></Button>
      <input
        aria-label={t('pageGroup')} inputMode="numeric" value={text ?? String(now)} style={{ width: `${Math.max(2, String(doc.pages.length).length) + 2}ch` }} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setText(e.target.value.replace(/\D/g, ''))} onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setText(null)
          if (e.key === 'Enter' || e.key === 'Escape') { e.stopPropagation(); e.currentTarget.blur() }
        }}
        className="text-foreground hover:border-input h-6 rounded-md border border-transparent bg-transparent text-center tabular-nums transition-[border-color,box-shadow] duration-200 outline-none"
      />
      <span className="px-1 tabular-nums">/ {doc.pages.length}</span>
      <Button variant="ghost" size="icon-xs" aria-label={t('pageAfter')} title={`${t('pageAfter')} (→)`} disabled={now >= doc.pages.length} onClick={() => onGo(Math.min(doc.pages.length, now + step))}><ChevronRight className="size-4" /></Button>
    </div>
  )
}

type Props = { spread: Spread; onSpread: (to: Spread) => void; paper: Paper; onPaper: (to: Paper) => void; /** only as it's seen: the document stays as it is */ onTurn: (by: 90 | -90) => void }

/** And at its start: how they're shown */
export const ReadingFoot = ({ spread, onSpread, paper, onPaper, onTurn }: Props) => (
  <>
    <Segmented label={t('spread')} value={spread} onChange={onSpread} options={[{ value: 'one', label: t('spreadOne'), icon: OnePage }, { value: 'two', label: t('spreadTwo'), icon: BookOpen }, { value: 'cover', label: t('spreadCover'), icon: NotebookText }]} />
    <Segmented label={t('paperColor')} value={paper} onChange={onPaper} options={[{ value: 'light', label: t('paperLight'), icon: Sun }, { value: 'sepia', label: t('paperSepia'), icon: SunDim }, { value: 'dark', label: t('paperDark'), icon: Moon }]} />
    <div role="group" aria-label={t('turnView')} className="flex shrink-0 items-center">
      <Button variant="ghost" size="icon-xs" aria-label={t('turnViewLeft')} title={t('turnViewLeft')} onClick={() => onTurn(-90)}><RotateCcw className="size-3.5" /></Button>
      <Button variant="ghost" size="icon-xs" aria-label={t('turnViewRight')} title={t('turnViewRight')} onClick={() => onTurn(90)}><RotateCw className="size-3.5" /></Button>
    </div>
  </>
)
