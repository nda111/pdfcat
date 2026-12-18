// A chapter's book often stands in a series, and Crossref names both: "Lecture Notes in Computer Science", "Computer Vision – ECCV 2022". Where it came out is the book.
// (The same file in pdfcat, references/series.ts, and bibcat, verify/series.ts: change both.)
const SERIES = [
  /^lecture notes (?:in|on|of)\b/, /^(?:lncs|lnai|lnbi|lnbip|lnee|lnicst|ccis|lipics)\b/, /^communications in computer and information science$/, /^ifip advances in information and communication technology$/, /^ifip (?:the )?international federation for information processing$/,
  /^advances in intelligent systems and computing$/, /^advances in intelligent and soft computing$/, /^advances in (?:computer vision and pattern recognition|experimental medicine and biology|soft computing|information security)$/, /^smart innovation systems and technologies$/, /^learning and analytics in intelligent systems$/,
  /^studies in (?:computational intelligence|big data|systems decision and control|fuzziness and soft computing|health technology and informatics|classification data analysis and knowledge organization)$/, /^frontiers in artificial intelligence and applications$/, /^intelligent systems reference library$/,
  /^leibniz international proceedings in informatics\b/, /^proceedings in adaptation learning and optimization$/, /^springer (?:proceedings|series|texts|tracts|optimization)\b/, /^springerbriefs (?:in|on)\b/, /^(?:the )?(?:springer|kluwer) international series in\b/, /^nato (?:asi|science) series\b/,
  /^(?:acm )?international conference proceeding series$/, /^acs symposium series$/, /^methods in (?:molecular biology|cell biology|enzymology)$/, /^(?:mechanisms and machine science|transactions on computational science and computational intelligence|human computer interaction series|undergraduate topics in computer science|texts in computer science)$/,
]
const plain = (name: string) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/&amp;|&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Whether that's a series' name, not a book's or a meeting's */
export const isSeries = (name: string) => SERIES.some((one) => one.test(plain(name)))

/** Where it came out, of the names Crossref has for that, whatever their order. A chapter's that aren't known as series: the last, as publishers put the series first. */
export function bookOf(names: string[] | undefined, type = ''): string {
  const all = (names ?? []).filter(Boolean), books = all.filter((name) => !isSeries(name)), of = books.length ? books : all
  return (/^book-/.test(type) ? of.at(-1) : of[0]) ?? ''
}
