import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, MessageCircle, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { refreshPending } from '../lib/pending'
import { supabase } from '../lib/supabase'
import { useAuth, useMe } from '../lib/auth'
import { formatDate } from '../lib/format'
import { useMemberLook } from '../lib/memberLook'
import { threadKey, useThreads } from '../lib/chat'
import type { Rehearsal, SongStatus } from '../lib/types'
import { Button, EmptyState, Field, Notice, Spinner } from '../components/ui'
import MemberDot, { DotFace } from '../components/MemberDot'
import { Grip, useSortable } from '../components/sortable'

interface Song { id: string; title: string; artist: string }
interface Candidate extends Song { status: SongStatus }
type RehearsalRow = Rehearsal & { rehearsal_songs: { song_id: string; position: number; songs: Song | null }[] }
interface ConcertRow { id: string; title: string; date: string | null; concert_songs: { song_id: string; songs: Song | null }[] }
interface Member { id: string; display_name: string; active: boolean }
type Presence = 'present' | 'absent' | 'peut_etre'
type Avail = 'oui' | 'peut_etre' | 'non'
interface Option { id: string; rehearsal_id: string; date: string; place: string | null; start_time: string | null; end_time: string | null; option_answers: { member_id: string; answer: Avail }[] }

/** Date du jour au format AAAA-MM-JJ, en heure locale. */
function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase())
const longDay = (d: string) => cap(formatDate(d, { weekday: 'long', day: 'numeric', month: 'long' }))
const shortDay = (d: string) => formatDate(d, { day: 'numeric', month: 'short' })
function hour(t: string | null) {
  if (!t) return null
  const [h, m] = t.split(':')
  return `${Number(h)} h${m && m !== '00' ? ` ${m}` : ''}`
}
function hours(r: { start_time: string | null; end_time: string | null }) {
  const a = hour(r.start_time)
  const b = hour(r.end_time)
  return a && b ? `${a} – ${b}` : a ? `à partir de ${a}` : null
}
const isPast = (r: Rehearsal) => r.status === 'confirmee' && r.date < today()
/** Une date déplacée est signalée pendant deux semaines. */
const recentlyMoved = (r: Rehearsal) => Boolean(r.previous_date && r.date_changed_at && Date.now() - new Date(r.date_changed_at).getTime() < 14 * 86400000)

const ICON = {
  oui: <Check className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden />,
  peut_etre: <span className="font-display text-sm leading-none font-semibold" aria-hidden>~</span>,
  non: <X className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden />,
}
/** Tableau de dates : ai-je répondu partout ? */
function MyState({ state }: { state: 'ok' | 'todo' | null }) {
  if (!state) return null
  if (state === 'todo') return <span className="mx-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-outline" aria-label="Tu n’as pas encore répondu" title="Tu n’as pas encore répondu" />
  return <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-yes/15 text-yes" aria-label="Tu as répondu" title="Tu as répondu">{ICON.oui}</span>
}

/**
 * Qui vient : contour plein = vient, barré = absent, pointillé = pas sûr ou pas répondu.
 * Toujours dans le même ordre, pour comparer les répétitions d'un coup d'œil.
 */
function Attendance({ active, answers }: { active: Member[]; answers: Map<string, Presence> }) {
  const look = useMemberLook()
  return (
    <span className="flex shrink-0 gap-[3px]">
      {active.map((m) => {
        const p = answers.get(m.id)
        const word = p === 'present' ? 'vient' : p === 'absent' ? 'absent' : p === 'peut_etre' ? 'peut-être' : 'pas répondu'
        return (
          <span key={m.id} title={`${m.display_name} : ${word}`}>
            <span className="sr-only">{m.display_name} : {word}. </span>
            <span aria-hidden><DotFace label={look.label(m.id) ?? '?'} color={look.color(m.id)} size={22} muted={p !== 'present'} dashed={p !== 'present' && p !== 'absent'} struck={p === 'absent'} /></span>
          </span>
        )
      })}
    </span>
  )
}

