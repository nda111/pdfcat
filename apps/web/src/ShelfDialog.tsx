// The bookshelf, opened from the top of the document list: the PDFs on the user's server (shelf.ts) as cards in a grid, as the pages are in
// the workspace. One at a time by default (a click picks that one; each card has its own menu), several as every list picks them
// (corecat's useList, axis 'grid': Ctrl, Shift, a box, the keys). Opened (double click, Enter, Open), each is among the documents.
// Renamed, locked or unlocked with the vault (its password asked each time), deleted from the server (asked first; no password needed);
// PDFs added from this computer (the button, or dropped here): each shown at once, see-through, with its progress, until it's up.
import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@corecat/ui/components/dialog'
import { Input } from '@corecat/ui/components/input'
import { ScrollArea } from '@corecat/ui/components/scroll-area'
import { createDrag } from '@corecat/ui/lib/drag'
import { useList, useListBox } from '@corecat/ui/lib/list'
import { useSettled } from '@corecat/ui/lib/marquee'
import { createSelection } from '@corecat/ui/lib/selection'
import { ActionMenu, type MenuItem } from '@corecat/ui/components/action-menu'
import { DialogFooter, DialogHeader } from '@corecat/ui/components/dialog'
import { transitions } from '@corecat/ui/motion'
import { FileText, FileUp, FolderOpen, LockKeyhole, LockKeyholeOpen, PencilLine, RefreshCw, Trash2 } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type KeyboardEvent as ReactKey, type ReactNode } from 'react'
import { isKey, isTyping } from '@corecat/ui/lib/keys'
import { toast } from 'sonner'
import { chooseFiles } from './files'
import { newDocument } from './documents'
import { pageImage } from './pdf/save'
import { closeSource, openSource } from './pdf/source'
import { t } from './i18n'
import { movingOf, order, put, rename, setLocked, useShelf, type Shown } from './shelf'
import { askVault } from '@corecat/ui/components/vault-dialog'
import { ForgotLink } from './VaultForgot'

const picked = createSelection('shelf'), dragging = createDrag<{ ids: string[] }>()
/** A PDF's page count and a small picture of its first page (a data address); nothing of it, if it can't be read (locked, say) */
async function described(file: Blob): Promise<{ pages: number; thumb?: string }> {
  try {
    const source = await openSource(file)
    try {
      const picture = await pageImage(newDocument('', source.id, 1).pages[0]!, 'image/jpeg', 30)
      return { pages: source.sizes.length, thumb: await new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.readAsDataURL(picture) }) }
    } finally { closeSource(source.id) }
  } catch { return { pages: 0 } }
}
const sizeOf = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

/** The sign that a file is on its way up or down (syncing), easing in and out */
export function Syncing({ id, className }: { id: string; className?: string }) {
  const m = movingOf(id)
  return (
    <AnimatePresence>{m && <motion.span key="sync" data-syncing initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.base} className={className} title={t(m.way === 'up' ? 'shelfUp' : 'shelfDown', { p: String(m.total ? Math.round((100 * m.loaded) / m.total) : 0) })}><RefreshCw aria-hidden className="size-full animate-spin [animation-duration:1.6s]" /></motion.span>}</AnimatePresence>
  )
}

/** A file's progress, as a thin line along the bottom of what it's in (none when it isn't moving) */
export function Progress({ id }: { id: string }) {
  const m = movingOf(id)
  if (!m) return null
  const p = m.total ? Math.round((100 * m.loaded) / m.total) : 0
  return (
    <span data-progress={m.way} role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} title={t(m.way === 'up' ? 'shelfUp' : 'shelfDown', { p: String(p) })} className="bg-primary/15 pointer-events-auto absolute inset-x-1.5 bottom-0.5 h-[3px] overflow-hidden rounded-full">
      <span className="bg-primary block h-full rounded-full transition-[width] duration-200" style={{ width: `${p}%` }} />
    </span>
  )
}

type Props = { open: boolean; onClose: () => void; onOpen: (ids: string[]) => void; onDelete: (ids: string[]) => Promise<void> }

/** The cards' list, made as the bookshelf's opened (its list found then, for what's carried to be put in it): put in order by hand, as
 *  every list, the cards themselves carried or Alt+arrows; the order's the account's */
