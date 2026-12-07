import { defineConfig } from 'wxt'

export default defineConfig({
  manifest: ({ mode }) => ({
    name: 'pdfcat',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    // (made by apps/assets/icons/make.py)
    icons: { 16: 'icon/cat-16.png', 32: 'icon/cat-32.png', 48: 'icon/sheet-48.png', 128: 'icon/sheet-128.png' },
    action: { default_title: '__MSG_openPage__', default_icon: { 16: 'icon/cat-16.png', 24: 'icon/cat-24.png', 32: 'icon/cat-32.png', 48: 'icon/cat-48.png' } },
    permissions: ['activeTab', 'scripting', 'contextMenus', 'storage'],
    // (files on this computer, once the user has switched that on in the extension's settings)
    host_permissions: ['file:///*', ...(mode === 'test' ? ['http://localhost/*'] : [])], // (the tests can't click the button, which is what allows a tab)
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    commands: { _execute_action: { suggested_key: { default: 'Alt+Shift+P' } } },
  }),
})
