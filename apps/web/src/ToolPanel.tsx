import { Button } from '@corecat/ui/components/button'
import { ChoiceMenu } from '@corecat/ui/components/choice-menu'
import { ScrollArea } from '@corecat/ui/components/scroll-area'
import { useFold, useFolding } from '@corecat/ui/lib/folding'
import { transitions } from '@corecat/ui/motion'
import { cn } from 'cn'
import { Info, MonitorDown, PanelLeft } from 'lucide-react'
import { motion } from 'motion/react'
import { useRef, useState, type PointerEvent } from 'react'
import { AboutDialog } from './About'
import { AccountButton, AccountDialog } from './Account'
import { COMMANDS, type Actions, type CommandId } from './commands'
import { LANGS, setLang, t, useLang, type TextKey } from './i18n'
import { LanguageIcon, Logo } from './icons'
import { install, useInstallable } from './install'
import { useKept } from './kept'
import { toast } from 'sonner'
import { VIEWING } from './windows'
import { NO_EXTENSIONS, usePhone } from './compact'

type Group = { title: TextKey; tools: CommandId[] }
const READING: Group[] = [{ title: 'reading', tools: ['markup', 'sign', 'tilt'] }, { title: 'scans', tools: ['scan', 'ocr', 'ocrReview'] }, { title: 'review', tools: ['compare', 'references', 'bibtex', 'hidden'] }, { title: 'document', tools: ['print'] }]
// (from what's done most, and first, to what's done with it in the end. Quarter turns are by their keys, and in the pages' menu.)
const EDITING: Group[] = [
  { title: 'organize', tools: ['merge', 'split', 'extract', 'remove', 'tilt', 'crop'] },
  { title: 'edit', tools: ['markup', 'sign', 'watermark', 'numbering'] },
  { title: 'scans', tools: ['scan', 'ocr', 'ocrReview'] },
  { title: 'convert', tools: ['makePdf', 'web', 'exportAs'] },
  { title: 'document', tools: ['compress', 'flatten', 'protect'] },
  { title: 'review', tools: ['compare', 'references', 'bibtex', 'hidden'] },
  { title: 'automate', tools: ['pipeline'] },
]
const OPEN = 232, FOLDED = 56
// Not on a phone: what takes a bigger screen to do (two documents side by side, steps put together); nor where the browser takes no
// extension, what needs it
const BIG: CommandId[] = ['compare', 'pipeline'], EXTENDED: CommandId[] = ['web']

