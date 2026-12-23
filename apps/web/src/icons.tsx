import { cn } from 'cn'
import { AskcatMark } from '@corecat/ui/ask'
import { useId } from 'react'
import logo from '../../assets/icons/logo.svg'
import bibcatSvg from '../../assets/icons/bibcat.svg?raw'

// Undo and Redo twice over, for all the way: one arrow (Lucide's Undo2) lies on another, of which only what sticks out
// behind it is seen, a little apart from it. Redo is the same the other way round.
const ARROW = 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11'
const INSIDE = 'M9 4 4 9l5 5 2 6h3.5a5.5 5.5 0 0 0 0-11H9z'

function Twice({ mirrored = false }: { mirrored?: boolean }) {
  const id = useId()
  return (
    <svg viewBox="0 0 31 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4! w-[20.7px]!" aria-hidden>
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="31" height="24">
        <rect width="31" height="24" fill="#fff" stroke="none" />
        <path d={ARROW} stroke="#000" strokeWidth={6} />
        <path d={INSIDE} fill="#000" stroke="none" />
        <rect width="20" height="9" fill="#000" stroke="none" />
      </mask>
      <g transform={mirrored ? 'matrix(-1 0 0 1 31 0)' : undefined}>
        <g mask={`url(#${id})`}><path d={ARROW} transform="translate(7)" /></g>
        <path d={ARROW} />
      </g>
    </svg>
  )
}

export const UndoAll = () => <Twice />
export const RedoAll = () => <Twice mirrored />

// The formats' own marks, in the colour of the text around them (from Simple Icons, CC0; the marks are their owners' trademarks)
const MARKS = {
  markdown: 'M22.27 19.385H1.73A1.73 1.73 0 010 17.655V6.345a1.73 1.73 0 011.73-1.73h20.54A1.73 1.73 0 0124 6.345v11.308a1.73 1.73 0 01-1.73 1.731zM5.769 15.923v-4.5l2.308 2.885 2.307-2.885v4.5h2.308V8.078h-2.308l-2.307 2.885-2.308-2.885H3.46v7.847zM21.232 12h-2.309V8.077h-2.307V12h-2.308l3.461 4.039z',
  html: 'M1.5 0h21l-1.91 21.563L11.977 24l-8.564-2.438L1.5 0zm7.031 9.75l-.232-2.718 10.059.003.23-2.622L5.412 4.41l.698 8.01h9.126l-.326 3.426-2.91.804-2.955-.81-.188-2.11H6.248l.33 4.171L12 19.351l5.379-1.443.744-8.157H8.531z',
  docx: 'M23.004 1.5q.41 0 .703.293t.293.703v19.008q0 .41-.293.703t-.703.293H6.996q-.41 0-.703-.293T6 21.504V18H.996q-.41 0-.703-.293T0 17.004V6.996q0-.41.293-.703T.996 6H6V2.496q0-.41.293-.703t.703-.293zM6.035 11.203l1.442 4.735h1.64l1.57-7.876H9.036l-.937 4.653-1.325-4.5H5.38l-1.406 4.523-.938-4.675H1.312l1.57 7.874h1.641zM22.5 21v-3h-15v3zm0-4.5v-3.75H12v3.75zm0-5.25V7.5H12v3.75zm0-5.25V3h-15v3Z',
  xlsx: 'M23 1.5q.41 0 .7.3.3.29.3.7v19q0 .41-.3.7-.29.3-.7.3H7q-.41 0-.7-.3-.3-.29-.3-.7V18H1q-.41 0-.7-.3-.3-.29-.3-.7V7q0-.41.3-.7Q.58 6 1 6h5V2.5q0-.41.3-.7.29-.3.7-.3zM6 13.28l1.42 2.66h2.14l-2.38-3.87 2.34-3.8H7.46l-1.3 2.4-.05.08-.04.09-.64-1.28-.66-1.29H2.59l2.27 3.82-2.48 3.85h2.16zM14.25 21v-3H7.5v3zm0-4.5v-3.75H12v3.75zm0-5.25V7.5H12v3.75zm0-5.25V3H7.5v3zm8.25 15v-3h-6.75v3zm0-4.5v-3.75h-6.75v3.75zm0-5.25V7.5h-6.75v3.75zm0-5.25V3h-6.75v3Z',
  pptx: 'M13.5 1.5q1.453 0 2.795.375 1.342.375 2.508 1.06 1.166.686 2.12 1.641.956.955 1.641 2.121.686 1.166 1.061 2.508Q24 10.547 24 12q0 1.453-.375 2.795-.375 1.342-1.06 2.508-.686 1.166-1.641 2.12-.955.956-2.121 1.641-1.166.686-2.508 1.061-1.342.375-2.795.375-1.29 0-2.52-.305-1.23-.304-2.337-.884-1.108-.58-2.063-1.418-.955-.838-1.693-1.893H.997q-.411 0-.704-.293T0 17.004V6.996q0-.41.293-.703T.996 6h3.89q.739-1.055 1.694-1.893.955-.837 2.063-1.418 1.107-.58 2.337-.884Q12.21 1.5 13.5 1.5zm.75 1.535v8.215h8.215q-.14-1.64-.826-3.076-.686-1.436-1.782-2.531-1.095-1.096-2.537-1.782-1.441-.685-3.07-.826zm-5.262 7.57q0-.68-.228-1.166-.229-.486-.627-.79-.399-.305-.938-.446-.539-.14-1.172-.14H2.848v7.863h1.84v-2.742H5.93q.574 0 1.119-.17t.978-.493q.434-.322.698-.802.263-.48.263-1.114zM13.5 21q1.172 0 2.262-.287t2.056-.82q.967-.534 1.776-1.278.808-.744 1.418-1.664.61-.92.984-1.986.375-1.067.469-2.227h-9.703V3.035q-1.735.14-3.27.908T6.797 6h4.207q.41 0 .703.293t.293.703v10.008q0 .41-.293.703t-.703.293H6.797q.644.715 1.412 1.271.768.557 1.623.944.855.387 1.781.586Q12.54 21 13.5 21zM5.812 9.598q.575 0 .915.228.34.229.34.838 0 .27-.124.44-.123.17-.31.275-.188.105-.422.146-.234.041-.445.041H4.687V9.598Z',
}
const mark = (path: string) => function Mark({ className }: { className?: string }) {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}><path d={path} /></svg>
}
export const MarkdownIcon = mark(MARKS.markdown)
export const HtmlIcon = mark(MARKS.html)
export const PptxIcon = mark(MARKS.pptx)
export const DocxIcon = mark(MARKS.docx)
export const XlsxIcon = mark(MARKS.xlsx)

