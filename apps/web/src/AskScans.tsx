// In askcat's box by a part of a page drawn (Asking.tsx): "Table" and "Read text", askcat asked for that part's table, or its text, from
// the picture of it (ask-scans.ts). The table can be copied as Markdown or CSV, or downloaded as CSV; either kept as a note beside the
// PDF (notes.ts: in My files only; never a locked PDF's, whose parts aren't sent at all). A model that can't see pictures: said so
// (askcat's 'no-sight'), and nothing is sent.
import type { AskPart, AskRun } from '@corecat/client'
import { Spinner } from '@corecat/ui/components/spinner'
import { Check, ClipboardCopy, Download, FileSpreadsheet, NotebookPen, ScanText, Table2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { csvOf, tableOf, tablePrompt, TEXT_PROMPT, unfenced } from './ask-scans'
import { ask } from './askcat'
import type { Node } from './drive'
import { t } from './i18n'
import { keepNote, notesName } from './notes'
import { download } from './pdf/save'

type Kind = 'table' | 'text'
type Job = { kind: Kind; text: string; done: boolean; why?: string; error?: string }

const chip = 'hover:text-foreground hover:bg-accent inline-flex items-center gap-1 rounded-md px-1.5 py-1 disabled:opacity-60 [&_svg]:size-3.5'

export function AskScans({ context, node, name, about, lang, onKept }: { context: AskPart[]; node?: Node; name: string; about: string; lang: 'en' | 'ko'; onKept: () => void }) {
  const picture = context.find((p) => p.kind === 'picture'), words = context.filter((p) => p.kind === 'text')
  const [job, setJob] = useState<Job | null>(null), [kept, setKept] = useState<'no' | 'keeping' | 'yes'>('no')
  const run = useRef<AskRun | null>(null), turn = useRef(0)
  const [Md, setMd] = useState<typeof import('@corecat/ui/markdown').Markdown | null>(null)
  useEffect(() => { if (job && !Md) void import('@corecat/ui/markdown').then((m) => setMd(() => m.Markdown), (e) => console.error(e)) }, [job, Md])
  // (the box closed while one's being written: it's stopped)
  useEffect(() => () => { turn.current++; void stopped(run.current) }, [])
  if (!picture) return null

  async function go(kind: Kind) {
    const mine = ++turn.current
    void stopped(run.current)
    run.current = null
    setKept('no')
    setJob({ kind, text: '', done: false })
    try {
      const s = await ask.status()
      if (turn.current !== mine) return
      if (!s.ready) return void setJob({ kind, text: '', done: true, why: s.why })
      // (the text read from the picture only; for a table, the page's own words too, for their spelling)
      const r = ask.start({ prompt: kind === 'table' ? tablePrompt(words.length > 0) : TEXT_PROMPT, context: kind === 'table' ? [picture!, ...words] : [picture!], lang })
      run.current = r
      for await (const st of r) {
        if (turn.current !== mine) return
        setJob({ kind, text: unfenced(st.text), done: st.done || !!st.error, ...(st.error && { error: st.error }) })
      }
    } catch (e) {
      if (turn.current !== mine) return
      console.error(e)
      setJob({ kind, text: '', done: true, error: e instanceof Error ? e.message : String(e) })
    }
  }

  const answer = job?.done && !job.why && !job.error ? job.text.trim() : ''
  const rows = job?.kind === 'table' && answer ? tableOf(answer) : null
  const base = name.replace(/\.pdf$/i, '') || 'document'
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => toast.success(t('copied')), (e) => { console.error(e); toast.error(t('askScanCopyFailed')) })
  const keep = async () => {
    if (!node || !answer || !job) return
    setKept('keeping')
    try {
      await keepNote(node, name, { question: job.kind === 'table' ? t('askScanTableNote') : t('askScanTextNote'), answer, about })
      setKept('yes')
      toast.success(t('askKept', { name: notesName(name) }))
      onKept()
    } catch (e) {
      console.error(e)
      setKept('no')
      toast.error(t('askKeepFailed'))
    }
  }

  let shown: ReactNode = null
  if (job?.why) shown = <p role="status" data-scan-note={job.why}>{job.why === 'no-sight' ? t('askScanNoSight') : job.why === 'no-model' ? t('askScanNoModel') : t('askScanNotReady')}</p>
  else if (job?.error) shown = <p role="status" data-scan-note="failed">{t('askScanFailed', { why: job.error })}</p>
  else if (job && !job.text) shown = <p className="flex items-center gap-2"><Spinner className="size-3.5" />{job.kind === 'table' ? t('askScanReadingTable') : t('askScanReadingText')}</p>
  else if (job) shown = Md ? <Md text={job.text} writing={!job.done} lang={lang} /> : <div className="whitespace-pre-wrap">{job.text}</div>

  return (
    <div data-scans className="border-t text-xs">
      {job && (
        <div data-scan-result={job.kind} data-scan-done={job.done ? '' : undefined} className="text-foreground max-h-72 overflow-auto px-3 py-2 text-sm">
          {shown}
          {job.kind === 'table' && answer && !rows && <p className="text-muted-foreground mt-1 text-xs" data-scan-note="no-table">{t('askScanNoTable')}</p>}
        </div>
      )}
      <div className="text-muted-foreground flex flex-wrap items-center gap-1 px-2 py-1">
        <button type="button" data-scan="table" onClick={() => void go('table')} title={t('askScanTableHint')} className={chip}><Table2 className="text-[var(--ask-ink)]" />{t('askScanTable')}</button>
        <button type="button" data-scan="text" onClick={() => void go('text')} title={t('askScanTextHint')} className={chip}><ScanText className="text-[var(--ask-ink)]" />{t('askScanText')}</button>
        {answer && <span className="bg-border mx-1 h-4 w-px" />}
        {answer && <button type="button" data-scan-copy onClick={() => copy(answer)} className={chip}><ClipboardCopy />{rows ? t('askScanCopyTable') : t('askScanCopy')}</button>}
        {rows && <button type="button" data-scan-copy-csv onClick={() => copy(csvOf(rows))} className={chip}><FileSpreadsheet />{t('askScanCopyCsv')}</button>}
        {rows && (
          // (with a byte-order mark: a spreadsheet opens it as UTF-8, Korean and all)
          <button type="button" data-scan-csv onClick={() => download(new Blob(['\ufeff', csvOf(rows)], { type: 'text/csv' }), `${base} table.csv`)} className={chip}><Download />CSV</button>
        )}
        {answer && node && (
          <button type="button" data-scan-keep disabled={kept !== 'no'} onClick={() => void keep()} title={t('askKeepHint', { name: notesName(name) })} className={chip}>
            {kept === 'yes' ? <Check /> : kept === 'keeping' ? <Spinner className="size-3.5" /> : <NotebookPen />}{kept === 'yes' ? t('askKeptShort') : t('askKeep')}
          </button>
        )}
      </div>
    </div>
  )
}

async function stopped(r: AskRun | null) {
  if (r && !r.state?.done) await r.stop().catch(() => {})
}
