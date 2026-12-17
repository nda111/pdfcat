<p align="center"><img src="apps/web/public/icons/app-192.png" width="96" alt=""></p>

<h1 align="center">pdfcat</h1>

<p align="center">
A PDF editor and viewer that works in your browser.<br>
It straightens scans, corrects OCR and checks every reference, and does the everyday things too.
</p>

<p align="center">
<a href="https://chromewebstore.google.com/detail/pdfcat/bpbdkmakflggdmadmhpgodbfncgbfacb"><img src="https://img.shields.io/chrome-web-store/v/bpbdkmakflggdmadmhpgodbfncgbfacb?label=Chrome%20Web%20Store&logo=googlechrome&logoColor=white&color=d31510" alt="Chrome Web Store version"></a>
<a href="https://github.com/nda111/pdfcat/releases/latest"><img src="https://img.shields.io/github/v/release/nda111/pdfcat?label=release&logo=github&color=d31510" alt="Latest release"></a>
<a href="https://pdfcat.ghyeok.com/"><img src="https://img.shields.io/website?url=https%3A%2F%2Fpdfcat.ghyeok.com%2F&label=pdfcat.ghyeok.com&color=d31510" alt="The site"></a>
<a href="LICENSE"><img src="https://img.shields.io/github/license/nda111/pdfcat?color=d31510" alt="Licence: AGPL-3.0"></a>
</p>

<p align="center">
<a href="https://pdfcat.ghyeok.com/"><b>Open pdfcat</b></a> ·
<a href="https://chromewebstore.google.com/detail/pdfcat/bpbdkmakflggdmadmhpgodbfncgbfacb"><b>Chrome Web Store</b></a> ·
<a href="https://hubcat.ghyeok.com/"><b>Your own server</b></a> ·
<a href="https://github.com/nda111/pdfcat/issues">Report a problem</a>
</p>

<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="store/en/demo-dark.webp">
<img src="store/en/demo-light.webp" width="860" alt="pdfcat in use: a report marked up with a highlight, a box and a note, then a crooked, dim scan straightened and made clean">
</picture></p>

---

Open as many PDFs as you like, side by side. pdfcat reads, organizes, marks up and converts them, and does the things most PDF
tools can't: it lays crooked scans level, reads the text in them so you can correct it, and checks every reference in a paper against
the literature. It's free, needs no account, and keeps your files in your browser (or, connected to your own CSW Studio server, the
ones you save to your files there, in all your browsers).

