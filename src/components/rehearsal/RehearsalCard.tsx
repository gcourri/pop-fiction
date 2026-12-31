import { ChevronDown } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useRpc } from '../../lib/rpc'
import { useAuth, useMe } from '../../lib/auth'
import { formatDate } from '../../lib/format'
import { Notice } from '../ui'
import { Dots } from '../MemberDot'
import Answers, { type Answer } from '../Answers'
import ProgramEditor from './ProgramEditor'
import Tools from './Tools'
import { GREY, MINE, TO_ANSWER, TO_PRESENCE, dayTitle, hours, inDays, isPast, longDay, recentlyMoved, type Member, type Presence, type RehearsalRow, type Song } from './shared'

/** Une répétition fixée. En grand : la prochaine, avec les réponses. En petit : les suivantes et les passées ; un clic la déplie. */
export default function RehearsalCard({ r, active, answers, lead, big, open, unread, onToggle, onEdit, onChange }: {
  r: RehearsalRow
  active: Member[]
  answers: Map<string, Presence>
  lead: boolean
  big: boolean
  open: boolean
  unread: boolean
  onToggle: () => void
  onEdit: () => void
  onChange: () => Promise<void>
}) {
  const canEdit = useAuth().can('repetitions')
  const me = useMe()
  const { busy, error, rpc } = useRpc()
  const [editing, setEditing] = useState(false)
  /** Ma réponse, affichée dès le toucher. */
  const [quick, setQuick] = useState<Answer | null | undefined>(undefined)
  useEffect(() => setQuick(undefined), [answers])
  const past = isPast(r)
  const wide = big || open
  const songs = r.rehearsal_songs.map((x) => x.songs).filter((s): s is Song => Boolean(s))
  const coming = active.filter((m) => answers.get(m.id) === 'present').map((m) => m.id)
  const of = (id: string) => {
    if (id === me.id && quick !== undefined) return quick ?? undefined
    const p = answers.get(id)
    return p && TO_ANSWER[p]
  }
  async function answer(a: Answer | null) {
    setQuick(a)
    if (await rpc('set_my_presence', { p_rehearsal: r.id, p_presence: a && TO_PRESENCE[a] })) await onChange()
    else setQuick(undefined)
  }
  const moved = !past && recentlyMoved(r) && <p className="mb-1.5 text-sm text-amber-300">Date changée, c’était le {formatDate(r.previous_date!, { weekday: 'long', day: 'numeric', month: 'long' })}</p>

  if (!wide)
    return (
      <li className={`flex min-h-[118px] flex-col justify-between gap-3 rounded-xl bg-card p-3.5 ${past ? 'opacity-75' : ''}`}>
        <button onClick={onToggle} aria-expanded={false} className="block w-full text-left">
          {moved}
          <span className="name block text-[1.45rem] leading-none">{dayTitle(r.date)}</span>
          <span className="mt-1.5 block truncate text-xs text-muted">{r.place ?? hours(r)}</span>
        </button>
        {!past && !answers.has(me.id) ? <button onClick={onToggle} className={`${MINE} w-full`}>Répondre</button> : <Dots ids={coming} size={26} />}
      </li>
    )

  return (
    <li className={`col-span-2 rounded-xl p-3.5 ${lead ? 'lead pt-4' : 'bg-card'}`}>
      {moved}
      <div className={`grid grid-cols-[1fr_auto] items-start gap-3 ${big ? '' : 'cursor-pointer'}`} onClick={big ? undefined : onToggle}>
        <h2 className={lead ? 'title' : 'name text-[1.45rem] leading-tight'}>
          {dayTitle(r.date)}
          <span className={`block text-muted ${lead ? '' : 'text-base font-medium tracking-normal'}`}>{past ? '' : inDays(r.date)}</span>
        </h2>
        <p className="max-w-36 pt-1 text-right text-xs leading-snug text-muted">{r.place}<span className="block">{hours(r)}</span></p>
      </div>
      {!past && <div className={`flex ${lead ? 'mt-5' : 'mt-3.5'}`}><Answers members={active} of={of} busy={busy} onAnswer={answer} about={longDay(r.date)} /></div>}
      {past && coming.length > 0 && <div className="mt-3"><Dots ids={coming} /></div>}
      {error && <div className="mt-2"><Notice kind="error">{error}</Notice></div>}

      <div className="mt-1.5 -mb-1.5 flex min-h-10 items-center justify-between">
        <button onClick={onToggle} aria-expanded={open} className="flex min-h-10 items-center gap-1.5 font-semibold">
          {big ? <>Programme<span className="font-medium text-muted">{songs.length ? `${songs.length} morceau${songs.length > 1 ? 'x' : ''}` : 'vide'}</span></> : 'Refermer'}
          <ChevronDown className={`h-4 w-4 transition-transform duration-500 ${open ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        <Tools id={r.id} unread={unread} onEdit={canEdit ? onEdit : undefined} />
      </div>
      {open && (
        <section className="reveal mt-1 border-t border-line pt-2" aria-label="Programme">
          {editing ? (
            <ProgramEditor r={r} onChange={() => void onChange()} />
          ) : songs.length > 0 ? (
            <ol className="gap-x-6 sm:columns-2">
              {songs.map((x, i) => (
                <li key={x.id} className="break-inside-avoid">
                  <Link to={`/morceau/${x.id}`} className="flex min-h-9 items-baseline gap-2 py-1.5">
                    <span className="w-4 shrink-0 text-muted tabular-nums">{i + 1}</span>
                    <span className="min-w-0 truncate"><span className="font-semibold">{x.title}</span> <span className="text-muted">{x.artist}</span></span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : (
            <p className="py-1.5 text-muted">Pas encore de programme.</p>
          )}
          {canEdit && <button onClick={() => setEditing(!editing)} className={`${GREY} mt-1.5 mb-1.5`}>{editing ? 'Terminé' : songs.length ? 'Modifier le programme' : 'Ajouter des morceaux'}</button>}
        </section>
      )}
    </li>
  )
}

