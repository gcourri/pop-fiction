import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth, useMe } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { Avatar, Logo } from './ui'
import PlayerBar from './PlayerBar'
import { PlayerProvider, usePlayer } from '../lib/player'

const icons = {
  votes: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9',
  concert: 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  library: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5z',
}

const NAV = [
  { to: '/', label: 'Concerts', icon: icons.concert, end: true },
  { to: '/votes', label: 'Votes', icon: icons.votes, end: false },
  { to: '/bibliotheque', label: 'Bibliothèque', icon: icons.library, end: false },
]

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  )
}

/** Nombre de votes en cours où je n'ai pas encore voté (pastille sur l'onglet Votes). */
function useVotesToDo() {
  const me = useMe()
  const location = useLocation()
  const [count, setCount] = useState(0)
  useEffect(() => {
    Promise.all([
      supabase.from('songs').select('id').eq('status', 'en_vote'),
      supabase.from('votes').select('song_id').eq('member_id', me.id),
    ]).then(([s, v]) => {
      const done = new Set(((v.data ?? []) as { song_id: string }[]).map((r) => r.song_id))
      setCount(((s.data ?? []) as { id: string }[]).filter((r) => !done.has(r.id)).length)
    })
  }, [me.id, location.pathname, location.key])
  return count
}

function Badge({ n }: { n: number }) {
  if (!n) return null
  return (
    <span className="absolute -top-1 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-bold text-white" aria-label={`${n} vote${n > 1 ? 's' : ''} à faire`}>
      {n}
    </span>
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
  const todo = useVotesToDo()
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
              <span className="relative"><Icon d={n.icon} />{n.to === '/votes' && <Badge n={todo} />}</span>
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

        <main className={`mx-auto w-full max-w-3xl flex-1 px-4 pt-5 ${current ? 'pb-[calc(var(--player-h,0px)+5.5rem)] md:pb-[calc(var(--player-h,0px)+2rem)]' : 'pb-28 md:pb-10'}`}>
          <Outlet />
        </main>
      </div>

      <PlayerBar />

      {/* Barre du bas (téléphone) */}
      <nav
        className="pb-safe fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 border-t border-line bg-card md:hidden"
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
            <span className="relative"><Icon d={n.icon} />{n.to === '/votes' && <Badge n={todo} />}</span>
            {n.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
