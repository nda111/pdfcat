// Word and PowerPoint files drawn in a page of their own, to be printed (see printFile in save.ts): with the fonts there are on
// this computer, their styles, masters and layouts
const px = (value: string) => parseFloat(value) || 0

/** Each is given the empty page, and fills it */
export async function drawDocx(file: File, page: Document) {
  const { renderAsync } = await import('docx-preview')
  await renderAsync(file, page.body, page.head, { inWrapper: false, useBase64URL: true, breakPages: true, ignoreLastRenderedPageBreak: false, experimental: true })
  const sections = [...page.body.querySelectorAll<HTMLElement>('section')], first = sections[0]
  if (!first) return
  const look = page.defaultView!.getComputedStyle(first), width = first.offsetWidth, height = px(look.minHeight)
  const style = page.createElement('style')
  // Word notes where its pages ended: each is a section here then, as high as the paper. A file without that (not written by
  // Word) has long ones: they're let run over the paper, with its margins, and without their running heads.
  const runs = sections.some((s) => s.offsetHeight > height * 1.03)
  style.textContent = `${runs ? `@page { size: ${width}px ${height}px; margin: ${look.paddingTop} ${look.paddingRight} ${look.paddingBottom} ${look.paddingLeft} }
    section { width: auto !important; min-height: 0 !important; padding: 0 !important } section > header, section > footer { display: none }`
    : `@page { size: ${width}px ${height}px; margin: 0 } section { overflow: hidden }`}
    body { margin: 0; background: #fff } section { margin: 0 !important; box-shadow: none !important; break-after: page } section:last-of-type { break-after: auto }`
  page.head.append(style)
  // (bullets are written in Word's own symbol fonts, which other computers don't have)
  const symbols: Record<string, string> = { '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf076': '❖', '\uf0a8': '◻', '\uf0e0': '→' }
  for (const sheet of page.querySelectorAll('style')) if (/[\uf000-\uf0ff]/.test(sheet.textContent)) sheet.textContent = sheet.textContent.replace(/[\uf000-\uf0ff]/g, (c) => symbols[c] ?? '•').replace(/font-family:\s*"?(Symbol|Wingdings[^;"]*)"?/g, 'font-family: sans-serif')
}

export async function drawPptx(file: File, page: Document) {
  const { PptxViewer, RECOMMENDED_ZIP_LIMITS } = await import('@aiden0z/pptx-renderer')
  const viewer = await PptxViewer.open(await file.arrayBuffer(), page.createElement('div'), { zipLimits: RECOMMENDED_ZIP_LIMITS, renderMode: 'slide', pdfjs: false })
  const { slideWidth: width, slideHeight: height } = viewer
  const style = page.head.appendChild(page.createElement('style'))
  style.textContent = `@page { size: ${width}px ${height}px; margin: 0 } body { margin: 0; background: #fff }
    .slide { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; break-after: page } .slide:last-child { break-after: auto } * { print-color-adjust: exact; -webkit-print-color-adjust: exact }`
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
  await page.fonts.ready
}