/** Reading text: an A that's dots on the left, as in a scan, and on the right a letter, selected */
export function OcrIcon({ className }: { className?: string }) {
  // (the dots of the left half, on a grid of two)
  const dots = [[10, 4], [8, 6], [10, 6], [8, 8], [6, 10], [8, 10], [6, 12], [6, 14], [8, 14], [10, 14], [4, 16], [6, 16], [4, 18], [2, 18]]
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      {dots.map(([x, y], i) => <rect key={i} x={x! + 0.15} y={y! + 0.15} width="1.7" height="1.7" fill="currentColor" opacity={i % 3 === 1 ? 0.6 : 1} />)}
      <rect x="12.6" y="2" width="9.4" height="20" rx="1" fill="currentColor" opacity=".22" />
      <path d="M12.6 5.2 18.8 20M12.6 15h4.1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="butt" />
      <path d="M22 2v20" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** Another language: 가 over an A, of which what's under it, and a little around it, is left out */
export function LanguageIcon({ className }: { className?: string }) {
  const id = useId()
  const GA = 'M2 3.5h7.2c0 4.6-2.3 7.8-7 9.6M13 1.8v13.4M13 7.6h3'
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
        <rect width="24" height="24" fill="#fff" stroke="none" />
        <path d={GA} stroke="#000" strokeWidth={5.4} />
      </mask>
      <path mask={`url(#${id})`} d="M10.4 22.6 16.6 8.6 22.8 22.6M12.6 18h8" />
      <path d={GA} />
    </svg>
  )
}

/** Pages one under another */
export const PagesIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={className} aria-hidden><rect x="4.5" y="2" width="15" height="8.5" rx="1.5" /><rect x="4.5" y="13.5" width="15" height="8.5" rx="1.5" /></svg>
)

/** The logo, in the colour of the text around it */
export const Logo = ({ className }: { className?: string }) => <span aria-hidden className={cn('inline-block bg-current', className)} style={{ mask: `url("${logo}") center / contain no-repeat` }} />

/** Quantum-resistant: a Q in a circle */
export const QIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden className={className}><circle cx="12" cy="12" r="10" /><circle cx="12" cy="11.6" r="4.4" /><path d="m13.4 13.6 3 3.2" /></svg>
)

// bibcat's own mark (apps/assets/icons/bibcat.svg, as bibcat has it: its cat), in the colour of what's around it, as icons are
const BIBCAT_BOX = /viewBox="([^"]+)"/.exec(bibcatSvg)?.[1] ?? '0 0 24 24', BIBCAT_INSIDE = bibcatSvg.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, '')
export const BibcatIcon = ({ className }: { className?: string }) => <svg xmlns="http://www.w3.org/2000/svg" viewBox={BIBCAT_BOX} aria-hidden className={cn('lucide', className)} dangerouslySetInnerHTML={{ __html: BIBCAT_INSIDE }} />

/** askcat's mark, in askcat's own ink (the "Ask askcat" tool: askcat's, not pdfcat's red) */
export const AskIcon = ({ className }: { className?: string }) => <AskcatMark className={cn('lucide text-[light-dark(#4a72d8,#8fb0f3)]', className)} />
