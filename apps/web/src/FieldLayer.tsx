import { ChoiceMenu } from '@corecat/ui/components/choice-menu'
import { cn } from 'cn'
import { ChevronDown, Signature } from 'lucide-react'
import { useEffect, useState, type CSSProperties } from 'react'
import type { Page } from './documents'
import { FIELD_INK, ROUND, setIn, type FieldValue } from './form'
import { t } from './i18n'
import { cssFamily, loadFor, textWidth } from './marks'
import { LEADING } from './markup'
import type { Field } from './pdf/fields'
import { signedIn, useMarksInFiles } from './pdf/marked'
import type { Source } from './pdf/source'

/**
 * A page's form fields, over its drawing: what's filled in is drawn here (the drawing is without those), the rest is as it's drawn there
 * until it's written in. `onFill`: they can be.
 */
export function FieldLayer({ page, source, fields, onFill, onSign }: { page: Page; source: Source; fields: Field[]; onFill?: (name: string, value: FieldValue) => void; /** a place for a signature is clicked */ onSign?: (field: Field) => void }) {
  const size = source.sizes[page.index]!, filled = page.fields ?? {}, shown = fields.filter((f) => f.made || f.name in filled || (onFill && !f.readOnly))
  useMarksInFiles()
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
          <div key={f.id} className="absolute" style={{ ...(f.made ? box : { left: `${left * 100}%`, top: `${top * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` }), borderRadius: f.kind === 'radio' ? 9999 : pt(Math.min(ROUND, f.width / 4, f.height / 4)) }}>
            {changed && (f.behind || f.edge) && <span aria-hidden className={cn('absolute inset-0', f.made && 'rounded-[inherit]', f.kind === 'radio' && 'm-auto aspect-square max-h-full max-w-full rounded-full')} style={{ background: f.behind, ...(f.edge && f.edgeWidth && { border: `${pt(f.edgeWidth)} solid ${f.edge}` }) }} />}
            {f.kind === 'sign' ? onFill && onSign && (signedIn(page, f.part) ? (
              // (signed: twice, it's signed anew)
              <button type="button" aria-label={t('signAnew', { name: f.name })} title={t('signAnewText')} data-signed={f.name} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={() => onSign(f)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSign(f) } }} className={cn(FRAME, 'cursor-pointer bg-transparent shadow-none focus-visible:bg-transparent')} />
            ) : (
              <button type="button" aria-label={f.name} data-field={f.name} onPointerDown={(e) => e.stopPropagation()} onClick={() => onSign(f)} className={cn(FRAME, 'flex cursor-pointer items-center justify-center gap-[.4em] font-medium text-[#d31510]')} style={{ fontSize: pt(Math.max(6, Math.min(12, field.height * 0.3))) }}><Signature className="size-[1.4em]" /> {t('signHere')}</button>
            )) : <One field={field as Exclude<Field, { kind: 'sign' }>} value={filled[f.name] ?? f.value} changed={changed} pt={pt} onFill={f.readOnly || !onFill ? undefined : (v) => onFill(f.name, v)} />}
          </div>
        )
      })}
    </div>
  )
}

// (in the app's look, on paper, which is light in a dark window too)
const FRAME = 'placeholder:text-black/35 pointer-events-auto absolute inset-0 size-full rounded-[inherit] border-0 bg-[#d31510]/5 outline-none transition-[background-color,box-shadow] duration-200 ease-out-soft shadow-[inset_0_0_0_1px_rgb(211_21_16/.22)] hover:bg-[#d31510]/9 hover:shadow-[inset_0_0_0_1px_rgb(211_21_16/.45)] focus-visible:bg-white focus-visible:shadow-[inset_0_0_0_1px_#d31510,0_0_0_3px_rgb(211_21_16/.18)]'
type OneProps = { value: FieldValue; changed: boolean; pt: (n: number) => string; onFill?: (value: FieldValue) => void }

