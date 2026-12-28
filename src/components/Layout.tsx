import type React from 'react'
import { Suspense, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth, useMe } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { Avatar, Logo, Spinner } from './ui'
import PlayerBar from './PlayerBar'
import { PlayerProvider, usePlayer } from '../lib/player'
import { AudioLines, MessageCircle, Music, Ticket, Vote } from 'lucide-react'
import { useThreads } from '../lib/chat'


const NAV = [
  { to: '/', label: 'Répétitions', icon: AudioLines, end: true },
  { to: '/votes', label: 'Votes', icon: Vote, end: false },
  { to: '/morceaux', label: 'Morceaux', icon: Music, end: false },
  { to: '/concerts', label: 'Concerts', icon: Ticket, end: false },
  { to: '/discussions', label: 'Discussions', icon: MessageCircle, end: false },
]


/** Nombre de morceaux en vote que je n'ai pas encore notés (pastille sur l'onglet Votes). */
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

function Badge({ n, label }: { n: number; label?: string }) {
  if (!n) return null
  return (
    <span className="flex h-5 min-w-5 items-center justify-center rounded-full border border-outline/60 bg-accent-soft px-1 text-xs font-semibold text-accent-dark" aria-label={label ?? `${n} morceau${n > 1 ? 'x' : ''} à noter`}>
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

  const item = 'flex min-h-9 w-full items-center px-4 text-left hover:bg-accent-soft'
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-9 min-w-11 items-center justify-center rounded-full"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Menu du profil"
      >
        <Avatar id={me.id} name={me.display_name} size={34} />
      </button>
      {open && (
        <div role="menu" className="menu-in absolute right-0 z-30 mt-2 w-56 overflow-hidden rounded-xl border border-line bg-card py-1 shadow-lg">
          <p className="truncate px-4 py-2 text-sm text-muted">{me.display_name}</p>
          <Link role="menuitem" to="/profil" className={item}>Mon profil</Link>
          {isAdminRole && <Link role="menuitem" to="/admin" className={item}>Admin</Link>}
          <Link role="menuitem" to="/videos" className={item}>Page publique</Link>
          <button role="menuitem" onClick={signOut} className={`${item} text-red-400`}>Déconnexion</button>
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
  const threads = useThreads()
  const unread = threads?.filter((t) => t.unread > 0).length ?? 0
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 pt-3 lg:ml-[220px] lg:w-auto lg:max-w-none lg:justify-end lg:px-10">
        <Link to="/" className="block py-1 lg:hidden" aria-label="Pop Fiction, accueil"><Logo className="h-[40px]" /></Link>
        <ProfileMenu />
      </header>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[rgba(19,19,22,0.95)] pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:inset-y-0 lg:right-auto lg:w-[220px] lg:border-t-0 lg:border-r lg:bg-[rgba(19,19,22,0.6)] lg:px-3 lg:pt-6">
        <Link to="/" className="mb-8 hidden px-3 lg:block" aria-label="Pop Fiction, accueil"><Logo className="h-[40px]" /></Link>
        <nav className="mx-auto grid h-[var(--nav-h)] w-full max-w-3xl grid-cols-5 px-1 sm:px-4 lg:h-auto lg:grid-cols-1 lg:gap-1 lg:px-0" aria-label="Navigation principale">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                `navlink relative flex flex-col items-center justify-center gap-1 px-0.5 text-[10.5px] lg:flex-row lg:justify-start lg:gap-3 lg:rounded-sm lg:px-3 lg:py-2.5 lg:text-[13px] ${isActive ? 'font-medium text-ink' : 'font-normal text-muted hover:text-ink'}`
              }
            >
              <n.icon className="h-[18px] w-[18px] lg:h-4 lg:w-4" strokeWidth={1.5} aria-hidden />
              <span>{n.label}</span>
              {n.to === '/votes' && <span className="absolute top-1 left-1/2 ml-2 lg:static lg:ml-auto"><Badge n={todo} /></span>}
              {n.to === '/discussions' && <span className="absolute top-1 left-1/2 ml-2 lg:static lg:ml-auto"><Badge n={unread} label={`${unread} discussion${unread > 1 ? 's' : ''} avec du nouveau`} /></span>}
            </NavLink>
          ))}
        </nav>
      </div>

      <main className={`mx-auto w-full max-w-3xl px-4 pt-4 lg:ml-[calc(220px+max(0px,(100vw-220px-48rem)/2))] lg:px-6 ${current ? 'pb-[calc(var(--player-h,0px)+var(--nav-h)+2.5rem)]' : 'pb-[calc(var(--nav-h)+2.5rem)]'}`}>
        <Suspense fallback={<Spinner />}>
          <RouteFade>
            <Outlet />
          </RouteFade>
        </Suspense>
      </main>

      <PlayerBar />
    </div>
  )
}

/** Chaque page arrive en fondu léger. */

function RouteFade({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation()
  return <div key={pathname} className="rise">{children}</div>
}