function ShelfList({ keys, onOpen, children }: { keys: string[]; onOpen: (id: string) => void; children: (list: ReturnType<typeof useList<{ ids: string[] }>>) => ReactNode }) {
  const list = useList({
    drag: dragging, pick: picked, id: 'shelf', keys, axis: 'grid', onOpen, box: false,
    payload: (ids) => ({ ids }),
    onMove: ({ ids }, to) => { const rest = keys.filter((k) => !ids.includes(k)); order(rest.toSpliced(to.index, 0, ...ids)) },
  })
  return children(list)
}

export function ShelfDialog({ open, onClose, onOpen, onDelete }: Props) {
  const items = useShelf(), chosen = useSettled(picked.use()) /* (the buttons stay as they were while a box is drawn) */, [renaming, setRenaming] = useState<string | null>(null), [name, setName] = useState(''), input = useRef<HTMLInputElement>(null)
  const [deleting, setDeleting] = useState<string[] | null>(null), [over, setOver] = useState(false)
  const these = items.filter((i) => chosen.has(i.id)), one = these.length === 1 ? these[0]! : null
  useEffect(() => { if (!open) { picked.clear(); setRenaming(null) } }, [open])
  const keys = items.filter((i) => !i.coming).map((i) => i.id), shelfBox = useListBox({ pick: picked })
  const go = (ids: string[]) => { if (ids.length) { onClose(); onOpen(ids) } }
  /** What an action is for: those picked, if the card is one of them; else that card alone */
  const forCard = (item: Shown) => (chosen.has(item.id) ? these : [item]).filter((i) => !i.coming)

  async function take(files: File[]) {
    for (const file of files.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf')) {
      try {
        // (looked into first, as an open document's would be: how many pages, and a small picture of its first)
        const { pages, thumb } = await described(file)
        await put(file, { name: file.name, pages, thumb })
      } catch (e) { console.error(e); toast.error(t('shelfPutFailed', { name: file.name })) }
    }
  }
  const add = async () => take((await chooseFiles('pdf', input.current!)).map(({ file }) => file))
  async function lockAs(which: Shown[], locked: boolean) {
    const key = await askVault() // (asked each time; once for all of these)
    if (!key) return
    for (const i of which) {
      try { await setLocked(i.id, locked, key) } catch (e) { console.error(e); toast.error(t('shelfPutFailed', { name: i.shownName ?? '' })) }
    }
  }
  // (the field, focused and its name all picked, once a menu it may come from has closed and given the focus back)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!renaming) return; const t = setTimeout(() => { field.current?.focus(); field.current?.select() }, 60); return () => clearTimeout(t) }, [renaming])
  // (renamed without its extension: .pdf stays, shown beside the field)
  const startRename = (item: Shown) => { setName((item.shownName ?? '').replace(/\.pdf$/i, '')); setRenaming(item.id) }
  async function renamed(item: Shown) {
    const to = name.trim()
    setRenaming(null)
    if (!to || `${to}.pdf` === item.shownName) return
    await rename(item.id, `${to}.pdf`)
  }
  async function deleted() {
    const ids = deleting ?? []
    setDeleting(null)
    await onDelete(ids)
    picked.clear()
  }
  // What can be done, with its key (the same in each card's menu, the buttons' tips, and the keys pressed in the bookshelf)
  const menuFor = (item: Shown): MenuItem[][] => {
    const which = forCard(item), n = which.length
    return [
      [{ label: t('shelfOpen'), icon: FolderOpen, shortcut: 'Enter', key: { key: 'enter' }, run: () => go(which.map((i) => i.id)) }, ...(n === 1 ? [{ label: t('shelfRename'), icon: PencilLine, shortcut: 'F2', key: { key: 'f2' }, focuses: true, run: () => startRename(which[0]!) }] : [])],
      [
        ...(which.some((i) => !i.locked) ? [{ label: t('shelfLock'), icon: LockKeyhole, shortcut: 'L', key: { key: 'l' }, run: () => void lockAs(which.filter((i) => !i.locked), true) }] : []),
        ...(which.some((i) => i.locked) ? [{ label: t('shelfUnlock'), icon: LockKeyholeOpen, shortcut: 'Shift+L', key: { key: 'l', shift: true }, run: () => void lockAs(which.filter((i) => i.locked), false) }] : []),
      ],
      [{ label: t('shelfDelete'), icon: Trash2, shortcut: 'Delete', key: { key: 'delete' }, destructive: true, run: () => setDeleting(which.map((i) => i.id)) }],
    ]
  }
  /** The keys, in the bookshelf (not while a name's typed): what's picked, or the card the keys are at */
  function keyDown(e: ReactKey) {
    if (renaming || isTyping(e.target as Element)) return
    if (isKey(e.nativeEvent, { key: 'o' })) { e.preventDefault(); return void add() }
    const at = these[0] ?? items.find((i) => i.id === picked.cursor())
    if (!at || at.coming) return
    const item = menuFor(at).flat().find((i) => i.run && i.key && i.key.key !== 'enter' && isKey(e.nativeEvent, i.key))
    if (item) { e.preventDefault(); e.stopPropagation(); item.run!() }
  }

  return (
    <>
    <Dialog open={open} onOpenChange={(now) => { if (!now) onClose() }}>
      <DialogContent
        id="shelf" showCloseButton={false} className="flex h-[min(720px,88vh)] flex-col gap-0 p-0 sm:max-w-[min(960px,92vw)]"
        // (Esc while renaming: only the renaming called off)
        onEscapeKeyDown={(e) => { if (renaming) { e.preventDefault(); setRenaming(null) } }}
        onKeyDown={keyDown}
        // (files dropped here: this is where they go, not the editor's own drop, which says no while a dialog's open)
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; setOver(true) } }}
        onDragLeave={(e) => { if (!e.relatedTarget || !e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
        onDrop={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(false); void take([...e.dataTransfer.files]) } }}
      >
        <header className="flex flex-col gap-1 border-b px-5 pt-4 pb-3">
          <DialogTitle className="text-base">{t('shelf')}</DialogTitle>
          <DialogDescription className="text-muted-foreground text-xs leading-relaxed break-keep">{t('shelfText')}{items.some((i) => i.locked) && <> <ForgotLink /></>}</DialogDescription>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Button size="sm" title={`${t('shelfAdd')} (O)`} onClick={() => void add()}><FileUp /> {t('shelfAdd')}</Button>
            <span className="bg-border mx-1 h-5 w-px" />
            <Button size="sm" variant="ghost" title={`${t('shelfOpen')} (Enter)`} disabled={!these.length} onClick={() => go(these.map((i) => i.id))}><FolderOpen /> {t('shelfOpen')}</Button>
            <Button size="sm" variant="ghost" title={`${t('shelfRename')} (F2)`} disabled={!one} onClick={() => { if (one) startRename(one) }}><PencilLine /> {t('shelfRename')}</Button>
            <Button size="sm" variant="ghost" title={`${t('shelfLock')} (L)`} disabled={!these.some((i) => !i.locked)} onClick={() => void lockAs(these.filter((i) => !i.locked), true)}><LockKeyhole /> {t('shelfLock')}</Button>
            <Button size="sm" variant="ghost" title={`${t('shelfUnlock')} (Shift+L)`} disabled={!these.some((i) => i.locked)} onClick={() => void lockAs(these.filter((i) => i.locked), false)}><LockKeyholeOpen /> {t('shelfUnlock')}</Button>
            <Button id="shelf-delete" size="sm" variant="ghost" title={`${t('shelfDelete')} (Delete)`} className="text-destructive" disabled={!these.length} onClick={() => setDeleting(these.map((i) => i.id))}><Trash2 /> {t('shelfDelete')}</Button>
          </div>
          <input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden />
        </header>
        {/* (a box drawn anywhere on its empty space, below the cards too, picks those it covers) */}
        <div {...shelfBox.props} className="relative min-h-0 flex-1">
          <ScrollArea className="h-full">
            <ShelfList keys={keys} onOpen={(id) => go([id])}>{(list) => (
            <ul {...list.props} aria-label={t('shelf')} className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 p-4 outline-none">
              {/* (the others glide to where they go: moved, put in, or one gone) */}
              <AnimatePresence initial={false} mode="popLayout">
                {items.map((item) => (
                  <ActionMenu key={item.id} groups={() => (item.coming ? [] : menuFor(item))}>
                    <motion.li
                      {...(item.coming ? {} : list.item(item.id))} data-shelf-item={item.id} data-coming={item.coming || undefined} layout="position"
                      initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: item.coming ? 0.55 : 1, scale: 1 }} exit={{ opacity: 0, scale: 0.94 }} transition={{ ...transitions.base, layout: transitions.move }}
                      onDoubleClick={() => { if (!item.coming) go([item.id]) }} className="group relative flex cursor-default flex-col gap-2 rounded-lg p-2 transition-colors duration-200 select-none hover:bg-accent"
                    >
                      <span className="bg-card relative grid aspect-[3/4] place-items-center overflow-hidden rounded-md border shadow-xs">
                        {/* (locked or unlocked: its picture and the lock cross-fade, one over the other) */}
                        <AnimatePresence initial={false}>
                          <motion.span key={`${item.locked}:${item.shownThumb ?? ''}`} className="absolute inset-0 grid place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.base}>
                            {item.shownThumb ? <img src={item.shownThumb} alt="" draggable={false} className={item.locked ? 'size-full object-cover' : 'size-full object-contain'} /> : item.locked ? <LockKeyhole className="text-muted-foreground size-8" /> : <FileText className="text-muted-foreground size-8" />}
                          </motion.span>
                          {item.locked && <motion.span key="lock" title={t('shelfLocked')} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.base} className="bg-background/90 absolute top-1.5 right-1.5 rounded-sm p-0.5"><LockKeyhole aria-label={t('shelfLocked')} className="text-primary size-3.5" /></motion.span>}
                        </AnimatePresence>
                        <Syncing id={item.id} className="bg-background/90 text-primary absolute top-1.5 left-1.5 size-5 rounded-sm p-0.5" />
                      </span>
                      {/* (the name and its field cross-fade, one over the other, in the field's height) */}
                      <span className="grid h-7 items-center">
                      <AnimatePresence initial={false}>
                      {renaming === item.id ? (
                        <motion.form key="field" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.base} className="flex items-center gap-0.5 [grid-area:1/1]" onSubmit={(e) => { e.preventDefault(); void renamed(item) }}>
                          <Input ref={field} onFocus={(e) => e.currentTarget.select()} aria-label={t('shelfRename')} value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void renamed(item)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); setRenaming(null) } }} className="h-7 min-w-0 text-xs" />
                          <span className="text-muted-foreground shrink-0 text-xs">.pdf</span>
                        </motion.form>
                      ) : (
                        <motion.span key="name" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.base} data-name className="truncate text-center text-xs font-medium [grid-area:1/1]" title={item.shownName ?? ''}>{item.shownName}</motion.span>
                      )}
                      </AnimatePresence>
                      </span>
                      <span className="text-muted-foreground -mt-1.5 text-center text-[11px] tabular-nums">{[item.pages ? t('pageCount', { n: String(item.pages) }) : '', sizeOf(item.bytes)].filter(Boolean).join(' · ')}</span>
                      <Progress id={item.id} />
                    </motion.li>
                  </ActionMenu>
                ))}
              </AnimatePresence>
            </ul>
            )}</ShelfList>
          </ScrollArea>
          {/* (nothing yet: said in the middle of where the files would be) */}
          {!items.length && !over && <p data-shelf-empty className="text-muted-foreground pointer-events-none absolute inset-0 m-auto grid place-items-center px-10 text-center text-sm break-keep">{t('shelfEmpty')}</p>}
          <AnimatePresence>{over && <motion.div key="over" data-shelf-drop initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.base} className="border-primary bg-selected/60 text-primary pointer-events-none absolute inset-2 grid place-items-center rounded-lg border-2 border-dashed text-sm font-medium">{t('shelfDropHere')}</motion.div>}</AnimatePresence>
        </div>
        <footer className="flex items-center justify-end gap-2 border-t px-5 py-3"><Button variant="outline" onClick={onClose}>{t('accountClose')}</Button></footer>
      </DialogContent>
    </Dialog>
    {/* (deleting: asked in a dialog of its own; it can't be undone) */}
    <ShelfDeleteDialog ids={deleting} onCancel={() => setDeleting(null)} onDelete={() => void deleted()} />
    </>
  )
}

/** Deleting from the server, asked first (it can't be undone): from the bookshelf, or a document's menu */
export function ShelfDeleteDialog({ ids, onCancel, onDelete }: { ids: string[] | null; onCancel: () => void; onDelete: () => void }) {
  return (
    <Dialog open={!!ids} onOpenChange={(now) => { if (!now) onCancel() }}>
      {/* (the focus on what it asks about: Delete, Enter does it) */}
      <DialogContent id="shelf-sure" showCloseButton={false} className="sm:max-w-sm" onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).querySelector<HTMLElement>('#shelf-delete-sure')?.focus() }}>
        <DialogHeader><DialogTitle>{t('shelfDeleteTitle', { n: String(ids?.length ?? 0) })}</DialogTitle><DialogDescription className="leading-relaxed break-keep">{t('shelfDeleteAsk', { n: String(ids?.length ?? 0) })}</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="outline" onClick={onCancel}>{t('cancel')}</Button><Button id="shelf-delete-sure" variant="destructive" onClick={onDelete}><Trash2 /> {t('shelfDelete')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
