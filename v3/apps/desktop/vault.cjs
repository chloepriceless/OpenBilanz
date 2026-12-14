const { app, protocol, session, BrowserWindow, Menu } = require('electron')
const { join, relative, extname, sep } = require('node:path')
const { readFile, readdir } = require('node:fs/promises')
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'obdesktop',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
])
const root = join(__dirname, app.isPackaged ? 'web' : '../web/dist')
const csp =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self' https://*.kunden.openbilanz.de http://*.localhost:13338; img-src 'self' data: blob:; worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.gz': 'application/gzip',
  '.webmanifest': 'application/manifest+json',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
}
let win
app.setName('OpenBilanz Tresor')
if (!app.isPackaged && process.env.OB_TEST_PROFILE) app.setPath('userData', process.env.OB_TEST_PROFILE)
app
  .whenReady()
  .then(async () => {
    const files = new Map()
    for (const path of await readdir(root, { recursive: true })) {
      const file = join(root, path)
      const type = mime[extname(file)]
      if (type && path !== 'sw.js')
        files.set('/' + relative(root, file).split(sep).join('/'), { file, type })
    }
    protocol.handle('obdesktop', async (req) => {
      const url = new URL(req.url)
      const entry = files.get(url.pathname)
      if (req.method !== 'GET' || url.host !== 'local' || !entry)
        return new Response(null, { status: 404 })
      let data = await readFile(entry.file)
      if (url.pathname === '/index.html')
        data = data.toString().replace('<head>', '<head><meta name="ob-vault" content="desktop">')
      return new Response(data, {
        headers: {
          'Content-Type': entry.type,
          'Content-Security-Policy': csp,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    })
    const s = session.defaultSession
    s.setPermissionRequestHandler((_, __, cb) => cb(false))
    s.setPermissionCheckHandler(() => false)
    s.webRequest.onBeforeRequest((req, next) => {
      const allowed =
        req.url.startsWith('obdesktop://local/') ||
        req.url.startsWith('blob:obdesktop://local/') ||
        req.url.startsWith('data:') ||
        (/^(https:\/\/k-(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4})\.kunden\.openbilanz\.de|http:\/\/k-(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4})\.localhost:13338)\/_vault$/.test(
          req.url
        ) &&
          ['OPTIONS', 'POST'].includes(req.method))
      next({ cancel: !allowed })
    })
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([{ role: 'editMenu' }, { role: 'windowMenu' }, { role: 'quit' }])
    )
    win = new BrowserWindow({
      width: 1320,
      height: 890,
      minWidth: 380,
      minHeight: 540,
      show: false,
      title: 'OpenBilanz Tresor',
      webPreferences: {
        nodeIntegration: false,
        sandbox: true,
        contextIsolation: true,
        webSecurity: true,
        webviewTag: false,
        allowRunningInsecureContent: false,
        devTools: !app.isPackaged,
        spellcheck: false,
      },
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e, url) => {
      if (url !== 'obdesktop://local/index.html') e.preventDefault()
    })
    win.webContents.on('will-attach-webview', (e) => e.preventDefault())
    win.once('ready-to-show', () => win.show())
    await win.loadURL('obdesktop://local/index.html')
  })
  .catch(() => app.exit(1))
app.on('window-all-closed', () => app.quit())
