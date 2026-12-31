import { Check, ChevronDown, ChevronLeft, MessageCircle, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { neverFixed, refreshPending, today } from '../lib/pending'
import { supabase } from '../lib/supabase'
import { useAuth, useMe } from '../lib/auth'
import { formatDate } from '../lib/format'
import { threadKey, useThreads } from '../lib/chat'
import type { Rehearsal, SongStatus } from '../lib/types'
import { Button, EmptyState, Field, Notice, Spinner } from '../components/ui'
import Answers, { type Answer } from '../components/Answers'
import { Dots } from '../components/MemberDot'
import { Grip, useSortable } from '../components/sortable'

interface Song { id: string; title: string; artist: string }
interface Candidate extends Song { status: SongStatus }
type RehearsalRow = Rehearsal & { rehearsal_songs: { song_id: string; position: number; songs: Song | null }[] }
interface Member { id: string; display_name: string; active: boolean }
type Presence = 'present' | 'absent' | 'peut_etre'
interface Option { id: string; rehearsal_id: string; date: string; place: string | null; start_time: string | null; end_time: string | null; option_answers: { member_id: string; answer: Answer }[] }

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase())
const longDay = (d: string) => cap(formatDate(d, { weekday: 'long', day: 'numeric', month: 'long' }))
const daysTo = (d: string) => Math.round((Date.parse(d) - Date.parse(today())) / 86400000)
/** « Samedi 2 », et le mois quand la date est loin. */
const dayTitle = (d: string) => cap(formatDate(d, { weekday: 'long', day: 'numeric', ...((daysTo(d) > 20 || daysTo(d) < 0) && { month: 'short' }) }))
/** « aujourd'hui », « demain », « dans 3 jours ». */
function inDays(d: string) {
  const n = daysTo(d)
  return n <= 0 ? 'aujourd’hui' : n === 1 ? 'demain' : `dans ${n} jours`
}
const shortDay = (d: string) => formatDate(d, { day: 'numeric', month: 'long' })
function hour(t: string | null) {
  if (!t) return null
  const [h, m] = t.split(':')
  return `${Number(h)} h${m && m !== '00' ? ` ${m}` : ''}`
}
function hours(r: { start_time: string | null; end_time: string | null }) {
  const a = hour(r.start_time)
  const b = hour(r.end_time)
  return a && b ? `${a} à ${b}` : a ? `à partir de ${a}` : null
}
/** Le lieu où le groupe répète le plus souvent. */
function usualPlace(list: Rehearsal[]) {
  const count = new Map<string, number>()
  for (const { place } of list) if (place) count.set(place, (count.get(place) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
}
const isPast = (r: Rehearsal) => r.status === 'confirmee' && r.date < today()
/** Une date déplacée est signalée pendant deux semaines. */
const recentlyMoved = (r: Rehearsal) => Boolean(r.previous_date && r.date_changed_at && Date.now() - new Date(r.date_changed_at).getTime() < 14 * 86400000)
const TO_ANSWER: Record<Presence, Answer> = { present: 'oui', peut_etre: 'peut_etre', absent: 'non' }
const TO_PRESENCE: Record<Answer, Presence> = { oui: 'present', peut_etre: 'peut_etre', non: 'absent' }

type Rpc = (fn: string, args: Record<string, unknown>) => Promise<boolean>
/** Appel à la base : occupé, erreur affichée, et vrai si tout s'est bien passé. */
function useRpc() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const rpc: Rpc = useCallback(async (fn, args) => {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) setError(error.message)
    return !error
  }, [])
  return { busy, error, setError, rpc }
}

const NOBODY = new Map<string, Presence>()
const MINE = 'inline-flex min-h-9 items-center justify-center rounded-md bg-ink px-3.5 text-sm font-semibold text-paper'
const GREY = 'inline-flex min-h-9 items-center justify-center rounded-md bg-box px-3.5 text-sm font-semibold text-ink'

