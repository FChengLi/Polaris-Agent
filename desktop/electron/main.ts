import { app, BrowserWindow, Menu, dialog, session, Notification, ipcMain, nativeTheme, shell } from 'electron'
import { spawn } from 'node:child_process'
import path from 'node:path'

app.setName('Polaris-Agent')
// Preserve the existing Chromium profile when changing the visible product name.
app.setPath('userData', path.join(app.getPath('appData'), 'KoreAgent Next'))
if (process.platform === 'win32') app.setAppUserModelId('com.polaris.agent')
const windowIcon = path.join(__dirname, '../../dist/brand/polaris-north-star.ico')
const projects = new Map<string, BrowserWindow>()
const approvals = new Map<string, BrowserWindow>()
function guard(win: BrowserWindow) {
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
}
function projectOf(sender: Electron.WebContents) {
  return new URL(sender.getURL()).searchParams.get('project') || 'default'
}

function surfaceUrl(hash = '') {
  const developmentUrl = process.env.VITE_DEV_SERVER_URL || (!app.isPackaged ? 'http://127.0.0.1:5173' : '')
  return developmentUrl ? `${developmentUrl}${hash}` : ''
}

function createWindow(project = 'default') {
  if (!/^(default|[a-f0-9]{32})$/.test(project)) throw Error('Invalid project')
  const previous = projects.get(project)
  if (previous) {
    previous.restore()
    previous.show()
    previous.focus()
    return
  }
  const query = { project }
  const windowsChrome = process.platform === 'win32'
  const titleBarColors = () => ({
    color: nativeTheme.shouldUseDarkColors ? '#1d2634' : '#f3f5f8',
    symbolColor: nativeTheme.shouldUseDarkColors ? '#e9edf5' : '#263141',
    height: 36,
  })
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 650,
    title: 'Polaris-Agent',
    backgroundColor: titleBarColors().color,
    icon: windowIcon,
    ...(windowsChrome
      ? { titleBarStyle: 'hidden' as const, titleBarOverlay: titleBarColors(), autoHideMenuBar: true }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  guard(win)
  projects.set(project, win)
  win.on('closed', () => {
    projects.delete(project)
    approvals.get(project)?.close()
  })
  const updateChrome = () => {
    if (!win.isDestroyed() && windowsChrome) {
      win.setTitleBarOverlay(titleBarColors())
      win.setBackgroundColor(titleBarColors().color)
    }
  }
  nativeTheme.on('updated', updateChrome)
  win.on('closed', () => nativeTheme.removeListener('updated', updateChrome))
  const developmentUrl = surfaceUrl()
  if (developmentUrl) win.loadURL(developmentUrl + '?project=' + project)
  else win.loadFile(path.join(__dirname, '../../dist/index.html'), { query })
}

function showApprovalWindow(project: string) {
  let approvalWindow = approvals.get(project)
  if (!approvalWindow) {
    approvalWindow = new BrowserWindow({
      width: 430,
      height: 390,
      minWidth: 380,
      minHeight: 330,
      title: 'Polaris-Agent · 操作确认',
      alwaysOnTop: true,
      resizable: true,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b2029' : '#ffffff',
      icon: windowIcon,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    guard(approvalWindow)
    approvals.set(project, approvalWindow)
    const url = surfaceUrl('?project=' + project + '#approval')
    if (url) void approvalWindow.loadURL(url)
    else
      void approvalWindow.loadFile(path.join(__dirname, '../../dist/index.html'), {
        hash: 'approval',
        query: { project },
      })
    approvalWindow.on('closed', () => {
      approvals.delete(project)
    })
  }
  approvalWindow.show()
  approvalWindow.focus()
}

app.whenReady().then(() => {
  if (process.platform === 'win32') Menu.setApplicationMenu(null)
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['ws://127.0.0.1/*'] }, (details, callback) => {
    if (details.webContents?.getURL().startsWith('file:')) details.requestHeaders['X-Polaris-Desktop'] = '1'
    callback({ requestHeaders: details.requestHeaders })
  })
  ipcMain.handle('open-external', (_e, url: string) => {
    const target = new URL(url)
    if (!['https:', 'http:'].includes(target.protocol)) throw Error('Unsupported URL')
    return shell.openExternal(target.href)
  })
  ipcMain.handle('choose-folder', async () => {
    const result = await dialog.showOpenDialog({ title: '打开项目', properties: ['openDirectory'] })
    return result.filePaths[0]
  })
  ipcMain.handle('open-project', (_, id: string) => createWindow(id))
  ipcMain.handle('terminal', async (_, cwd: string) => {
    if (process.platform !== 'win32' || !/^[a-z]:[\\/]/i.test(cwd)) throw Error('请选择 Windows 本地目录')
    const exe = path.join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    )
    await new Promise<void>((resolve, reject) => {
      const child = spawn(exe, ['-NoLogo', '-NoProfile', '-NoExit'], { cwd, detached: true, stdio: 'ignore' })
      child.once('error', reject)
      child.once('spawn', () => {
        child.unref()
        resolve()
      })
    })
  })
  ipcMain.handle('notify', (_e, title: string, body: string) => new Notification({ title, body }).show())
  ipcMain.handle('show-approval', (e) => showApprovalWindow(projectOf(e.sender)))
  ipcMain.handle('hide-approval', (e) => approvals.get(projectOf(e.sender))?.hide())
  ipcMain.handle('set-theme', (_event, theme: string) => {
    if (theme === 'system' || theme === 'light' || theme === 'dark') nativeTheme.themeSource = theme
  })
  createWindow()
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) createWindow()
  })
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