export default function RehearsalsPage() {
  const { isAdmin } = useAuth()
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const [rehearsals, setRehearsals] = useState<RehearsalRow[] | null>(null)
  const [options, setOptions] = useState<Option[]>([])
  /** Réponses de chacun, par répétition. */
  const [answers, setAnswers] = useState<Map<string, Map<string, Presence>>>(new Map())
  const [members, setMembers] = useState<Member[]>([])
  const [concerts, setConcerts] = useState<ConcertRow[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [mode, setMode] = useState<'voir' | 'nouvelle' | 'modifier'>('voir')
  /** Répétition où l'on ajoute des dates ; `n` change à chaque demande. */
  const [addTo, setAddTo] = useState<{ id: string; n: number } | null>(null)
  const [showPast, setShowPast] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const threads = useThreads()

  const load = useCallback(async (select?: string) => {
    const [r, c, o, a, m] = await Promise.all([
      supabase.from('rehearsals').select('*, rehearsal_songs(song_id, position, songs(id, title, artist))').order('date').order('start_time', { nullsFirst: true }),
      supabase.from('concerts').select('id, title, date, concert_songs(song_id, songs(id, title, artist))').eq('status', 'en_preparation').order('date', { nullsFirst: false }),
      supabase.from('rehearsal_options').select('id, rehearsal_id, date, start_time, end_time, place, option_answers(member_id, answer)').order('date').order('start_time', { nullsFirst: true }),
      supabase.from('rehearsal_attendance').select('rehearsal_id, member_id, presence'),
      supabase.from('profiles').select('id, display_name, active').order('display_name'),
    ])
    const list = ((r.data ?? []) as unknown as RehearsalRow[]).map((x) => ({ ...x, rehearsal_songs: [...x.rehearsal_songs].sort((a, b) => a.position - b.position) }))
    setRehearsals(list)
    setConcerts((c.data ?? []) as unknown as ConcertRow[])
    setOptions((o.data ?? []) as unknown as Option[])
    const by = new Map<string, Map<string, Presence>>()
    for (const x of (a.data ?? []) as { rehearsal_id: string; member_id: string; presence: Presence }[]) by.set(x.rehearsal_id, (by.get(x.rehearsal_id) ?? new Map()).set(x.member_id, x.presence))
    setAnswers(by)
    setMembers((m.data ?? []) as Member[])
    setSelected((cur) => (select && list.some((x) => x.id === select) ? select : cur && list.some((x) => x.id === cur) ? cur : null))
  }, [])

  // Un lien partagé (« #/?r=… ») ouvre directement la répétition.
  const linked = params.get('r')
  useEffect(() => {
    load(linked ?? undefined)
  }, [load, linked])

  const reload = async (id?: string) => {
    await load(id)
    refreshPending()
  }

  if (!rehearsals) return <Spinner />
  const active = members.filter((m) => m.active)
  const toFix = rehearsals.filter((r) => r.status === 'a_fixer')
  const upcoming = rehearsals.filter((r) => r.status === 'confirmee' && r.date >= today())
  const past = rehearsals.filter(isPast).reverse()
  const current = rehearsals.find((r) => r.id === selected)
  const optionsOf = (id: string) => options.filter((o) => o.rehearsal_id === id)
  const unread = (id: string) => (threads?.find((t) => t.thread_key === threadKey('repetition', id))?.unread ?? 0) > 0

  function state(r: RehearsalRow): 'ok' | 'todo' | null {
    if (r.status === 'a_fixer') return optionsOf(r.id).every((o) => o.option_answers.some((x) => x.member_id === me.id)) ? 'ok' : 'todo'
    return isPast(r) || answers.get(r.id)?.has(me.id) ? null : 'todo'
  }

  const openAdd = (id: string) => {
    setSelected(id)
    setAddTo((cur) => ({ id, n: (cur?.n ?? 0) + 1 }))
  }
  /** Un tableau de dates est déjà ouvert : la date s'y ajoute. Sinon, on en commence un. */
  const addDate = () => {
    setNotice(null)
    if (toFix[0]) openAdd(toFix[0].id)
    else setMode('nouvelle')
  }
  const toggle = (id: string) => {
    setSelected((cur) => (cur === id ? null : id))
    if (linked) setParams({}, { replace: true })
  }
  const card = (r: RehearsalRow) => (
    <RehearsalCard key={r.id} r={r} active={active} answers={answers.get(r.id) ?? NOBODY} options={optionsOf(r.id)} state={state(r)} open={r.id === selected} next={r.id === upcoming[0]?.id} onToggle={() => toggle(r.id)}>
      <Detail r={r} mine={answers.get(r.id)?.get(me.id)} options={optionsOf(r.id)} active={active} members={members} rehearsals={rehearsals} concerts={concerts} unread={unread(r.id)} adding={addTo?.id === r.id ? addTo.n : 0} onEdit={() => setMode('modifier')} onChange={() => reload(r.id)} />
    </RehearsalCard>
  )

  return (
    <div>
      <div className="flex items-center justify-between pt-1">
        <div className="kicker-label px-0.5">{mode === 'nouvelle' ? 'Proposer une date' : mode === 'modifier' ? 'Modifier la répétition' : 'Répétitions'}</div>
        {isAdmin && mode === 'voir' && (
          <button onClick={addDate} className="ov flex h-8 w-8 items-center justify-center rounded-full border border-outline/60 text-outline" aria-label="Proposer une date" title="Proposer une date">
            <Plus className="h-4 w-4" strokeWidth={2} aria-hidden />
          </button>
        )}
      </div>
      {notice && <div className="mt-3"><Notice kind="ok">{notice}</Notice></div>}

      {mode === 'nouvelle' ? (
        <RehearsalForm
          onCancel={() => setMode('voir')}
          onSaved={async (id) => {
            setMode('voir')
            await reload(id)
            openAdd(id)
          }}
        />
      ) : mode === 'modifier' && current ? (
        <RehearsalForm
          initial={current}
          onCancel={() => setMode('voir')}
          onSaved={async () => {
            setMode('voir')
            await reload(current.id)
          }}
          onDeleted={async () => {
            setMode('voir')
            setNotice('Répétition supprimée.')
            setSelected(null)
            await reload()
          }}
        />
      ) : (
        <>
          {toFix.length + upcoming.length === 0 ? (
            <EmptyState
              title="Pas de répétition prévue"
              text={isAdmin ? 'Propose une première date : tu pourras en ajouter d’autres à côté.' : 'Jean-Pierre ajoutera bientôt la prochaine date.'}
              action={isAdmin ? <Button variant="secondary" onClick={addDate}>Proposer une date</Button> : undefined}
            />
          ) : (
            <ul className="stagger mt-3 flex flex-col gap-2">
              {toFix.map(card)}
              {toFix.length > 0 && upcoming.length > 0 && <li aria-hidden className="h-1.5" />}
              {upcoming.map(card)}
            </ul>
          )}
          {past.length > 0 && (
            <section className="mt-7">
              <button onClick={() => setShowPast(!showPast)} aria-expanded={showPast} className="flex min-h-9 items-center gap-1.5 text-sm font-medium text-muted hover:text-ink">
                Répétitions passées ({past.length}) <ChevronDown className={`h-4 w-4 transition-transform duration-500 ${showPast ? 'rotate-180' : ''}`} aria-hidden />
              </button>
              {showPast && <ul className="stagger mt-2 flex flex-col gap-2">{past.map(card)}</ul>}
            </section>
          )}
        </>
      )}
    </div>
  )
}

const dayParts = (d: string) => ({
  wd: formatDate(d, { weekday: 'short' }),
  n: formatDate(d, { day: 'numeric' }),
  mo: formatDate(d, { month: 'short' }),
})

const NOBODY = new Map<string, Presence>()

/** Une répétition = une case : la date à gauche, qui vient à droite ; un clic la déplie. */
function RehearsalCard({ r, active, answers, options, state, open, next, onToggle, children }: { r: RehearsalRow; active: Member[]; answers: Map<string, Presence>; options: Option[]; state: 'ok' | 'todo' | null; open: boolean; next: boolean; onToggle: () => void; children: ReactNode }) {
  const past = isPast(r)
  const fix = r.status === 'a_fixer'
  const d = dayParts(r.date)
  const n = options.length
  return (
    <li className={`rounded-[4px] border transition-colors duration-500 ${fix ? 'border-outline/60 bg-outline/[0.04]' : open ? 'border-outline/45 bg-white/[0.035]' : next ? 'border-white/20 bg-white/[0.03] hover:bg-white/[0.05]' : 'border-line bg-white/[0.015] hover:bg-white/[0.04]'} ${past && !open ? 'opacity-70' : ''}`}>
      {!fix && !past && recentlyMoved(r) && <p className="px-3 pt-2 text-xs text-amber-300">Date changée · c’était le {formatDate(r.previous_date!, { weekday: 'long', day: 'numeric', month: 'short' })}</p>}
      <button onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
        {fix ? (
          <span className="flex h-[52px] w-12 shrink-0 items-center justify-center rounded-[3px] border border-outline/50 text-outline" aria-hidden>
            <CalendarDays className="h-5 w-5" strokeWidth={1.5} />
          </span>
        ) : (
          <span className={`relative flex w-12 shrink-0 flex-col items-center rounded-[3px] py-1 leading-none ${next ? 'bg-white/[0.1]' : 'bg-white/[0.05]'}`} aria-hidden>
            <span className="text-[10px] tracking-[0.08em] uppercase">{d.wd}</span>
            <span className="my-0.5 font-display text-xl font-semibold">{d.n}</span>
            <span className="text-[9.5px] text-muted">{d.mo}</span>
            {state === 'todo' && <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-outline ring-2 ring-card" />}
          </span>
        )}
        <span className="min-w-0 flex-1">
          {fix ? (
            <>
              <span className="block truncate text-base font-medium">{r.place ?? 'Dates à choisir'}</span>
              <span className="mt-0.5 block truncate text-sm text-muted">{[`${n} date${n > 1 ? 's' : ''} à choisir`, r.deadline && `avant le ${shortDay(r.deadline)}`].filter(Boolean).join(' · ')}</span>
            </>
          ) : (
            <>
              <span className="sr-only">{longDay(r.date)} · {state === 'todo' && 'tu n’as pas encore répondu · '}</span>
              <span className="block truncate text-base font-medium">{r.place ?? longDay(r.date)}</span>
              <span className="mt-0.5 flex min-h-[22px] items-center justify-between gap-2 text-sm text-muted">
                <span className="truncate">{hours(r) ?? (r.place ? longDay(r.date) : '')}</span>
                <span className="sm:hidden"><Attendance active={active} answers={answers} /></span>
              </span>
            </>
          )}
        </span>
        {!fix && <span className="hidden sm:block"><Attendance active={active} answers={answers} /></span>}
        {fix && <MyState state={state} />}
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform duration-500 ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && <div className="reveal border-t border-line px-3 pb-3">{children}</div>}
    </li>
  )
}

function Detail({ r, mine, options, active, members, rehearsals, concerts, unread, adding, onEdit, onChange }: {
  r: RehearsalRow
  mine: Presence | undefined
  options: Option[]
  active: Member[]
  members: Member[]
  rehearsals: RehearsalRow[]
  concerts: ConcertRow[]
  unread: boolean
  /** Change à chaque fois qu'on demande à ajouter une date ; 0 sinon. */
  adding: number
  onEdit: () => void
  onChange: () => void
}) {
  const { isAdmin } = useAuth()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const past = isPast(r)
  const fix = r.status === 'a_fixer'

  /** La discussion de cette répétition ; `draft` : début de message déjà écrit. */
  const chat = `/discussions/${threadKey('repetition', r.id)}`

  async function rpc(fn: string, args: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) {
      setError(error.message)
      return false
    }
    return true
  }

  const songs = r.rehearsal_songs.map((x) => x.songs).filter((s): s is Song => Boolean(s))
  // Le prochain concert après cette répétition : ceux de ses morceaux qui ne sont prévus
  // dans aucune répétition d'ici là font l'objet d'une alerte.
  const concert = concerts.find((c) => c.date && c.date >= r.date)
  const missing = useMemo(() => {
    if (!concert?.date || past) return []
    const planned = new Set(rehearsals.filter((x) => x.date >= today() && x.date <= concert.date!).flatMap((x) => x.rehearsal_songs.map((s) => s.song_id)))
    return concert.concert_songs.filter((x) => !planned.has(x.song_id) && x.songs).map((x) => x.songs!)
  }, [concert, rehearsals, past])

  const alert = missing.length > 0 && concert && (
    <details className="mb-2 border-l-2 border-outline bg-outline/[0.06] px-3 py-1.5 text-sm">
      <summary className="flex min-h-7 cursor-pointer list-none items-center justify-between gap-2">
        <span className="min-w-0 truncate">{missing.length === 1 ? '1 morceau' : `${missing.length} morceaux`} de <b className="font-medium">{concert.title}</b> pas encore prévu{missing.length > 1 ? 's' : ''}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden />
      </summary>
      <ul className="mt-1 mb-1 flex flex-col gap-1">
        {missing.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-ink/90">{s.title}{s.artist && <span className="text-muted"> · {s.artist}</span>}</span>
            {isAdmin && (
              <button disabled={busy} onClick={async () => (await rpc('rehearsal_add_song', { p_rehearsal: r.id, p_song: s.id })) && onChange()} className="shrink-0 text-xs font-medium text-accent-dark hl disabled:opacity-50">
                + à cette répétition
              </button>
            )}
          </li>
        ))}
      </ul>
    </details>
  )

  return (
    <div>
      <div className="flex min-h-9 items-center justify-between gap-3 pt-2">
        {fix ? (
          <span className="text-xs text-muted">{options[0] && options.every((o) => hours(o) === hours(options[0]!)) ? hours(options[0]) : ''}</span>
        ) : past ? (
          <span />
        ) : (
          <MyPresence r={r} mine={mine} busy={busy} onAnswer={async (p) => { if (await rpc('set_my_presence', { p_rehearsal: r.id, p_presence: p })) onChange() }} />
        )}
        <span className="-mr-1.5 flex shrink-0">
          <Link to={chat} className="ov relative flex h-9 w-9 items-center justify-center rounded-full text-muted hover:text-ink" aria-label={unread ? 'Discussion, nouveaux messages' : 'Discussion'} title="Discussion">
            <MessageCircle className="h-4 w-4" strokeWidth={1.75} aria-hidden />
            {unread && <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-outline ring-2 ring-card" aria-hidden />}
          </Link>
          {isAdmin && (
            <button onClick={onEdit} className="ov flex h-9 w-9 items-center justify-center rounded-full text-muted hover:text-ink" aria-label="Modifier la répétition" title="Modifier le lieu, la note, la date">
              <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden />
            </button>
          )}
        </span>
      </div>
      {r.note && <p className="mt-1 mb-2 text-sm whitespace-pre-line text-ink/90">{r.note}</p>}

      {fix && <DatePoll r={r} options={options} active={active} members={members} busy={busy} rpc={rpc} adding={adding} onChange={onChange} onTalk={(draft) => navigate(chat, { state: { draft } })} />}

      {error && <div className="my-2"><Notice kind="error">{error}</Notice></div>}

      {!fix && (
        <section className="mt-1.5" aria-label="Programme">
          {alert}
          {editing ? (
            <ProgramEditor r={r} onChange={onChange} onError={setError} />
          ) : (
            songs.length > 0 && (
              <ol className="gap-x-6 sm:columns-2">
                {songs.map((x, i) => (
                  <li key={x.id} className="break-inside-avoid">
                    <Link to={`/morceau/${x.id}`} className="flex min-h-8 items-baseline gap-2 rounded-sm px-0.5 py-1 text-sm transition-colors duration-500 hover:bg-white/[0.04]">
                      <span className="w-5 shrink-0 font-display text-xs text-muted tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                      <span className="min-w-0 truncate"><span className="font-medium">{x.title}</span>{x.artist && <span className="text-muted"> · {x.artist}</span>}</span>
                    </Link>
                  </li>
                ))}
              </ol>
            )
          )}
          {isAdmin ? (
            <button onClick={() => setEditing(!editing)} className="mt-0.5 min-h-8 px-0.5 text-xs font-medium text-accent-dark hl">{editing ? 'Terminé' : songs.length ? 'Modifier le programme' : '+ Morceaux'}</button>
          ) : (
            songs.length === 0 && <p className="px-0.5 py-1 text-sm text-muted">Pas encore de programme.</p>
          )}
        </section>
      )}
    </div>
  )
}

