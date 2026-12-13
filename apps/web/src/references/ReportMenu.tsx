import { Button } from '@corecat/ui/components/button'
import { ChoiceMenu } from '@corecat/ui/components/choice-menu'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { Widest } from '@corecat/ui/components/widest'
import { cn } from 'cn'
import { BookText, ChevronDown, FileText, Share } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import type { OpenDocument } from '../documents'
import { currentLang, LANGS, t, type Lang } from '../i18n'
import { DocxIcon, HtmlIcon, MarkdownIcon, XlsxIcon } from '../icons'
import { askForFile, download, fileName, putInto } from '../pdf/save'
import { FORMATS, type ReportFormat } from './report'

const ICONS: Record<ReportFormat, typeof FileText | typeof DocxIcon> = { docx: DocxIcon, xlsx: XlsxIcon, pdf: FileText, html: HtmlIcon, markdown: MarkdownIcon, bib: BookText }

type Props = { /** BibTeX is one of them (it's references) */ bib?: boolean; /** what it's called, and whose it is */ title: string; name: string; from: OpenDocument; disabled?: boolean; write: (as: ReportFormat, lang: Lang) => Promise<Blob>; /** written as a PDF, it can be looked at here */ onOpen: (file: File) => void }

/** A report: as what, and in which language */
export function ReportMenu({ title, name: whose, from, disabled, write, onOpen, bib }: Props) {
  const [open, setOpen] = useState(false), [lang, setLang] = useState<Lang>(currentLang), [as, setAs] = useState<ReportFormat>('docx'), [busy, setBusy] = useState(false)
  async function save() {
    const { ending, mime, name: kind } = FORMATS[as], name = `${fileName(whose).replace(/\.pdf$/, '')} - ${title}.${ending}`
    setBusy(true)
    try {
      const handle = await askForFile(from, name, [{ description: kind, accept: { [mime]: [`.${ending}`] } }])
      if (handle === null) return
      const blob = await write(as, lang), saved = handle?.name ?? name
      if (handle) await putInto(handle, blob)
      else download(blob, name)
      setOpen(false)
      toast.success(t('saved', { name: saved }), as === 'pdf' ? { duration: 10_000, action: { label: t('look'), onClick: () => onOpen(new File([blob], saved, { type: mime })) } } : undefined)
    } catch (e) {
      console.error(e)
      toast.error(t('refReportFailed'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button disabled={disabled} onClick={() => { setLang(currentLang()); setOpen(true) }}><Share /> {t('refExport')}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} aria-describedby={undefined} className="sm:max-w-md">
          <DialogHeader><DialogTitle>{t('refExport')}</DialogTitle></DialogHeader>
          <div role="radiogroup" aria-label={t('format')} className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {(Object.keys(FORMATS) as ReportFormat[]).filter((f) => bib || f !== 'bib').map((each) => {
              const Icon = ICONS[each]
              return (
                <button
                  key={each} type="button" role="radio" aria-checked={as === each} onClick={() => setAs(each)}
                  className={cn('ease-out-soft focus-visible:ring-ring/40 flex flex-col items-center gap-2 rounded-lg border px-1 py-3.5 transition-[color,background-color,border-color] duration-200 outline-none focus-visible:ring-3', as === each ? 'border-primary bg-selected text-primary' : 'bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground')}
                >
                  <Icon className="size-6" /> <span className="text-xs font-medium">{FORMATS[each].name}</span>
                </button>
              )
            })}
          </div>
          {/* (BibTeX says nothing in a language of its own) */}
          <div className={cn('flex items-center gap-3 text-sm', as === 'bib' && 'invisible')}>
            <span className="text-muted-foreground">{t('refReportLang')}</span>
            <ChoiceMenu label={t('refReportLang')} value={lang} options={LANGS} onChange={setLang}><Button type="button" variant="outline" size="sm" aria-label={t('refReportLang')}><Widest text={LANGS.find((l) => l.value === lang)!.label} of={LANGS.map((l) => l.label)} /> <ChevronDown /></Button></ChoiceMenu>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>{t('cancel')}</Button><Button disabled={busy} onClick={() => void save()}>{t('exportDo')}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
