import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('koreNext', {
  chooseFolder: () => ipcRenderer.invoke('choose-folder'),
  openProject: (id: string) => ipcRenderer.invoke('open-project',id),
  terminal: (cwd: string) => ipcRenderer.invoke('terminal',cwd),
  platform: process.platform,
  setTheme: (theme: string) => ipcRenderer.invoke('set-theme', theme),
  openExternal: (url: string) => ipcRenderer.invoke('open-external', url),
  notify: (title: string, body: string) => ipcRenderer.invoke('notify', title, body),
  showApproval: () => ipcRenderer.invoke('show-approval'),
  hideApproval: () => ipcRenderer.invoke('hide-approval'),
})

