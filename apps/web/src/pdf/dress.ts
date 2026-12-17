// Has a page written in fonts whose letters can be put into a PDF (see fonts.ts), each in place of the one asked for. What's
// written by style sheets alone (numbers before a list's items) is written out first, as any other text.
import { bare, FAMILIES, fetchFont, fileOf, readFont, subset, type FamilyId, type Letters } from './fonts'

/** A font as it's used in the page: only the letters there are in it */
export type Face = { id: number; name: string; /** as styles call it */ css: string; bytes: Uint8Array; letters: Letters; /** it has no slanted letters: they're upright ones aslant */ slants: boolean }
/** What a piece of text is written with: the first of them that has the letter */
export type Written = { faces: Face[]; text: (raw: string) => string; kerned: boolean; /** small letters are written as capitals, smaller */ caps: boolean }
export type Dressed = { faces: Face[]; of: (holder: Element) => Written | null; /** Has a new element written as one there is */ as: (like: Element, holder: Element) => void }

const SERIF = /times|cambria|caladea|georgia|garamond|palatino|antiqua|constantia|century(?! gothic)|bodoni|didot|baskerville|minion|roman|tinos|latin modern|cmu serif|(^| )serif|batang|바탕|myeongjo|명조|궁서|gungsu|mincho|明朝|song|sun$|宋|ming|明/i
const KOREAN = /malgun|맑은|gulim|굴림|dotum|돋움|batang|바탕|nanum|나눔|myeongjo|명조|궁서|gungsu|noto (sans|serif) (kr|cjk|sc|tc|jp)|source han|pretendard|apple ?(sd|myungjo)|고딕|(ms p?|yu |hy.*)gothic|meiryo|mincho|yahei|simhei|simsun|song|宋|黑|[가-힣ぁ-ヿ一-鿿]/i
/** (whatever the computer has for it: names after that don't count) */
const GENERIC = /^(serif|sans-serif|monospace|system-ui|cursive|fantasy|math|ui-\w+(-\w+)?)$/
/** The font in place of one */
function standIn(name: string): FamilyId {
  const serif = SERIF.test(name) && !/sans/i.test(name)
  if (/courier|consol|mono|menlo|monaco|cousine|typewriter|d2coding|\bcode\b/i.test(name)) return 'cousine'
  if (KOREAN.test(name)) return serif ? 'myeongjo' : 'korean'
  if (/cambria|caladea/i.test(name)) return 'caladea'
  if (serif) return 'tinos'
  return /calibri|carlito|aptos|candara|corbel/i.test(name) ? 'carlito' : 'arimo'
}
const named = (stack: string) => [...stack.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^,\s][^,]*)/g)].map((m) => (m[1] ?? m[2] ?? m[3]!).replace(/\\(.)/g, '$1').trim())

// Fonts of signs, which have those in the places of letters: the same signs as they're written elsewhere
const pairs = (from: string, to: string) => new Map([...from].map((c, i) => [c.charCodeAt(0), [...to][i]!]))
const SIGNS: [RegExp, Map<number, string>][] = [
  [/wingdings(?! ?[23])/i, pairs('lnqruvwp§¨Øüûþýoàßáâè¡«¶xmJ(*F@~', '●■❑❒◆❖⬥❐▪◻➢✓✗☑☒□→←↑↓➔○★☆⌧❍☺☎✉☞🖎⌘')],
  [/^symbol/i, pairs('·abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ³£¹±´¥®¬«ÞÛåÖ¶ÎÇÈ"$»º¸òÑÅÄ°', '•αβχδεφγηιϕκλμνοπθρστυϖωξψζΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ≥≤≠±×∞→←↔⇒⇔∑√∂∈∩∪∀∃≈≡÷∫∇⊕⊗°')],
]

/** Characters that aren't a letter each by themselves: joined, put over others, written from the right, or pictures */
const JOINED = /[\p{M}\p{Emoji_Presentation}‌-‏‪-‮⁦-⁩︀-️]|\p{Script=Hebrew}|\p{Script=Arabic}|\p{Script=Syriac}|\p{Script=Thaana}|[ऀ-႟ក-៿ᄀ-ᇿ]/u
export const isPlain = (word: string) => !JOINED.test(word)