/** Ma réponse : trois petites icônes, comme dans le tableau des dates. Toucher la même l'enlève. */
function MyPresence({ r, mine, busy, onAnswer }: { r: RehearsalRow; mine: Presence | undefined; busy: boolean; onAnswer: (p: Presence | null) => void }) {
  const all: { p: Presence; label: string; icon: ReactNode; on: string }[] = [
    { p: 'present', label: 'Je viens', icon: ICON.oui, on: 'bg-yes text-paper' },
    { p: 'peut_etre', label: 'Peut-être', icon: ICON.peut_etre, on: 'bg-[#e3c069] text-paper' },
    { p: 'absent', label: 'Absent', icon: ICON.non, on: 'bg-white/30 text-ink' },
  ]
  return (
    <span className="flex gap-[3px]" role="group" aria-label={`Ma réponse pour le ${longDay(r.date)}`}>
      {all.map(({ p, label, icon, on }) => (
        <button key={p} disabled={busy} onClick={() => onAnswer(mine === p ? null : p)} aria-pressed={mine === p} aria-label={label} title={label}
          className={`flex h-8 w-10 items-center justify-center rounded-[3px] transition-colors duration-500 ${mine === p ? `pop ${on}` : `bg-white/[0.07] hover:bg-white/[0.14] ${mine ? 'text-muted/60' : 'text-ink/80'}`}`}>
          {icon}
        </button>
      ))}
    </span>
  )
}

