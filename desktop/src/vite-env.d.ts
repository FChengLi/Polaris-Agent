/// <reference types="vite/client" />
declare global {
  interface Window {
    koreNext?: {
      chooseFolder(): Promise<string | undefined>
      openProject(id: string): Promise<void>
      terminal(cwd: string): Promise<void>
      platform?: string
      setTheme?(theme: string): Promise<void>
      openExternal(url: string): Promise<void>
      notify(title: string, body: string): Promise<void>
      showApproval(): Promise<void>
      hideApproval(): Promise<void>
    }
  }
}
export {}
