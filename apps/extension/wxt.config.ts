import { readFileSync } from 'node:fs'
import { defineConfig } from 'wxt'
import { familyHooks, familyManifest, SITE_PERMISSIONS } from '@corecat/extension/wxt'

// The version is the repository's one, in its root package.json (the web's, the extension's and the plugin's)
// (the manifest takes only numbers: 2.0.0-dev is 2.0.0 there, and in hello.json as the extension answers it)
const version: string = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version.replace(/-.*/, '')

export default defineConfig({
  zip: { artifactTemplate: 'pdfcat-{{version}}-{{browser}}.zip' }, // (for the Chrome Web Store, and the release: see .github/workflows/release.yml)
  manifest: ({ mode }) => ({
    name: 'pdfcat',
    version,
    description: '__MSG_extDescription__',
    default_locale: 'en',
    minimum_chrome_version: '123', // (what it uses: runtime.getContexts, checkVisibility, light-dark())
    // (made by apps/assets/icons/make.py)
    icons: { 16: 'icon/cat-16.png', 32: 'icon/cat-32.png', 48: 'icon/sheet-48.png', 128: 'icon/sheet-128.png' },
    action: { default_title: '__MSG_settings__', default_icon: { 16: 'icon/cat-16.png', 24: 'icon/cat-24.png', 32: 'icon/cat-32.png', 48: 'icon/cat-48.png' } },
    // (`scripting` reads a PDF in its tab, and puts the connection script in the pages of a server's own site the user allowed: see
    // entrypoints/corecat-bridge.content.ts. Every site is optional, asked one at a time)
    permissions: [...new Set(['activeTab', 'scripting', 'contextMenus', 'storage', ...SITE_PERMISSIONS.permissions])],
    // (files on this computer, once the user has switched that on in the extension's settings)
    host_permissions: ['file:///*', ...(mode === 'test' ? ['http://localhost/*', 'http://*.own.localhost/*' /* (a server's own site, allowed already: the browser can't be asked in the tests) */] : [])], // (the tests can't click the button, which is what allows a tab)
    optional_host_permissions: SITE_PERMISSIONS.optional_host_permissions,
    // (the CSW Studio apps' pages, family protocol 1: corecat's. Neither asks the user for anything. allow.html: a server's own site
    // asks to be allowed there)
    ...familyManifest(mode, { webAccessible: ['allow.html'] }),
  }),
  hooks: familyHooks('pdfcat', version, ['open']),
})
