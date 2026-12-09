// Before a web page is read that's been asked for by its address: the user allows that site, here (the browser asks only right after a click in the extension's own page)
import { originsOf } from '../../web'

const say = (name: string) => browser.i18n.getMessage(name as never), given = new URLSearchParams(location.search), url = given.get('url') ?? '', pdf = given.has('tab') // (a PDF, for the viewer in that tab)
document.documentElement.lang = browser.i18n.getUILanguage()
for (const e of document.querySelectorAll<HTMLElement>('[data-say]')) e.textContent = say(pdf ? e.dataset.say!.replace('web', 'pdf') : e.dataset.say!)
document.title = say(pdf ? 'pdfTitle' : 'webTitle')
document.querySelector('#where')!.textContent = url
document.querySelector<HTMLButtonElement>('#go')!.addEventListener('click', async () => {
  const origins = originsOf(url)
  if (!origins || !(await browser.permissions.request({ origins }))) return
  await browser.runtime.sendMessage(pdf ? { type: 'pdf allowed', url, tab: given.get('tab'), frame: given.get('frame') } : { type: 'web allowed', url })
  window.close()
})