export async function dress(page: Document, kerned: boolean): Promise<Dressed> {
  const view = page.defaultView!
  writeOut(page)
  const sheet = page.head.appendChild(page.createElement('style'))
  // (letters are then as far apart as their font says, at any size)
  sheet.textContent = `* { text-rendering: geometricPrecision !important; font-variant-ligatures: none !important; ${kerned ? '' : 'font-kerning: none !important'} }`

  // Fonts that came in the file
  const own = new Map<string, { bold: boolean; italic: boolean; bytes: Uint8Array; letters: Letters }[]>(), closed = new Set<string>()
  for (const face of page.fonts) closed.add(named(face.family)[0]!.toLowerCase())
  // (one at another site isn't fetched, and its rules can't be asked for)
  const rulesOf = (sheet: CSSStyleSheet) => { try { return [...sheet.cssRules] } catch { return [] } }
  for (const rule of [...page.styleSheets].flatMap(rulesOf)) {
    if (rule.constructor.name !== 'CSSFontFaceRule') continue
    const { style } = rule as CSSFontFaceRule, data = /url\(["']?data:[^,]*;base64,([^"')]+)/.exec(style.getPropertyValue('src'))?.[1], name = named(style.getPropertyValue('font-family'))[0]?.toLowerCase()
    if (!data || !name) continue
    try {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), letters = readFont(bytes)
      if (letters.truetype) own.set(name, [...(own.get(name) ?? []), { bold: /bold|[6-9]00/.test(style.getPropertyValue('font-weight')), italic: /italic|oblique/.test(style.getPropertyValue('font-style')), bytes, letters }])
    } catch { /* packed, or damaged: what's written in it is drawn as it is */ }
  }

  // What's written, and in what
  type Style = { wanted: Wanted[]; text: Written['text']; kerned: boolean; caps: boolean; serif: boolean; /** Korean has serifs too (Office leaves it without them unless told) */ myeongjo: boolean; bold: boolean; italic: boolean }
  type Wanted = { name: string; italic: boolean; slants: boolean; heavy: boolean; heights?: [number, number, number]; /** (fetched only once it's needed) */ font: () => Promise<{ bytes: Uint8Array; letters: Letters }>; characters: Set<number> }
  const wanted = new Map<string, Wanted>(), styles = new Map<string, Style | null>(), holders = new Map<Element, Style>()
  const want = (family: FamilyId, bold: boolean, italic: boolean) => {
    const { italics, heights } = FAMILIES[family] as { italics: boolean; heights?: [number, number, number] }, name = fileOf(family, bold, italic), key = `${name}${italic && !italics ? ' aslant' : ''}`
    if (!wanted.has(key)) wanted.set(key, { name, italic: italic && italics, slants: italic && !italics, heavy: family === 'korean' || family === 'myeongjo', heights, font: () => fetchFont(name), characters: new Set() })
    return wanted.get(key)!
  }
  const styleOf = (holder: Element): Style | null => {
    const look = view.getComputedStyle(holder), key = [look.fontFamily, look.fontWeight, look.fontStyle, look.textTransform, look.fontKerning, look.fontVariantCaps, look.fontFeatureSettings, look.fontStretch].join('|')
    const there = styles.get(key)
    if (there !== undefined) return there
    const all = named(look.fontFamily), end = all.findIndex((name) => GENERIC.test(name)), names = end < 0 ? all : all.slice(0, end + 1), bold = Number(look.fontWeight) >= 600, italic = look.fontStyle !== 'normal', first = names[0]?.toLowerCase() ?? ''
    let style: Style | null = null
    const caps = look.fontVariantCaps === 'small-caps'
    if ((caps || look.fontVariantCaps === 'normal') && look.fontFeatureSettings === 'normal' && look.fontStretch === '100%' && !(closed.has(first) && !own.has(first))) {
      const list: Wanted[] = [], add = (w: Wanted) => { if (!list.includes(w)) list.push(w) }
      for (const name of names) {
        const mine = own.get(name.toLowerCase()), best = mine?.find((f) => f.bold === bold && f.italic === italic)
        if (best) {
          const id = `${name} ${bold} ${italic}`
          if (!wanted.has(id)) wanted.set(id, { name: name.replace(/[^\w-]/g, '') || 'Font', italic, slants: false, heavy: false, font: () => Promise.resolve(best), characters: new Set() })
          add(wanted.get(id)!)
        } else if (!SIGNS.some(([signs]) => signs.test(name))) add(want(standIn(name), bold, italic))
      }
      const turn = look.textTransform
      style = {
        wanted: list, bold, italic, caps, serif: SERIF.test(first) && !/sans/i.test(first), myeongjo: names.some((name) => name === 'serif' || standIn(name) === 'myeongjo'), kerned: kerned && look.fontKerning !== 'none',
        text: turn === 'uppercase' || (caps && turn === 'none') ? (s) => s.toUpperCase() : turn === 'lowercase' ? (s) => s.toLowerCase() : turn === 'capitalize' ? (s) => s.replace(/(^|\s)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : (s) => s,
      }
      if (!list.length) add(want('arimo', bold, italic))
    }
    styles.set(key, style)
    return style
  }
  const walk = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT)
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const holder = node.parentElement!
    if (!node.nodeValue!.trim() || holder.closest('style, script, title, math, textarea')) continue
    const style = styleOf(holder)
    if (!style) continue
    const signs = SIGNS.find(([name]) => name.test(named(view.getComputedStyle(holder).fontFamily)[0] ?? ''))?.[1]
    if (signs) {
      const read = [...node.nodeValue!].map((c) => (/\s/.test(c) ? c : signs.get(c.charCodeAt(0) >= 0xf000 && c.charCodeAt(0) < 0xf100 ? c.charCodeAt(0) - 0xf000 : c.charCodeAt(0))))
      if (read.includes(undefined)) continue // (a sign not known here: drawn as it is, if this computer has it)
      node.nodeValue = read.join('')
    }
    holders.set(holder, style)
    style.wanted[0]!.characters.add(0x20) // (how high its lines are is the first one's to say)
    for (const c of style.text(node.nodeValue!)) if (!/\s/.test(c) && isPlain(c)) {
      const code = c.codePointAt(0)!
      const [first, ...others] = style.wanted as [Wanted, ...Wanted[]], latin = code < 0x2e80
      // (whatever the font asked for hasn't got: from the others it names, then from ours; a big one is fetched for a sign only if no other has it)
      const families: FamilyId[] = latin ? [style.serif ? 'tinos' : 'arimo', 'symbols', 'korean'] : code > 0xffff ? ['symbols'] : [style.myeongjo ? 'myeongjo' : 'korean', 'korean']
      const tried = [() => first, ...others.filter((w) => !latin || !w.heavy).map((w) => () => w), ...families.map((family) => () => want(family, style.bold, style.italic))]
      for (const next of tried) {
        const w = next()
        if (!w.characters.has(code) && !(await w.font()).letters.glyphs.has(code)) continue
        w.characters.add(code)
        if (!style.wanted.includes(w)) style.wanted.push(w)
        break
      }
    }
  }

  // Those fonts with those letters alone, for the page as for the PDF
  const faces = new Map<Wanted, Face>(), rules: string[] = []
  for (const w of wanted.values()) {
    if (!w.characters.size) continue
    const whole = await w.font(), bytes = await subset(whole.bytes, w.characters.add(0x20)), letters = readFont(bytes), css = `pdfcat-${faces.size}`, [ascent, descent, gap] = w.heights ?? [whole.letters.ascent, whole.letters.descent, whole.letters.gap]
    Object.assign(letters, { ascent, descent, gap })
    faces.set(w, { id: faces.size, name: w.name, css, bytes: bare(bytes), letters, slants: w.slants })
    const percent = (n: number) => `${(n * 100).toFixed(2)}%`
    rules.push(`@font-face { font-family: ${css}; font-weight: 1 1000; font-style: ${w.italic ? 'italic' : 'normal'}; src: url(data:font/ttf;base64,${base64(bytes)}); ascent-override: ${percent(ascent)}; descent-override: ${percent(descent)}; line-gap-override: ${percent(gap)} }`)
  }
  sheet.textContent += rules.join('\n')
  const ofStyle = new Map<Style, Written>()
  for (const [holder, style] of holders) {
    if (!ofStyle.has(style)) ofStyle.set(style, { faces: style.wanted.flatMap((w) => faces.get(w) ?? []), text: style.text, kerned: style.kerned, caps: style.caps })
    ;(holder as HTMLElement).style.setProperty('font-family', `${ofStyle.get(style)!.faces.map((f) => f.css).join(', ')}, ${view.getComputedStyle(holder).fontFamily}`, 'important')
  }
  await Promise.all([...faces.values()].flatMap((f) => [page.fonts.load(`16px ${f.css}`), page.fonts.load(`italic 16px ${f.css}`)]))
  return {
    faces: [...faces.values()],
    of: (holder) => (holders.has(holder) ? ofStyle.get(holders.get(holder)!)! : null),
    as: (like, holder) => {
      if (holders.has(like)) holders.set(holder, holders.get(like)!)
      ;(holder as HTMLElement).style.setProperty('font-family', (like as HTMLElement).style.fontFamily, 'important')
    },
  }
}

