import { useEffect, useState } from 'react'

type Theme = 'dark' | 'light' | 'system'
const key = 'polaris:theme'

function readTheme(): Theme {
  const value = localStorage.getItem(key)
  return value === 'system' || value === 'light' ? value : 'dark'
}

export function useTheme() {
  const [theme, setTheme] = useState(readTheme)
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const update = () => {
      const current = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme
      document.documentElement.dataset.theme = current
      void window.koreNext?.setTheme?.(theme)
    }
    const sync = (event: StorageEvent) => {
      if (event.key === key) setTheme(readTheme())
    }
    update()
    media.addEventListener('change', update)
    window.addEventListener('storage', sync)
    return () => {
      media.removeEventListener('change', update)
      window.removeEventListener('storage', sync)
    }
  }, [theme])
  return {
    theme,
    changeTheme(value: Theme) {
      setTheme(value)
      localStorage.setItem(key, value)
    },
  }
}