const MAX_DATES = 30

/** Un tableau plus large que l'écran : dit s'il reste des dates à gauche ou à droite, et y fait glisser. */
function useSlide(count: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ left: false, right: false })
  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    const left = el.scrollLeft > 4
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
    setEdge((e) => (e.left === left && e.right === right ? e : { left, right }))
  }, [])
  useEffect(() => {
    measure()
    const seen = new ResizeObserver(measure)
    if (ref.current) seen.observe(ref.current)
    return () => seen.disconnect()
  }, [measure, count])
  const move = useCallback((dir: 1 | -1) => ref.current?.scrollBy({ left: dir * (ref.current.clientWidth - 110), behavior: 'smooth' }), [])
  const show = useCallback((id: string) => {
    const el = ref.current
    const col = el?.querySelector<HTMLElement>(`[data-date="${id}"]`)
    if (el && col) el.scrollTo({ left: col.offsetLeft - el.clientWidth / 2, behavior: 'smooth' })
  }, [])
  return useMemo(() => ({ ref, measure, move, show, ...edge }), [measure, move, show, edge])
}

/** Bord estompé avec une flèche : il y a d'autres dates de ce côté. */
function SlideButton({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  const Icon = side === 'left' ? ChevronLeft : ChevronRight
  return (
    <span className={`pointer-events-none absolute inset-y-0 z-20 flex w-12 items-start pt-5 ${side === 'left' ? 'left-9 justify-start bg-gradient-to-r' : 'right-0 justify-end bg-gradient-to-l pr-1'} from-card via-card/70 to-transparent`}>
      <button onClick={onClick} className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full border border-outline/50 bg-card text-outline" aria-label={side === 'left' ? 'Dates précédentes' : 'Dates suivantes'} title={side === 'left' ? 'Dates précédentes' : 'Dates suivantes'}>
        <Icon className="h-4 w-4" strokeWidth={2} aria-hidden />
      </button>
    </span>
  )
}

/**
 * Répète à fixer : un tableau, les dates côte à côte, une ligne par membre. Ma ligne, en haut, sert à répondre.
 * L'admin coche une ou plusieurs dates et les valide ensemble.
 */
function DatePoll({ r, options, active, members, busy, rpc, adding, onChange, onTalk }: {
  r: RehearsalRow
  options: Option[]
  active: Member[]
  members: Member[]
  busy: boolean
  rpc: (fn: string, args: Record<string, unknown>) => Promise<boolean>
  adding: number
  onChange: () => void
  onTalk: (text: string) => void
}) {
  const { isAdmin } = useAuth()
  const me = useMe()
  const look = useMemberLook()
  const [mode, setMode] = useState<'valider' | 'ajouter' | 'retirer'>(adding ? 'ajouter' : 'valider')
  useEffect(() => {
    if (adding) setMode('ajouter')
  }, [adding])
  const removing = mode === 'retirer'
  const slide = useSlide(options.length)
  /** La date qu'on vient d'ajouter : le tableau glisse jusqu'à elle. */
  const [fresh, setFresh] = useState<string | null>(null)
  const seen = useRef(new Set(options.map((o) => o.id)))
  useEffect(() => {
    const added = options.find((o) => !seen.current.has(o.id))
    seen.current = new Set(options.map((o) => o.id))
    if (!added) return
    setFresh(added.id)
    slide.show(added.id)
  }, [options, slide])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [nd, setNd] = useState({ date: '', place: '' })
  /** Mes réponses, affichées dès le toucher sans attendre le serveur. */
  const [quick, setQuick] = useState<Map<string, Avail | null>>(new Map())
  useEffect(() => setQuick(new Map()), [options])

  const answerOf = (o: Option, id: string): Avail | undefined => {
    if (id === me.id && quick.has(o.id)) return quick.get(o.id) ?? undefined
    return o.option_answers.find((x) => x.member_id === id)?.answer
  }
  const count = (o: Option, a: Avail) => active.filter((m) => answerOf(o, m.id) === a).length
  const score = (o: Option) => count(o, 'oui') * 100 + count(o, 'peut_etre')
  const top = Math.max(...options.map(score))
  const others = active.filter((m) => m.id !== me.id)
  const chosen = options.filter((o) => picked.has(o.id))
  const samePlace = options.every((o) => (o.place ?? r.place) === (options[0]?.place ?? r.place))
  const sameHours = options.every((o) => hours(o) === hours(options[0]!))
  const name = (id: string) => members.find((m) => m.id === id)?.display_name ?? 'Ancien membre'

  async function answer(o: Option, a: Avail) {
    const next = answerOf(o, me.id) === a ? null : a
    setQuick(new Map(quick).set(o.id, next))
    if (await rpc('answer_option', { p_option: o.id, p_answer: next })) onChange()
    else setQuick(new Map(quick))
  }
  async function add(e: FormEvent) {
    e.preventDefault()
    if (!nd.date) return
    if (await rpc('add_rehearsal_option', { p_rehearsal: r.id, p_date: nd.date, p_start: options[0]?.start_time ?? null, p_end: options[0]?.end_time ?? null, p_place: nd.place || null })) {
      setNd({ date: '', place: '' })
      onChange()
    }
  }
  async function validate() {
    const list = chosen.map((o) => `• ${longDay(o.date)}${o.place ?? r.place ? `, ${o.place ?? r.place}` : ''}`).join('\n')
    if (!confirm(`${chosen.length > 1 ? `Valider ces ${chosen.length} répétitions` : 'Valider cette répétition'} ?\n\n${list}\n\nLes autres dates disparaissent. Les réponses sont reprises.`)) return
    if (await rpc('confirm_rehearsal_options', { p_options: chosen.map((o) => o.id) })) onChange()
  }

  const TONE: Record<Avail, string> = { oui: 'bg-yes/20 text-yes', peut_etre: 'bg-amber-300/15 text-amber-300', non: 'bg-white/[0.04] text-muted/70' }
  const ON: Record<Avail, string> = { oui: 'bg-yes text-paper', peut_etre: 'bg-[#e3c069] text-paper', non: 'bg-white/30 text-ink' }
  const LABEL: Record<Avail, string> = { oui: 'Oui', peut_etre: 'Peut-être', non: 'Non' }
  const col = (o: Option) => (score(o) === top && top >= 100 ? 'bg-yes/[0.07]' : '')
  const side = 'sticky left-0 z-10 w-9 min-w-9 bg-card pr-1.5 text-left'

  return (
    <div>
      <div className="relative -mr-3">
        {slide.left && <SlideButton side="left" onClick={() => slide.move(-1)} />}
        {slide.right && <SlideButton side="right" onClick={() => slide.move(1)} />}
        <div ref={slide.ref} onScroll={slide.measure} className="scrollbar-none relative overflow-x-auto overscroll-x-contain">
          <table className="table-fixed border-separate border-spacing-x-[3px] border-spacing-y-0" style={{ minWidth: 36 + options.length * (options.length > 6 ? 54 : 48), width: `min(100% - 12px, ${36 + options.length * 96}px)` }}>
            <caption className="sr-only">Réponses de chacun pour chaque date proposée</caption>
            <thead>
              <tr>
                <th className={side}><span className="sr-only">Membre</span></th>
                {options.map((o) => {
                  const d = dayParts(o.date)
                  return (
                    <th key={o.id} data-date={o.id} scope="col" className={`${fresh === o.id ? 'pop ' : ''}rounded-t-[3px] px-0.5 pt-2 pb-1.5 text-center align-top font-normal ${col(o)}`}>
                      <span className="sr-only">{longDay(o.date)}</span>
                      <span aria-hidden className="block text-[10px] tracking-[0.06em] uppercase">{d.wd}</span>
                      <span aria-hidden className="block font-display text-2xl leading-7 font-semibold">{d.n}</span>
                      <span aria-hidden className="block text-[11px] text-ink/80">{d.mo}</span>
                      {!samePlace && <span className="mt-1 line-clamp-2 block text-[10.5px] leading-tight break-words text-ink/90" title={o.place ?? r.place ?? ''}>{o.place ?? r.place ?? '—'}</span>}
                      {!sameHours && <span className="mt-0.5 block text-[9px] text-muted">{o.start_time ? hour(o.start_time) : ''}</span>}
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row" className={side}><MemberDot name="Moi" label={look.label(me.id) ?? '?'} color={look.color(me.id)} size={26} /></th>
                {options.map((o) => {
                  const mine = answerOf(o, me.id)
                  return (
                    <td key={o.id} className={`p-0.5 pb-2 ${col(o)}`}>
                      <span className="flex flex-col gap-[3px]" role="group" aria-label={`Ma réponse pour le ${longDay(o.date)}`}>
                        {(['oui', 'peut_etre', 'non'] as Avail[]).map((a) => (
                          <button key={a} disabled={busy} onClick={() => answer(o, a)} aria-pressed={mine === a} aria-label={LABEL[a]} title={LABEL[a]}
                            className={`flex h-8 w-full items-center justify-center rounded-[3px] transition-colors duration-500 ${mine === a ? `pop ${ON[a]}` : `bg-white/[0.07] hover:bg-white/[0.14] ${mine ? 'text-muted/50' : 'text-ink/80'}`}`}>
                            {ICON[a]}
                          </button>
                        ))}
                      </span>
                    </td>
                  )
                })}
              </tr>
              {others.map((m) => (
                <tr key={m.id}>
                  <th scope="row" className={`${side} border-t border-line py-1`}><MemberDot name={name(m.id)} label={look.label(m.id) ?? '?'} color={look.color(m.id)} size={26} /></th>
                  {options.map((o) => {
                    const a = answerOf(o, m.id)
                    return (
                      <td key={o.id} className={`border-t border-line px-0.5 py-1 ${col(o)}`}>
                        <span className={`flex h-6 items-center justify-center rounded-[3px] ${a ? TONE[a] : ''}`} title={`${name(m.id)} : ${a ? LABEL[a].toLowerCase() : 'pas répondu'}`}>
                          <span className="sr-only">{a ? LABEL[a] : 'Pas répondu'}</span>
                          {a ? ICON[a] : <span className="h-1 w-1 rounded-full bg-white/25" aria-hidden />}
                        </span>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className={side} />
                {options.map((o) => (
                  <td key={o.id} className={`rounded-b-[3px] border-t border-line pt-1 text-center ${col(o)}`}>
                    <span className="block text-xs text-muted" title={`${count(o, 'oui')} oui sur ${active.length}`}><b className={`font-display font-semibold ${score(o) === top && top >= 100 ? 'text-yes' : 'text-ink'}`}>{count(o, 'oui')}</b>/{active.length}</span>
                    <button onClick={() => onTalk(`${cap(formatDate(o.date, { weekday: 'long', day: 'numeric', month: 'long' }))} : `)} className="ov mx-auto flex h-8 w-8 items-center justify-center rounded-full text-muted hover:text-ink" aria-label={`Discuter du ${longDay(o.date)}`} title="En discuter">
                      <MessageCircle className="h-4 w-4" strokeWidth={1.6} aria-hidden />
                    </button>
                    {isAdmin && (removing ? (
                      <button disabled={busy || options.length < 2} onClick={async () => confirm(`Retirer le ${longDay(o.date)} ?`) && (await rpc('remove_rehearsal_option', { p_option: o.id })) && onChange()} className="mx-auto mb-1 flex h-8 w-8 items-center justify-center text-red-300 disabled:opacity-30" aria-label={`Retirer le ${longDay(o.date)}`} title="Retirer cette date">
                        <Trash2 className="h-4 w-4" strokeWidth={1.6} aria-hidden />
                      </button>
                    ) : (
                      <button onClick={() => { const n = new Set(picked); if (!n.delete(o.id)) n.add(o.id); setPicked(n) }} role="checkbox" aria-checked={picked.has(o.id)} aria-label={`Retenir le ${longDay(o.date)}`} title="Retenir cette date" className="mx-auto mb-1 flex h-8 w-8 items-center justify-center">
                        <span className={`flex h-[18px] w-[18px] items-center justify-center rounded-[3px] border transition-colors duration-300 ${picked.has(o.id) ? 'border-outline bg-outline text-paper' : 'border-muted/60'}`}>{picked.has(o.id) && <Check className="h-3 w-3" strokeWidth={3} aria-hidden />}</span>
                      </button>
                    ))}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {isAdmin && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          <button disabled={busy || chosen.length === 0} onClick={validate} className="min-h-9 rounded-[3px] bg-outline px-3.5 text-sm font-medium text-paper transition-opacity duration-500 disabled:opacity-35">
            {chosen.length > 1 ? `Valider ${chosen.length} dates` : chosen.length === 1 ? `Valider ${formatDate(chosen[0]!.date, { weekday: 'short', day: 'numeric', month: 'short' })}` : 'Coche les dates à valider'}
          </button>
          {options.length < MAX_DATES && (
            <button onClick={() => setMode(mode === 'ajouter' ? 'valider' : 'ajouter')} aria-expanded={mode === 'ajouter'} className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-accent-dark hl"><Plus className="h-4 w-4" strokeWidth={2} aria-hidden /> Date</button>
          )}
          {options.length > 1 && <button onClick={() => setMode(removing ? 'valider' : 'retirer')} aria-pressed={removing} className="min-h-9 text-sm text-muted hl">{removing ? 'Terminé' : 'Retirer'}</button>}
        </div>
      )}
      {isAdmin && mode === 'ajouter' && options.length < MAX_DATES && (
        <form onSubmit={add} className="reveal mt-1 grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <Field label="Nouvelle date" type="date" required value={nd.date} onChange={(e) => setNd({ ...nd, date: e.target.value })} />
          <Field label="Autre lieu" maxLength={200} placeholder={r.place ?? ''} value={nd.place} onChange={(e) => setNd({ ...nd, place: e.target.value })} />
          <button type="submit" disabled={busy} className="mb-0.5 flex h-9 w-9 items-center justify-center rounded-full bg-outline text-paper" aria-label="Ajouter cette date"><Plus className="h-4 w-4" aria-hidden /></button>
        </form>
      )}
    </div>
  )
}

/** L'admin compose le programme : ajouter, retirer, changer l'ordre. */
function ProgramEditor({ r, onChange, onError }: { r: RehearsalRow; onChange: () => void; onError: (e: string | null) => void }) {
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const ids = r.rehearsal_songs.map((x) => x.song_id)

  useEffect(() => {
    supabase.from('songs').select('id, title, artist, status').in('status', ['au_travail', 'valide']).order('title').then(({ data }) => setCandidates((data ?? []) as Candidate[]))
  }, [])

  async function rpc(fn: string, args: Record<string, unknown>) {
    setBusy(true)
    onError(null)
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) {
      setOrder(null)
      return onError(error.message)
    }
    onChange()
  }
  // Ordre affiché tout de suite, avant la réponse du serveur.
  const [order, setOrder] = useState<string[] | null>(null)
  const key = ids.join(',')
  useEffect(() => setOrder(null), [key])
  const rows = order && order.length === ids.length ? order.map((id) => r.rehearsal_songs.find((x) => x.song_id === id)!).filter(Boolean) : r.rehearsal_songs
  const sort = useSortable(rows.map((x) => x.song_id), (next) => {
    setOrder(next)
    rpc('rehearsal_reorder', { p_rehearsal: r.id, p_songs: next })
  })

  const needle = search.trim().toLowerCase()
  const free = candidates.filter((c) => !ids.includes(c.id) && (!needle || `${c.title} ${c.artist}`.toLowerCase().includes(needle)))
  const iconBtn = 'flex h-8 w-8 items-center justify-center rounded-sm text-muted hover:bg-white/5 hover:text-ink disabled:opacity-30'

  return (
    <div className="reveal flex flex-col gap-3">
      {r.rehearsal_songs.length > 0 && (
        <ol ref={sort.list} className="flex flex-col">
          {rows.map((x, i) => (
            <li key={x.song_id} style={sort.rowStyle(i)} className="flex items-center gap-1 border-b border-line py-1">
              <Grip label={x.songs?.title ?? ''} {...sort.handle(i)} />
              <span className="w-6 shrink-0 font-display text-xs text-muted tabular-nums">{String(i + 1).padStart(2, '0')}</span>
              <span className="min-w-0 flex-1 truncate text-base">{x.songs?.title}<span className="text-sm text-muted">{x.songs?.artist && ` · ${x.songs.artist}`}</span></span>
              <button className={iconBtn} aria-label={`Retirer ${x.songs?.title}`} disabled={busy} onClick={() => rpc('rehearsal_remove_song', { p_rehearsal: r.id, p_song: x.song_id })}><X className="h-4 w-4" aria-hidden /></button>
            </li>
          ))}
        </ol>
      )}
      <div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Ajouter : chercher un morceau en cours ou du classement"
          aria-label="Chercher un morceau à ajouter"
          className="min-h-9 w-full rounded-sm border border-line bg-field px-3 text-base"
        />
        <ul className="mt-1 flex max-h-72 flex-col overflow-y-auto">
          {free.slice(0, 40).map((c) => (
            <li key={c.id}>
              <button disabled={busy} onClick={() => rpc('rehearsal_add_song', { p_rehearsal: r.id, p_song: c.id })} className="flex min-h-10 w-full items-center gap-2 px-1 text-left transition-colors duration-500 hover:bg-white/[0.04] disabled:opacity-50">
                <Plus className="h-4 w-4 shrink-0 text-outline" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{c.title}<span className="text-sm text-muted">{c.artist && ` · ${c.artist}`}</span></span>
                {c.status === 'valide' && <span className="shrink-0 text-[11px] text-muted">classement</span>}
              </button>
            </li>
          ))}
          {free.length === 0 && <li className="px-1 py-2 text-sm text-muted">{needle ? 'Aucun morceau ne correspond.' : 'Tous les morceaux en cours sont déjà au programme.'}</li>}
        </ul>
      </div>
    </div>
  )
}

/** Créer ou modifier une répétition (admin) : une date, ou plusieurs dates à choisir ensemble. */
function RehearsalForm({ initial, onSaved, onCancel, onDeleted }: { initial?: Rehearsal; onSaved: (id: string) => void; onCancel: () => void; onDeleted?: () => void }) {
  const fixing = initial?.status === 'a_fixer'
  const [f, setF] = useState({
    date: initial?.date ?? '',
    start: initial?.start_time?.slice(0, 5) ?? '20:00',
    end: initial?.end_time?.slice(0, 5) ?? '23:00',
    place: initial?.place ?? '',
    note: initial?.note ?? '',
    deadline: initial?.deadline ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!fixing && f.start && f.end && f.end <= f.start) return setError('L’heure de fin doit être après l’heure de début.')
    if (!initial) {
      setBusy(true)
      const { data, error } = await supabase.rpc('propose_rehearsal', { p_place: f.place, p_note: f.note, p_deadline: f.deadline || null, p_options: [{ date: f.date, start: f.start, end: f.end }] })
      setBusy(false)
      if (error) return setError(error.message)
      return onSaved(data as string)
    }
    setBusy(true)
    const row: Partial<Rehearsal> = fixing
      ? { place: f.place.trim() || null, note: f.note.trim() || null, deadline: f.deadline || null }
      : { date: f.date, start_time: f.start || null, end_time: f.end || null, place: f.place.trim() || null, note: f.note.trim() || null }
    const res = await supabase.from('rehearsals').update(row).eq('id', initial.id).select('id').single()
    setBusy(false)
    if (res.error) return setError('Enregistrement impossible.')
    onSaved(initial.id)
  }
  async function remove() {
    if (!initial || !confirm('Supprimer cette répétition ?\n\nSon programme, les réponses et la discussion sont effacés.')) return
    setBusy(true)
    const { error } = await supabase.from('rehearsals').delete().eq('id', initial.id)
    setBusy(false)
    if (error) return setError('Suppression impossible.')
    onDeleted?.()
  }
  const deadline = <Field label="Répondre avant le (facultatif)" type="date" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} />

  return (
    <form onSubmit={submit} className="reveal mt-3 flex flex-col gap-4">
      {fixing ? (
        <>
          <p className="text-sm text-muted">Les dates proposées se changent directement dans la répétition.</p>
          {deadline}
        </>
      ) : (
        <>
          <Field label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Début" type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
            <Field label="Fin" type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
          </div>
          {initial && <p className="-mt-2 text-xs text-muted">Changer la date ou l’heure remet les réponses à zéro, et la case le signale au groupe.</p>}
        </>
      )}
      <Field label="Lieu (facultatif)" maxLength={200} placeholder="ex. Studio du Moulin" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} />
      {!initial && deadline}
      <Field label="Note pour le groupe (facultatif)" maxLength={1000} placeholder="ex. Apportez vos pédales" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>{busy ? 'Enregistrement…' : initial ? 'Enregistrer' : 'Proposer cette date'}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Annuler</Button>
        {!initial && <span className="self-center text-sm text-muted">Tu ajouteras les autres ensuite.</span>}
        {initial && <Button type="button" variant="danger" disabled={busy} onClick={remove}>Supprimer</Button>}
      </div>
    </form>
  )
}