export default function RehearsalsPage() {
  const canEdit = useAuth().can('repetitions')
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const [rehearsals, setRehearsals] = useState<RehearsalRow[] | null>(null)
  const [options, setOptions] = useState<Option[]>([])
  /** Réponses de chacun, par répétition. */
  const [answers, setAnswers] = useState<Map<string, Map<string, Presence>>>(new Map())
  const [members, setMembers] = useState<Member[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [mode, setMode] = useState<'voir' | 'dates' | 'nouvelle' | 'modifier'>('voir')
  /** Ouvrir les dates directement sur « Ajouter une date ». */
  const [adding, setAdding] = useState(false)
  const [showPast, setShowPast] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const threads = useThreads()

  const load = useCallback(async () => {
    const [r, o, a, m] = await Promise.all([
      supabase.from('rehearsals').select('*, rehearsal_songs(song_id, position, songs(id, title, artist))').order('date').order('start_time', { nullsFirst: true }),
      supabase.from('rehearsal_options').select('id, rehearsal_id, date, start_time, end_time, place, option_answers(member_id, answer)').order('date').order('start_time', { nullsFirst: true }),
      supabase.from('rehearsal_attendance').select('rehearsal_id, member_id, presence'),
      supabase.from('profiles').select('id, display_name, active').order('display_name'),
    ])
    const list = ((r.data ?? []) as unknown as RehearsalRow[]).map((x) => ({ ...x, rehearsal_songs: [...x.rehearsal_songs].sort((a, b) => a.position - b.position) }))
    setRehearsals(list)
    setOptions((o.data ?? []) as unknown as Option[])
    const by = new Map<string, Map<string, Presence>>()
    for (const x of (a.data ?? []) as { rehearsal_id: string; member_id: string; presence: Presence }[]) by.set(x.rehearsal_id, (by.get(x.rehearsal_id) ?? new Map()).set(x.member_id, x.presence))
    setAnswers(by)
    setMembers((m.data ?? []) as Member[])
    return list
  }, [])

  // Un lien partagé (« #/?r=… ») ouvre directement la répétition.
  const linked = params.get('r')
  useEffect(() => {
    load().then((list) => {
      const r = list.find((x) => x.id === linked)
      if (!r) return
      setSelected(r.id)
      if (r.status === 'a_fixer') setMode('dates')
      else if (isPast(r)) setShowPast(true)
    })
  }, [load, linked])

  const reload = async () => {
    await load()
    refreshPending()
  }

  if (!rehearsals) return <Spinner />
  const active = members.filter((m) => m.active)
  const optionsOf = (id: string) => options.filter((o) => o.rehearsal_id === id)
  const expired = (r: RehearsalRow) => r.status === 'a_fixer' && neverFixed(optionsOf(r.id))
  const polls = rehearsals.filter((r) => r.status === 'a_fixer' && !expired(r))
  const upcoming = rehearsals.filter((r) => r.status === 'confirmee' && r.date >= today())
  const past = rehearsals.filter((r) => isPast(r) || expired(r)).reverse()
  const current = rehearsals.find((r) => r.id === selected)
  const unread = (id: string) => (threads?.find((t) => t.thread_key === threadKey('repetition', id))?.unread ?? 0) > 0
  /** Il a répondu à toutes les dates proposées. */
  const answered = (id: string, who: string) => optionsOf(id).every((o) => o.option_answers.some((x) => x.member_id === who))
  const waiting = polls.filter((r) => !answered(r.id, me.id))

  // Un seul bloc noir : la répétition du jour, sinon ce qui attend ma réponse, sinon la prochaine.
  const first = upcoming[0]
  const lead = first && daysTo(first.date) === 0 ? first.id : (waiting[0]?.id ?? first?.id)

  const back = () => {
    setMode('voir')
    if (linked) setParams({}, { replace: true })
  }
  const openDates = (id: string, add = false) => {
    setAdding(add)
    setSelected(id)
    setMode('dates')
    window.scrollTo({ top: 0 })
  }
  /** Un seul tableau de dates : la nouvelle s'y ajoute, et la première le crée. */
  const addDate = () => {
    setNotice(null)
    if (polls[0]) openDates(polls[0].id, true)
    else setMode('nouvelle')
  }
  const toggle = (id: string) => {
    setSelected((cur) => (cur === id ? null : id))
    if (linked) setParams({}, { replace: true })
  }
  const card = (r: RehearsalRow, big = false) =>
    r.status === 'a_fixer' ? (
      <PollCard key={r.id} r={r} options={optionsOf(r.id)} lead={r.id === lead} done={answered(r.id, me.id) || expired(r)} answered={active.filter((m) => answered(r.id, m.id)).length} total={active.length} onOpen={() => openDates(r.id)} />
    ) : (
      <RehearsalCard key={r.id} r={r} active={active} answers={answers.get(r.id) ?? NOBODY} lead={r.id === lead} big={big} open={r.id === selected} unread={unread(r.id)} onToggle={() => toggle(r.id)} onEdit={() => { setSelected(r.id); setMode('modifier') }} onChange={reload} />
    )

  if (mode === 'dates' && current?.status === 'a_fixer')
    return <DatePoll key={current.id} r={current} options={optionsOf(current.id)} active={active} unread={unread(current.id)} startAdding={adding} onBack={back} onEdit={() => setMode('modifier')} onChange={reload} onConfirmed={async (n) => { await reload(); setNotice(n > 1 ? `${n} répétitions sont validées.` : 'La répétition est validée.'); setSelected(null); back() }} />

  if (mode === 'nouvelle' || (mode === 'modifier' && current))
    return (
      <div>
        <h1 className="title mb-4">{mode === 'nouvelle' ? 'Proposer une date' : 'Modifier la répétition'}</h1>
        <div className="rounded-xl bg-card p-4">
          {mode === 'nouvelle' ? (
            <RehearsalForm usual={usualPlace(rehearsals)} onCancel={back} onSaved={async (id) => { await reload(); openDates(id, true) }} />
          ) : (
            <RehearsalForm
              initial={current}
              onCancel={() => (current!.status === 'a_fixer' ? setMode('dates') : back())}
              onSaved={async () => { await reload(); if (current!.status === 'a_fixer') setMode('dates'); else back() }}
              onDeleted={async () => { back(); setNotice('Répétition supprimée.'); setSelected(null); await reload() }}
            />
          )}
        </div>
      </div>
    )

  const leading = rehearsals.find((r) => r.id === lead)
  return (
    <div>
      <h1 className="sr-only">Répétitions</h1>
      {notice && <div className="mb-3"><Notice kind="ok">{notice}</Notice></div>}
      {!leading && polls.length === 0 ? (
        <EmptyState title="Pas de répétition prévue" text={canEdit ? 'Propose une première date : tu pourras en ajouter d’autres à côté.' : 'Jean-Pierre ajoutera bientôt la prochaine date.'} />
      ) : (
        <ul className="stagger grid grid-cols-2 gap-2">
          {leading && card(leading, true)}
          {first && first.id !== lead && card(first, true)}
          {polls.filter((r) => r.id !== lead).map((r) => card(r))}
          {upcoming.slice(1).map((r) => card(r))}
        </ul>
      )}
      {canEdit && (
        <button onClick={addDate} className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-card text-sm font-semibold">
          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden /> Proposer une date
        </button>
      )}
      {past.length > 0 && (
        <section className="mt-6">
          <button onClick={() => setShowPast(!showPast)} aria-expanded={showPast} className="flex min-h-9 items-center gap-1.5 px-0.5 font-semibold text-muted hover:text-ink">
            Répétitions passées ({past.length}) <ChevronDown className={`h-4 w-4 transition-transform duration-500 ${showPast ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {showPast && <ul className="stagger mt-2 grid grid-cols-2 gap-2">{past.map((r) => card(r))}</ul>}
        </section>
      )}
    </div>
  )
}

/** Des dates à choisir : noir tant que j'ai à répondre, puis une simple ligne. */
function PollCard({ r, options, lead, done, answered, total, onOpen }: { r: RehearsalRow; options: Option[]; lead: boolean; done: boolean; answered: number; total: number; onOpen: () => void }) {
  const n = options.length
  const what = `${n} date${n > 1 ? 's' : ''}`
  if (!lead)
    return (
      <li className="col-span-2 flex items-center justify-between gap-3 rounded-xl bg-card p-3.5">
        <span className="min-w-0">
          <span className="name block text-lg leading-tight">{what} {done ? `proposée${n > 1 ? 's' : ''}` : 'à choisir'}</span>
          <span className="mt-0.5 block text-muted">{neverFixed(options) ? 'Aucune date validée' : done ? `Tu as répondu, ${answered} sur ${total}` : r.deadline ? `avant le ${shortDay(r.deadline)}` : (r.place ?? '')}</span>
        </span>
        <button onClick={onOpen} className={done ? GREY : MINE}>{neverFixed(options) ? 'Voir' : done ? 'Modifier' : 'Répondre'}</button>
      </li>
    )
  return (
    <li className="lead col-span-2 rounded-xl p-3.5 pt-4">
      <h2 className="title text-[2.1rem]!">{what} à choisir{(r.deadline || r.place) && <span className="block text-muted">{r.deadline ? `avant le ${shortDay(r.deadline)}` : r.place}</span>}</h2>
      <button onClick={onOpen} tabIndex={-1} aria-hidden className="mt-4 grid w-full grid-cols-6 gap-1.5">
        {options.slice(0, n > 6 ? 5 : 6).map((o) => (
          <span key={o.id} className="flex h-[52px] flex-col items-center justify-center rounded-md bg-box leading-none">
            <span className="text-[11px] text-muted">{cap(formatDate(o.date, { weekday: 'short' }))}</span>
            <span className="name mt-1 text-lg">{formatDate(o.date, { day: 'numeric' })}</span>
          </span>
        ))}
        {n > 6 && <span className="name flex h-[52px] items-center justify-center rounded-md bg-box">+{n - 5}</span>}
      </button>
      <button onClick={onOpen} className={`${MINE} mt-2.5 min-h-11! w-full text-base!`}>Répondre</button>
    </li>
  )
}

/** Une répétition fixée. En grand : la prochaine, avec les réponses. En petit : les suivantes et les passées ; un clic la déplie. */
function RehearsalCard({ r, active, answers, lead, big, open, unread, onToggle, onEdit, onChange }: {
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
  const { busy, error, setError, rpc } = useRpc()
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
            <ProgramEditor r={r} onChange={() => void onChange()} onError={setError} />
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

/** Discuter, et modifier pour l'admin. */
function Tools({ id, unread, onEdit }: { id: string; unread: boolean; onEdit?: () => void }) {
  const b = 'relative flex h-10 w-10 items-center justify-center rounded-md text-ink'
  return (
    <span className="-mr-2 flex shrink-0">
      <Link to={`/discussions/${threadKey('repetition', id)}`} className={b} aria-label={unread ? 'Discussion, nouveaux messages' : 'Discussion'} title="Discussion">
        <MessageCircle className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden />
        {unread && <span className="absolute top-2 right-2 h-2.5 w-2.5 rounded-full bg-ink" aria-hidden />}
      </Link>
      {onEdit && <button onClick={onEdit} className={b} aria-label="Modifier la répétition" title="Modifier le lieu, la date"><Pencil className="h-[17px] w-[17px]" strokeWidth={1.8} aria-hidden /></button>}
    </span>
  )
}

const MAX_DATES = 30

/** Les dates proposées, une par ligne. Une journée devient noire quand tout le monde vient. L'admin en retient une ou plusieurs. */
function DatePoll({ r, options, active, unread, startAdding, onBack, onEdit, onChange, onConfirmed }: {
  r: RehearsalRow
  options: Option[]
  active: Member[]
  unread: boolean
  startAdding: boolean
  onBack: () => void
  onEdit: () => void
  onChange: () => Promise<void>
  onConfirmed: (n: number) => void
}) {
  const canEdit = useAuth().can('repetitions')
  const me = useMe()
  const navigate = useNavigate()
  const { busy, error, rpc } = useRpc()
  /** Date dont les actions (discuter, retirer) sont ouvertes. */
  const [more, setMore] = useState<string | null>(null)
  /** L'admin coche les dates à garder. */
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [nd, setNd] = useState({ date: '', place: r.place ?? '' })
  const [adding, setAdding] = useState(startAdding)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (adding) form.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [adding])
  /** La date qu'on vient d'ajouter : la page glisse jusqu'à elle. */
  const seen = useRef(new Set(options.map((o) => o.id)))
  useEffect(() => {
    const added = options.find((o) => !seen.current.has(o.id))
    seen.current = new Set(options.map((o) => o.id))
    if (added) document.getElementById(`d-${added.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [options])
  /** Mes réponses, affichées dès le toucher sans attendre le serveur. */
  const [quick, setQuick] = useState<Map<string, Answer | null>>(new Map())
  useEffect(() => setQuick(new Map()), [options])

  const answerOf = (o: Option, id: string): Answer | undefined => {
    if (id === me.id && quick.has(o.id)) return quick.get(o.id) ?? undefined
    return o.option_answers.find((x) => x.member_id === id)?.answer
  }
  const everyone = (o: Option) => active.length > 0 && active.every((m) => answerOf(o, m.id) === 'oui')
  const chosen = options.filter((o) => picked?.has(o.id))

  async function answer(o: Option, a: Answer | null) {
    setQuick((q) => new Map(q).set(o.id, a))
    if (await rpc('answer_option', { p_option: o.id, p_answer: a })) await onChange()
    else setQuick((q) => { const n = new Map(q); n.delete(o.id); return n })
  }
  async function add(e: FormEvent) {
    e.preventDefault()
    if (!nd.date) return
    if (await rpc('add_rehearsal_option', { p_rehearsal: r.id, p_date: nd.date, p_start: options[0]?.start_time ?? null, p_end: options[0]?.end_time ?? null, p_place: nd.place.trim() && nd.place.trim() !== r.place ? nd.place : null })) {
      setNd({ date: '', place: r.place ?? '' })
      await onChange()
    }
  }
  async function validate() {
    const list = chosen.map((o) => `• ${longDay(o.date)}${o.place ?? r.place ? `, ${o.place ?? r.place}` : ''}`).join('\n')
    if (!confirm(`${chosen.length > 1 ? `Valider ces ${chosen.length} répétitions` : 'Valider cette répétition'} ?\n\n${list}\n\nLes autres dates disparaissent. Les réponses sont reprises.`)) return
    if (await rpc('confirm_rehearsal_options', { p_options: chosen.map((o) => o.id) })) onConfirmed(chosen.length)
  }
  const pick = (id: string) => {
    const n = new Set(picked)
    if (!n.delete(id)) n.add(id)
    setPicked(n)
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <button onClick={onBack} className="-ml-1 inline-flex min-h-10 items-center gap-1"><ChevronLeft className="h-[18px] w-[18px]" aria-hidden /> Répétitions</button>
        <Tools id={r.id} unread={unread} onEdit={canEdit ? onEdit : undefined} />
      </div>
      <div className="mt-1 mb-3.5 flex items-end justify-between gap-3">
        <h1 className="title text-[2rem]!">Quelles dates te vont&nbsp;?</h1>
        <p className="shrink-0 text-right text-muted">
          {r.deadline && <span className="block">avant le {shortDay(r.deadline)}</span>}
        </p>
      </div>
      {error && <div className="mb-2"><Notice kind="error">{error}</Notice></div>}
      <ul className="stagger flex flex-col gap-1.5">
        {options.map((o) => {
          const where = [o.place ?? r.place, hours(o)].filter(Boolean).join(', ')
          const on = picked?.has(o.id)
          return (
            <li key={o.id} id={`d-${o.id}`} className={`rounded-xl p-2 transition-colors duration-500 ${everyone(o) ? 'lead' : 'bg-card'}`}>
              <div className="flex items-stretch gap-1.5">
                <button
                  onClick={() => (picked ? pick(o.id) : setMore(more === o.id ? null : o.id))}
                  {...(picked ? { role: 'checkbox', 'aria-checked': Boolean(on), 'aria-label': `Garder le ${longDay(o.date)}` } : { 'aria-expanded': more === o.id, 'aria-label': `${longDay(o.date)}, options` })}
                  className={`flex w-[62px] shrink-0 flex-col justify-center rounded-lg pl-1.5 text-left leading-none ${on ? 'bg-ink text-paper' : ''}`}
                >
                  <span className="flex items-center justify-between pr-2 text-sm">{cap(formatDate(o.date, { weekday: 'short' }))}{on && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />}</span>
                  <span className="name mt-1 text-2xl leading-none">{formatDate(o.date, { day: 'numeric' })}</span>
                  <span className={`mt-1 text-xs ${on ? '' : 'text-muted'}`}>{formatDate(o.date, { month: 'short' })}</span>
                </button>
                <Answers compact members={active} of={(id) => answerOf(o, id)} busy={busy} onAnswer={(a) => answer(o, a)} about={longDay(o.date)} />
              </div>
              {where && <p className="truncate px-1.5 pt-1.5 text-xs text-muted">{where}</p>}
              {more === o.id && !picked && (
                <div className="reveal flex gap-1.5 pt-2">
                  <button onClick={() => navigate(`/discussions/${threadKey('repetition', r.id)}`, { state: { draft: `${longDay(o.date)} : ` } })} className={`${GREY} gap-2`}><MessageCircle className="h-4 w-4" strokeWidth={1.8} aria-hidden /> En discuter</button>
                  {canEdit && options.length > 1 && (
                    <button disabled={busy} onClick={async () => { if (confirm(`Retirer le ${longDay(o.date)} ?`) && (await rpc('remove_rehearsal_option', { p_option: o.id }))) await onChange() }} className={`${GREY} gap-2 text-red-400!`}><Trash2 className="h-4 w-4" strokeWidth={1.8} aria-hidden /> Retirer</button>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {canEdit && (picked ? (
        <div className="reveal mt-3 flex items-center gap-2">
          <Button disabled={busy || !chosen.length} onClick={validate} className="min-h-11 flex-1">{chosen.length > 1 ? `Valider ${chosen.length} dates` : chosen.length === 1 ? `Valider ${formatDate(chosen[0]!.date, { weekday: 'long', day: 'numeric' })}` : 'Touche les dates à garder'}</Button>
          <Button variant="ghost" onClick={() => setPicked(null)}>Annuler</Button>
        </div>
      ) : (
        <div className="mt-3 flex gap-2">
          {options.length < MAX_DATES && <button onClick={() => setAdding(!adding)} aria-expanded={adding} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md bg-card text-sm font-semibold"><Plus className="h-4 w-4" strokeWidth={2} aria-hidden /> Ajouter une date</button>}
          <button onClick={() => { setAdding(false); setMore(null); setPicked(new Set()) }} className="min-h-11 flex-1 rounded-md bg-card text-sm font-semibold">Valider des dates</button>
        </div>
      ))}
      {canEdit && adding && !picked && options.length < MAX_DATES && (
        <form ref={form} onSubmit={add} className="reveal mt-2 grid grid-cols-[1fr_1fr_auto] items-end gap-2 rounded-xl bg-card p-3">
          <Field label="Nouvelle date" type="date" required value={nd.date} onChange={(e) => setNd({ ...nd, date: e.target.value })} />
          <Field label="Lieu" maxLength={200} value={nd.place} onChange={(e) => setNd({ ...nd, place: e.target.value })} />
          <button type="submit" disabled={busy} className="flex h-9 w-9 items-center justify-center rounded-md bg-ink text-paper" aria-label="Ajouter cette date"><Plus className="h-4 w-4" aria-hidden /></button>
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
  const iconBtn = 'flex h-8 w-8 items-center justify-center rounded-sm text-muted hover:bg-ink/5 hover:text-ink disabled:opacity-30'

  return (
    <div className="reveal flex flex-col gap-3">
      {r.rehearsal_songs.length > 0 && (
        <ol ref={sort.list} className="flex flex-col">
          {rows.map((x, i) => (
            <li key={x.song_id} style={sort.rowStyle(i)} className="flex items-center gap-1 border-b border-line py-1">
              <Grip label={x.songs?.title ?? ''} {...sort.handle(i)} />
              <span className="w-6 shrink-0 text-muted tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-base">{x.songs?.title}<span className="text-sm text-muted">{x.songs?.artist && ` ${x.songs.artist}`}</span></span>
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
          className="min-h-9 w-full rounded-sm border border-transparent bg-box px-3 text-base"
        />
        <ul className="mt-1 flex max-h-72 flex-col overflow-y-auto">
          {free.slice(0, 40).map((c) => (
            <li key={c.id}>
              <button disabled={busy} onClick={() => rpc('rehearsal_add_song', { p_rehearsal: r.id, p_song: c.id })} className="flex min-h-10 w-full items-center gap-2 px-1 text-left transition-colors duration-500 hover:bg-ink/[0.04] disabled:opacity-50">
                <Plus className="h-4 w-4 shrink-0 text-outline" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{c.title}<span className="text-sm text-muted">{c.artist && ` ${c.artist}`}</span></span>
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
function RehearsalForm({ initial, usual = '', onSaved, onCancel, onDeleted }: { initial?: Rehearsal; /** Le lieu habituel, déjà rempli. */ usual?: string; onSaved: (id: string) => void; onCancel: () => void; onDeleted?: () => void }) {
  const { isAdmin } = useAuth()
  const fixing = initial?.status === 'a_fixer'
  const [f, setF] = useState({
    date: initial?.date ?? '',
    start: initial?.start_time?.slice(0, 5) ?? '20:00',
    end: initial?.end_time?.slice(0, 5) ?? '23:00',
    place: initial ? (initial.place ?? '') : usual,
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
      const { data, error } = await supabase.rpc('propose_rehearsal', { p_place: f.place, p_note: '', p_deadline: f.deadline || null, p_options: [{ date: f.date, start: f.start, end: f.end }] })
      setBusy(false)
      if (error) return setError(error.message)
      return onSaved(data as string)
    }
    setBusy(true)
    const row: Partial<Rehearsal> = fixing
      ? { place: f.place.trim() || null, deadline: f.deadline || null }
      : { date: f.date, start_time: f.start || null, end_time: f.end || null, place: f.place.trim() || null }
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
    <form onSubmit={submit} className="reveal flex flex-col gap-4">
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
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>{busy ? 'Enregistrement…' : initial ? 'Enregistrer' : 'Proposer cette date'}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Annuler</Button>
        {!initial && <span className="self-center text-sm text-muted">Tu ajouteras les autres ensuite.</span>}
        {isAdmin && initial && <Button type="button" variant="danger" disabled={busy} onClick={remove}>Supprimer</Button>}
      </div>
    </form>
  )
}
