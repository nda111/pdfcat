import { Button } from '@corecat/ui/components/button'
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter, AlignStartHorizontal, AlignStartVertical, AlignVerticalDistributeCenter, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, LayoutGrid } from 'lucide-react'
import { Popover } from 'radix-ui'
import type { ComponentType } from 'react'
import { ALIGNING, STACKING, type Aligning, type Stacking } from './arranging'
import { t } from './i18n'

type Icon = ComponentType<{ className?: string }>
const ALIGN: Record<Aligning, Icon> = { left: AlignStartVertical, center: AlignCenterVertical, right: AlignEndVertical, top: AlignStartHorizontal, middle: AlignCenterHorizontal, bottom: AlignEndHorizontal, across: AlignHorizontalDistributeCenter, down: AlignVerticalDistributeCenter }
const STACK: Record<Stacking, Icon> = { front: ArrowUpToLine, forward: ArrowUp, backward: ArrowDown, back: ArrowDownToLine }
export const STACK_KEYS: Record<Stacking, string> = { front: 'Ctrl+Shift+]', forward: 'Ctrl+]', backward: 'Ctrl+[', back: 'Ctrl+Shift+[' }

/** Putting marks in line, and over or under each other: `many`: how many there are to be moved */
export function ArrangeMenu({ many, onAlign, onStack }: { many: number; onAlign: (how: Aligning) => void; onStack: (how: Stacking) => void }) {
  const one = (icon: Icon, label: string, run: () => void, off = false, keys = '') => { const Icon = icon; return <Button key={label} type="button" variant="ghost" size="icon-sm" aria-label={label} title={keys ? `${label} (${keys})` : label} disabled={off} onClick={run}><Icon /></Button> }
  return (
    <Popover.Root>
      <Popover.Trigger asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={t('arrange')} title={t('arrange')}><LayoutGrid /></Button></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          role="dialog" aria-label={t('arrange')} data-arrange sideOffset={6} collisionPadding={8} onOpenAutoFocus={(e) => e.preventDefault()}
          className="bg-popover data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 flex origin-(--radix-popover-content-transform-origin) flex-col gap-1 rounded-lg border p-2 shadow-md"
        >
          <p className="text-muted-foreground px-1 text-xs">{t(many > 1 ? 'alignTogether' : 'alignToPage')}</p>
          {[ALIGNING.slice(0, 3), ALIGNING.slice(3, 6)].map((row, i) => <div key={i} className="flex">{row.map((how) => one(ALIGN[how], t(`aligns_${how}`), () => onAlign(how), !many))}{one(ALIGN[ALIGNING[6 + i]!], t(`aligns_${ALIGNING[6 + i]!}`), () => onAlign(ALIGNING[6 + i]!), many < 3)}</div>)}
          <div className="flex border-t pt-1">{STACKING.map((how) => one(STACK[how], t(`stack_${how}`), () => onStack(how), false, STACK_KEYS[how]))}</div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
