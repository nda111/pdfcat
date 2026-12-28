import { Button } from '@corecat/ui/components/button'
import { Checkbox } from '@corecat/ui/components/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { Input } from '@corecat/ui/components/input'
import { Segmented } from '@corecat/ui/components/segmented'
import { fade } from '@corecat/ui/motion'
import { motion } from 'motion/react'
import { cn } from 'cn'
import { ImageUp, Image as ImageIcon, Keyboard, LockKeyhole, PenLine, RotateCcw, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { toast } from 'sonner'
import { currentLang, t, useLang } from './i18n'
import { pictureFrom, type Picture } from './marks'
import { fetchFont } from './pdf/fonts'
import { add as addSignature, onAccountNow, opened as openedSignature, remove as removeSignature, removeAll as removeSignatures, useSignatures } from './signatures'
import type { VaultKey } from '@corecat/client/vault'
import { askVault, useVaultField, VaultField } from '@corecat/ui/components/vault-dialog'
import { ForgotLink, vaultWords } from './VaultForgot'

/** A data address's bytes, as a Blob (PNG) */
const blobOf = (url: string) => new Blob([Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0))], { type: url.slice(5, url.indexOf(';')) || 'image/png' })
const INKS = ['#111111', '#1b3f9c', '#c3170f'] as const
const FACES = [
  { id: 'pen', file: 'NanumPenScript-Regular', css: 'pdfcat Pen', latin: false }, { id: 'brush', file: 'NanumBrushScript-Regular', css: 'pdfcat Brush', latin: false },
  // (these have no Hangul)
  { id: 'script', file: 'GreatVibes-Regular', css: 'pdfcat Script', latin: true }, { id: 'hand', file: 'DancingScript-Regular', css: 'pdfcat Hand', latin: true },
] as const
const isLatin = (text: string) => /^[\u0000-\u024f\u2018\u2019]*$/.test(text)
type Way = 'draw' | 'type' | 'image'
type Spot = { x: number; y: number; t: number }


/** What's drawn on a canvas, without what's empty around it; null: nothing is */
async function cut(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Picture | null> {
  const pen = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D, { width, height } = canvas, { data } = pen.getImageData(0, 0, width, height)
  let [x0, y0, x1, y1] = [width, height, -1, -1]
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3]! > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = y }
  if (x1 < 0) return null
  const w = x1 - x0 + 9, h = y1 - y0 + 9, out = new OffscreenCanvas(w, h)
  out.getContext('2d')!.drawImage(canvas, 4 - x0, 4 - y0)
  return { blob: await out.convertToBlob({ type: 'image/png' }), width: w, height: h, name: t('sign') }
}
async function urlOf({ blob }: Picture) {
  const reader = new FileReader()
  await new Promise((done) => { reader.onload = done; reader.readAsDataURL(blob) })
  return reader.result as string
}

/** A signature to be put on a page: drawn, written in a hand there is, or a picture of one */
export function SignDialog({ open, onClose, onUse }: { open: boolean; onClose: () => void; onUse: (picture: Picture) => void }) {
  return (
    <Dialog open={open} onOpenChange={(now) => { if (!now) onClose() }}>
      {/* (its top stays where it is as what's in it grows or shrinks: a choice that brings a field doesn't move the rest) */}
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="top-[8vh]! translate-y-0! sm:max-w-lg">
        <DialogHeader><DialogTitle>{t('sign')}</DialogTitle></DialogHeader>
        <Form onClose={onClose} onUse={onUse} />
      </DialogContent>
    </Dialog>
  )
}

