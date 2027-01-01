# Changelog

What changed in each release of pdfcat. The web app, the extension and the server plugin have one version together. The full notes,
with how to install and update, are on [GitHub Releases](https://github.com/nda111/pdfcat/releases).

## 2.4.1 (2027-01-01)

**Fixed**

- The server plugin loads on Windows: it no longer needs a module only Linux and macOS have (there, the work on a PDF still runs
  with its memory and time limits; on Windows it runs without them).

## 2.4.0 (2027-01-01)

**New**

- Extract images: point at a picture on a page (a photo, or a figure drawn in lines) to take it out, see it on its own, cut it down
  and save it as a PNG or copy it; or save every image in the document at once, in a ZIP, each as it is in the file.
- Opening a PDF in the viewer shows how far that's got, as a ring filling and a per cent (corecat 1.10).
- askcat can work with your pdfcat bookshelf, on your server: list the PDFs opened in pdfcat, read up to 10 pages at a time,
  search their text, see a PDF's outline, details and highlights, look at pages (or a part of one) as pictures; and, as you allow it, highlight words or add a note, turn,
  delete, reorder or crop pages, change the color or note of highlights and notes or remove them (many at once), flatten them into
  the pages (each saved as a new version, so it's undone in dbcat), or make a new PDF of some pages or of several PDFs, split one
  into parts, take its pictures out as image files, or save a copy. A card that asks about pictures or annotations lists each, to
  tick the ones you want. With pdfcat open in a tab, askcat can also do what only pdfcat's page does, by the same code as its
  buttons: a watermark, page numbers, words written in a text box (any language, ✓), recognize text (OCR), improve scans, compress,
  PDF/A, trim margins, fill in a form (each field shown as it was and will be, to tick), sign with a signature you kept and pick on
  the card (askcat never picks one); and find hidden words meant for an AI, make a paper's BibTeX, list its references, compare two
  PDFs. Looking a paper or its references up outside (Crossref and others) asks first, saying what's sent. Locked files stay unread.
- Ask askcat (on your server, if it has askcat): draw a box on a page, or select text, and ask about it in askcat's box beside it;
  it sees that part as a picture, with its words. A change it wants to make is always asked about first, and the chat goes on in
  askcat. An answer can be kept as a note beside the PDF in your files (Paper.pdf: Paper.notes.md), and the tool shows the notes
  found there. Locked PDFs aren't sent.
- askcat's cat, holding a PDF, sits at the bottom right in pdfcat: click it, or press Ctrl+K (⌘K), to tell askcat what to do
  about the PDF in front, the pages picked or every PDF open. A change it wants to make grows out of its bubble as a card, the pages
  it would change marked where they are, and is done only when you allow it.
- In the viewer, askcat's window stays open at the right while you read, the pages fitting beside it (the askcat panel button, or
  the cat), open again on the next visit if it was: one chat for each PDF, kept with it and gone on with when it's opened again,
  with Continue in askcat. Quick asks about the whole document (summary, method, limitations, contributions, a summary by section
  following its outline) have askcat read a PDF in your files page by page through pdfcat's tools, never pasted whole. "My
  highlights and notes" gathers yours into a summary. Pages an answer names ("p. 7", "7쪽") are buttons that go to that page.
  The window is askcat's own, the same as everywhere in CSW Studio; the last answer is kept as a note from its head.
- Translate with askcat: a selection, or a whole page, into English or Korean, from the pages' menu or the Ask askcat tool. A
  selection's translation shows by it, a page's in a panel beside it. Nothing is written into the PDF; copy it, or keep it as a note.
- In Ask askcat, a box drawn on a page also offers Table (the table in it as a table, to copy as Markdown or CSV, or download) and
  Read text (its text read from its picture, for handwriting, maths and mixed scripts). Recognize text (OCR) still makes a scan
  searchable.
- askcat can change the open PDF when you tell it in words ("delete pages 3–5 and rotate 7"), each change asked first; pdfcat takes
  in the new version at once, or asks if you have unsaved changes. Suggest highlights: askcat proposes highlights on a paper's
  claims, results and limits, shown on the pages and listed with their page in a card with a checkbox for each; keep all, some
  or none, as your own highlights in one step.
- A citation clicked in a PDF tells whether it's in your bibcat library (Open in bibcat), or offers Add to bibcat, showing what will
  be added and adding it only when you say yes. Citations by name and year without a link, such as "(Marrow et al., 2019)", now
  lead to their entry in the reference list, as "[12]" did.
- Search your PDFs by what they're about: a field in the dbcat window finds passages with their page, and opens the PDF there; by
  their words, and by meaning too when askcat on your server has an embedding model (or one on the server's own computer is set up for pdfcat).
  askcat can do it too (find_passages). A citation's Open in bibcat goes to that reference itself. Locked PDFs are
  never indexed, sent to askcat, or kept notes of.
- Markup: a check mark (✓) among the shapes; an Image tool that opens images (several at once) onto the page, in one step one Undo
  takes back; images dragged onto a page while marking up go where they're dropped. A signature from an image can be tinted black,
  blue or red.
- Images in Markup can be edited where they are: brightness, contrast, hue and gamma (each by a slider or typed in, and back as it
  was by itself), a tone curve, and Crop and shape: the part kept chosen by a frame with handles (Shift keeps its proportions),
  cut to a rectangle, a rounded one, an ellipse, a triangle, a diamond, a pentagon, a hexagon, a star or a heart. The image itself is
  kept while you work, so any of it can be changed again or taken back, each change one Undo; saved, the PDF has the image as it's
  shown (cropped, see-through outside its shape, its colours changed, its opacity), for other programs too. The PDF also keeps the
  image as it was, with what was changed, so opened again in pdfcat, it's changed again from that, not from what was made of it.
  Images put on pages by earlier versions of pdfcat can now be picked and changed too, from the image as they are.
- Text boxes in Markup: the size is typed in, or chosen from a list of the usual sizes, instead of a slider; Ctrl+Shift+> and <
  make it a size larger or smaller, while writing too.
- Text you write (text boxes, watermarks, page numbers, headers and footers, form fields) is kept in any language when the PDF is
  saved, and shows the same in other viewers: Japanese and Chinese (simplified, traditional, Hong Kong), Arabic and Hebrew right
  to left, the scripts of India, Thai, Lao, Khmer, Myanmar, Sinhala, Georgian, Armenian, Ethiopic, Mongolian and more, with their
  letters joined and placed as they should be, and symbols (✓ ★ ∑) and maths. Emoji are kept as small pictures (not in form
  fields, which other viewers redraw from text). The letters stay text: they can be searched, selected and copied. Each script's
  font is fetched only when it's used.
- The page view's scrollbar comes gradually as the pointer nears the right edge, and goes as gradually as it moves away. In the viewer, the small pages at the right come as soon as the pointer reaches where their left edge will be, not only at the very edge.

**Changed**

- A change askcat makes to your PDFs (a highlight or note, pages turned, deleted or reordered, a PDF made of some pages or of
  several) is now one step that Undo in askcat takes back at once, and that can be done again; one changed since is left as it is.
- A question typed in the viewer's askcat panel now has the page you're looking at with it, so "this table" or "here" means that
  page, not the first.
- The askcat panel says a PDF has to be in dbcat (not "your files"), with Save to dbcat right there.
- Open in viewer says it opens a new tab; the offer to add pdfcat to Chrome comes at most once in 12 hours, not in each new tab.
- askcat finds pdfcat's tools when asked in Korean (형광펜, 메모, 회전, 쪽 지우기, 순서, 추출, 합치기), and what they answer
  is in plain words, without the tools' names.
- Less memory with several documents open in one tab: fewer of those not looked at are kept ready (about 15% less with four).
- The arrow beside Save opens its menu as a finger or pen lets go, not as it goes down.
- Ctrl (⌘) and + or - make the pages in the page view a step bigger or smaller, and Ctrl+0 brings them back to 100%, instead of
  zooming the browser's whole page.
- Marks picked in Markup move 2 pt with the arrow keys (they moved 1 pt), a quarter of a point with Ctrl (⌘), 10 pt with Shift.
- A PDF that's only in dbcat, never opened in pdfcat, can be changed by askcat: the card says it gives the file to pdfcat, as
  opening it there would, and allowing it does. To only read one, askcat asks to open it in pdfcat first, with a card of its
  own; Undo takes it back. pdfcat still doesn't read the rest of your files.

**Fixed**

- In the viewer with the askcat panel open, the size slider at the bottom ran over the page number and its next-page button.
- askcat asked to approve a change to a PDF that isn't on your bookshelf (a name said loosely, such as "Paper.pdf (LoRA)"), and
  failed only once it was approved. Now a file is found before anyone is asked, the card names the file found, and a name with a
  note in brackets, or without .pdf, finds its file when it's the only one; if none is found, askcat is told to look, not you.
- The offer to add pdfcat to Chrome could come just as you clicked something on the page (Open from dbcat), and take that click
  only to close. It now waits until you've stopped for a moment.
- A signature from an image that's see-through already (a PNG with no paper) was all taken off with the paper: nothing showed, and
  adding it said there was nothing yet. Such an image is now used as it is.
- Zooming (Ctrl and the wheel, a trackpad's pinch, two fingers, the size slider, the size typed in, Back to 100%): pages no longer go
  missing for a moment, nor flash blank and come again as if opened anew, nor glide in afterwards from where they were before, even
  while they're still being drawn. The place under the pointer or the fingers stays put; zoomed another way, the middle of the
  view does (the page there went elsewhere).
- Your server: a deleted account's bookshelf files were shown to the next account made, if it was given the same number before the
  hourly tidy. Each folder now says whose it is; one that's another's is put aside for a week, then deleted.

- askcat asked to approve a highlight on a page that doesn't have the words (a page said as printed, not as counted), and it
  failed only once approved. Now the words are looked for first: askcat is told the pages they are on, and the card you see is for
  the right one.
- A highlight or a search asked for with "pre-trained" missed "pretrained" in the PDF. Words are now found as written first, then
  also with hyphens, spaces, case, ligatures (ﬁ) and a word broken over two lines not counted.
- The Ask askcat tool's tip said "askcat에게 묻기 (undefined)": a tool with no shortcut now shows its name alone.

## 2.3.0 (2026-12-18)

**New**

- The reference check looks at OpenReview too, for papers the others don't have (often conference papers without a DOI). Connected to
  your server only: OpenReview answers only its own site's pages, so your server asks it, sending the title alone.
- Add to bibcat asks where: the library alone, any of your collections, or a new one made there (with bibcat 2.3.0 open and connected;
  else bibcat's page opens and asks there).
- Adding the paper you have open to bibcat attaches its PDF, as you last saved it. One that isn't in your files yet is saved in bibcat's
  folder in dbcat, and the document is that file from then on: its cloud and the Save button say so, and it's saved there. Without a server, bibcat keeps it in this browser. A locked PDF isn't attached.

**Changed**

- The reference check is faster: a catalog that doesn't answer is given up on sooner (8 seconds, not 20, and fewer tries), and web
  pages and software without a DOI aren't looked for at all (no catalog has them): it says so instead.
- A reference whose title couldn't be read is still found by its DOI. Books without a DOI are said to be seldom in the catalogs
  instead of missing.
- Semantic Scholar is asked again with the first author's name when its best match for a title is someone else's (a short title).
- Menus a button opens (the viewer's +, a form's choices, which file to compare, a lock's algorithm) open as a finger is let go of, not as it goes
  down, so starting to scroll on one opens nothing. Such a button pressed again while its menu fades opens it again. (corecat 1.8.0)

**Fixed**

- Add to bibcat added everything once for each bibcat page open (50 papers as 150 with three open). They're added once now, however many
  are open, those still showing an older bibcat included (with bibcat 2.3.0).
- A reference with an arXiv number was only found as its preprint (ResNet as arXiv 2015). Where it came out, at a conference or in a
  journal, is looked for too (CVPR 2016), and said when it's cited as its preprint.
- A paper in a book of a series was said to be out in the series ("Lecture Notes in Computer Science"). The book is given now
  ("Computer Vision – ECCV 2022"), in the reference check, the BibTeX and what Add to bibcat sends.
- A word broken at a line's end lost its own hyphen ("mobilefriendly"). It's kept where the document writes the word so elsewhere, where the
  word has another hyphen ("one-step-ahead"), or where the title found has it.
- Family names of more than one word are kept whole ("Van Horn", not "Horn"), for works found at Semantic Scholar and OpenReview too.
- The reference check says so when a paper came out at another venue than the one cited (a CVPR workshop, cited as CVPR). What OpenReview
  adds to a venue ("ICLR 2022 Oral", "Accepted by TMLR") is left out.
- Markdown made into a PDF: bold, italic and struck-out words beside Korean letters (`**'안정감'**을`) are drawn so, instead of showing their asterisks.
- A reference whose title starts with a small letter ("k-means++: …") is read with that title, not with the venue as its title.

## 2.2.0 (2026-12-17)

**New**

- **Related works**: in Paper, in the document's menu, the page's and the viewer's. It opens bibcat's related works for the
  paper, without adding it to your library (with bibcat 2.2.0).
- **What's new**: a lightbulb under Install the app, lit while there's news you haven't opened; this release's in pages.

**Changed**

- The right-click and long-press menus are shorter, in the same order as the other CSW Studio apps: the less used rows are in
  submenus (Paper, Save as, More tools, Mark up), and a row that can't be used there isn't shown. Their keys work as before.
- Rename is "이름 바꾸기" in Korean, and a pipeline's Duplicate is Make a copy, as in the other apps.

**Fixed**

- A paper added to bibcat is no longer named by arXiv's stamp in its margin. A short title ("BERT") is taken as the title it is, and where a
  file tells none, it's read off the first page without the stamp, the journal's name or the like. Cite as BibTeX has the same title.
- The DOI and the arXiv number a PDF tells of itself are used, before any written on its pages. With bibcat 2.2.0, a paper is looked up by
  either, and a title only read off the page gives way to the registered one.
- Authors go to bibcat with given and family names apart, where that can be told.
- On a server, the bookshelf's list no longer fails when a file is deleted while it's being made (pdfcat 2.0's pages).
- The offer of the extension, on a first visit, waits while another window (What's new, the menu) is open, and comes once it's closed.

On corecat 1.7.0.

## 2.1.0 (2026-12-17)

Your PDFs on your CSW Studio server are now files in dbcat, the family's new files app, in place of pdfcat's own bookshelf. Without a
server, pdfcat works as it did, with the fixes below.

**New, with a server that has dbcat** (hubcat 1.5 or later)

- **Open from dbcat**: beside Open files, or Ctrl+Shift+O. All your files there, in folders, as a list you can sort or as pictures, with
  search and what you used lately. From that window you can also put files in (drop them on it), rename them, or put them in the trash.
  On a touch screen, Back goes back through the folders, then closes it.
- **Save puts it back**: a document opened from dbcat, or saved there once, is saved to that same file by Save and Ctrl+S, as a new version.
  Save shows dbcat's logo then.
- **Save to dbcat, or download**: the arrow at the end of Save has both; on a touch screen, hold Save. You choose the folder, the name, and
  whether to lock it. A document that isn't in dbcat is downloaded by Save, as before.
- A paper's PDF opened from bibcat 2.1 is saved back to that paper.
- If a file was changed elsewhere since you opened it, saving asks: over it (dbcat keeps the other version), or as a copy.

**Changed**

- What was on your bookshelf is in dbcat, in the folder AppData/pdfcat. What you locked stays locked, with the same vault password.
- In the page view, ←/→ go a page at a time. Zoomed in wider than the view they move it sideways, and Ctrl+←/→ go by page.
- On a phone or a tablet, Back closes what's open or picked, one at a time, before it leaves pdfcat.
- The sidebar is the same as in the other CSW Studio apps.

**Fixed**

- Switching account no longer loses unsaved changes to locked files. They're kept for their account, as other files' were.
- Save pressed before the server has answered waits for it. It used to download the file and take it as saved. If the server doesn't
  answer, the file is downloaded, pdfcat says so, and it stays marked as not saved.
- Drawing a box over pages or documents no longer flickers, and Escape puts back what was picked before.
- On a touch screen, a note low on the page tapped twice opens; the same tap could delete it.
- On Android, Back swiped in from the left edge no longer pulls the drawer out, and the keyboard doesn't open by itself with a dialog.
- Looking up a paper's BibTeX says so when it takes longer than a moment.
- An HTML file that takes its styles from another site can be made into a PDF; it used to fail.

**Security**

- Links in a PDF open only sites (http, https) and mail. Those to ftp: and tel: did too.
- Scripts inside a PDF don't run when it's printed. The file you save keeps them as they were.
- On a server, every file saved counts toward the account's storage, and isn't taken when that or the server's disk is full: pdfcat says it
  couldn't save, and the document stays open, marked as not saved. A big file being saved no longer holds up others on the server.

**Before you update a server**

- The bookshelf's files are copied into dbcat as the server first starts, so they take room twice: the 2.0 copies stay. Going back to 2.0,
  you have those copies, without what was saved since the update.
  If the disk is too full for that, the rest stay as they are and are copied once there's room; until then they aren't in dbcat's list.
- On a server not updated yet (hubcat 1.4 or earlier), pdfcat.ghyeok.com goes on with the bookshelf, as before.
- A pdfcat page open while its server is updated goes on showing the bookshelf until it's loaded again. Saving works meanwhile.

On corecat 1.6.0.

## 2.0.6 (2026-12-14)

**Fixed**

- On a phone or tablet, a list or page pulled past its end with a finger gives again, as it did before 2.0.5's corecat.

On corecat 1.5.1.

## 2.0.5 (2026-12-14)

**Changed**

- The server plugin says where pdfcat's releases are, so a CSW Studio server's own command (hubcat's `hubcat`) can tell of a newer
  pdfcat. It needs corecat-server 1.5.0 or later (1.5.1 from 2.0.6).

On corecat 1.5.0.

## 2.0.4 (2026-12-14)

**Changed**

- Picking a page in the page grid shows it a little more slowly, so it can be seen happening (it was too quick to follow).

**Fixed**

- The extension: a server's own site you allowed keeps working after the extension is updated or reloaded, or the browser starts
  again. Chrome kept the permission but dropped the site's connection script, so the site stopped reaching the extension until it was
  allowed again.

On corecat 1.4.0.

## 2.0.3 (2026-12-14)

**Fixed**

- Adding a paper bibcat already has no longer says "0 added to bibcat": it says it's already there, and when only some are new, how
  many were added and how many were there already.

## 2.0.2 (2026-12-13)

On corecat 1.3.3: the same account window, questions and page moves as the other CSW Studio apps.

**Changed**

- The account window is the CSW Studio apps' shared one: it shows how the sync is going, has a button for your vault password, and
  asks before disconnecting in a window of its own. The account button shows a dot when the sync or the server is in trouble.
- "Decide later" in the first-connect question now waits: this browser's pipelines and signatures stay out of your account until you
  choose ("Choose now" in the account window).
- Dragging pages carries the ones picked before you pressed (or just the one you pressed), and dropping past the last row puts them
  at the end.
- Nothing shows a coloured ring or border when it has the keyboard focus.

**Fixed**

- The first loading circle is placed and faded in by the shared core (as in 2.0.1, in the middle of the screen).

## 2.0.1 (2026-12-13)

**Fixed**

- The loading circle shown while pdfcat first loads is in the middle of the screen, not near the top (at pdfcat.ghyeok.com since
  2.0.0's day; now also in the plugin's pages for a server's own site).

## 2.0.0 (2026-12-13)

pdfcat made on the CSW Studio apps' shared core ([corecat](https://github.com/nda111/corecat)), with the same tools and the same
look. Your documents stay in your browser, as before.

**New**

- **One account for the CSW Studio apps.** pdfcat's new **Account** (in the tool panel) connects it to your own CSW Studio server,
  through [hubcat.ghyeok.com](https://hubcat.ghyeok.com/): one connection for tabcat, pdfcat and bibcat in this browser. The first time,
  pdfcat asks what to do with this browser's pipelines and signatures if your account has some too.
- **Your pipelines and signatures on your account**, the same in all your browsers. A signature can be kept locked with your **vault
  password** (yours, not your account's): locked in the browser, so your server can't read it; it's asked each time one's used. One
  vault password serves all your CSW Studio apps; change it, or start it anew if it's forgotten, on your account's page.
- **The bookshelf**: PDFs you choose to keep on your server, to open in any browser (at the top of the document list, and in the viewer).
  Put a document there from its menu, or drop PDFs on it; open, rename, lock with your vault password, unlock, or delete them from your
  server, with keys for each, and drag them into your own order. A locked one shows its first page blurred. A document opened from it
  shows a cloud, and saving it saves it back there. Changes not yet saved when you sign out are kept for your account and saved when
  you're back.
- **bibcat through your server.** Adding a paper or its references to bibcat hands them to bibcat the first way there is: through
  your server, to a bibcat tab open in this browser, or to bibcat's extension; else bibcat's page opens with them, as before.
- **Other apps can open a PDF in pdfcat**, through your server or a pdfcat tab here (read by the extension, as an address you give is).
- **A server's own site.** A CSW Studio server can serve pdfcat at an address of its own; the extension works there once you allow
  that site, from the page it offers (`allow.html`), and you can take it back in the extension's settings.
- **The server plugin** (`pdfcat-server`, bundled by hubcat): your account's pdfcat data and bookshelf files, and pdfcat's pages for a
  server's own site.
- From 1.0.1, which wasn't released on its own:
  - The extension opens PDFs that a site shows inside a frame (IEEE Xplore's "stamp" pages, say) in pdfcat.
  - **Phones and tablets**: a viewer laid out for touch, with pinch zoom, a drawer you can swipe, and the Back button closing what's
    open. The page view opens centred sideways, or where you moved it.
  - **BibTeX** of a paper, of its reference list, or of the references you checked: copied, or saved as a `.bib` file.
  - **Links in papers made without them**: citations like [3] and mentions of Figure 2, Table 1 or Section 4 become links you can
    follow and preview.

**Changed**

- The look, the letters (Archivo and Pretendard), the menus, toasts and the loading circle are the CSW Studio apps' shared ones.
- Pages are moved as things are in every CSW Studio list: the pages themselves carried, the others making room (Ctrl copies them).
- Linking a server of your own in the extension (1.0.1's Link addresses, Find, the toolbar's submenu) is gone: the hub does that
  now. Updating removes what it kept. The sites you allowed the extension to read stay allowed.
- The address of bibcat can no longer be set by hand: bibcat is at bibcat.ghyeok.com, or at your server's own site.

**Privacy**

- Your documents stay in your browser unless you put them on your bookshelf. Connected to a server, pdfcat keeps your pipelines,
  signatures and bookshelf there, and the CSW Studio apps' messages to each other go through it. Locked signatures and files are locked
  in your browser first. See the [privacy statement](https://pdfcat.ghyeok.com/privacy.html).

## 1.0.0 (2026-12-09)

The first release of pdfcat: a PDF editor and viewer that works entirely in your browser. Your files never leave it.

- **Organize**: merge, split, extract and delete pages; rotate by quarter turns or any angle; crop; undo everything
- **Read**: a viewer with tabs, an outline, two-page spreads, paper colours, search, link previews, and where you left off
- **Edit**: highlights, underlines, pens, notes, text boxes, shapes and Bézier paths; watermarks and page numbers; forms to fill in
  and design; signatures
- **Scans**: make photos of paper into PDFs; even out light, deskew and turn scans upright; read text (OCR, Korean and English) and
  correct it
- **Convert**: to Word, PowerPoint, Excel, Markdown, HTML, text, images and PDF/A; from Office files, Markdown, HTML, images and web
  pages
- **Review**: compare two documents; check references against Crossref, DataCite and Semantic Scholar; find hidden prompts
- **Protect**: passwords, certificate signatures, and checking the signatures a file has
- **Shrink**: compression that keeps text sharp and barcodes readable; flattening
- **Automate**: pipelines of these steps, run on many files at once
