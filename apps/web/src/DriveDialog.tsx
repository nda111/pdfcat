// The person's files on their server (My files: dbcat's), in pdfcat: what was its bookshelf (the user's 85). corecat's DriveView, the same as
// in every app: folders, a list or pictures, searched, what was used lately, PDFs put in, renamed, put in the trash. What else there is to
// do with them (lock, share, earlier versions) is done in dbcat.
import { appOrigin } from '@corecat/client'
import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { ChangingWord } from '@corecat/ui/components/select'
import { DriveTitle, DriveView, DriveWindow } from '@corecat/ui/drive'
import { ExternalLink, FolderOpen } from 'lucide-react'
import { useState } from 'react'
import type { OpenDocument } from './documents'
import { files, nameOf, sealedAs, type Node } from './drive'
import { accountKey } from './hub'
import { MeaningSearch } from './MeaningSearch'
import { currentLang, t } from './i18n'

/** The folder saved to last, for the next to start there; and where the window to open from was left (looking there alone doesn't change
 *  where things are saved) */
let place: string | null = null, seen: string | null = null
const PLACE = 'pdfcat:drive-folder' // (the folder saved to last, and whose: there again on the next visit)
const before = () => { try { const p = JSON.parse(localStorage.getItem(PLACE) ?? 'null') as { whose: string; folder: string } | null; return p?.whose === accountKey() ? p.folder : null } catch { return null } }
export const lastPlace = () => place ?? before() ?? ['AppData', 'pdfcat']
export const wentTo = (folder: string) => { place = seen = folder; try { localStorage.setItem(PLACE, JSON.stringify({ whose: accountKey(), folder })) } catch { /* not allowed */ } }
const lang = () => (currentLang() === 'ko' ? 'ko' : 'en') as 'ko' | 'en'
// (the tab opened as it's pressed, its address after: a browser blocks one opened later)
const seeInDbcat = () => { const tab = window.open('about:blank', '_blank'); void appOrigin('dbcat').then((at) => { if (tab) { tab.opener = null; tab.location.replace(`${at}/`) } }, () => tab?.close()) }

export function DriveDialog({ open, onClose, onOpen, onOpenAt }: { open: boolean; onClose: () => void; onOpen: (nodes: Node[]) => void; onOpenAt: (file: string, page: number, name: string) => void }) {
  return (
    <Dialog open={open} onOpenChange={(on) => { if (!on) onClose() }}>
      <DriveWindow id="drive" aria-describedby={undefined} className="flex h-[min(720px,calc(100dvh-2rem))] flex-col gap-3 sm:max-w-[min(960px,92vw)]">
        <Inside onClose={onClose} onOpen={onOpen} onOpenAt={onOpenAt} />
      </DriveWindow>
    </Dialog>
  )
}
function Inside({ onClose, onOpen, onOpenAt }: { onClose: () => void; onOpen: (nodes: Node[]) => void; onOpenAt: (file: string, page: number, name: string) => void }) {
  const [picked, setPicked] = useState<Node[]>([]), pdfs = picked.filter((n) => n.kind === 'file')
  const go = (nodes: Node[]) => { const some = nodes.filter((n) => n.kind === 'file'); if (some.length) { onClose(); onOpen(some) } }
  return (
    <>
      <DialogHeader><DriveTitle>{t('drive')}</DriveTitle></DialogHeader>
      {/* (searched by what they're about: what's found in place of the files, till it's left) */}
      <MeaningSearch onOpenAt={(file, page, name) => { onClose(); onOpenAt(file, page, name) }}>
      <DriveView
        files={files} lang={lang()} type="application/pdf" several className="min-h-0 flex-1" start={seen ?? undefined} nameOf={nameOf} sealName={sealedAs}
        onPick={setPicked} onOpen={(n) => go([n])} onPlace={(at) => { if (at.node && !at.rest.length) seen = at.node.id }}
        menu={(nodes) => [[{ label: t('driveOpen'), icon: FolderOpen, shortcut: 'Enter', run: nodes.some((n) => n.kind === 'file') ? () => go(nodes) : undefined }], [{ label: t('driveSee'), icon: ExternalLink, run: seeInDbcat }]]}
      />
      </MeaningSearch>
      <DialogFooter>
        <Button variant="ghost" className="sm:mr-auto" onClick={seeInDbcat}><ExternalLink /> {t('driveSee')}</Button>
        <Button variant="outline" onClick={onClose}>{t('refClose')}</Button>
        <Button id="drive-open" disabled={!pdfs.length} onClick={() => go(pdfs)}><FolderOpen /> <ChangingWord text={pdfs.length > 1 ? t('driveOpenMany', { n: String(pdfs.length) }) : t('driveOpen')} /></Button>
      </DialogFooter>
    </>
  )
}

/** One that couldn't be saved in its place: another version was saved meanwhile, or the file isn't there any more */
export type Clash = { doc: OpenDocument; why: 'changed' | 'gone' }
export function ClashDialog({ clash, onCancel, onOver, onCopy }: { clash: Clash | null; onCancel: () => void; onOver: (doc: OpenDocument) => void; onCopy: (doc: OpenDocument) => void }) {
  const [last, setLast] = useState(clash), c = clash ?? last
  if (clash && clash !== last) setLast(clash)
  return (
    <Dialog open={!!clash} onOpenChange={(on) => { if (!on) onCancel() }}>
      <DialogContent id="drive-clash" showCloseButton={false} className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="leading-snug">{t(c?.why === 'gone' ? 'driveGone' : 'driveChanged', { name: c?.doc.name ?? '' })}</DialogTitle>
          <DialogDescription className="leading-relaxed break-keep">{t(c?.why === 'gone' ? 'driveGoneText' : 'driveChangedText')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>{t('cancel')}</Button>
          {c?.why === 'changed' && <Button id="drive-over" variant="outline" onClick={() => onOver(c.doc)}>{t('driveOver')}</Button>}
          <Button id="drive-copy" onClick={() => c && onCopy(c.doc)}>{t('driveCopy')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
