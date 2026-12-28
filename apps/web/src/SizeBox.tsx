// A text size (pt), as a word processor's: a field it's typed in (Enter or leaving it takes it; Escape, or what isn't a size, puts it
// back as it was; ↑ and ↓ go to the next size), and a list of the usual ones beside it. Ctrl+Shift+> and < go up and down that list too
// (MarkingUp.tsx, by sizeAfter).
import { ChoiceMenu } from '@corecat/ui/components/choice-menu'
import { ChevronDown } from 'lucide-react'
import { useEffect, useState, type KeyboardEvent } from 'react'

export const SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72, 96] as const
export const SIZE_LEAST = 4, SIZE_MOST = 400

/** The next size up (1) or down (-1) from this one: the usual ones, and past them by 12 pt up, by 1 pt down */
export function sizeAfter(size: number, by: 1 | -1): number {
  if (by > 0) return Math.min(SIZE_MOST, SIZES.find((s) => s > size + 1e-9) ?? Math.round(size) + 12)
  return Math.max(SIZE_LEAST, [...SIZES].reverse().find((s) => s < size - 1e-9) ?? Math.ceil(size) - 1)
}
const shown = (size: number) => String(Math.round(size * 10) / 10)

export function SizeBox({ label, value, onChange }: { label: string; value: number; onChange: (size: number) => void }) {
  const [text, setText] = useState(shown(value))
  useEffect(() => setText(shown(value)), [value])
  const take = () => {
    const n = Number(text.replace(',', '.').trim())
    if (!text.trim() || !Number.isFinite(n) || n < SIZE_LEAST || n > SIZE_MOST) return setText(shown(value))
    const size = Math.round(n * 10) / 10
    setText(shown(size))
    if (size !== value) onChange(size)
  }
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); take(); e.currentTarget.select() }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setText(shown(value)); e.currentTarget.blur() }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); onChange(sizeAfter(value, e.key === 'ArrowUp' ? 1 : -1)) }
  }
  return (
    <div className="border-input focus-within:ring-ring/50 focus-within:border-ring flex h-7 items-center rounded-md border bg-transparent focus-within:ring-[3px]" data-size-box>
      <input
        type="text" inputMode="decimal" aria-label={label} title={label} value={text} onChange={(e) => setText(e.target.value)} onBlur={take} onKeyDown={keys} onFocus={(e) => e.currentTarget.select()}
        className="w-10 min-w-0 bg-transparent px-1.5 text-xs tabular-nums outline-none" data-own-keys
      />
      <ChoiceMenu label={label} value={shown(value)} fit side="bottom" options={SIZES.map((s) => ({ value: String(s), label: String(s) }))} onChange={(s) => onChange(Number(s))}>
        <button type="button" aria-label={label} className="text-muted-foreground hover:text-foreground grid h-full w-5 place-items-center border-l [&_svg]:size-3.5"><ChevronDown /></button>
      </ChoiceMenu>
    </div>
  )
}
