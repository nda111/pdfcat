# pdfcat

An editor for keeping several PDFs open, organizing and converting them. It runs entirely in the browser, without a server, and comes as a web page (GitHub Pages) and a Chrome extension.

Files never leave the browser. The one exception is checking references: when the user starts it, the titles, first authors, DOIs and arXiv numbers of the entries they picked are sent to Crossref, DataCite and Semantic Scholar.

## Development

All it takes is [uv](https://docs.astral.sh/uv/). Node.js and npm are installed into `.venv` too.

```sh
uv sync
source .venv/bin/activate
npm ci

npm run dev              # the editor: http://localhost:5173/
npm run dev:extension    # the extension
npm run build            # both: apps/web/dist, apps/extension/.output/chrome-mv3
npm run typecheck
```

Browser tests (after building):

```sh
playwright install chromium                      # once
npm run build:test -w @pdfcat/extension          # needed by the extension's test
python tests/run.py                              # all of them, up to four at once
python tests/run.py pages view                   # only some: pages, view, documents, tools, protect, files, viewer, convert, rewrite, forms, marks_copied, arranging, codes, looks, scan, fixing, ocr, pipeline, references, extension
```

## Releasing

- **The site**: every push to `main` builds `apps/web` and publishes it on the `pages` branch, which GitHub Pages serves at https://pdfcat.ghyeok.com (`.github/workflows/pages.yml`; the branch has the built site and its `CNAME` only, in one commit).
- **The extension**: pushing a tag `v*` builds the extension's ZIP for the Chrome Web Store and attaches it to a GitHub release, with the notes in `.github/release-notes/<tag>.md` (`.github/workflows/release.yml`). `npm run zip -w @pdfcat/extension` makes the same ZIP locally, in `apps/extension/.output`.

## The extension (`apps/extension`)

Its context menus on PDF pages, PDF links and the toolbar button open a PDF in the viewer (a new window) or the editor. The toolbar button opens its settings. Without access to all sites, it reads the file within the tab that was clicked and hands it over.

With "Always open PDFs in pdfcat" on (`entrypoints/setup`, `always.ts`), it asks for access to all sites, and every PDF page shows pdfcat's viewer in place of the browser's (`replace.ts`). The address stays the PDF's own. Where the page doesn't allow that, the tab becomes the viewer.

Web pages as PDFs (`page.ts`, `entrypoints/web`): from a page's context menu, or an address given to the editor, what's seen is gathered into one HTML file and handed to the editor, which lays it out on paper. For an address, access to that site only is asked for then.
The viewer's "Open from an address" (`WebDialog.tsx`, `openAt` in `background.ts`) has the extension read the PDF at that address too and hand it to the viewer as a tab. A site not allowed yet is asked about first, in the same window.

To try it with the development server (`localhost:5173`): `npm run build:local -w @pdfcat/extension`, then switch on developer mode in `chrome://extensions` and load the folder `apps/extension/.output/chrome-mv3-localhost` with "Load unpacked".

## Icons (`apps/assets/icons`)

Made for now from the cat in `raw/`. After changing them: `python apps/assets/icons/make.py`.

## Shared design (`packages/ui`)

- Colours, corners, fonts: `src/styles.css`. The app uses them as Tailwind classes such as `bg-card` and `text-primary`.
- Motion: the presets in `src/motion.ts` (`fade`, `pop`, `transitions`), rather than durations and curves of one's own.
- What's used in several places is here:
  - `components/scroll-area`: scrolling that bounces at its ends, with a thin scrollbar (from tabcat)
  - `components/glide-list`: a list that makes only the items in sight; items that change places glide there
  - `components/side-panel`: a side panel that can be resized, closed, or take the whole screen
  - `components/tooltips`: the service's tooltips (tabcat's design). One in the app, and every `title` looks like this
  - `components/segmented`: pill-shaped icon buttons to pick one of a few
  - `components/sortable-list`: a short list reordered by its handles
  - `components/editable-text`: text that becomes an input when clicked
  - `components/action-menu`: context menus. The shortcuts written on items work while the menu is open, too
  - `components/button-menu`: a menu of things to do, opened by a button
  - `components/slider`, `components/choice-menu`: a thin slider; a menu to choose from, opened by a button
  - `components/select`: a dropdown showing what's chosen. When that changes, its text cross-fades and its width follows
  - `components/number-input`: a number typed, or stepped up and down by its arrows (held, on and on)
  - `components/resizes`: a box that grows or shrinks to the height of what's in it
  - `components/cross-fade`: when what's in a place becomes something else, a copy of what was there fades away over the new (the viewer's tabs)
  - `components/changing-text`: text whose numbers change. Digits that stay slide; those that come and go fade
  - `components/color-picker`: a palette to pick a colour from (typed in, or the browser's own picker)
  - `components/copy-box`: a box of text with a copy button at its top right (addresses, code)
  - `components/selection-frame`: a frame that picks a part of something (cropping)
  - `lib/smoothly`: a cross-fade for when much of the screen changes at once (the language; View Transitions)
  - `components/radio`, `components/spinner`: radio buttons, a loading indicator
  - `components/zoom-control`, `lib/wheel-zoom`: a zoom bar, and zooming with `Ctrl`+scroll
  - `lib/keys`: telling shortcuts (also while typing Korean)
  - `lib/folding`: while a panel folds and unfolds, what's beside it is laid out once, at its final width, and moves only after that (`useFold`)
  - `lib/press`: pressing and dragging (pages, documents, selecting a range, panels' sizes)
- Adding a component: `npx shadcn add <name>` in `packages/ui`.

## The editor (`apps/web/src`)

- `documents.ts`: the open documents and everything done to them (undo, the tree). Pure functions, nothing of the screen.
- `windows.ts`: the editor and the viewer. They're the same app, told apart by the address (`#edit`, `#view/<name>`). The editor's documents are shared by all its tabs; a viewer has one file per window, and keeps it apart (`SPACE`). A file goes from one to the other only when that's asked for, as it is at that moment
- `reading.ts`: what only the viewer uses: how pages are shown, where one is, and where one left off reading, remembered by a hash of the file's content
- `ViewerTabs.tsx`: the tabs a viewer gets when more files are opened in it. In a viewer the extension put at a PDF's address, opening more moves that browser tab to pdfcat's address, with all of them as tabs (`moveOn` in `extension.ts`, and the extension's `background.ts`)
- `calm.ts`: putting off drawing pages and finding links while scrolling fast (pages only scrolled past aren't drawn)
- `OutlinePanel.tsx`, `pdf/outline.ts`: the viewer's outline and small pages. A file without an outline gets one from the headings in its text
- `ReadingBars.tsx`: the viewer's document name, going to a page, two pages side by side, paper colours, turning pages for reading only
- `all-text.ts`: Ctrl+A in the page view: all the text of the documents shown there, and nothing else of the window
- `install.ts`, `offline.js`, `public/app.webmanifest`: the installable app. It opens without a network (the service worker is made by `vite.config.ts` at build time) and can be chosen to open PDFs with. Opened from the system's file manager, with pdfcat as the default app or chosen with "Open with", PDFs open in the app's viewer (`file_handlers`, `launchQueue`). "Open in the viewer" and "Open in the editor" follow where the window is: from an app window, an app window (Chrome 151 and later); from a browser tab, a tab
- `commands.ts`: the table of commands and shortcuts, shared by the tools, context menus and the keyboard. New tools are added there.
- `store.ts`: the state now. Opened in several tabs, they send each other what's done, so all of them have the same documents. What's selected and what's shown are each tab's own.
- `session.ts`: keeps the open documents and copies of their files in the browser (IndexedDB) and restores them the next time. Closed documents are kept for the last ten closings, to be had back with `Ctrl+Z`; their copies are deleted the next time pdfcat is opened.
- `i18n.ts`: all the text on the screen (English, Korean). The language follows the browser; changed at the bottom of the tools, it's kept in this browser.
- `crop.ts`, `Cropping.tsx`: cropping. A frame in the page view, saved as the PDF's CropBox (what's cut off stays in the file).
- `marks.ts`, `Marking.tsx`, `MarksLayer.tsx`: watermarks (text, pictures) and page numbers. Pictures go in as PNG and JPEG; SVG and the like are drawn big first. Pages keep only how the marks look; numbers are worked out from where pages are in their document. The screen and the saved PDF use the same fonts.
- `markup.ts`, `MarkingUp.tsx`, `MarkupLayer.tsx`, `Writers.tsx`: markup (highlighter, underline, strikethrough, pen, notes, text boxes, lines, arrows, shapes). Places are kept as parts of the page, so they follow turning and cropping; each drawing is one step of undo. Annotations a file has already are changed the same way
- `shapes.ts`: shapes. All are Bézier paths, changed by their points and handles. Union, difference, intersection and exclusion are worked out by `path-bool` (MIT)
- `earlier.ts`: what earlier versions kept in the browser, made into today's form
- `tool-steps.ts`: undo within a tool only, gone when the tool is
- `Properties.tsx`, `pdf/properties.ts`: document properties: seeing them, changing the title, author and so on, clearing them all
- `Finding.tsx`, `pdf/find.ts`: finding text, also on pages not in sight and in text read by OCR
- `form.ts`, `FieldLayer.tsx`, `pdf/fields.ts`, `pdf/fill.ts`: filling in forms. Values are kept with the pages and written into the file's fields when it's saved
- `Locks.tsx`: opening files with passwords, saving protected (a password, a signature with a certificate, or both), and the warning that a signature becomes invalid. Passwords and certificates aren't kept
- `CompareView.tsx`, `pdf/compare.ts`: comparing two documents. The words of the whole documents are matched, so pages may shift. It takes only the documents' names and pages, so that the viewer can use it too
- `pdf/looks.ts`: what isn't text in that comparison (pictures, shapes, lines). Patches are found on pages drawn without their text and matched by their looks, so they may move
- `pdf/lost.ts`: where a link within a document leads. When the file has only the page left, the place is found by names and by the text written on the link
- `pdf/diff.ts`: a comparison as one PDF. Text added in the later document is coloured; text that's gone is written in widened margins
- `references/ReportMenu.tsx`, `references/report*.ts`: exporting reports (checked references, hidden prompts)
- `HiddenDialog.tsx`, `pdf/hidden.ts`: finding hidden prompts. Pages are drawn to see whether what's at the text's places can be seen, and wording that instructs an AI is found by rules
- `pdf/form-fields.ts`, `FieldLayer.tsx`: adding, changing and removing form fields (text, check boxes, radio buttons, dropdowns, list boxes, signatures; markup's `field`), and filling them in
- `Signing.tsx`: making a signature by drawing, typing, or a picture. It goes onto the page as markup's `picture`
- `pdf/protect.ts`, `pdf/certificate.ts`: locking and signing, unlocking. `pdf/wrapped.ts`: files locked with ML-KEM (opened by pdfcat only). `pdf/signs.ts`: whether the signatures in a file still cover it as it is (who signed isn't verified)
- `Compress.tsx`, `pdf/smaller.ts`, `pdf/shrink/`: compression. The file's structure stays; only its pieces become smaller: pictures to as many pixels as they're shown with (`pictures.ts`), Type 1 fonts to CFF (`type1.ts`), TrueType to the letters used (`truetype.ts`), drawing instructions shorter (`content.ts`)
- `Flatten.tsx`, `pdf/flatten.ts`: flattening. A copy with filled-in forms and markup drawn into the pages. Links and notes stay; form values without a look are filled in and drawn first. Also a pipeline step
- `pdf/ghost.ts`, `pdf/ghost.worker.ts`: PDF/A. Ghostscript (WASM), fetched when it's first used, run in the browser
- `copied.ts`: copying, cutting and pasting markup. What's in another window is asked of that window
- `arranging.ts`, `ArrangeMenu.tsx`: aligning and spacing markup, its order front to back, snapping
- `pipeline.ts`, `PipelineDialog.tsx`, `Blocks.tsx`: pipelines. Blocks stacked like a function (with blocks inside blocks, and calling other pipelines), run on documents or files. They're kept in this browser and exported and imported as files. How many documents each step takes and gives is worked out beforehand from the real page counts (`check`), so what can't be done is told before running
- `Fixing.tsx`, `fixing.ts`, `scan/look.ts`, `pdf/fix.ts`: improving scans and rotating documents by any angle. How light the paper is, how dark the ink, and how askew the lines are measured (`look.ts`); which way is up is told by which way text can be read. Pictures aren't compressed again: a copy of the file has its content turned, and layers in blend modes (ColorDodge, ColorBurn) make paper white and ink black over it. A page's `fixed.from` is its original, so fixing it again starts from that
- `scan/`: photos of paper as if they were scanned. The sheet's four edges are followed, curved as they may be, and laid flat, and the light is evened out (`flatten.ts`)
- `pdf/read-pages.ts`: reading pages without text by OCR, and laying the text over them
- `pdf/mend.ts`: remaking a damaged file from what's left of its pages. Done by itself when one is opened
- `About.tsx`: about. The privacy statement is `privacy.html` and `privacy.ts`
- `turns.ts`: places on turned pages. The worker that saves uses it too, so it imports nothing that uses `window`.
- `Controls.tsx`: undo and save, and what's hidden first when there's little room
- `files.ts`: opening files, and dropping them. Where they are on disk is kept too, so that the save dialog opens there.
- `jobs.ts`: work in the background (opening, OCR, exporting) and how far it is
- `pdf/ocr.ts`, `ocr/`, `pdf/unseen-text.ts`: reading text in images, with two PP-OCR models run by ONNX Runtime in workers (`ocr/lines.ts`: finding the lines, reading them), and laying it over the page, unseen. Words the reader isn't sure of are marked, with what else they may be. The engine and the models (`apps/web/models/`) are fetched from this site the first time, once the user agrees, and kept (`ocr/files.ts`)
- `OcrReview.tsx`, `pdf/ocr-words.ts`, `ocr/suggest.ts`: correcting OCR text. Words in doubt are marked, and what they may have been is offered, chosen from the letters the reader saw by how often words are written (`apps/web/models/words.txt`)
- `pdf/pdfium.ts`, `pdf/pdfium.worker.ts`: the pages shown are drawn by PDFium (WASM), whose letters are hinted to the screen's pixels; all else is drawn by pdf.js
- `pdf/layout.ts`: lines, columns, paragraphs and headings told from where the text is, written as Markdown, HTML and text.
- `pdf/pptx.ts`, `pdf/shapes.ts`: exporting to PowerPoint. Paragraphs as text boxes, lines and shapes as vector shapes
- `pdf/docx.ts`: exporting to Word. Fonts, colours, columns and tables are kept; line numbers and headers use Word's own features
- `pdf/regions.ts`: finding tables, figures, equations and line numbers on pages
- `pdf/look.ts`: choosing similar fonts, measuring text's colour and width
- `pdf/ooxml.ts`: exporting to Excel, and what Office files share
- `pdf/sheets.ts`: Word, PowerPoint, Excel, Markdown and HTML to PDF. Laid out off screen and divided into pages; text is written as vectors with its fonts, everything else underneath as pictures (letters a font doesn't have stay in the picture, with unseen text over them). Scripts in the files aren't run, and nothing outside them is loaded
- `pdf/office.ts`, `pdf/xlsx.ts`, `pdf/charts.ts`: in that layout, Word and PowerPoint, Excel, and Excel's charts
- `pdf/fonts.ts`, `pdf/dress.ts`, `pdf/letters.ts`, `pdf/real-text.ts`: vector text. The letters used are cut out of the app's fonts (HarfBuzz), laid out with them, each letter's place measured, and written into the PDF. Only the fonts needed are fetched: Carlito (for Calibri), Caladea (Cambria), Arimo (Arial), Tinos (Times New Roman), Cousine (Courier New), Noto Sans KR, Nanum Myeongjo and Noto Sans Symbols 2, all under the SIL Open Font License 1.1. The licence texts are published with the fonts, in `fonts/`
- `pdf/references.ts`, `pdf/cited.ts`: finding the reference a citation points to; telling its authors, title and venue apart
- `references/`: checking references
  - `list.ts`: a document's whole list of references, and each entry's title, authors, year, number and kind
  - `lookup.ts`: looking up bibliographic data. One place at a time, at the pace each allows. The addresses the page may connect to are in the CSP in `vite.config.ts`
  - `compare.ts`, `check.ts`: whether what was found is what's written, by comparing title, authors and year directly. Without an answer, it's "couldn't be checked", not "not found"
  - `store.ts`, `ReferencesDialog.tsx`, `QuickCheck.tsx`: each document's results, the checking dialog, and the check when a citation in the text is clicked
  - `report.ts`, `report-*.ts`: reports. One content, written by each of Word, Excel, PDF, HTML and Markdown in its own way
- `pdf/place.ts`, `LinkPopup.tsx`: the figure, table or equation a link points to, found and shown beside the link
- `pdf/annotate.ts`: markup written as PDF annotations, which other programs can change too, with their appearances (AP). An annotation the file had is changed in place, keeping its author and replies
- `pdf/annotations.ts`, `pdf/marked.ts`: a file's annotations read as markup (in a worker, only for files with annotations). Those that can't be drawn as they are (stamps, cloudy borders and the like) can only be removed
- `pdf/frames.ts`, `pdf/encode.ts`: work goes on while the window is hidden (drawing without waiting for the screen; image files made in a worker)
- `pdf/named.ts`: links take in the name before a number, as in "Fig. 4", colour included
- `pdf/tint.ts`: link text in the theme's colour in the page view (not in files saved or exported)
- `pdf/codes.ts`, `pdf/codes.worker.ts`, `pdf/coded.ts` (finding where codes seem to be; compression keeps barcodes' pixels by it too): reading QR codes and barcodes (zxing). The reader is loaded only for pages that seem to have one
- `pdf/unread.ts`: whether a page may have text that can't be selected yet (whether the OCR menu is offered)
- `TurnAgain.tsx`: the rotate buttons shown at the pointer after rotating by the menu
- `pdf/images.ts`, `zip.ts`: PDFs made of images; several images packed into a ZIP
- `pdf/arrange.ts`: writes the PDF that's saved (order, rotation, deletion, pages of several files together).

## Licence

© 2026 Yu Geunhyeok. [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only).

Anyone may use, change and distribute it. Who distributes a changed version, or offers it as a service over a network, has to publish its source under the same licence. PDFs made with pdfcat come with no conditions at all.

The name pdfcat and its logo are not given by this licence. A changed version that's distributed has another name and logo.

The licences of the libraries, fonts and data used are in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt). It's updated by the build (`vite.config.ts`), and the same text is published on the site as `licenses.txt`.
