// Save, at the top: one button. With dbcat there its right end is cut off inside by a thin line, for the arrow that opens what else there is
// (to dbcat, or downloaded); on a touch screen the button has no arrow, and is held for that menu. Without dbcat it's only Save.
// Its icon says where a press puts it: dbcat's logo, or the disk.
import { Button } from '@corecat/ui/components/button'
import type { MenuItem } from '@corecat/ui/components/action-menu'
import { DbcatLogo } from '@corecat/ui/drive'
import { Spinner } from '@corecat/ui/components/spinner'
import { useMenuPress } from '@corecat/ui/lib/menu-press'
import { onlyClickOn } from '@corecat/ui/lib/press'
import { focusOutsideOf, outsideOf } from '@corecat/ui/lib/swallow'
import { ChevronDown, Download, HardDriveUpload, Save } from 'lucide-react'
import { cn } from 'cn'
import { DropdownMenu } from 'radix-ui'
import { createContext, useEffect, useRef, type PointerEvent } from 'react'
import { isPhone, NO_EXTENSIONS } from './compact'
import { t } from './i18n'

/** `place`: each where it goes: a file of dbcat's to that same file, the rest to files; `drive`: all into dbcat (those there already, to
 *  their own file); `copy`: copies of those in dbcat; `download`: all to files, wherever they're from */
export type SaveHow = 'place' | 'drive' | 'copy' | 'download'

/** What else there is, with dbcat there. `all`: they're all in dbcat already, so nothing's asked */
export const saveItems = (all: boolean, run: (how: SaveHow) => void): MenuItem[] => [
  { label: t(all ? 'driveSaveTo' : 'driveSave'), icon: HardDriveUpload, focuses: !all, run: () => run('drive') },
  { label: t('download'), icon: Download, run: () => run('download') },
]

const ARROW = 28, HOLD = 450 // (px; ms, as a row in dbcat)
/** Whether there's a pointer for the arrow: a computer's, or a tablet's with a mouse. A finger holds the button instead */
const arrowed = () => !NO_EXTENSIONS || (!isPhone() && matchMedia('(any-hover: hover) and (any-pointer: fine)').matches)
/** How much wider the arrow makes it: for those that leave room for it */
export const SaveRoom = createContext(0)
export const saveRoom = (drive: boolean) => (drive && arrowed() ? ARROW - 2 : 0)

type Props = { label: string; title: string; /** dbcat's there */ drive: boolean; /** they're all in it */ all: boolean; disabled: boolean; onSave: (how: SaveHow) => void }
export function SaveButton({ label, title, drive, all, disabled, onSave }: Props) {
  const press = useMenuPress(), arrow = drive && arrowed(), inDbcat = drive && all
  const button = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null), after = useRef<() => void>(undefined), letGo = useRef<() => void>(undefined)
  useEffect(() => () => letGo.current?.(), [])

  /** A finger: held still long enough, the menu. Lifted then, it's no tap: not on Save, nor on what came up under it */
  function hold(e: PointerEvent) {
    letGo.current?.()
    if (!drive || disabled || e.pointerType !== 'touch' || !e.isPrimary) return
    const ear = new AbortController(), on = { signal: ear.signal, capture: true }, { clientX: x, clientY: y, pointerId } = e
    let held = false
    const timer = setTimeout(() => { held = true; navigator.vibrate?.(12); press.root.onOpenChange(true) }, HOLD)
    const end = () => { if (ear.signal.aborted) return; clearTimeout(timer); ear.abort(); if (held) onlyClickOn(document.createElement('i')) }
    letGo.current = end
    window.addEventListener('pointermove', (m) => { if (!held && m.pointerId === pointerId && Math.hypot(m.clientX - x, m.clientY - y) > 10) end() }, on)
    window.addEventListener('pointerdown', (m) => { if (!held && m.pointerId !== pointerId) end() }, on) // (a second finger: no hold)
    for (const kind of ['pointerup', 'pointercancel'] as const) window.addEventListener(kind, (m) => { if (m.pointerId === pointerId) end() }, on)
    window.addEventListener('contextmenu', (m) => m.preventDefault(), on) // (the browser's own, for a long press)
  }

  const save = (
    <Button
      ref={button} data-morphs size="sm" title={title} disabled={disabled} aria-busy={disabled} onClick={() => onSave('place')} onPointerDown={hold}
      style={arrow ? { paddingRight: ARROW + 8 } : undefined} className={cn('px-2.5', drive && 'touch-none select-none [-webkit-touch-callout:none]')}
      onKeyDown={(e) => { if (drive && e.altKey && e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); press.root.onOpenChange(true) } }}
    >
      {/* (both in one place, the one fading into the other as the place changes: the button's as wide with either. Saving for longer than a moment: the circle) */}
      <span aria-hidden className="grid size-4 shrink-0 *:col-start-1 *:row-start-1 *:size-4 *:transition-opacity *:duration-200">
        <Save className={cn(disabled && 'delay-200', (inDbcat || disabled) && 'opacity-0')} /><DbcatLogo className={cn(disabled && 'delay-200', (!inDbcat || disabled) && 'opacity-0')} />
        {disabled && <Spinner className="text-current" />}
      </span>
      {label}
    </Button>
  )
  if (!drive) return <span className="ml-2 flex">{save}</span>
  return (
    <span className="relative ml-2 flex">
      {save}
      {/* (a mouse opens it as it goes down; a finger or a pen as it's let go of) */}
      <DropdownMenu.Root {...press.root}>
        <DropdownMenu.Trigger asChild {...press.trigger}>
          {arrow ? (
            <button
              type="button" aria-label={t('saveHow')} title={t('saveHow')} disabled={disabled} style={{ width: ARROW }}
              className="text-primary-foreground before:bg-primary-foreground/45 focus-visible:ring-ring/50 absolute inset-y-0 right-0 grid place-items-center rounded-r-md outline-none transition-colors before:absolute before:inset-y-1.5 before:left-0 before:w-px hover:bg-black/15 focus-visible:ring-[3px] disabled:pointer-events-none disabled:opacity-50 data-[state=open]:bg-black/15 data-[state=open]:[&>svg]:rotate-180"
            ><ChevronDown className="size-4 transition-transform duration-200" /></button>
          ) : <span aria-hidden aria-label={t('saveHow')} tabIndex={-1} className="pointer-events-none absolute inset-y-0 right-0 w-0" /> /* (where the menu hangs from) */}
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            ref={menu} align="end" sideOffset={6} collisionPadding={8} onPointerDownOutside={outsideOf(() => menu.current)} onFocusOutside={focusOutsideOf(() => menu.current)}
            // (what puts the focus somewhere is done once the menu, which holds on to it, is gone)
            onCloseAutoFocus={(e) => { if (after.current) { e.preventDefault(); after.current(); after.current = undefined } else if (!arrow) { e.preventDefault(); button.current?.focus({ preventScroll: true }) } }}
            className="bg-popover text-popover-foreground data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 min-w-44 origin-(--radix-dropdown-menu-content-transform-origin) rounded-md border p-1 shadow-md select-none"
          >
            {saveItems(all, onSave).map(({ label: name, icon: Icon, focuses, run }) => (
              <DropdownMenu.Item key={name} onSelect={() => { if (focuses) after.current = run; else run?.() }} className="focus:bg-accent [&_svg]:text-muted-foreground flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors duration-150 pointer-coarse:py-2.5 [&_svg]:size-4"><Icon /> {name}</DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </span>
  )
}
