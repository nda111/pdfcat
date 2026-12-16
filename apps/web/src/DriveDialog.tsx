// The person's files on their server (My files: dbcat's), in pdfcat: what was its bookshelf (the user's 85). corecat's DriveView, the same as
// in every app: folders, a list or pictures, searched, what was used lately, PDFs put in. What else there is to do with them (rename,
// delete, lock, share, earlier versions) is done in dbcat.
import { appOrigin } from '@corecat/client'
import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { DriveView } from '@corecat/ui/drive'
import { ExternalLink, FolderOpen } from 'lucide-react'
import { useState } from 'react'
import type { OpenDocument } from './documents'
import { files, nameOf, type Node } from './drive'
import { currentLang, t } from './i18n'

/** Where it was last, for what's put in or opened next to start there */
let place: string | null = null
export const lastPlace = () => place ?? ['AppData', 'pdfcat']
export const wentTo = (folder: string) => { place = folder }
const lang = () => (currentLang() === 'ko' ? 'ko' : 'en') as 'ko' | 'en'
// (the tab opened as it's pressed, its address after: a browser blocks one opened later)
const seeInDbcat = () => { const tab = window.open('about:blank', '_blank'); void appOrigin('dbcat').then((at) => { if (tab) { tab.opener = null; tab.location.replace(`${at}/`) } }, () => tab?.close()) }

export function DriveDialog({ open, onClose, onOpen }: { open: boolean; onClose: () => void; onOpen: (nodes: Node[]) => void }) {
  return (
    <Dialog open={open} onOpenChange={(on) => { if (!on) onClose() }}>
      <DialogContent id="drive" className="flex h-[min(720px,calc(100dvh-2rem))] flex-col gap-3 sm:max-w-[min(960px,92vw)]">
        <Inside onClose={onClose} onOpen={onOpen} />
      </DialogContent>
    </Dialog>
  )
}
function Inside({ onClose, onOpen }: { onClose: () => void; onOpen: (nodes: Node[]) => void }) {
  const [picked, setPicked] = useState<Node[]>([]), pdfs = picked.filter((n) => n.kind === 'file')
  const go = (nodes: Node[]) => { const some = nodes.filter((n) => n.kind === 'file'); if (some.length) { onClose(); onOpen(some) } }
  return (
    <>
      <DialogHeader><DialogTitle>{t('drive')}</DialogTitle><DialogDescription className="leading-relaxed break-keep">{t('driveText')}</DialogDescription></DialogHeader>
      <DriveView
        files={files} lang={lang()} type="application/pdf" several className="min-h-0 flex-1" start={place ?? undefined} nameOf={nameOf}
        onPick={setPicked} onOpen={(n) => go([n])} onPlace={(at) => { if (at.node && !at.rest.length) place = at.node.id }}
        menu={(nodes) => [[{ label: t('driveOpen'), icon: FolderOpen, shortcut: 'Enter', run: nodes.some((n) => n.kind === 'file') ? () => go(nodes) : undefined }], [{ label: t('driveSee'), icon: ExternalLink, run: seeInDbcat }]]}
      />
      <DialogFooter>
        <Button variant="ghost" className="sm:mr-auto" onClick={seeInDbcat}><ExternalLink /> {t('driveSee')}</Button>
        <Button variant="outline" onClick={onClose}>{t('refClose')}</Button>
        <Button id="drive-open" disabled={!pdfs.length} onClick={() => go(pdfs)}><FolderOpen /> {pdfs.length > 1 ? t('driveOpenMany', { n: String(pdfs.length) }) : t('driveOpen')}</Button>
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