function base64(bytes: Uint8Array) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

// ---- numbers before items, and the like

const roman = (n: number) => [['m', 1000], ['cm', 900], ['d', 500], ['cd', 400], ['c', 100], ['xc', 90], ['l', 50], ['xl', 40], ['x', 10], ['ix', 9], ['v', 5], ['iv', 4], ['i', 1]].reduce((out, [s, v]) => {
  while (n >= (v as number)) {
    out += s
    n -= v as number
  }
  return out
}, '')
const inLetters = (n: number, letters: string): string => (n > 0 ? inLetters(Math.floor((n - 1) / letters.length), letters) + letters[(n - 1) % letters.length]! : '')
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz'
/** A number as a list writes it; null: in a way not known here */
function numbered(n: number, way: string): string | null {
  switch (way) {
    case 'decimal': return String(n)
    case 'decimal-leading-zero': return String(n).padStart(2, '0')
    case 'lower-alpha': case 'lower-latin': return n > 0 ? inLetters(n, ALPHABET) : String(n)
    case 'upper-alpha': case 'upper-latin': return n > 0 ? inLetters(n, ALPHABET).toUpperCase() : String(n)
    case 'lower-roman': return n > 0 && n < 4000 ? roman(n) : String(n)
    case 'upper-roman': return n > 0 && n < 4000 ? roman(n).toUpperCase() : String(n)
    case 'hangul': return n > 0 ? inLetters(n, '가나다라마바사아자차카타파하') : String(n)
    case 'hangul-consonant': return n > 0 ? inLetters(n, 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ') : String(n)
    case 'none': return ''
    case 'disc': return '•'
    default: return null
  }
}

const COPIED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing', 'text-transform', 'text-decoration', 'vertical-align', 'white-space', 'text-indent', 'line-height', 'opacity', 'background-color', 'direction',
  ...['top', 'right', 'bottom', 'left'].flatMap((s) => [`margin-${s}`, `padding-${s}`])]