function Form({ onClose, onUse }: { onClose: () => void; onUse: (picture: Picture) => void }) {
  const [way, setWay] = useState<Way>('draw'), [ink, setInk] = useState<string>(INKS[0]), kept = useSignatures(), there = kept.list, [keeps, setKeeps] = useState(false), [locks, setLocks] = useState(true)
  const locking = keeps && locks && onAccountNow(), field = useVaultField({ shown: locking }), lang = (useLang(), currentLang())
  const [drawn, setDrawn] = useState(0), [name, setName] = useState(''), [face, setFace] = useState<(typeof FACES)[number]['id']>('pen'), [image, setImage] = useState<Picture | null>(null), [clear, setClear] = useState(true), [tint, setTint] = useState<string | null>(null) /* (an image's: null, as it is) */, [loaded, setLoaded] = useState(false)
  const pad = useRef<HTMLCanvasElement>(null), strokes = useRef<Spot[][]>([]), last = useRef<Spot>(null), picker = useRef<HTMLInputElement>(null), preview = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (way !== 'type') return
    void Promise.all(FACES.map(async (f) => { if (!document.fonts.check(`20px "${f.css}"`, '가A') || ![...document.fonts].some((x) => x.family.replace(/"/g, '') === f.css)) document.fonts.add(await new FontFace(f.css, (await fetchFont(f.file)).bytes as Uint8Array<ArrayBuffer>).load()) })).then(() => setLoaded(true), console.error)
  }, [way])

  const line = useCallback((ul: HTMLUListElement | null) => {
    if (!ul) return
    const along = (e: WheelEvent) => {
      if (e.deltaX || ul.scrollWidth <= ul.clientWidth) return
      e.preventDefault()
      ul.scrollLeft += e.deltaY
    }
    ul.addEventListener('wheel', along, { passive: false })
    return () => ul.removeEventListener('wheel', along)
  }, [])

  /** Thinner where the pen was quick */
  const paint = () => {
    const pen = pad.current?.getContext('2d', { willReadFrequently: true })
    if (!pen) return
    pen.clearRect(0, 0, pad.current!.width, pad.current!.height)
    pen.strokeStyle = pen.fillStyle = ink
    pen.lineCap = pen.lineJoin = 'round'
    for (const s of strokes.current) {
      let wide = 7
      if (s.length === 1) { pen.beginPath(); pen.arc(s[0]!.x, s[0]!.y, 4, 0, 7); pen.fill() }
      for (let i = 1; i < s.length; i++) {
        const a = s[i - 1]!, b = s[i]!, before = s[i - 2] ?? a, quick = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, b.t - a.t)
        wide += (Math.max(2.6, Math.min(8.5, 9 - quick * 1.5)) - wide) * 0.35
        pen.lineWidth = wide
        pen.beginPath()
        pen.moveTo((before.x + a.x) / 2, (before.y + a.y) / 2)
        pen.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2)
        pen.stroke()
      }
    }
  }
  useEffect(paint, [ink, way])
  const faces = FACES.filter((x) => !x.latin || isLatin(name)), hand = faces.find((x) => x.id === face) ?? faces[0]!
  const at = (e: PointerEvent | globalThis.PointerEvent) => { const c = pad.current!, r = c.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height, t: e.timeStamp } }
  function down(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    last.current = at(e)
    strokes.current.push([last.current])
    paint()
    setDrawn((n) => n + 1)
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    // (off the paper, the pen's lifted: a line ends at the edge, and another starts where it comes back)
    const { width, height } = pad.current!, on = (p: Spot) => p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height
    for (const one of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) {
      const from = last.current!, to = at(one)
      last.current = to
      if (on(from) && on(to)) strokes.current.at(-1)!.push(to)
      else if (on(from) !== on(to)) {
        const [inside, outside] = on(from) ? [from, to] : [to, from], part = (a: number, b: number, most: number) => (b < 0 ? a / (a - b) : b > most ? (most - a) / (b - a) : 1), far = Math.min(part(inside.x, outside.x, width), part(inside.y, outside.y, height))
        const edge = { x: inside.x + (outside.x - inside.x) * far, y: inside.y + (outside.y - inside.y) * far, t: to.t }
        if (on(from)) strokes.current.at(-1)!.push(edge)
        else strokes.current.push([{ ...edge, t: from.t }, to])
      }
    }
    paint()
  }
  async function written(): Promise<Picture | null> {
    const canvas = new OffscreenCanvas(1800, 420), pen = canvas.getContext('2d', { willReadFrequently: true })!, { css } = hand
    let size = 260
    do pen.font = `${size}px "${css}"`; while (pen.measureText(name).width > 1700 && (size -= 10) > 20)
    pen.fillStyle = ink
    pen.textBaseline = 'middle'
    pen.fillText(name, 40, 215)
    return cut(canvas)
  }
  /** Paper taken off a picture of one: the lighter, the more it's seen through */
  async function inked(from: Picture): Promise<Picture | null> {
    const bitmap = await createImageBitmap(from.blob), scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height)), canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale))), pen = canvas.getContext('2d', { willReadFrequently: true })!
    pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    /** Its ink in the colour chosen, if one is (how see-through each part is, kept), without what's empty around it */
    const done = async () => {
      if (tint) { pen.globalCompositeOperation = 'source-in'; pen.fillStyle = tint; pen.fillRect(0, 0, canvas.width, canvas.height); pen.globalCompositeOperation = 'source-over' }
      return cut(canvas)
    }
    if (!clear) return tint ? done() : { ...from, name: t('sign') }
    const all = pen.getImageData(0, 0, canvas.width, canvas.height), { data } = all, light = (i: number) => 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!
    // (the paper, by the pixels that are seen: one see-through already (a signature as a PNG) has no paper to take off, and its
    //  see-through pixels, black as they are underneath, aren't paper; nor is there any on a dark one)
    const some = Array.from({ length: 4000 }, (_, k) => Math.floor((k / 4000) * (data.length / 4)) * 4), seen = some.filter((i) => data[i + 3]! > 200)
    const tones = seen.map(light).sort((a, b) => a - b), paper = tones[Math.floor(tones.length * 0.75)] ?? 0
    if (seen.length < some.length * 0.98 || paper < 60) return done()
    for (let i = 0; i < data.length; i += 4) data[i + 3] = Math.min(data[i + 3]!, 255 * Math.max(0, Math.min(1, (paper * 0.9 - light(i)) / (paper * 0.35))))
    pen.putImageData(all, 0, 0)
    // (nothing left of it, too faint for its paper to be told from it: as it was, rather than nothing)
    const made = await done()
    if (made) return made
    pen.clearRect(0, 0, canvas.width, canvas.height)
    pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return done()
  }
  useEffect(() => {
    if (way !== 'image' || !image) return
    let gone = false
    void inked(image).then(async (p) => {
      const canvas = preview.current
      if (gone || !p || !canvas) return
      const bitmap = await createImageBitmap(p.blob), pen = canvas.getContext('2d')!, scale = Math.min(canvas.width / bitmap.width, canvas.height / bitmap.height) * 0.9
      pen.clearRect(0, 0, canvas.width, canvas.height)
      pen.drawImage(bitmap, (canvas.width - bitmap.width * scale) / 2, (canvas.height - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale)
    }).catch(console.error)
    return () => { gone = true }
  }, [way, image, clear, tint])

  const ready = way === 'draw' ? drawn > 0 : way === 'type' ? !!name.trim() && loaded : !!image
  async function use() {
    const made = way === 'draw' ? await cut(pad.current!) : way === 'type' ? await written() : await inked(image!)
    if (!made) return void toast.info(t('signEmpty'))
    // (kept on the account, locked with the vault: its password given here, the vault made with it the first time)
    let key: VaultKey | undefined
    if (keeps && locking) {
      const got = await field.key() // (null: what's wrong said under the field)
      if (!got) return
      key = got
    }
    if (keeps && !(await addSignature(await urlOf(made), key))) toast.warning(t('signNotKept'))
    onUse(made)
  }
  async function again(id: string, url: string, locked: boolean) {
    // (a locked one: the vault's password asked, each time it's used)
    if (locked) {
      const key = await askVault()
      if (!key) return
      try { url = await openedSignature(id, key) } catch { return void toast.error(t('vaultFailed')) }
    }
    // (from its data address as it is: the page may not fetch one (its Content-Security-Policy's connect-src))
    const blob = blobOf(url), { width, height } = await createImageBitmap(blob)
    onUse({ blob, width, height, name: t('sign') })
  }
  const paper = 'relative h-44 w-full rounded-lg border bg-white'
  return (
    <form className="flex min-w-0 flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (ready) void use() }}>
      <div className="flex items-center justify-between gap-3">
        <Segmented label={t('signWay')} value={way} onChange={setWay} options={[{ value: 'draw', label: t('signDraw'), icon: PenLine }, { value: 'type', label: t('signType'), icon: Keyboard }, { value: 'image', label: t('signImage'), icon: ImageIcon }]} />
        {way === 'image' && (
          <div role="radiogroup" aria-label={t('markColor')} className="flex items-center gap-2">
            <button type="button" role="radio" aria-checked={!tint} aria-label={t('signAsIs')} title={t('signAsIs')} onClick={() => setTint(null)} className={cn('ease-out-soft grid size-5 place-items-center rounded-full border bg-[conic-gradient(#111,#1b3f9c,#c3170f,#e8a400,#111)] ring-offset-2 ring-offset-[var(--background)] transition-[box-shadow,scale] duration-200 outline-none hover:scale-110', !tint && 'ring-primary ring-2')} />
            {INKS.map((c) => <button key={c} type="button" role="radio" aria-checked={tint === c} aria-label={c} onClick={() => setTint(c)} className={cn('ease-out-soft size-5 rounded-full ring-offset-2 ring-offset-[var(--background)] transition-[box-shadow,scale] duration-200 outline-none hover:scale-110', tint === c && 'ring-primary ring-2')} style={{ background: c }} />)}
          </div>
        )}
        {way !== 'image' && <div role="radiogroup" aria-label={t('markColor')} className="flex gap-2">{INKS.map((c) => <button key={c} type="button" role="radio" aria-checked={ink === c} aria-label={c} onClick={() => setInk(c)} className={cn('ease-out-soft size-5 rounded-full ring-offset-2 ring-offset-[var(--background)] transition-[box-shadow,scale] duration-200 outline-none hover:scale-110', ink === c && 'ring-primary ring-2')} style={{ background: c }} />)}</div>}
      </div>
      <motion.div key={way} variants={fade} initial="hidden" animate="shown" className="flex flex-col gap-3">
        {way === 'draw' ? (
          <div className={paper}>
            <canvas ref={pad} width={1440} height={528} data-pad aria-label={t('signDraw')} className="size-full cursor-crosshair touch-none" onPointerDown={down} onPointerMove={move} />
            <span aria-hidden className="pointer-events-none absolute inset-x-8 bottom-9 border-b border-dashed border-black/20" />
            <Button type="button" variant="ghost" size="icon-xs" className="absolute top-2 right-2 text-black/60 hover:bg-black/5 hover:text-black" aria-label={t('signAgain')} title={t('signAgain')} disabled={!drawn} onClick={() => { strokes.current = []; setDrawn(0); paint() }}><RotateCcw /></Button>
          </div>
        ) : way === 'type' ? (
          <>
            <Input autoFocus aria-label={t('signName')} placeholder={t('signName')} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            <div role="radiogroup" aria-label={t('signHand')} className="grid grid-cols-2 gap-2">
              {faces.map((f) => <button key={f.id} type="button" role="radio" aria-checked={hand.id === f.id} aria-label={t(`signHand_${f.id}`)} onClick={() => setFace(f.id)} className={cn(' flex h-24 items-center justify-center overflow-hidden rounded-lg border bg-white whitespace-nowrap [container-type:inline-size] transition-[border-color,box-shadow,opacity] duration-200 outline-none ', hand.id === f.id && 'border-primary shadow-[0_0_0_1px_var(--primary)]', !loaded && 'opacity-0')} style={{ fontFamily:`"${f.css}"`, color: ink, fontSize: `min(3rem, ${(84 / Math.max(1, [...(name || t('signName'))].reduce((w, c) => w + (isLatin(c) ? 0.52 : 0.85), 0))).toFixed(1)}cqw)` }}>{name || t('signName')}</button>)}
            </div>
          </>
        ) : (
          <>
            <input ref={picker} type="file" hidden data-sign-file accept="image/png,image/jpeg,image/svg+xml,image/webp" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pictureFrom(f).then(setImage, () => toast.error(t('watermarkImageFailed', { name: f.name }))) }} />
            <button type="button" className={cn(paper, 'hover:border-primary/60 grid place-items-center transition-colors duration-200 outline-none')} aria-label={t('signImageChoose')} onClick={() => picker.current!.click()}>
              {image ? <canvas ref={preview} width={1440} height={528} className="absolute inset-0 size-full" /> : <span className="flex items-center gap-2 text-sm text-black/60"><ImageUp className="size-4" /> {t('signImageChoose')}</span>}
            </button>
            <label className="flex cursor-pointer items-center gap-2 text-sm"><Checkbox checked={clear} onCheckedChange={(on) => setClear(on === true)} /> {t('signClear')}</label>
          </>
        )}
      </motion.div>
      {there.length > 0 && (
        <div className="flex flex-col gap-2 border-t pt-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-muted-foreground flex items-center gap-2 text-xs">{t(onAccountNow() ? 'signKeptAccount' : 'signKept')}{there.some((s) => s.locked) && <ForgotLink />}</p>
            <Button type="button" variant="ghost" size="xs" className="text-muted-foreground" onClick={() => removeSignatures()}><Trash2 /> {t('signForgetAll')}</Button>
          </div>
          {/* (as many as there are, in a line that's scrolled; the wheel goes along it) */}
          <ul ref={line} data-kept className="-mx-1 flex gap-2 overflow-x-auto overflow-y-hidden px-1 pt-2 pb-1.5 [scrollbar-color:color-mix(in_srgb,var(--muted-foreground)_40%,transparent)_transparent] [scrollbar-width:thin]">
            {there.map(({ id, url, locked }) => (
              <li key={id} data-locked={locked || undefined} className="group/kept relative shrink-0">
                {locked && <LockKeyhole aria-label={t('signLockedOne')} className="text-muted-foreground bg-background absolute bottom-1 left-1 z-1 size-3.5 rounded-sm p-px" />}
                <button type="button" aria-label={t('signUse')} title={t('signUse')} onClick={() => void again(id, url, locked)} className="hover:border-primary/60 block h-14 w-26 overflow-hidden rounded-md border bg-white p-1.5 transition-colors duration-200 outline-none"><img src={url} alt="" className="block size-full object-contain" /></button>
                <Button type="button" variant="secondary" size="icon-xs" className="absolute -top-2 -right-2 size-5 rounded-full opacity-0 shadow-sm transition-opacity duration-200 group-hover/kept:opacity-100 focus-visible:opacity-100" aria-label={t('signForget')} title={t('signForget')} onClick={() => removeSignature(id)}><X /></Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <label className="flex cursor-pointer items-center gap-2 text-sm"><Checkbox checked={keeps} onCheckedChange={(on) => setKeeps(on === true)} /> {t(onAccountNow() ? 'signKeepAccount' : 'signKeep')}</label>
        {/* (on the account: locked with the vault, or not, as chosen each time) */}
        {keeps && onAccountNow() && <label className="flex cursor-pointer items-center gap-2 text-sm"><Checkbox id="sign-lock" checked={locks} onCheckedChange={(on) => setLocks(on === true)} /> <LockKeyhole className="size-3.5" /> {t('signLock')}</label>}
      </div>
      {/* (locking it: the vault's password, here; made with it the first time, typed twice) */}
      <VaultField field={field} lang={lang} words={vaultWords(lang, 'sign')} id="sign-vault" />
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button><Button disabled={!ready}>{t('signPlace')}</Button></DialogFooter>
    </form>
  )
}
