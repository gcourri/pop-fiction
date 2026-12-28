import { CalendarDays, ChevronRight, Maximize2, MessageCircle, Vote } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { TodoItem } from '../lib/todo'

const ICON = { messages: MessageCircle, vote: Vote, repetition: CalendarDays }

function Row({ t, compact = false }: { t: TodoItem; compact?: boolean }) {
  const I = ICON[t.kind]
  return (
    <Link to={t.to} className={`flex items-center gap-2.5 transition-colors duration-500 hover:bg-white/[0.05] ${compact ? 'min-h-10 px-4' : 'min-h-10 px-3'}`}>
      <I className="h-4 w-4 shrink-0 text-outline" strokeWidth={1.6} aria-hidden />
      <span className="min-w-0 flex-1 truncate text-sm">{t.label}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
    </Link>
  )
}

/** Bulle en haut, à côté de la pastille du profil : le nombre de choses qui m'attendent. */
export function TodoBubble({ items }: { items: TodoItem[] }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const location = useLocation()
  useEffect(() => setOpen(false), [location.pathname, location.search])
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  if (!items.length) return null
  const n = items.length
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${n} chose${n > 1 ? 's' : ''} à faire`}
        className="pop flex h-11 min-w-11 items-center justify-center"
      >
        <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-outline px-1.5 text-xs font-semibold text-paper">{n}</span>
      </button>
      {open && (
        <div role="menu" className="menu-in absolute right-0 z-30 mt-1 w-[min(18rem,calc(100vw-2rem))] overflow-hidden rounded-[4px] border border-line bg-card py-1 shadow-lg">
          <Link to="/a-faire" className="flex min-h-9 items-center justify-between px-4 pt-0.5 transition-colors duration-500 hover:bg-white/[0.05]" aria-label="Ouvrir la liste À faire en grand">
            <span className="kicker-label">À faire</span>
            <Maximize2 className="h-3.5 w-3.5 text-muted" strokeWidth={1.75} aria-hidden />
          </Link>
          {items.map((t) => <Row key={t.key} t={t} compact />)}
        </div>
      )}
    </div>
  )
}

/** La liste « À faire » en grand, sur sa propre page. */
export function TodoList({ items }: { items: TodoItem[] }) {
  if (!items.length) return <p className="mt-6 px-0.5 text-muted">Rien à faire pour l’instant. Tout est à jour.</p>
  return (
    <ul className="stagger mt-3 flex flex-col gap-2">
      {items.map((t) => {
        const I = ICON[t.kind]
        return (
          <li key={t.key}>
            <Link to={t.to} className="flex min-h-16 items-center gap-3.5 rounded-[4px] border border-line bg-white/[0.02] px-4 transition-colors duration-500 hover:border-outline/45 hover:bg-white/[0.04]">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-outline/50 text-outline">
                <I className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden />
              </span>
              <span className="min-w-0 flex-1 text-[15px] font-medium">{t.label}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
