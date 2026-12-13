// The connection script: put in the pages of a server's own site the person allowed for pdfcat (allow.html; registered at run time by
// corecat's allowSite, so a classic script of one file). Only a way through for family protocol 1's messages (other apps asking pdfcat,
// answered by answerFamily in the background, which checks the page's origin against the sites allowed).
import { runBridge } from '@corecat/extension/bridge'

export default defineContentScript({ registration: 'runtime', main: () => runBridge('pdfcat') })