It's one of the CSW Studio family: [tabcat](https://github.com/nda111/tabcat) keeps your browser's tabs,
[bibcat](https://github.com/nda111/bibcat) keeps your papers, [dbcat](https://github.com/nda111/dbcat) keeps your files, and
[hubcat](https://hubcat.ghyeok.com) is the server they share.

## Getting started

Open <https://pdfcat.ghyeok.com/> and drop PDFs on it, or press <kbd>Ctrl</kbd>+<kbd>O</kbd>. That's all.

- **As an app.** Install pdfcat from your browser's address bar to give it a window of its own. Then choose it in your file
  manager's *Open with* for PDFs, or make it the default, and PDFs open in pdfcat with a double click.
- **Without a network.** Once you've opened pdfcat, it works offline too.
- **With the Chrome extension.** Right-click a PDF, a link to one, or the toolbar button to open it in pdfcat's viewer or editor, or
  have every PDF you open shown in pdfcat, links and file paths included. Install it from the
  [Chrome Web Store](https://chromewebstore.google.com/detail/pdfcat/bpbdkmakflggdmadmhpgodbfncgbfacb).

## What you can do

### Read
A viewer with tabs, an outline (made from the headings when a file has none), two pages side by side, paper colours for night,
search, previews of the figure or table a link points to, and the page you left off on.

### Organize
Merge, split, extract and delete pages, drag them between documents, rotate them by quarter turns or any angle, and crop them.
<kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes it all, closing a document included.

### Mark up
Highlight, underline and strike out text; draw, write notes and text boxes, add lines, arrows and shapes; add watermarks and page
numbers. Marks are saved as ordinary PDF annotations, so other programs can change them.

### Fill in and sign
Fill in forms, or design your own fields. Sign with a drawing, your typed name, a picture, or a certificate, and lock files with a
password.

### Fix scans
Make photos of paper into PDFs as if they'd been scanned. Even out light and shadows, deskew pages and turn them the right way up,
without compressing the scans again.

### Read the text in scans
Text recognition in Korean and English makes scanned pages searchable and copyable. Words it isn't sure of are marked, with what else
they may be, so you can correct them in a click.

### Convert
To Word, PowerPoint, Excel, Markdown, HTML, text, images and PDF/A, keeping fonts, columns and tables. From Word, PowerPoint, Excel,
Markdown, HTML, images and web pages, with real, selectable text.

### Review
Compare two documents word by word, pages shifting or not. Check every reference in a paper against Crossref, DataCite and Semantic
Scholar. Find prompts hidden in a document for AI reviewers.

### Shrink and automate
Make files smaller while text stays sharp and barcodes readable, flatten forms and marks, and stack all of this into pipelines that
run on many files at once.

| | | |
|:-:|:-:|:-:|
| <img src="store/en/screenshot-1-editor.png" alt="The editor, with three documents open"> | <img src="store/en/screenshot-2-viewer.png" alt="The viewer, with tabs and an outline"> | <img src="store/en/screenshot-4-scans.png" alt="Improving a scan: before and after"> |
| The editor | The viewer | Improving scans |
| <img src="store/en/screenshot-3-markup.png" alt="Marking up a report"> | <img src="store/en/screenshot-5-pipeline.png" alt="A pipeline of steps"> | |
| Markup | Pipelines | |

## Your files

Everything happens in your browser: files are opened, changed and saved on your computer, and never uploaded. There are three
exceptions, all when you ask for them. Checking references sends the titles, first authors, DOIs and arXiv numbers of the references
you pick to look them up. What text recognition needs (about 20 MB) is fetched from pdfcat's own site the first time you agree to it.
Connected to your own CSW Studio server, pdfcat keeps your pipelines, signatures and the PDFs you save to your files there (below);
your other documents don't go there. The [privacy statement](https://pdfcat.ghyeok.com/privacy.html) has the details.

## Your own server

Connect pdfcat to your own CSW Studio server ([hubcat](https://hubcat.ghyeok.com/)) from *Account* in the tool panel, then
*Connect*. The same connection serves tabcat, bibcat and dbcat in this browser. It adds:

- **One account** for the CSW Studio apps, and your **pipelines and signatures in every browser** you connect.
- **Your files in dbcat**: open PDFs from your files on your server (beside *Open files*, and in the viewer), the same files in every
  CSW Studio app. *Save* puts them back as a new version of the same file; the arrow beside it saves any other document there. It takes
  hubcat 1.5 or later; on an older server, pdfcat has its bookshelf instead.
- **Your vault password**: lock signatures and files with it, and they're locked in your browser before they go, so your
  server can't read them. One vault password serves all your CSW Studio apps; change it, or start it anew, on your account's page.
- **The apps reaching each other**: adding a paper or its references to bibcat goes through your server, and other apps can open a PDF
  in pdfcat.

### Your server's own site
A CSW Studio server can serve pdfcat at an address of its own. The extension works there once you allow that site, from the page it
offers, and you can take that back in the extension's settings.

## Questions and problems

Found a bug or have an idea? Tell us in [Issues](https://github.com/nda111/pdfcat/issues).

## Working on it

- **The layout**: `apps/web` (the site, React), `apps/extension` (the Chrome extension, WXT), `apps/plugin` (`pdfcat-server`, pdfcat's
  plugin for a CSW Studio server), `apps/assets` (icons), `tests/` (Playwright, and the plugin's own). More in
  [docs/structure.md](docs/structure.md).
- **Building and testing**: `npm install`, then `npm run build`; the tests are `python tests/run.py` (a test's name to run just it).
  The setup is in [docs/development.md](docs/development.md).
- **Releases**: one version for the site, the extension and the plugin, in the root `package.json`; each release's changes are in
  [CHANGELOG.md](CHANGELOG.md). Pushing `main` publishes the site; a `vX.Y.Z` tag makes the GitHub release, with the extension's zip
  and the plugin's wheel.
- **corecat**: the parts the CSW Studio apps share (the look, lists, the account, the sync, the extension's connection to the apps,
  the server's core) are [corecat](https://github.com/nda111/corecat)'s, used from its releases.

## Licence

© 2026 Yu Geunhyeok. [AGPL-3.0-only](LICENSE).

Anyone may use, change and distribute it. Who distributes a changed version, or offers it as a service over a network, has to
publish its source under the same licence. PDFs made with pdfcat come with no conditions at all.

The name pdfcat and its logo are not given by this licence: a changed version that's distributed has another name and logo.

The licences of the libraries, fonts, models and data pdfcat is made with are in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
