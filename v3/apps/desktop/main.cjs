const { app, BrowserWindow, session } = require('electron')
const { fork } = require('node:child_process')
const { join } = require('node:path')
const { randomBytes } = require('node:crypto')
let server, win
app.whenReady().then(() => {
  const db = process.env.OB_DB || join(app.getPath('userData'), 'desktop.sqlite')
  const token = randomBytes(32).toString('hex')
  const tenant = process.env.OB_TENANT || 'demo'
  session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false))
  server = fork(join(__dirname, '../../dist/server/index.mjs'), [], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      OB_DB: db,
      DATABASE_URL: '',
      OB_HOST: '127.0.0.1',
      PORT: '0',
      OB_DEMO: tenant === 'demo' ? '1' : '0',
      OB_USERS: JSON.stringify([{ name: 'Desktop', tenant, role: 'owner', token }]),
    },
  })
  server.once('message', ({ url }) => {
    win = new BrowserWindow({
      width: 1390,
      height: 950,
      show: !process.env.OB_SMOKE,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.loadURL(url + '/?server#token=' + token)
    // Playwright closes its own hidden window after checking the connection.
    if (process.env.OB_SMOKE && process.env.OB_SMOKE !== 'playwright')
      win.webContents.once('did-finish-load', () =>
        setTimeout(async () => {
          const ok = await win.webContents.executeJavaScript(
            "document.querySelector('.foot').innerText.includes('Desktop')"
          )
          console.log(ok ? 'Desktop OK' : 'Desktop fehlgeschlagen')
          server.kill()
          app.exit(ok ? 0 : 1)
        }, 1300)
      )
  })
  server.on('exit', () => {
    if (process.env.OB_SMOKE && !win) app.exit(1)
    else app.quit()
  })
})
app.on('window-all-closed', () => app.quit())
app.on('before-quit', () => server?.kill())
