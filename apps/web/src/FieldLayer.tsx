import { cn } from 'cn'
import { useEffect, useState, type CSSProperties } from 'react'
import type { Page } from './documents'
import { setIn, type FieldValue } from './form'
import { cssFamily, loadFor, textWidth } from './marks'
import { LEADING } from './markup'
import type { Field } from './pdf/fields'
import type { Source } from './pdf/source'

/**
 * A page's form fields, over its drawing: what's filled in is drawn here (the drawing is without those), the rest is as it's drawn there
 * until it's written in. `onFill`: they can be.
 */
export function FieldLayer({ page, source, fields, onFill }: { page: Page; source: Source; fields: Field[]; onFill?: (name: string, value: FieldValue) => void }) {
  const size = source.sizes[page.index]!, filled = page.fields ?? {}, shown = fields.filter((f) => f.made || f.name in filled || (onFill && !f.readOnly))
  const [, setLoaded] = useState(0), needed = shown.map((f) => (f.kind === 'text' ? cssFamily(String(filled[f.name] ?? (f.made ? f.value : ''))) : '')).join()
  useEffect(() => {
    let gone = false
    void Promise.all([...Object.values(filled), ...fields.flatMap((f) => (f.made ? f.value : []))].map((v) => loadFor([v].flat().join(), false))).then(() => { if (!gone) setLoaded((n) => n + 1) }, console.error)
    return () => { gone = true }
  }, [needed])
  return shown.length > 0 && (
    <div data-fields className="animate-in fade-in ease-out-soft pointer-events-none duration-300 absolute inset-0 [container-type:size]">
      {shown.map((f) => {
        const { left, top, width, height } = f.part, changed = f.made || f.name in filled, side = (f.way ?? 0) % 2 !== 0, pt = (n: number) => `${(n / size.width) * 100}cqw`
        // (on a page that's turned, it's upright: as wide as its place is high)
        const field = side ? { ...f, width: f.height, height: f.width } : f, box = { left: pt((left + width / 2) * size.width - field.width / 2), top: pt((top + height / 2) * size.height - field.height / 2), width: pt(field.width), height: pt(field.height), ...(f.way && { rotate: `${-90 * f.way}deg` }) }
        return (
          <div key={f.id} className="absolute" style={f.made ? box : { left: `${left * 100}%`, top: `${top * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` }}>
            {changed && (f.behind || f.edge) && <span aria-hidden className={cn('absolute inset-0', f.kind === 'radio' && 'rounded-full')} style={{ background: f.behind, ...(f.edge && f.edgeWidth && { border: `${pt(f.edgeWidth)} solid ${f.edge}` }) }} />}
            <One field={field} value={filled[f.name] ?? f.value} changed={changed} pt={pt} onFill={f.readOnly || !onFill ? undefined : (v) => onFill(f.name, v)} />
          </div>
        )
      })}
    </div>
  )
}

const FRAME = 'placeholder:text-black/35 pointer-events-auto absolute inset-0 size-full rounded-[1px] border-0 bg-[#4a78ff]/10 outline-none transition-[background-color,box-shadow] duration-150 hover:bg-[#4a78ff]/18 focus-visible:bg-white focus-visible:shadow-[0_0_0_1.5px_var(--primary)]'
type OneProps = { field: Field; value: FieldValue; changed: boolean; pt: (n: number) => string; onFill?: (value: FieldValue) => void }

