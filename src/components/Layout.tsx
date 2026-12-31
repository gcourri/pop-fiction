import type React from 'react'
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth, useMe } from '../lib/auth'
import { Avatar, Logo, Spinner } from './ui'
import PlayerBar from './PlayerBar'
import { PlayerProvider, usePlayer } from '../lib/player'
import { AudioLines, MessageCircle, Music, Ticket, Vote } from 'lucide-react'
import { useUnreadThreads } from '../lib/chat'
import { TAB_COLOR, tabOf, type Tab } from '../lib/tabs'
import { usePending } from '../lib/pending'


const NAV: { to: Tab; label: string; icon: typeof Music; end: boolean }[] = [
  { to: '/', label: 'Répétitions', icon: AudioLines, end: true },
  { to: '/votes', label: 'Propositions', icon: Vote, end: false },
  { to: '/morceaux', label: 'Répertoire', icon: Music, end: false },
  { to: '/concerts', label: 'Concerts', icon: Ticket, end: false },
  { to: '/discussions', label: 'Discussions', icon: MessageCircle, end: false },
]


function Badge({ n, label, on }: { n: number; label: string; /** Onglet ouvert : noir, pour se lire sur sa couleur. */ on: boolean }) {
  if (!n) return null
  return (
    <span className={`flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10.5px] leading-none font-bold ${on ? 'bg-ink text-paper' : 'bg-[var(--c)] text-[#0d0d0c]'}`} aria-label={label}>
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
        <Avatar id={me.id} name={me.display_name} size={36} />
      </button>
      {open && (
        <div role="menu" className="menu-in absolute right-0 z-30 mt-2 w-56 overflow-hidden rounded-xl bg-card py-1 shadow-[0_12px_32px_-12px_rgba(13,13,12,0.45)]">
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
  const pending = usePending()
  const tab = tabOf(useLocation().pathname)
  // La couleur de l'onglet ouvert sert dans toute la page.
  useLayoutEffect(() => { document.documentElement.style.setProperty('--tab', tab ? TAB_COLOR[tab] : '#c3c3bb') }, [tab])
  const unread = useUnreadThreads()
  const badge: Record<string, { n: number; label: string }> = {
    '/': { n: pending.rehearsals, label: `${pending.rehearsals} répétition${pending.rehearsals > 1 ? 's' : ''} sans ta réponse` },
    '/votes': { n: pending.votes, label: `${pending.votes} morceau${pending.votes > 1 ? 'x' : ''} à noter` },
    '/discussions': { n: unread, label: `${unread} discussion${unread > 1 ? 's' : ''} à lire` },
  }
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 pt-4 lg:ml-[220px] lg:w-auto lg:max-w-none lg:justify-end lg:px-10">
        <Link to="/" className="block py-1 lg:hidden" aria-label="Pop Fiction, accueil"><Logo className="h-[36px]" /></Link>
        <ProfileMenu />
      </header>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t-[1.5px] border-ink bg-paper pb-[env(safe-area-inset-bottom)] lg:inset-y-0 lg:right-auto lg:w-[220px] lg:border-t-0 lg:border-r-[1.5px] lg:px-3 lg:pt-6">
        <Link to="/" className="mb-8 hidden px-3 lg:block" aria-label="Pop Fiction, accueil"><Logo className="h-[36px]" /></Link>
        <nav className="mx-auto grid h-[var(--nav-h)] w-full max-w-3xl grid-cols-5 px-1 sm:px-3 lg:h-auto lg:grid-cols-1 lg:gap-1 lg:px-0" aria-label="Navigation principale">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              style={{ '--c': TAB_COLOR[n.to] } as React.CSSProperties}
              data-on={tab === n.to || undefined}
              className={() =>
                `navlink relative flex flex-col items-center justify-center gap-1 text-[9.5px] min-[360px]:text-[10.8px] lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:py-2.5 lg:text-[15px] font-semibold ${tab === n.to ? 'text-ink' : 'text-muted hover:text-ink'}`
              }
            >
              <span className="navicon"><n.icon className="h-[19px] w-[19px]" strokeWidth={1.8} aria-hidden /></span>
              <span>{n.label}</span>
              {badge[n.to] && <span className="absolute top-1 left-1/2 ml-2.5 lg:static lg:ml-auto"><Badge {...badge[n.to]!} on={tab === n.to} /></span>}
            </NavLink>
          ))}
        </nav>
      </div>

      <main className={`mx-auto w-full max-w-3xl px-4 pt-4 lg:ml-[calc(220px+max(0px,(100vw-220px-48rem)/2))] lg:px-6 ${current ? 'pb-[calc(var(--player-h,0px)+var(--nav-space)+env(safe-area-inset-bottom)+2rem)]' : 'pb-[calc(var(--nav-space)+env(safe-area-inset-bottom)+2rem)]'}`}>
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
