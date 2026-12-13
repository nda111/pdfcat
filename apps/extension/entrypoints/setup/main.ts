// Where pdfcat is made what the browser opens PDFs with: the user has to allow that, once for sites and once for files
import { isAlways, setAlways } from '../../always'
import { allowedSites, disallowSite } from '@corecat/extension/sites'

const say = (name: string) => browser.i18n.getMessage(name as never), sites = document.querySelector<HTMLButtonElement>('#sites')!, files = document.querySelector<HTMLButtonElement>('#files')!
document.documentElement.lang = browser.i18n.getUILanguage()
for (const e of document.querySelectorAll<HTMLElement>('[data-say]')) e.textContent = say(e.dataset.say!)
// (its name in its own colour)
const title = document.querySelector('h1')!, name = document.createElement('span')
name.className = 'name'
name.textContent = 'pdfcat'
title.replaceChildren(...title.textContent!.split('pdfcat').flatMap((part, i) => (i ? [name, part] : [part])))
document.title = say('settings')

const CHECK = 'M20 6 9 17l-5-5', still = matchMedia('(prefers-reduced-motion: reduce)'), soft = 'cubic-bezier(.35, .1, .15, 1)'
/** What a button says: switched on or off, the one fades into the other, the button goes to its size, and the tick is drawn */
function label(button: HTMLButtonElement, on: boolean, text: string) {
  const first = button.dataset.on === undefined
  if (!first && button.dataset.on === String(on)) return
  const was = button.offsetWidth, old = [...button.children], now = document.createElement('span')
  if (on) {
    const sign = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    sign.setAttribute('viewBox', '0 0 24 24')
    sign.setAttribute('aria-hidden', 'true')
    path.setAttribute('d', CHECK)
    path.setAttribute('pathLength', '1')
    sign.append(path)
    now.append(sign)
    if (!first && !still.matches) path.animate([{ strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDasharray: '1 1', strokeDashoffset: 0 }], { duration: 320, delay: 180, easing: soft, fill: 'backwards' })
  }
  now.append(text)
  button.dataset.on = String(on)
  if (first || still.matches) return button.replaceChildren(now)
  button.replaceChildren(now)
  const to = button.offsetWidth
  button.append(...old)
  button.animate([{ width: `${was}px` }, { width: `${to}px` }], { duration: 400, easing: soft })
  now.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, delay: 80, fill: 'backwards' })
  for (const o of old) {
    o.setAttribute('aria-hidden', 'true')
    void o.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }).finished.then(() => o.remove())
  }
}
/** The sites of servers of one's own allowed for pdfcat (from their allow.html): each can be taken back here */
async function listSites() {
  const sites = await allowedSites(), box = document.querySelector<HTMLElement>('#sites-allowed')!, list = box.querySelector('ul')!
  box.hidden = !sites.length
  list.replaceChildren(...sites.map((site) => {
    const row = document.createElement('li'), name = document.createElement('span'), back = document.createElement('button')
    name.textContent = new URL(site).host
    name.title = site
    back.type = 'button'
    back.textContent = say('setupTakeBack')
    back.addEventListener('click', () => void disallowSite(site).then(show))
    row.append(name, back)
    return row
  }))
}
async function show() {
  await listSites()
  for (const [button, on, name] of [[sites, await isAlways(), 'setupAllow'], [files, await browser.extension.isAllowedFileSchemeAccess(), 'setupOpen']] as const) label(button, on, say(on ? 'setupOn' : name))
}
sites.addEventListener('click', async () => {
  await setAlways(sites.dataset.on !== 'true')
  await show()
})
// (only the browser's own page can switch that)
files.addEventListener('click', () => void browser.tabs.create({ url: `chrome://extensions/?id=${browser.runtime.id}` }))
window.addEventListener('focus', () => void show())
browser.storage.onChanged.addListener(() => void show())
void show()