function One({ field: f, value, changed, pt, onFill }: OneProps) {
  // (kept as it's typed, done when it's left: one step)
  const [draft, setDraft] = useState<string | null>(null), [at, setAt] = useState(false), name = { 'aria-label': f.name, 'data-field': f.name, required: f.required }
  if ('on' in f) {
    const on = value === f.on
    return (
      <>
        {changed && on && (
          <svg viewBox="0 0 20 20" aria-hidden className="absolute inset-0 m-auto h-full" style={{ maxWidth: '100%' }}>{f.kind === 'radio' ? <circle cx="10" cy="10" r="5" fill="#111" /> : <path d="m4 10.5 4 4.2 8-9.4" fill="none" stroke="#111" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />}</svg>
        )}
        {onFill && <input {...name} type={f.kind === 'radio' ? 'radio' : 'checkbox'} checked={on} onPointerDown={(e) => e.stopPropagation()} onChange={() => onFill(on ? 'Off' : f.on)} className={cn(FRAME, 'm-0 cursor-pointer appearance-none focus-visible:bg-transparent', f.kind === 'radio' && 'rounded-full')} />}
      </>
    )
  }
  const text = draft ?? [value].flat().join('\n'), look = { size: f.size, multiline: f.kind === 'text' ? f.multiline : f.kind === 'list', comb: f.kind === 'text' && f.comb, maxLen: f.kind === 'text' ? f.maxLen : 0 }
  const said = f.kind === 'text' ? text : (f.kind === 'list' ? f.options.map((o) => o.value) : [value].flat()).map((v) => f.options.find((o) => o.value === v)?.label ?? v).join('\n'), { size, lines } = setIn(said, look, f.width, f.height, textWidth)
  const style: CSSProperties = { fontSize: pt(size), lineHeight: LEADING, fontFamily: `"${cssFamily(said)}", Arial, sans-serif`, color: f.color, textAlign: f.kind === 'text' ? f.align : 'left', fontKerning: 'none' }
  const drawn = changed && !at && (look.comb && look.maxLen
    ? <div aria-hidden data-filled className="absolute inset-0 flex items-center" style={style}>{[...lines[0]!].map((c, i) => <span key={i} className="text-center" style={{ width: `${100 / look.maxLen}%` }}>{c}</span>)}</div>
    : <div aria-hidden data-filled className={cn('absolute inset-0 flex flex-col overflow-hidden whitespace-pre', !look.multiline && 'justify-center')} style={{ ...style, padding: look.multiline ? pt(2) : `0 ${pt(2)}` }}>{lines.map((l, i) => <span key={i} className={cn(f.kind === 'list' && [value].flat().includes(f.options[i]?.value ?? '') && 'bg-[#bfd4f2]')}>{l || ' '}</span>)}</div>)
  if (!onFill) return drawn
  if ('options' in f) {
    const several = f.kind === 'list'
    return (
      <>
        {drawn}
        <select
          {...name} multiple={several} value={several ? [value].flat() : ([value].flat()[0] ?? '')} onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => {
            // (one at a time where there can't be several: the one that wasn't chosen yet)
            const chosen = [...e.target.selectedOptions].map((o) => o.value), before = [value].flat()
            onFill(!several ? e.target.value : f.several ? chosen : chosen.filter((v) => !before.includes(v)).concat(chosen).slice(0, 1))
          }}
          className={cn(FRAME, 'cursor-pointer appearance-none focus-visible:bg-white/0', several ? 'overflow-auto bg-white' : 'text-transparent')} style={several ? { ...style, color: '#111' } : { fontSize: pt(size) }}
        >
          {f.kind === 'choice' && !f.options.some((o) => o.value === value) && <option value={String(value)} hidden />}
          {f.options.map((o) => <option key={o.value} value={o.value} className="text-black">{o.label}</option>)}
        </select>
      </>
    )
  }
  const field = {
    ...name, value: text, placeholder: f.hint, maxLength: f.maxLen || undefined, spellCheck: false, style: { ...style, padding: look.multiline ? pt(2) : `0 ${pt(2)}`, ...(at ? {} : { color: 'transparent' }) }, onPointerDown: (e: React.PointerEvent) => e.stopPropagation(), onFocus: () => setAt(true),
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onBlur: () => {
      setAt(false)
      setDraft(null)
      if (draft !== null && draft !== [value].flat().join('\n')) onFill(draft)
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.nativeEvent.isComposing || !(e.key === 'Escape' || (e.key === 'Enter' && (!look.multiline || e.ctrlKey)))) return
      e.preventDefault()
      e.stopPropagation()
      e.currentTarget.blur()
    },
  }
  return <>{drawn}{look.multiline ? <textarea {...field} className={cn(FRAME, 'resize-none overflow-auto break-keep [overflow-wrap:anywhere]')} /> : <input {...field} type="text" className={FRAME} />}</>
}
