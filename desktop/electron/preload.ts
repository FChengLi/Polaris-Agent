import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('koreNext', {
  platform: process.platform,
  setTheme: (theme: string) => ipcRenderer.invoke('set-theme', theme),
  openExternal: (url: string) => ipcRenderer.invoke('open-external', url),
  notify: (title: string, body: string) => ipcRenderer.invoke('notify', title, body),
  showApproval: () => ipcRenderer.invoke('show-approval'),
  hideApproval: () => ipcRenderer.invoke('hide-approval'),
})

