import { Button } from '@pdfcat/ui/components/button'
import { ChoiceMenu } from '@pdfcat/ui/components/choice-menu'
import { useFold, useFolding } from '@pdfcat/ui/lib/folding'
import { transitions } from '@pdfcat/ui/motion'
import { cn } from 'cn'
import { PanelLeft } from 'lucide-react'
import { motion } from 'motion/react'
import { useRef, useState } from 'react'
import { COMMANDS, type Actions, type CommandId } from './commands'
import { LANGS, setLang, t, useLang, type TextKey } from './i18n'
import { LanguageIcon, Logo } from './icons'
import { useKept } from './kept'

const GROUPS: { title: TextKey; tools: CommandId[] }[] = [
  { title: 'organize', tools: ['rotateLeft', 'rotateRight', 'remove', 'extract', 'split', 'merge'] },
  { title: 'edit', tools: ['crop', 'watermark', 'numbering'] },
  { title: 'convert', tools: ['makePdf', 'exportAs', 'ocr'] },
]
const OPEN = 216, FOLDED = 56

/** The tools; one that can't be used now (nothing selected to use it on) is off. Folded, there are their icons, where they were. */
export function ToolPanel({ actions }: { actions: Actions }) {
  const [shown, setShown] = useKept<'open' | 'folded'>('tools', 'open')
  const open = shown === 'open', lang = useLang()
  const panel = useRef<HTMLElement>(null), [folding, setFolding] = useState(false)
  useFolding(panel, folding ? (open ? OPEN : FOLDED) : null)
  const fold = useFold(panel, (to) => {
    setFolding(true)
    setShown(to ? 'open' : 'folded')
  })
  const toggle = () => fold(!open, open ? FOLDED : OPEN)
  const fades = cn('ease-out-soft whitespace-nowrap transition-opacity duration-200', !open && 'opacity-0')
  return (
    <motion.aside
      ref={panel} aria-label={t('tools')} onAnimationComplete={() => setFolding(false)} initial={false} animate={{ width: open ? OPEN : FOLDED }} transition={transitions.base}
      className="bg-muted flex shrink-0 flex-col overflow-hidden border-r"
    >
      {/* the logo folds and unfolds it too; folded, it's all there is */}
      <div className="mb-2 flex h-12 shrink-0 items-center px-2">
        <button
          type="button" aria-label={t(open ? 'collapseTools' : 'expandTools')} title={open ? undefined : t('expandTools')} aria-hidden={open} tabIndex={open ? -1 : 0} onClick={toggle}
          className="text-primary focus-visible:ring-ring/50 group/logo flex h-10 min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-md px-1 text-lg font-bold outline-none focus-visible:ring-3"
        >
          <Logo className="ease-out-soft size-8 shrink-0 transition-transform duration-200 group-hover/logo:scale-110" /> <span className={fades}>pdfcat</span>
        </button>
        <Button
          variant="ghost" size="icon-sm" className={cn('text-muted-foreground shrink-0 transition-[opacity,background-color]', !open && 'pointer-events-none w-0 opacity-0')} inert={!open}
          aria-expanded={open} aria-label={t('collapseTools')} title={t('collapseTools')} onClick={toggle}
        >
          <PanelLeft />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto px-2 pb-3 [scrollbar-width:none]">
        {GROUPS.map(({ title, tools }) => (
          <section key={title} className="flex flex-col gap-0.5">
            <h2 className={cn('text-muted-foreground px-3 pb-1 text-xs font-medium', fades)}>{t(title)}</h2>
            {tools.map((id) => {
              const { label, icon: Icon, shortcut } = COMMANDS[id]
              return (
                <Button
                  key={id} variant="ghost" className="w-full justify-start gap-2.5 overflow-hidden px-3!" aria-label={t(label)} title={`${t(label)} (${shortcut})`} disabled={!actions[id]} onClick={actions[id]}
                >
                  <Icon /> <span className={fades}>{t(label)}</span>
                </Button>
              )
            })}
          </section>
        ))}
      </div>
      <div className="flex shrink-0 flex-col gap-1.5 border-t px-2 py-2">
        <ChoiceMenu label={t('language')} value={lang} options={[{ value: 'auto', label: t('languageAuto') }, ...LANGS]} onChange={setLang}>
          <Button variant="ghost" className="text-muted-foreground w-full justify-start gap-2.5 overflow-hidden px-3!" aria-label={t('language')} title={t('language')}>
            <LanguageIcon /> <span className={fades}>{LANGS.find((l) => l.value === lang)?.label ?? t('language')}</span>
            <span className={cn('text-muted-foreground/70 ml-auto text-[11px] font-normal', fades)}>v{__VERSION__}</span>
          </Button>
        </ChoiceMenu>
      </div>
    </motion.aside>
  )
}