/** The tools; one that can't be used now (nothing selected to use it on) is off. Folded, there are their icons, where they were. */
export function ToolPanel({ actions, on, drawer }: {
  actions: Actions; /** the one in hand: pressed again, it's put away */ on: CommandId | null
  /** in a drawer over the pages (on a small screen), told when a tool's taken from it: open, and without a head of its own */
  drawer?: () => void
}) {
  const [about, setAbout] = useState(false), [account, setAccount] = useState(false), [scrolled, setScrolled] = useState(false)
  // (where there's less room, or on a tablet, folded to begin with)
  const [shown, setShown] = useKept<'open' | 'folded'>('tools', window.innerWidth < 1100 || NO_EXTENSIONS ? 'folded' : 'open')
  const phone = usePhone(), hidden = new Set([...(phone ? BIG : []), ...(NO_EXTENSIONS ? EXTENDED : [])])
  const open = !!drawer || shown === 'open', lang = useLang(), installable = useInstallable()
  const panel = useRef<HTMLElement>(null), [folding, setFolding] = useState(false)
  useFolding(panel, folding ? (open ? OPEN : FOLDED) : null)
  const { fold, next } = useFold(panel, (to) => {
    setFolding(true)
    setShown(to ? 'open' : 'folded')
  })
  const toggle = () => fold(!open, open ? FOLDED : OPEN)
  // (as soon as it's pressed, not once it's let go of; the click that follows isn't another)
  const pressed = useRef(false)
  const folds = {
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0 || e.pointerType === 'touch') return
      pressed.current = true
      window.addEventListener('pointerup', () => setTimeout(() => { pressed.current = false }), { once: true }) // (it's gone from under the pointer by then, maybe)
      toggle()
    },
    onClick: () => {
      if (!pressed.current) toggle()
    },
  }
  const fades = cn('ease-out-soft whitespace-nowrap transition-opacity duration-200', !(next ?? open) && 'opacity-0') // (at once: the panel itself follows)
  return (
    <motion.aside
      ref={panel} aria-label={t('tools')} onAnimationComplete={() => setFolding(false)} initial={drawer ? false : { width: open ? OPEN : FOLDED, opacity: 0, x: -28 }} animate={{ width: drawer ? '100%' : open ? OPEN : FOLDED, opacity: 1, x: 0 }} transition={transitions.panel}
      onScrollCapture={(e) => setScrolled((e.target as HTMLElement).scrollTop > 0)} className={cn('bg-muted flex shrink-0 flex-col overflow-hidden', drawer ? 'min-h-0 flex-1' : 'border-r')}
    >
      {/* the logo folds and unfolds it too; folded, it's all there is (with a shadow once tools are scrolled under it) */}
      {!drawer && <div data-scrolled={scrolled} className="relative z-10 flex h-12 shrink-0 items-center bg-inherit px-2 transition-shadow duration-200 data-[scrolled=true]:shadow-[0_5px_10px_-5px_rgb(0_0_0/.22)]">
        <button
          type="button" aria-label={t(open ? 'collapseTools' : 'expandTools')} title={open ? undefined : t('expandTools')} aria-hidden={open} tabIndex={open ? -1 : 0} {...folds}
          className="text-primary focus-visible:ring-ring/50 group/logo flex h-10 min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-md px-1 text-lg font-bold outline-none focus-visible:ring-3"
        >
          <Logo className="ease-out-soft size-8 shrink-0 transition-transform duration-200 group-hover/logo:scale-110" /> <span className={fades}>pdfcat</span>
        </button>
        <Button
          variant="ghost" size="icon-sm" className={cn('text-muted-foreground shrink-0 transition-[opacity,background-color]', !open && 'pointer-events-none w-0 opacity-0')} inert={!open}
          aria-expanded={open} aria-label={t('collapseTools')} title={t('collapseTools')} {...folds}
        >
          <PanelLeft />
        </Button>
      </div>}
      {/* (more than there's room for, they're scrolled) */}
      <ScrollArea slim className="flex-1">
        <div data-tools className="flex flex-col px-2 pt-2 pb-3">
          {(VIEWING ? READING : EDITING).map(({ title, tools }) => ({ title, tools: tools.filter((id) => !hidden.has(id)) })).filter(({ tools }) => tools.length).map(({ title, tools }, i) => (
            <section key={title} className="flex flex-col gap-0.5">
              {/* what a group is called; folded, a thin line before the next */}
              <motion.div initial={false} animate={{ height: open ? (i ? 36 : 20) : i ? 13 : 0 }} transition={transitions.base} className="relative flex shrink-0 items-end">
                <h2 className={cn('text-muted-foreground px-3 pb-1 text-xs font-medium', fades)}>{t(title)}</h2>
                {i > 0 && <span aria-hidden data-split className={cn('ease-out-soft bg-input absolute top-1/2 left-2.5 h-px w-5 -translate-y-1/2 transition-opacity duration-200', open && 'opacity-0')} />}
              </motion.div>
              {tools.map((id) => {
                const { label, icon: Icon, shortcut } = COMMANDS[id]
                return (
                  <Button
                    key={id} variant="ghost" aria-pressed={on === id || undefined} className={cn('w-full justify-start gap-2.5 overflow-hidden px-3!', on === id && 'bg-selected text-primary hover:bg-selected hover:text-primary')} aria-label={t(label)} title={`${t(label)} (${shortcut})`} disabled={!actions[id]} onClick={() => { actions[id]?.(); drawer?.() }}
                  >
                    <Icon /> <span className={fades}>{t(label)}</span>
                  </Button>
                )
              })}
            </section>
          ))}
        </div>
      </ScrollArea>
      <div className="flex shrink-0 flex-col gap-0.5 border-t px-2 py-2">
        {/* (only while it can be: not once it's installed, nor in the app itself) */}
        {installable && (
          <Button variant="ghost" className="text-muted-foreground w-full justify-start gap-2.5 overflow-hidden px-3!" aria-label={t('installAppShort')} title={t('installText')} onClick={() => void install().then((done) => { if (done) toast.success(t('installed'), { duration: 15_000 }) }).catch(console.error)}>
            <MonitorDown /> <span className={fades}>{t('installAppShort')}</span>
          </Button>
        )}
        <AccountButton className="text-muted-foreground w-full justify-start gap-2.5 overflow-hidden px-3!" fades={fades} onOpen={() => setAccount(true)} />
        <AccountDialog open={account} onClose={() => setAccount(false)} />
        <ChoiceMenu label={t('language')} value={lang} options={[{ value: 'auto', label: t('languageAuto') }, ...LANGS]} onChange={setLang}>
          <Button variant="ghost" className="text-muted-foreground w-full justify-start gap-2.5 overflow-hidden px-3!" aria-label={t('language')} title={t('language')}>
            <LanguageIcon /> <span className={fades}>{LANGS.find((l) => l.value === lang)?.label ?? t('language')}</span>
          </Button>
        </ChoiceMenu>
        <Button variant="ghost" className="text-muted-foreground w-full justify-start gap-2.5 overflow-hidden px-3!" aria-label={t('about')} title={t('about')} onClick={() => setAbout(true)}>
          <Info /> <span className={fades}>{t('about')}</span>
          <span className={cn('text-muted-foreground/70 ml-auto text-[11px] font-normal', fades)}>v{__VERSION__}</span>
        </Button>
        <AboutDialog open={about} onClose={() => setAbout(false)} />
      </div>
    </motion.aside>
  )
}