function writeOut(page: Document) {
  const view = page.defaultView!, counters = new Map<string, number[]>()
  const todo: (() => void)[] = []
  const changes = (value: string) => [...value.matchAll(/([^\s\d][^\s]*)\s+(-?\d+)/g)].map((m): [string, number] => [m[1]!, Number(m[2])])
  const count = (look: CSSStyleDeclaration, opened: string[]) => {
    if (look.counterReset !== 'none') for (const [name, n] of changes(look.counterReset)) {
      counters.set(name, [...(counters.get(name) ?? []), n])
      opened.push(name)
    }
    const set = (name: string, to: (now: number) => number) => {
      const scopes = counters.get(name) ?? []
      if (!scopes.length) {
        counters.set(name, scopes)
        scopes.push(0)
      }
      scopes[scopes.length - 1] = to(scopes.at(-1)!)
    }
    if (look.counterIncrement !== 'none') for (const [name, n] of changes(look.counterIncrement)) set(name, (now) => now + n)
    if (look.counterSet !== 'none') for (const [name, n] of changes(look.counterSet)) set(name, () => n)
  }
  /** What a `content` comes to; null: not just text */
  const written = (content: string): string | null => {
    let text = ''
    for (const m of content.matchAll(/"((?:[^"\\]|\\.)*)"|(counters?)\(([^)]*)\)|(\S+)/g)) {
      if (m[1] !== undefined) text += m[1].replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_, hex: string, c: string) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : c))
      else if (m[2]) {
        const [name, ...more] = m[3]!.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((s) => s.trim()), way = m[2] === 'counters' ? more[1] : more[0], between = m[2] === 'counters' ? (more[0] ?? '').slice(1, -1) : ''
        const all = counters.get(name!) ?? [0], said = (m[2] === 'counters' ? all : all.slice(-1)).map((n) => numbered(n, way ?? 'decimal'))
        if (said.includes(null)) return null
        text += said.join(between)
      } else return null
    }
    return text
  }
  const visit = (e: HTMLElement, outer: string[]) => {
    if (/^(style|script|svg|math|head)$/i.test(e.tagName)) return
    const look = view.getComputedStyle(e), mine: string[] = []
    if (look.display === 'none') return
    count(look, outer)
    for (const which of ['::before', '::after'] as const) {
      if (which === '::after') for (const child of [...e.children]) visit(child as HTMLElement, mine)
      const pseudo = view.getComputedStyle(e, which)
      if (pseudo.content === 'none' || pseudo.content === 'normal') continue
      count(pseudo, mine)
      const text = written(pseudo.content)
      if (!text?.trim() || pseudo.position !== 'static' || pseudo.float !== 'none' || pseudo.display === 'none' || pseudo.backgroundImage !== 'none' || pseudo.borderStyle !== 'none') continue
      const css = [...COPIED, ...(pseudo.display === 'inline' ? [] : ['width', 'height', 'box-sizing'])].map((name) => `${name}: ${pseudo.getPropertyValue(name)}`).join('; ')
      todo.push(() => {
        const mark = page.createElement('pdfcat-mark')
        mark.style.cssText = `display: ${pseudo.display === 'inline' ? 'inline' : pseudo.display}; ${css}`
        mark.textContent = text
        e.setAttribute(`data-pdfcat-${which.slice(2)}`, '')
        e[which === '::before' ? 'prepend' : 'append'](mark)
      })
    }
    for (const name of mine) counters.get(name)!.pop()
  }
  visit(page.body, [])
  // (after all have been looked at: one written out counts no more)
  const cleared = page.head.appendChild(page.createElement('style'))
  for (const act of todo) act()
  cleared.textContent = '[data-pdfcat-before]::before, [data-pdfcat-after]::after { content: none !important } pdfcat-mark { all: unset }'

  for (const list of page.querySelectorAll('ol')) {
    const items = [...list.children].filter((c): c is HTMLLIElement => c.tagName === 'LI'), step = list.reversed ? -1 : 1
    let n = list.hasAttribute('start') ? list.start : list.reversed ? items.length : 1
    for (const item of items) {
      if (item.hasAttribute('value')) n = item.value
      const look = view.getComputedStyle(item), text = look.display === 'list-item' && look.listStyleImage === 'none' && look.listStyleType !== 'disc' ? numbered(n, look.listStyleType) : null
      n += step
      if (!text) continue
      const mark = page.createElement('pdfcat-mark'), inner = mark.appendChild(page.createElement('pdfcat-mark')), outside = look.listStylePosition === 'outside'
      mark.style.cssText = outside ? 'display: inline-block; width: 0; direction: rtl; white-space: pre; text-indent: 0; text-align: right' : 'display: inline; white-space: pre'
      inner.style.cssText = 'display: inline-block; direction: ltr; white-space: pre'
      inner.textContent = `${text}. `
      item.style.listStyleType = 'none'
      let at: Element = item
      for (let first = at.firstChild; first; first = at.firstChild) {
        while (first && first.nodeType === Node.TEXT_NODE && !first.nodeValue!.trim()) first = first.nextSibling
        if (first?.nodeType !== Node.ELEMENT_NODE || !/^(block|flow-root)$/.test(view.getComputedStyle(first as Element).display) || /^(ol|ul|pre|table)$/i.test((first as Element).tagName)) break
        at = first as Element
      }
      at.prepend(mark)
    }
  }
}
