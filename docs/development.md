# Developing pdfcat

All it takes is [uv](https://docs.astral.sh/uv/). Node.js and npm are installed into `.venv` too, and so are corecat's server and
pdfcat's plugin, for the plugin's test.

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
python tests/run.py pages view                   # only some (each tests/test_<name>.py); plugin needs no build
```

## Releasing

- **The site**: every push to `main` builds `apps/web` and publishes it on the `pages` branch, which GitHub Pages serves at https://pdfcat.ghyeok.com (`.github/workflows/pages.yml`; the branch has the built site and its `CNAME` only, in one commit).
- **A release**: one version for the web app, the extension and the plugin, in the root `package.json`. Pushing a tag `vX.Y.Z` builds the extension's ZIP for the Chrome Web Store and the plugin's wheel (`pdfcat-server`, with the built site in it), and puts both on the tag's GitHub release, its notes the version's section of `CHANGELOG.md` (`.github/workflows/release.yml`; run by hand, it only builds and tests). Then hubcat moves its pin to the new wheel. `npm run zip -w @pdfcat/extension` makes the same ZIP locally, in `apps/extension/.output`.
- **corecat**: from its release files. When corecat releases, the URLs in `apps/*/package.json` and `pyproject.toml` move on together; then `npm install` and `uv lock`.


How the code is laid out: [structure.md](structure.md).
