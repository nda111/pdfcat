import { Button } from '@corecat/ui/components/button'
import { SIDE_ROW, SideFoot, SideHead, SideRow } from '@corecat/ui/components/app-sidebar'
import { NEWS, RELEASES } from './news'
import { ChoiceMenu } from '@corecat/ui/components/choice-menu'
import { ScrollArea } from '@corecat/ui/components/scroll-area'
import { useFold, useFolding } from '@corecat/ui/lib/folding'
import { transitions } from '@corecat/ui/motion'
import { cn } from 'cn'
import { PanelLeft } from 'lucide-react'
import { motion } from 'motion/react'
import { useRef, useState, type PointerEvent } from 'react'
import { AboutDialog } from './About'
import { useAskShown } from './askcat'
import { AccountButton, AccountDialog } from './Account'
import { COMMANDS, type Actions, type CommandId } from './commands'
import { currentLang, LANGS, setLang, t, useLang, type TextKey } from './i18n'
import { LanguageIcon, Logo } from './icons'
import { install, useInstallable } from './install'
import { useKept } from './kept'
import { toast } from 'sonner'
import { VIEWING } from './windows'
import { NO_EXTENSIONS, usePhone } from './compact'

type Group = { title: TextKey; tools: CommandId[] }
const READING: Group[] = [{ title: 'reading', tools: ['markup', 'sign', 'tilt', 'images'] }, { title: 'scans', tools: ['scan', 'ocr', 'ocrReview'] }, { title: 'review', tools: ['ask', 'askPanel', 'compare', 'references', 'bibtex', 'hidden'] }, { title: 'document', tools: ['print'] }]
// (from what's done most, and first, to what's done with it in the end. Quarter turns are by their keys, and in the pages' menu.)
const EDITING: Group[] = [
  { title: 'organize', tools: ['merge', 'split', 'extract', 'remove', 'tilt', 'crop'] },
  { title: 'edit', tools: ['markup', 'sign', 'watermark', 'numbering'] },
  { title: 'scans', tools: ['scan', 'ocr', 'ocrReview'] },
  { title: 'convert', tools: ['makePdf', 'web', 'exportAs', 'images'] },
  { title: 'document', tools: ['compress', 'flatten', 'protect'] },
  { title: 'review', tools: ['ask', 'compare', 'references', 'bibtex', 'hidden'] },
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
  const phone = usePhone(), askShown = useAskShown(), hidden = new Set<CommandId>([...(phone ? BIG : []), ...(NO_EXTENSIONS ? EXTENDED : []), ...(askShown ? [] : ['ask' as const, 'askPanel' as const])])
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
      ref={panel} aria-label={t('tools')} data-folded={!drawer && !(next ?? open) ? '' : undefined} onAnimationComplete={() => setFolding(false)} initial={drawer ? false : { width: open ? OPEN : FOLDED, opacity: 0, x: -28 }} animate={{ width: drawer ? '100%' : open ? OPEN : FOLDED, opacity: 1, x: 0 }} transition={transitions.panel}
      onScrollCapture={(e) => setScrolled((e.target as HTMLElement).scrollTop > 0)} className={cn('bg-muted flex shrink-0 flex-col overflow-hidden', drawer ? 'min-h-0 flex-1' : 'border-r')}
    >
      {/* the head, as every CSW Studio app's (corecat's SideHead): the logo and the name fold and unfold it too; folded, the logo is all
          there is (with a shadow once tools are scrolled under it) */}
      {!drawer && <div data-scrolled={scrolled} {...folds} className="group/logo relative z-10 shrink-0 cursor-pointer bg-inherit px-2 transition-shadow duration-200 data-[scrolled=true]:shadow-[0_5px_10px_-5px_rgb(0_0_0/.22)]">
        <SideHead
          className="px-1"
          logo={<button type="button" aria-label={t(open ? 'collapseTools' : 'expandTools')} title={open ? undefined : t('expandTools')} aria-hidden={open} tabIndex={open ? -1 : 0} className="grid shrink-0 place-items-center rounded-md outline-none"><Logo className="ease-out-soft size-7 transition-transform duration-200 group-hover/logo:scale-110" /></button>}
          name="pdfcat"
        >
          <Button
            variant="ghost" size="icon-sm" className={cn('text-muted-foreground ml-auto shrink-0 transition-[opacity,background-color]', !open && 'pointer-events-none w-0 opacity-0')} inert={!open}
            aria-expanded={open} aria-label={t('collapseTools')} title={t('collapseTools')}
          >
            <PanelLeft />
          </Button>
        </SideHead>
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
                  <SideRow
                    key={id} icon={<Icon />} label={t(label)} active={on === id} aria-pressed={on === id || undefined}
                    aria-label={t(label)} title={shortcut ? `${t(label)} (${shortcut})` : t(label)} disabled={!actions[id]} onClick={() => { actions[id]?.(); drawer?.() }}
                  />
                )
              })}
            </section>
          ))}
        </div>
      </ScrollArea>
      {/* the foot, as every CSW Studio app's, in the one order (corecat's SideFoot): Install the app, What's new, Account, Language, About (pdfcat
          has no mailbox nor settings) */}
      <SideFoot
        className="border-t px-2 py-2" lang={currentLang() === 'ko' ? 'ko' : 'en'}
        // (only while it can be: not once it's installed, nor in the app itself)
        install={installable ? () => void install().then((done) => { if (done) toast.success(t('installed'), { duration: 15_000 }) }).catch(console.error) : null}
        account={<><AccountButton className={SIDE_ROW} onOpen={() => setAccount(true)} /><AccountDialog open={account} onClose={() => setAccount(false)} /></>}
        language={
          <ChoiceMenu label={t('language')} value={lang} options={[{ value: 'auto', label: t('languageAuto') }, ...LANGS]} onChange={setLang}>
            <SideRow icon={<LanguageIcon />} label={LANGS.find((l) => l.value === currentLang())?.label ?? t('language')} aria-label={t('language')} title={t('language')} />
          </ChoiceMenu>
        }
        news={NEWS} releases={RELEASES}
        about={() => setAbout(true)}
      />
      <AboutDialog open={about} onClose={() => setAbout(false)} />
    </motion.aside>
  )
}
