import { Button } from '@pdfcat/ui/components/button'
import { transitions } from '@pdfcat/ui/motion'
import { Redo2, Save, Undo2 } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import type { Dispatch, ReactNode } from 'react'
import { redoStep, shownDocs, undoStep, type Action, type State } from './documents'
import { t } from './i18n'
import { RedoAll, UndoAll } from './icons'

const ICON = 36 // (a button, and the gap after it)

/**
 * How much there's room for, beside the documents' names: with each step less. 0: all; 1: without the count of pages; 2: without the
 * buttons that go all the way; 3: without Redo; 4: without Undo; 5: without the names too
 */
export type Level = 0 | 1 | 2 | 3 | 4 | 5
const BUTTONS = [4, 4, 2, 1, 0, 0] as const

let pen: CanvasRenderingContext2D | undefined
export function widthOf(text: string, font: string) {
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = `${font} ${getComputedStyle(document.body).fontFamily}`
  return pen.measureText(text).width
}
const saveText = (count: number) => (count > 1 ? t('saveMany', { n: String(count) }) : t('save'))
/** How wide they are, for so many documents */
export const controlsWidth = (level: Level, count: number) => BUTTONS[level] * ICON + (BUTTONS[level] ? 8 : 0) + Math.ceil(widthOf(saveText(count), '500 14px')) + 44
/** The least that has to go: `name` and `count` are how wide those are, `other` what else is in the line */
export function levelFor(width: number, docs: number, name: number, count: number, other: number): Level {
  for (const level of [0, 1, 2, 3, 4] as const) if (name + (level ? 0 : count) + other + controlsWidth(level, docs) <= width) return level
  return 5
}

type Props = { state: State; level: Level; saving: boolean; dispatch: Dispatch<Action>; onSave: () => void }

/** Undo, Redo and Save, for the documents shown */
export function Controls({ state, level, saving, dispatch, onSave }: Props) {
  const shown = shownDocs(state)
  if (!shown.length) return null
  const button = (type: 'undo' | 'redo' | 'undoAll' | 'redoAll', icon: ReactNode, off: boolean, keys?: string) => (
    <motion.span
      key={type} initial={{ width: 0, opacity: 0 }} animate={{ width: ICON, opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={transitions.base} className="overflow-hidden"
    >
      <Button variant="ghost" size="icon-sm" aria-label={t(type)} title={keys ? `${t(type)} (${keys})` : t(type)} disabled={off} onClick={() => dispatch({ type })}>{icon}</Button>
    </motion.span>
  )
  return (
    <div className="flex shrink-0 items-center">
      <AnimatePresence initial={false}>
        {level < 2 && button('undoAll', <UndoAll />, undoStep(state, false) === null)}
        {level < 4 && button('undo', <Undo2 />, undoStep(state) === null, 'Ctrl+Z')}
        {level < 3 && button('redo', <Redo2 />, redoStep(state) === null, 'Ctrl+Shift+Z')}
        {level < 2 && button('redoAll', <RedoAll />, redoStep(state, false) === null)}
      </AnimatePresence>
      <Button size="sm" className={level < 4 ? 'ml-2' : ''} title={`${shown.map((d) => d.name).join(', ')} (Ctrl+S)`} disabled={saving} onClick={onSave}>
        <Save /> {saveText(shown.length)}
      </Button>
    </div>
  )
}
