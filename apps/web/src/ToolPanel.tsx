import { Button } from '@pdfcat/ui/components/button'
import { transitions } from '@pdfcat/ui/motion'
import { cn } from 'cn'
import { PanelLeft } from 'lucide-react'
import { motion } from 'motion/react'
import { COMMANDS, type Actions, type CommandId } from './commands'
import { t, type TextKey } from './i18n'
import { useKept } from './kept'

const GROUPS: { title: TextKey; tools: CommandId[] }[] = [
  { title: 'organize', tools: ['rotateLeft', 'rotateRight', 'remove', 'extract', 'split', 'merge'] },
  { title: 'convert', tools: ['makePdf', 'exportAs', 'ocr'] },
]
const OPEN = 216, FOLDED = 56

/** The tools; one that can't be used now (nothing selected to use it on) is off. Folded, there are their icons, where they were. */
export function ToolPanel({ actions }: { actions: Actions }) {
  const [shown, setShown] = useKept<'open' | 'folded'>('tools', 'open')
  const open = shown === 'open'
  const fades = cn('ease-out-soft whitespace-nowrap transition-opacity duration-200', !open && 'opacity-0')
  return (
    <motion.aside
      aria-label={t('tools')} initial={false} animate={{ width: open ? OPEN : FOLDED }} transition={transitions.base}
      className="bg-muted flex shrink-0 flex-col overflow-hidden border-r"
    >
      <div className="flex h-11 shrink-0 items-center px-3">
        <span className={cn('text-primary overflow-hidden text-base font-bold transition-[width,opacity,padding] duration-200', open ? 'w-full pl-2 opacity-100' : 'w-0 opacity-0')}>pdfcat</span>
        <Button
          variant="ghost" size="icon-sm" className="text-muted-foreground shrink-0" aria-expanded={open} aria-label={t(open ? 'collapseTools' : 'expandTools')} title={t(open ? 'collapseTools' : 'expandTools')}
          onClick={() => setShown(open ? 'folded' : 'open')}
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
        <span className={cn('text-muted-foreground/70 mt-auto px-3 text-[11px]', fades)}>v{__VERSION__}</span>
      </div>
    </motion.aside>
  )
}
