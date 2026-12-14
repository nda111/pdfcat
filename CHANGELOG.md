# Changelog

What changed in each release of pdfcat. The web app, the extension and the server plugin have one version together. The full notes,
with how to install and update, are on [GitHub Releases](https://github.com/nda111/pdfcat/releases).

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
