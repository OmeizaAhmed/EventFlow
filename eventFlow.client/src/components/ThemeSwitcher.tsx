import { Moon, Sun } from 'lucide-react'
import { useSyncExternalStore } from 'react'

function subscribe(listener: () => void) {
  const observer = new MutationObserver(listener)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  return () => observer.disconnect()
}
export function ThemeSwitcher() {
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === 'dark')
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode'
  function toggle() {
    const theme = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('eventflow.theme', theme) } catch { /* Storage can be unavailable. */ }
  }
  return <button type="button" className="icon-button" aria-label={label} title={label} onClick={toggle}>
    {dark ? <Sun /> : <Moon />}
  </button>
}
