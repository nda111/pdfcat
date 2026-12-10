// An app of the family at an address of the user's own asks to be linked (see linked.ts): the user says so here, and allows that site
import { link, linkedIn, originOf } from '../../linked'

const say = (name: string) => browser.i18n.getMessage(name as never), origin = originOf(new URLSearchParams(location.search).get('origin') ?? ''), go = document.querySelector<HTMLButtonElement>('#go')!
document.documentElement.lang = browser.i18n.getUILanguage()
for (const e of document.querySelectorAll<HTMLElement>('[data-say]')) e.textContent = say(e.dataset.say!)
document.title = say('linkTitle')
document.querySelector('#where')!.textContent = origin || say('linkWrong')
const done = () => { go.textContent = say('linkDone'); go.dataset.on = 'true'; go.disabled = true }
if (!origin) go.hidden = true
else void linkedIn().then((all) => all.includes(origin) && done())
go.addEventListener('click', async () => {
  if (!(await link(origin))) return
  done()
  setTimeout(() => window.close(), 900)
})
