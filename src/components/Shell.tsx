import { Moon, Sun } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { brand } from '@/theme/brand'
import { Logo } from './Logo'
import { cx, IconButton } from './ui'

export function ThemeToggle({ className }: { className?: string }) {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark')
  const toggle = () => {
    const next = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem('theme', next) } catch { /* private browsing */ }
    setDark(!dark)
  }
  return <IconButton label={dark ? 'Use light mode' : 'Use dark mode'} onClick={toggle} className={className}>{dark ? <Sun className="size-5" /> : <Moon className="size-5" />}</IconButton>
}
export function usePageTitle(title?: string) {
  useEffect(() => { document.title = title ? `${title} | ${brand.name}` : brand.siteTitle }, [title])
}
const links = [['/', 'Home'], ['/live', 'Scores'], ['/history', 'History']] as const

/** Page frame. The masthead always wears the logo's gradient; `hero` extends it. */
export function Shell({ children, hero, overlap }: { children: ReactNode; hero?: ReactNode; overlap?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}
        className="sr-only z-50 rounded-control bg-surface px-4 py-2 focus:not-sr-only focus:absolute focus:top-3 focus:left-3">Skip to content</a>
      <header className="brand-band">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to="/" aria-label="YM Dallas tournaments home" className="rounded-lg focus-visible:outline-white"><Logo className="h-10 sm:h-12" /></Link>
          <nav aria-label="Main" className="flex items-center gap-0.5 sm:gap-1">
            {links.map(([to, label]) => (
              <NavLink key={to} to={to} end className={({ isActive }) => cx('flex min-h-11 items-center rounded-control px-2.5 text-[0.9375rem] font-semibold transition hover:bg-white/15 focus-visible:outline-white sm:px-4', isActive ? 'text-white underline decoration-2 underline-offset-8' : 'text-white/80')}>{label}</NavLink>
            ))}
            <ThemeToggle className="hover:bg-white/15 focus-visible:outline-white" />
          </nav>
        </div>
        {hero && <div className={cx('mx-auto max-w-6xl px-4 pt-6 sm:px-6 sm:pt-12', overlap ? 'pb-28 sm:pb-36' : 'pb-8 sm:pb-12')}>{hero}</div>}
      </header>
      <main id="main" tabIndex={-1} className={cx('mx-auto w-full max-w-6xl flex-1 px-4 pb-16 outline-none sm:px-6', overlap ? '-mt-20 sm:-mt-24' : 'pt-6 sm:pt-8')}>{children}</main>
      <footer className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-6 text-sm text-muted sm:px-6">
        <span>{brand.name}</span>
        <Link to="/admin" className="rounded py-2 hover:text-ink">Organizer sign in</Link>
      </footer>
    </div>
  )
}
