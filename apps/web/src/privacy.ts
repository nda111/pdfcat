// The privacy page: in the editor's language, or the browser's; and it scrolls as the editor does
import { scrollFeel } from '@corecat/ui/lib/scroll-feel'

const root = document.documentElement, select = document.querySelector<HTMLSelectElement>('#lang')!, scroller = document.querySelector<HTMLElement>('#scroller')!
let kept: string | null = null
try {
  kept = localStorage.getItem('pdfcat:lang')
} catch { /* not allowed */ }
function show(lang: string) {
  root.lang = select.value = lang
  document.title = lang === 'ko' ? 'pdfcat 개인정보 처리방침' : 'pdfcat Privacy Statement'
}
show(kept === 'ko' || kept === 'en' ? kept : navigator.language.startsWith('ko') ? 'ko' : 'en')
select.addEventListener('change', () => {
  const to = select.value
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(() => show(to))
  else show(to)
  try {
    localStorage.setItem('pdfcat:lang', select.value)
  } catch { /* not allowed */ }
})
scroller.tabIndex = 0
scroller.focus({ preventScroll: true })
scrollFeel(scroller, document.querySelector<HTMLElement>('#thumb')!)
