import { Moon, Sun } from 'lucide-react'
import { useSyncExternalStore } from 'react'

function subscribe(listener: () => void) {
  const observer = new MutationObserver(listener)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  return () => observer.disconnect()
}
export function ThemeSwitcher({ expanded = false }: { expanded?: boolean }) {
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === 'dark')
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode'
  function select(theme: 'light' | 'dark') {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('eventflow.theme', theme) } catch { /* Storage can be unavailable. */ }
  }
  if (expanded) return <div className="theme-options" role="group" aria-label="Appearance">
    <button type="button" aria-pressed={!dark} onClick={() => select('light')}><Sun />Light</button>
    <button type="button" aria-pressed={dark} onClick={() => select('dark')}><Moon />Dark</button>
  </div>
  return <button type="button" className="icon-button" aria-label={label} title={label} onClick={() => select(dark ? 'light' : 'dark')}>
    {dark ? <Sun /> : <Moon />}
  </button>
}
