import { defineConfig } from 'wxt'

export default defineConfig({
  manifest: ({ mode }) => ({
    name: 'pdfcat',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    action: { default_title: '__MSG_openPage__' },
    permissions: ['activeTab', 'scripting', 'contextMenus', 'storage'],
    // (files on this computer, once the user has switched that on in the extension's settings)
    host_permissions: ['file:///*', ...(mode === 'test' ? ['http://localhost/*'] : [])], // (the tests can't click the button, which is what allows a tab)
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    commands: { _execute_action: { suggested_key: { default: 'Alt+Shift+P' } } },
  }),
})
