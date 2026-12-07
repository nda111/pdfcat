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
  { title: 'organize', tools: ['rotateLeft', 'rotateRight', 'crop', 'remove', 'extract', 'split', 'merge'] },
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
  const fades = cn('ease-out-soft whitespace-nowrap transition-opacity duration-200', !open && 'opacity-0')
  return (
    <motion.aside
      ref={panel} aria-label={t('tools')} onAnimationComplete={() => setFolding(false)} initial={false} animate={{ width: open ? OPEN : FOLDED }} transition={transitions.base}
      className="bg-muted flex shrink-0 flex-col overflow-hidden border-r"
    >
      <div className="flex h-11 shrink-0 items-center px-3">
        <span className={cn('text-primary overflow-hidden text-base font-bold transition-[width,opacity,padding] duration-200', open ? 'w-full pl-2 opacity-100' : 'w-0 opacity-0')}>
          <span className="flex items-center gap-1.5"><Logo className="size-6 shrink-0" /> pdfcat</span>
        </span>
        <Button
          variant="ghost" size="icon-sm" className="text-muted-foreground shrink-0" aria-expanded={open} aria-label={t(open ? 'collapseTools' : 'expandTools')} title={t(open ? 'collapseTools' : 'expandTools')}
          onClick={() => fold(!open, open ? FOLDED : OPEN)}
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
                  key={id} variant="ghost" className="w-full justify-start overflow-hidden px-3!" aria-label={t(label)} title={`${t(label)} (${shortcut})`} disabled={!actions[id]} onClick={actions[id]}
                >
                  <Icon /> <span className={fades}>{t(label)}</span>
                </Button>
              )
            })}
          </section>
        ))}
      </div>
      <div className="flex shrink-0 flex-col gap-1.5 border-t px-2 py-2">
        <ChoiceMenu label={t('language')} value={lang} options={LANGS} onChange={setLang}>
          <Button variant="ghost" className="text-muted-foreground w-full justify-start overflow-hidden px-3!" aria-label={t('language')} title={t('language')}>
            <LanguageIcon /> <span className={fades}>{LANGS.find((l) => l.value === lang)!.label}</span>
            <span className={cn('text-muted-foreground/70 ml-auto text-[11px] font-normal', fades)}>v{__VERSION__}</span>
          </Button>
        </ChoiceMenu>
      </div>
    </motion.aside>
  )
}
