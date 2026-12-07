// What can be done to pages and documents, once for all the places it's offered: the tools, the menu, the keyboard.
import type { MenuItem } from '@pdfcat/ui/components/action-menu'
import { isKey, type Key } from '@pdfcat/ui/lib/keys'
import { CheckCheck, Combine, Crop, FileDown, FileOutput, FileUp, Hash, Image, Printer, RotateCcw, RotateCw, Scissors, Share, Stamp, Trash2 } from 'lucide-react'
import type { ComponentType } from 'react'
import { t, type TextKey } from './i18n'
import { OcrIcon } from './icons'

type Icon = ComponentType<{ className?: string }>
export type CommandId = 'rotateLeft' | 'rotateRight' | 'crop' | 'watermark' | 'numbering' | 'extract' | 'split' | 'merge' | 'makePdf' | 'exportAs' | 'ocr' | 'print' | 'copyImage' | 'saveAsFile' | 'selectAll' | 'remove'
type Command = {
  label: TextKey
  icon: Icon
  /** as shown, and as told from a key pressed */
  shortcut?: string
  key?: Key
}

export const COMMANDS: Record<CommandId, Command> = {
  rotateLeft: { label: 'rotateLeft', icon: RotateCcw, shortcut: '[', key: { key: '[' } },
  rotateRight: { label: 'rotateRight', icon: RotateCw, shortcut: ']', key: { key: ']' } },
  crop: { label: 'crop', icon: Crop, shortcut: 'C', key: { key: 'c' } },
  watermark: { label: 'watermark', icon: Stamp, shortcut: 'W', key: { key: 'w' } },
  numbering: { label: 'numbering', icon: Hash, shortcut: 'N', key: { key: 'n' } },
  extract: { label: 'extract', icon: FileOutput, shortcut: 'E', key: { key: 'e' } },
  split: { label: 'split', icon: Scissors, shortcut: 'S', key: { key: 's' } },
  merge: { label: 'merge', icon: Combine, shortcut: 'M', key: { key: 'm' } },
  makePdf: { label: 'makePdf', icon: FileUp, shortcut: 'I', key: { key: 'i' } },
  exportAs: { label: 'exportAs', icon: Share, shortcut: 'P', key: { key: 'p' } },
  ocr: { label: 'ocrPages', icon: OcrIcon, shortcut: 'O', key: { key: 'o' } },
  print: { label: 'print', icon: Printer, shortcut: 'Ctrl+P', key: { key: 'p', ctrl: true } },
  copyImage: { label: 'copyImage', icon: Image, shortcut: 'Ctrl+C', key: { key: 'c', ctrl: true } },
  saveAsFile: { label: 'saveAsFile', icon: FileDown, shortcut: 'Ctrl+Shift+S', key: { key: 's', ctrl: true, shift: true } },
  selectAll: { label: 'selectAll', icon: CheckCheck, shortcut: 'Ctrl+A', key: { key: 'a', ctrl: true } },
  remove: { label: 'remove', icon: Trash2, shortcut: 'Delete', key: { key: 'delete' } },
}

/** Those there are now; one that can't be used (nothing selected, say) is left out */
export type Actions = Partial<Record<CommandId, () => void>>

export const commandFor = (e: KeyboardEvent) =>
  (Object.keys(COMMANDS) as CommandId[]).find((id) => COMMANDS[id].key && isKey(e, COMMANDS[id].key))

/** Commands as items of a menu; those in `hide` aren't there at all when they can't be used */
export const commandItems = (ids: CommandId[], actions: Actions, hide: CommandId[] = []): MenuItem[] => ids
  .filter((id) => actions[id] || !hide.includes(id))
  .map((id) => ({ ...COMMANDS[id], label: t(COMMANDS[id].label), destructive: id === 'remove', run: actions[id] }))
