const { app, BrowserWindow, ipcMain, Menu } = require('electron')
const path = require('node:path')
const test = !app.isPackaged && process.argv.includes('--preview')
const hidden = test || process.argv.includes('--offscreen-check')
const benchmark =
  (test && !!process.env.FRAME_BENCH) || (hidden && process.argv.includes('--measure-frames'))
if (!hidden || benchmark) {
  app.commandLine.appendSwitch('disable-frame-rate-limit')
  app.commandLine.appendSwitch('disable-gpu-vsync')
}
if (hidden) {
  require('node:os').setPriority(0, 10)
  app.commandLine.appendSwitch('mute-audio')
  app.commandLine.appendSwitch('disable-renderer-backgrounding')
}
if (test) {
  app.setPath('userData', path.resolve('work/preview'))
  if (benchmark) app.commandLine.appendSwitch('force-device-scale-factor', '1')
}
app.setAppUserModelId('studio.emberpool.desktop')
app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    useContentSize: true,
    minWidth: 940,
    minHeight: 610,
    backgroundColor: '#0b1210',
    icon: path.join(__dirname, 'assets/pool.ico'),
    show: !hidden,
    skipTaskbar: hidden,
    webPreferences: {
      offscreen: hidden && !benchmark,
      preload: path.join(__dirname, 'preload.cjs'),
      backgroundThrottling: !hidden,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  if (hidden && !benchmark) {
    win.webContents.setFrameRate(30)
    win.webContents.on('paint', () => {})
  } else if (!hidden) win.maximize()
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('before-input-event', (e, input) => {
    if (input.key === 'F11' && input.type === 'keyDown' && !input.isAutoRepeat) {
      e.preventDefault()
      win.setFullScreen(!win.isFullScreen())
    }
  })
  ipcMain.on('full', (_, v) => win.setFullScreen(!!v))
  for (let ev of ['enter-full-screen', 'leave-full-screen'])
    win.on(ev, () => win.webContents.send('fullscreen', win.isFullScreen()))
  ipcMain.on('quit', () => app.quit())
  if (test) require('../work/preview.cjs')(win, app)
  win.loadFile(path.join(__dirname, test ? 'preview.html' : 'index.html'))
})
app.on('window-all-closed', () => app.quit())
