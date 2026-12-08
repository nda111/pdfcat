// Word and PowerPoint files laid out in a page of their own, to be made into a PDF (see sheets.ts): with their styles,
// masters and layouts
import { A4, type Leaf, type Wear } from './sheets'

const px = (value: string) => parseFloat(value) || 0

/**
 * What docx-preview knows nothing of, told in a way it does. Letters set closer or wider: as a run's language, which it puts on the
 * text, for rules to go by. Sections that start a new page, as they do unless they say otherwise: with a break before them. Tables whose columns
 * are as wide as they say: by the name it looks for.
 */
async function readable(file: File) {
  const { default: JSZip } = await import('jszip'), zip = await JSZip.loadAsync(await file.arrayBuffer()), path = 'word/document.xml', text = await zip.file(path)?.async('string'), found = new Set<string>()
  const sections = [...(text?.matchAll(/<w:sectPr\b[^>]*\/>|<w:sectPr\b.*?<\/w:sectPr>/gs) ?? [])]
  let broken = text ?? ''
  for (let i = sections.length - 2; i >= 0; i--) {
    const end = broken.indexOf('</w:p>', sections[i]!.index + sections[i]![0].length)
    if (end > 0 && !/<w:type w:val="(continuous|nextColumn)"/.test(sections[i + 1]![0])) broken = `${broken.slice(0, end)}<w:r><w:br w:type="page"/></w:r>${broken.slice(end)}`
  }
  // (a margin below zero is as wide, only that what runs along there doesn't move it: here that has to be within it)
  const margins = (tag: string) => {
    const of = (name: string) => Number(new RegExp(`w:${name}="(-?\\d+)"`).exec(tag)?.[1] ?? 0)
    return tag.replace(/w:(top|bottom)="-(\d+)"/g, (_, side: string, wide: string) => `w:${side}="${Math.max(Number(wide), of(side === 'top' ? 'header' : 'footer') + 320)}"`)
  }
  const changed = broken.replace(/<w:pgMar\b[^>]*>/g, margins).replace(/<w:tblLayout w:type="(\w+)"\/>/g, '<w:tblLayout w:type="$1" w:val="$1"/>').replace(/<w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr>/gs, (props) => {
    const by = /<w:spacing [^>]*w:val="(-?\d+)"[^>]*\/>/.exec(props)?.[1]
    if (!by || by === '0') return props
    found.add(by)
    return props.replace(/<w:lang\b[^>]*\/>/g, '').replace('</w:rPr>', `<w:lang w:val="x-by${by.replace('-', 'm')}"/></w:rPr>`)
  })
  if (!changed || changed === text) return { file, rules: '' }
  zip.file(path, changed)
  return { file: await zip.generateAsync({ type: 'blob' }), rules: [...found].map((by) => `[lang="x-by${by.replace('-', 'm')}"] { letter-spacing: ${Number(by) / 20}pt }`).join('\n') }
}

/** Each is given the empty page, fills it, and tells what goes on paper */
export async function drawDocx(file: File, page: Document, wear: Wear): Promise<Leaf[]> {
  const { renderAsync } = await import('docx-preview')
  const { file: spaced, rules } = await readable(file)
  await renderAsync(spaced, page.body, page.head, { inWrapper: false, useBase64URL: true, breakPages: true, ignoreLastRenderedPageBreak: false, experimental: true })
  page.head.append(Object.assign(page.createElement('style'), { textContent: rules }))
  await wear()
  const sections = [...page.body.querySelectorAll<HTMLElement>('section')], first = sections[0]
  if (!first) return []
  // Word notes where its pages ended: each is a section here then, as high as the paper. A file without that (not written by
  // Word) has long ones: they're let run over the paper, with its margins, and without their running heads.
  const papers = sections.map((s) => {
    const look = page.defaultView!.getComputedStyle(s), height = px(look.minHeight) || A4.height
    return { width: s.offsetWidth, height, runs: s.offsetHeight > height * 1.03, margins: [look.paddingTop, look.paddingRight, look.paddingBottom, look.paddingLeft].map(px) as Leaf['margins'] }
  })
  page.head.append(Object.assign(page.createElement('style'), { textContent: `body { margin: 0; background: #fff } [style*="vertical-align: super"], [style*="vertical-align: sub"], sup, sub { line-height: 0 } mtd { padding: 0 0.3em } section { margin: 0 !important; box-shadow: none !important; overflow: hidden }
    section.runs { min-height: 0 !important; padding: 0 !important; overflow: visible } section.runs > header, section.runs > footer { display: none }` }))
  sections.forEach((s, i) => {
    const { runs, width, margins } = papers[i]!
    if (!runs) return
    s.classList.add('runs')
    s.style.width = `${width - margins![1] - margins![3]}px`
  })
  return sections.map((element, i) => ({ element, width: papers[i]!.width, height: papers[i]!.height, margins: papers[i]!.runs ? papers[i]!.margins : undefined }))
}

export async function drawPptx(file: File, page: Document, wear: Wear): Promise<Leaf[]> {
  const { PptxViewer, RECOMMENDED_ZIP_LIMITS } = await import('@aiden0z/pptx-renderer')
  const [{ use }, { SVGRenderer }] = await Promise.all([import('echarts/core'), import('echarts/renderers')])
  // (its charts are drawn by ECharts, as coarse as the screen: have them made of lines and text instead)
  use((charts) => SVGRenderer({ registerPainter: (_: string, painter: Parameters<typeof charts.registerPainter>[1]) => charts.registerPainter('canvas', painter) } as typeof charts))
  const viewer = await PptxViewer.open(await file.arrayBuffer(), page.createElement('div'), { zipLimits: RECOMMENDED_ZIP_LIMITS, renderMode: 'slide', pdfjs: false })
  const { slideWidth: width, slideHeight: height } = viewer
  const style = page.head.appendChild(page.createElement('style'))
  style.textContent = `body { margin: 0; background: #fff } .slide { position: relative; width: ${width}px; height: ${height}px; overflow: hidden }`
  const slides = Array.from({ length: viewer.slideCount }, (_, i) => {
    const holder = page.body.appendChild(page.createElement('div'))
    holder.className = 'slide'
    return viewer.renderSlideToContainer(i, holder, 1)?.ready
  })
  // (fonts that came in the file are opened for this page, not that one)
  for (const face of document.fonts) {
    try {
      page.fonts.add(face)
    } catch { /* one of the page's own styles' */ }
  }
  await Promise.all(slides)
  // (text that's to fit its box is looked at once more, a few frames later)
  await Promise.race([new Promise((done) => setTimeout(done, 500)), (async () => { for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame) })()])
  await wear(true)
  return [...page.querySelectorAll<HTMLElement>('body > .slide')].map((element) => ({ element, width, height }))
}
