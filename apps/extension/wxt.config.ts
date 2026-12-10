import { readFileSync } from 'node:fs'
import { defineConfig } from 'wxt'
import { FAMILY, hello } from './family'

const version: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version

export default defineConfig({
  zip: { artifactTemplate: 'pdfcat-{{version}}-{{browser}}.zip' }, // (for the Chrome Web Store, and the release: see .github/workflows/release.yml)
  manifest: ({ mode }) => ({
    name: 'pdfcat',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    minimum_chrome_version: '123', // (what it uses: runtime.getContexts, checkVisibility, light-dark())
    // (made by apps/assets/icons/make.py)
    icons: { 16: 'icon/cat-16.png', 32: 'icon/cat-32.png', 48: 'icon/sheet-48.png', 128: 'icon/sheet-128.png' },
    action: { default_title: '__MSG_settings__', default_icon: { 16: 'icon/cat-16.png', 24: 'icon/cat-24.png', 32: 'icon/cat-32.png', 48: 'icon/cat-48.png' } },
    permissions: ['activeTab', 'scripting', 'contextMenus', 'storage'],
    // (files on this computer, once the user has switched that on in the extension's settings)
    host_permissions: ['file:///*', ...(mode === 'test' ? ['http://localhost/*', 'https://mine.example/*' /* (a server of one's own, linked: the browser can't be asked in the tests) */] : [])], // (the tests can't click the button, which is what allows a tab)
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    // (the family's apps: see family.ts. Neither asks the user for anything.)
    externally_connectable: { matches: [...FAMILY, ...(mode === 'test' || mode === 'development' ? ['http://localhost/*'] : [])] },
    web_accessible_resources: [{ resources: ['hello.json', 'link.html'], matches: ['<all_urls>'] }],
  }),
  hooks: {
    'build:publicAssets': (_wxt, files) => void files.push({ relativeDest: 'hello.json', contents: JSON.stringify(hello(version)) }),
  },
})
