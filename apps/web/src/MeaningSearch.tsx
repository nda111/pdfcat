// The bookshelf searched by what it's about (task 109, 11), in the dbcat window: a question, and the passages of the PDFs pdfcat reads
// that are about it (the server's index: /api/pdfcat/passages, as askcat's find_passages has them), each its file, page and words.
// One pressed opens its PDF at that page. pdfcat's own (words always; meaning if the server has a model for it): not askcat's.
import { hub } from '@corecat/client'
import { Input } from '@corecat/ui/components/input'
import { ScrollArea } from '@corecat/ui/components/scroll-area'
import { transitions } from '@corecat/ui/motion'
import { ArrowLeft, FileText, Search } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useRef, useState, type ReactNode } from 'react'
import { t } from './i18n'

export type Passage = { file: string; name: string; page: number; text: string }
type Found = { passages: Passage[]; by: string; not_read_yet?: number }

/** The field; and, once asked, what was found in place of `children` (the files), until it's emptied or Back is pressed */
export function MeaningSearch({ onOpenAt, children }: { onOpenAt: (file: string, page: number, name: string) => void; children: ReactNode }) {
  const [q, setQ] = useState(''), [found, setFound] = useState<Found | null>(null), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false)
  const asked = useRef(0)
  async function ask() {
    const now = q.trim(), mine = ++asked.current
    if (!now) return back()
    setBusy(true); setFailed(false)
    try {
      const r = await hub.api('GET', `/api/pdfcat/passages?q=${encodeURIComponent(now)}&limit=20`)
      if (mine !== asked.current) return
      if (r.status >= 300) throw new Error(String(r.status))
      setFound(r.body as Found)
    } catch { if (mine === asked.current) { setFound(null); setFailed(true) } } finally { if (mine === asked.current) setBusy(false) }
  }
  function back() { asked.current++; setQ(''); setFound(null); setFailed(false); setBusy(false) }
  const shown = !!found || failed
  return (
    <>
      <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void ask() }}>
        {shown && <button type="button" data-meaning-back title={t('meaningBack')} aria-label={t('meaningBack')} onClick={back} className="text-muted-foreground hover:text-foreground grid size-8 shrink-0 place-items-center rounded-md transition-colors duration-200"><ArrowLeft className="size-4" /></button>}
        <span className="relative min-w-0 flex-1">
          <Search aria-hidden className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
          <Input id="meaning-find" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) back() }} onKeyDown={(e) => { if (e.key === 'Escape' && shown) { e.preventDefault(); e.stopPropagation(); back() } }}
            placeholder={t('meaningFind')} aria-label={t('meaningFind')} aria-busy={busy || undefined} className="h-8 pl-8 text-sm" />
        </span>
      </form>
      {shown ? (
        <ScrollArea className="min-h-0 flex-1">
          <motion.div data-meaning-found initial={{ opacity: 0 }} animate={{ opacity: busy ? 0.6 : 1 }} transition={transitions.base} className="flex flex-col gap-1 pr-2">
            {failed && <p className="text-destructive px-1 py-6 text-center text-sm break-keep">{t('meaningFailed')}</p>}
            {found && !found.passages.length && <p data-meaning-none className="text-muted-foreground px-1 py-6 text-center text-sm break-keep">{t('meaningNone')}</p>}
            <AnimatePresence initial={false}>
              {found?.passages.map((p, i) => (
                <motion.button key={`${p.file}:${p.page}:${i}`} type="button" data-passage={p.file} data-passage-page={p.page} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.base}
                  onClick={() => onOpenAt(p.file, p.page, p.name)} className="hover:bg-accent flex flex-col gap-1 rounded-md px-2.5 py-2 text-left transition-colors duration-200">
                  <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium">
                    <FileText aria-hidden className="text-muted-foreground size-3.5 shrink-0" />
                    <span className="truncate">{p.name}</span>
                    <span className="text-muted-foreground shrink-0 tabular-nums">· {t('meaningPage', { n: String(p.page) })}</span>
                  </span>
                  <span className="text-muted-foreground line-clamp-3 text-xs leading-relaxed">{p.text}</span>
                </motion.button>
              ))}
            </AnimatePresence>
            {!!found?.not_read_yet && <p className="text-muted-foreground px-1 pt-2 text-xs break-keep">{t('meaningReading', { n: String(found.not_read_yet) })}</p>}
            {found && found.by === 'words' && !!found.passages.length && <p data-meaning-words className="text-muted-foreground px-1 pt-2 text-[11px] break-keep">{t('meaningWords')}</p>}
          </motion.div>
        </ScrollArea>
      ) : children}
    </>
  )
}
