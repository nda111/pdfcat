// What a page is drawn with, read step by step: to tell how big pictures are on it and which letters are used, and to write it shorter.

export type Token = { /** a number, a name (with its slash), a string as it's written, "<<", "[" and the like, or an operator */ kind: 'number' | 'name' | 'string' | 'mark' | 'op'; text: string }
const SPACE = /[\x00\t\n\f\r ]/, ENDS = /[\x00\t\n\f\r ()<>[\]{}/%]/

/** Null if there's something in it that can't be read for sure (a picture within it: its bytes may look like anything) */
export function tokens(text: string): Token[] | null {
  const out: Token[] = []
  for (let i = 0; i < text.length;) {
    const c = text[i]!
    if (SPACE.test(c)) { i++; continue }
    if (c === '%') { while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i++; continue }
    const from = i
    if (c === '(') {
      let deep = 0
      for (; i < text.length; i++) {
        if (text[i] === '\\') i++
        else if (text[i] === '(') deep++
        else if (text[i] === ')' && !--deep) break
      }
      if (i >= text.length) return null
      out.push({ kind: 'string', text: text.slice(from, ++i) })
    } else if (c === '<' && text[i + 1] !== '<') {
      i = text.indexOf('>', i) + 1
      if (!i) return null
      out.push({ kind: 'string', text: text.slice(from, i).replace(/[\x00\t\n\f\r ]/g, '') })
    } else if (c === '<' || (c === '>' && text[i + 1] === '>')) { out.push({ kind: 'mark', text: c + c }); i += 2 }
    else if (c === '[' || c === ']') { out.push({ kind: 'mark', text: c }); i++ }
    else if (/[>){}]/.test(c)) return null
    else {
      i++
      while (i < text.length && !ENDS.test(text[i]!)) i++
      const word = text.slice(from, i)
      if (word === 'BI' || word === 'ID') return null
      out.push({ kind: c === '/' ? 'name' : /^[+-]?(\d+\.?\d*|\.\d+)$/.test(word) ? 'number' : 'op', text: word })
    }
  }
  return out
}

export type Matrix = [number, number, number, number, number, number]
export const ONE: Matrix = [1, 0, 0, 1, 0, 0]
export const times = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]]
const most = (m: Matrix) => Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]))

type Seen = { /** a picture, or what's drawn as one, and where */ use?: (name: string, at: Matrix) => void; /** text: in which font, as it's written */ show?: (font: string, strings: string[]) => void }
/** Goes through it as it would be drawn; `each` is told of each step, with how much bigger things are drawn just then */
export function walk(all: Token[], start: Matrix, seen: Seen, each?: (op: string, args: Token[], scale: number) => void) {
  let now = start, font = '', args: Token[] = []
  const kept: { now: Matrix; font: string }[] = []
  for (const token of all) {
    if (token.kind !== 'op' || /^(true|false|null)$/.test(token.text)) { args.push(token); continue }
    const op = token.text
    each?.(op, args, most(now))
    if (op === 'q') kept.push({ now, font })
    else if (op === 'Q') ({ now, font } = kept.pop() ?? { now, font })
    else if (op === 'cm' && args.length >= 6) now = times(args.slice(-6).map((a) => Number(a.text)) as Matrix, now)
    else if (op === 'Do') seen.use?.(args.at(-1)?.text ?? '', now)
    else if (op === 'Tf') font = args.at(-2)?.text ?? ''
    else if (op === 'Tj' || op === 'TJ' || op === "'" || op === '"') seen.show?.(font, args.filter((a) => a.kind === 'string').map((a) => a.text))
    args = []
  }
}

const short = (v: number, digits: number) => {
  const text = v.toFixed(Math.max(0, Math.min(8, digits)))
  return (text.includes('.') ? text.replace(/\.?0+$/, '') : text).replace(/^(-?)0\./, '$1.').replace(/^-?0?$/, '0')
}
/** (as many digits as tell: what's multiplied by it may be big) */
const telling = (v: number) => (v ? short(v, Math.max(3, 6 - Math.floor(Math.log10(Math.abs(v))))) : '0')
const PLACES = new Set(['m', 'l', 'c', 'v', 'y', 're', 'Td', 'TD', 'w', 'TL']), COLOURS = new Set(['g', 'G', 'rg', 'RG', 'k', 'K', 'sc', 'SC', 'scn', 'SCN'])

/** The same with as few letters as it takes; places are where they were to some thousandths of a point */
export function shorter(all: Token[], start: Matrix): string {
  const out: string[] = []
  let last = ''
  const put = (text: string) => {
    if (last && !ENDS.test(text[0]!) && !/[\])>]$/.test(last)) out.push(' ')
    out.push(text)
    last = text
  }
  walk(all, start, {}, (op, args, scale) => {
    const digits = Math.max(0, Math.ceil(Math.log10(Math.max(1e-6, scale) * 400)))
    for (const a of args) {
      if (a.kind !== 'number') { put(a.text); continue }
      const v = Number(a.text), now = PLACES.has(op) ? short(v, op[0] === 'T' ? digits + 1 : digits) : COLOURS.has(op) ? short(v, 3) : op === 'TJ' ? short(v, 1) : telling(v)
      // (a line or a box that had a width still has one)
      put((now === '0' && v && (op === 'w' || op === 're')) || now.length >= a.text.length ? a.text : now)
    }
    put(op)
  })
  return out.join('')
}

/** The bytes of a string as it's written */
export function bytesOf(string: string): number[] {
  if (string[0] === '<') return (string.slice(1, -1).match(/..?/g) ?? []).map((h) => parseInt(h.padEnd(2, '0'), 16))
  const out: number[] = [], inner = string.slice(1, -1)
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i]!
    if (c !== '\\') { if (c === '\r') { out.push(10); if (inner[i + 1] === '\n') i++ } else out.push(inner.charCodeAt(i)); continue }
    const next = inner[++i] ?? '', octal = /^[0-7]{1,3}/.exec(inner.slice(i, i + 3))
    if (octal) { out.push(parseInt(octal[0], 8) & 255); i += octal[0].length - 1 }
    else if (next === '\r') { if (inner[i + 1] === '\n') i++ }
    else if (next !== '\n') out.push({ n: 10, r: 13, t: 9, b: 8, f: 12 }[next] ?? next.charCodeAt(0))
  }
  return out
}