function One({ field: f, value, changed, pt, onFill }: OneProps & { field: Exclude<Field, { kind: 'sign' }> }) {
  // (kept as it's typed, done when it's left: one step)
  const [draft, setDraft] = useState<string | null>(null), [at, setAt] = useState(false), name = { 'aria-label': f.name, 'data-field': f.name, required: f.required }
  if ('on' in f) {
    const on = value === f.on
    return (
      <>
        {/* (one made here is as it will be in the file; another's has a tick as files do) */}
        {changed && (f.made || on) && (
          <svg viewBox="0 0 20 20" aria-hidden className={cn('absolute inset-0 m-auto h-full transition-[opacity,scale] duration-200 ease-[cubic-bezier(.34,1.56,.64,1)]', !on && 'scale-50 opacity-0')} style={{ maxWidth: '100%' }}>
            {f.made && (f.kind === 'radio' ? <circle cx="10" cy="10" r="10" fill={f.color ?? FIELD_INK} /> : <rect width="20" height="20" rx={(20 * Math.min(ROUND, f.width / 4)) / Math.max(1, f.width)} fill={f.color ?? FIELD_INK} />)}
            {f.kind === 'radio' ? <circle cx="10" cy="10" r={f.made ? 3.8 : 5} fill={f.made ? '#fff' : '#111'} /> : <path d="m4 10.5 4 4.2 8-9.4" fill="none" stroke={f.made ? '#fff' : '#111'} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />}
          </svg>
        )}
        {onFill && <input {...name} type={f.kind === 'radio' ? 'radio' : 'checkbox'} checked={on} onPointerDown={(e) => e.stopPropagation()} onChange={() => onFill(on ? 'Off' : f.on)} className={cn(FRAME, 'm-0 cursor-pointer appearance-none focus-visible:bg-transparent', f.made && on && 'bg-transparent hover:bg-white/15')} />}
      </>
    )
  }
  const text = draft ?? [value].flat().join('\n'), look = { size: f.size, multiline: f.kind === 'text' ? f.multiline : f.kind === 'list', comb: f.kind === 'text' && f.comb, maxLen: f.kind === 'text' ? f.maxLen : 0 }
  const said = f.kind === 'text' ? text : (f.kind === 'list' ? f.options.map((o) => o.value) : [value].flat()).map((v) => f.options.find((o) => o.value === v)?.label ?? v).join('\n'), { size, lines } = setIn(said, look, f.width, f.height, textWidth)
  const style: CSSProperties = { fontSize: pt(size), lineHeight: LEADING, fontFamily: `"${cssFamily(said)}", Arial, sans-serif`, color: f.color, textAlign: f.kind === 'text' ? f.align : 'left', fontKerning: 'none' }
  const drawn = changed && !at && (look.comb && look.maxLen
    ? <div aria-hidden data-filled className="absolute inset-0 flex items-center" style={style}>{[...lines[0]!].map((c, i) => <span key={i} className="text-center" style={{ width: `${100 / look.maxLen}%` }}>{c}</span>)}</div>
    : <div aria-hidden data-filled className={cn('absolute inset-0 flex flex-col overflow-hidden whitespace-pre', !look.multiline && 'justify-center')} style={{ ...style, padding: look.multiline ? pt(2) : `0 ${pt(2)}` }}>{lines.map((l, i) => <span key={i} className={cn(f.kind === 'list' && [value].flat().includes(f.options[i]?.value ?? '') && 'bg-[#fbe0de]')}>{l || ' '}</span>)}</div>)
  if (!onFill) return drawn
  if ('options' in f) {
    const held = [value].flat()
    if (f.kind === 'choice') return (
      <>
        {drawn}
        <ChoiceMenu label={f.name} value={held[0] ?? ''} options={f.options} onChange={onFill}>
          <button type="button" aria-label={f.name} data-field={f.name} data-value={held[0] ?? ''} className={cn(FRAME, 'flex cursor-pointer items-center justify-end focus-visible:bg-transparent')} style={{ paddingRight: pt(4) }}>
            <ChevronDown aria-hidden className="shrink-0 text-[#d31510]/70" style={{ width: pt(Math.min(10, f.height * 0.6)), height: pt(Math.min(10, f.height * 0.6)) }} />
          </button>
        </ChoiceMenu>
      </>
    )
    // (one at a time, or several)
    const choose = (v: string) => onFill(f.several ? (held.includes(v) ? held.filter((o) => o !== v) : f.options.map((o) => o.value).filter((o) => o === v || held.includes(o))) : [v])
    return (
      <div role="listbox" aria-label={f.name} data-field={f.name} aria-multiselectable={f.several} onPointerDown={(e) => e.stopPropagation()} className={cn(FRAME, 'overflow-auto bg-white hover:bg-white [scrollbar-width:thin]')} style={{ ...style, color: f.color, padding: `${pt(2)} 0` }}>
        {f.options.map((o) => (
          <button
            key={o.value} type="button" role="option" aria-selected={held.includes(o.value)} onClick={() => choose(o.value)} style={{ padding: `0 ${pt(2)}`, lineHeight: LEADING }}
            className="block w-full cursor-pointer overflow-hidden text-left whitespace-pre transition-colors duration-150 outline-none hover:bg-[#d31510]/6 focus-visible:bg-[#d31510]/12 aria-selected:bg-[#fbe0de]"
          >
            {o.label}
          </button>
        ))}
      </div>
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
