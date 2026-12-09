import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth, useMe } from '../lib/auth'
import { Avatar, Logo } from './ui'
import PlayerBar from './PlayerBar'
import { PlayerProvider, usePlayer } from '../lib/player'

const icons = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  votes: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9',
  concert: 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  library: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5z',
}

const NAV = [
  { to: '/', label: 'Accueil', icon: icons.home, end: true },
  { to: '/votes', label: 'Votes', icon: icons.votes, end: false },
  { to: '/concert', label: 'Concert', icon: icons.concert, end: false },
  { to: '/bibliotheque', label: 'Bibliothèque', icon: icons.library, end: false },
]

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  )
}

function ProfileMenu() {
  const me = useMe()
  const { isAdminRole, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const location = useLocation()

  useEffect(() => setOpen(false), [location.pathname])
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const item = 'flex min-h-11 w-full items-center px-4 text-left hover:bg-accent-soft'
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 min-w-11 items-center justify-center rounded-full"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Menu du profil"
      >
        <Avatar name={me.display_name} url={me.avatar_url} size={40} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-2 w-56 overflow-hidden rounded-xl border border-line bg-card py-1 shadow-lg">
          <p className="truncate px-4 py-2 text-sm text-muted">{me.display_name}</p>
          <Link role="menuitem" to="/profil" className={item}>Mon profil</Link>
          {isAdminRole && <Link role="menuitem" to="/admin" className={item}>Admin</Link>}
          <Link role="menuitem" to="/videos" className={item}>Page publique</Link>
          <button role="menuitem" onClick={signOut} className={`${item} text-red-700`}>Déconnexion</button>
        </div>
      )}
    </div>
  )
}

export default function Layout() {
  return (
    <PlayerProvider>
      <Shell />
    </PlayerProvider>
  )
}

function Shell() {
  const { current } = usePlayer()
  return (
    <div className="min-h-dvh md:flex">
      {/* Barre latérale (bureau) */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-card px-3 py-5 md:flex">
        <Link to="/" className="mb-8 px-3"><Logo /></Link>
        <nav className="flex flex-col gap-1" aria-label="Navigation principale">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                `flex min-h-11 items-center gap-3 rounded-xl px-3 font-medium ${isActive ? 'bg-accent-soft text-accent-dark' : 'text-ink hover:bg-paper'}`
              }
            >
              <Icon d={n.icon} />
              {n.label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="flex min-h-dvh flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-paper/95 px-4 py-2 backdrop-blur md:justify-end">
          <Link to="/" className="md:hidden"><Logo className="text-xl" /></Link>
          <ProfileMenu />
        </header>

        <main className={`mx-auto w-full max-w-3xl flex-1 px-4 pt-5 ${current ? 'pb-48 md:pb-28' : 'pb-28 md:pb-10'}`}>
          <Outlet />
        </main>
      </div>

      <PlayerBar />

      {/* Barre du bas (téléphone) */}
      <nav
        className="pb-safe fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-line bg-card md:hidden"
        aria-label="Navigation principale"
      >
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) =>
              `flex min-h-16 min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 text-base leading-tight tracking-tight font-medium ${isActive ? 'text-accent' : 'text-muted'}`
            }
          >
            <Icon d={n.icon} />
            {n.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
