// The logo in corecat's loading circle (--app-logo), as a whole address from this page's own: a file, not a script in the page, which
// pdfcat's Content-Security-Policy doesn't run. Loaded before anything is drawn (index.html's <head>).
document.documentElement.style.setProperty('--app-logo', 'url("' + new URL('logo.svg', document.baseURI) + '")')
