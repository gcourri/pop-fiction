import { CalendarDays, ChevronRight, MessageCircle, Vote } from 'lucide-react'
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
          <p className="px-4 pt-1.5 pb-1 kicker-label">À faire</p>
          {items.map((t) => <Row key={t.key} t={t} compact />)}
        </div>
      )}
    </div>
  )
}

/** En haut de la page Répétitions : la même liste, en clair. */
export function TodoStrip({ items }: { items: TodoItem[] }) {
  if (!items.length) return null
  return (
    <section className="reveal mt-3 overflow-hidden rounded-[4px] border border-outline/35 bg-outline/[0.04]" aria-label="À faire">
      <p className="px-3 pt-2 kicker-label">À faire</p>
      <div className="flex flex-col py-1">{items.map((t) => <Row key={t.key} t={t} />)}</div>
    </section>
  )
}
