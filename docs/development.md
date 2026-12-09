# Developing pdfcat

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


How the code is laid out: [structure.md](structure.md).
