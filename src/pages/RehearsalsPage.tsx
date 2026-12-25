import { ArrowDown, ArrowUp, ChevronDown, Pencil, Plus, Send, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth, useMe } from '../lib/auth'
import { formatDate } from '../lib/format'
import { useMemberLook } from '../lib/memberLook'
import type { Rehearsal, SongStatus } from '../lib/types'
import { Button, EmptyState, Field, Notice, Spinner } from '../components/ui'
import MemberDot from '../components/MemberDot'
import SongList from '../components/SongList'

interface Song { id: string; title: string; artist: string }
type RehearsalRow = Rehearsal & { rehearsal_songs: { song_id: string; position: number; songs: Song | null }[] }
interface ConcertRow { id: string; title: string; date: string | null; concert_songs: { song_id: string; songs: Song | null }[] }
interface Member { id: string; display_name: string; active: boolean }
interface Presence { member_id: string; presence: 'present' | 'absent' }
interface Message { id: string; author_id: string | null; body: string; song_id: string | null; suggestion: 'en_attente' | 'acceptee' | 'refusee' | null; created_at: string; songs: Song | null }
interface Candidate extends Song { status: SongStatus }

/** Date du jour au format AAAA-MM-JJ, en heure locale. */
function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function daysUntil(date: string) {
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date()
  return Math.round((new Date(y!, m! - 1, d!).getTime() - new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime()) / 86400000)
}
function when(date: string) {
  const n = daysUntil(date)
  if (n === 0) return 'Aujourd’hui'
  if (n === 1) return 'Demain'
  if (n > 1 && n < 60) return `Dans ${n} jours`
  if (n >= 60) return `Dans ${Math.round(n / 30)} mois`
  return n === -1 ? 'Hier' : `Il y a ${-n} jours`
}
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase())
const longDay = (d: string) => cap(formatDate(d, { weekday: 'long', day: 'numeric', month: 'long' }))
const shortDay = (d: string) => cap(formatDate(d, { weekday: 'short', day: 'numeric', month: 'short' }))
function hour(t: string | null) {
  if (!t) return null
  const [h, m] = t.split(':')
  return `${Number(h)} h${m && m !== '00' ? ` ${m}` : ''}`
}
function hours(r: Rehearsal) {
  const a = hour(r.start_time)
  const b = hour(r.end_time)
  return a && b ? `${a} – ${b}` : a ? `à partir de ${a}` : null
}

export default function RehearsalsPage() {
  const { isAdmin } = useAuth()
  const [rehearsals, setRehearsals] = useState<RehearsalRow[] | null>(null)
  const [concerts, setConcerts] = useState<ConcertRow[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [mode, setMode] = useState<'voir' | 'nouvelle' | 'modifier'>('voir')
  const [showPast, setShowPast] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async (select?: string) => {
    const [r, c] = await Promise.all([
      supabase.from('rehearsals').select('*, rehearsal_songs(song_id, position, songs(id, title, artist))').order('date').order('start_time', { nullsFirst: true }),
      supabase.from('concerts').select('id, title, date, concert_songs(song_id, songs(id, title, artist))').eq('status', 'en_preparation').order('date', { nullsFirst: false }),
    ])
    const list = ((r.data ?? []) as unknown as RehearsalRow[]).map((x) => ({ ...x, rehearsal_songs: [...x.rehearsal_songs].sort((a, b) => a.position - b.position) }))
    setRehearsals(list)
    setConcerts((c.data ?? []) as unknown as ConcertRow[])
    const t = today()
    setSelected((cur) => (select && list.some((x) => x.id === select) ? select : cur && list.some((x) => x.id === cur) ? cur : (list.find((x) => x.date >= t)?.id ?? null)))
  }, [])
  useEffect(() => {
    load()
  }, [load])

  if (!rehearsals) return <Spinner />
  const t = today()
  const upcoming = rehearsals.filter((r) => r.date >= t)
  const past = rehearsals.filter((r) => r.date < t).reverse()
  const current = rehearsals.find((r) => r.id === selected)

  return (
    <div>
      <div className="flex items-center justify-between pt-1">
        <div className="kicker-label px-0.5">
          {mode === 'nouvelle' ? 'Nouvelle répétition' : !current ? 'Répétitions' : current.date < t ? 'Répétition passée' : current.id === upcoming[0]?.id ? 'Prochaine répétition' : 'Répétition'}
        </div>
        {isAdmin && mode === 'voir' && (
          <button onClick={() => { setMode('nouvelle'); setNotice(null) }} className="ov flex h-8 w-8 items-center justify-center rounded-full border border-outline/60 text-outline" aria-label="Nouvelle répétition" title="Nouvelle répétition">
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
            setNotice('Répétition créée. Ajoute maintenant les morceaux à travailler.')
            await load(id)
          }}
        />
      ) : mode === 'modifier' && current ? (
        <RehearsalForm
          initial={current}
          onCancel={() => setMode('voir')}
          onSaved={async () => {
            setMode('voir')
            await load(current.id)
          }}
          onDeleted={async () => {
            setMode('voir')
            setNotice('Répétition supprimée.')
            setSelected(null)
            await load()
          }}
        />
      ) : !current ? (
        <EmptyState
          title="Pas de répétition prévue"
          text={isAdmin ? 'Ajoute la prochaine date avec le bouton +.' : 'Jean-Pierre ajoutera bientôt la prochaine date.'}
          action={isAdmin ? <Button variant="secondary" onClick={() => setMode('nouvelle')}>Ajouter une répétition</Button> : undefined}
        />
      ) : (
        <Detail key={current.id} r={current} rehearsals={rehearsals} concerts={concerts} onEdit={() => setMode('modifier')} onChange={() => load(current.id)} />
      )}

      {mode === 'voir' && (upcoming.some((r) => r.id !== current?.id) || past.length > 0) && (
        <section className="mt-8">
          {upcoming.filter((r) => r.id !== current?.id).length > 0 && (
            <>
              <h2 className="mb-1 font-display text-base font-semibold">Ensuite</h2>
              <ul className="flex flex-col">
                {upcoming.filter((r) => r.id !== current?.id).map((r) => <OtherRow key={r.id} r={r} onOpen={() => { setSelected(r.id); window.scrollTo({ top: 0, behavior: 'smooth' }) }} />)}
              </ul>
            </>
          )}
          {past.length > 0 && (
            <>
              <button onClick={() => setShowPast(!showPast)} aria-expanded={showPast} className="mt-5 flex min-h-9 items-center gap-1.5 text-sm font-medium text-muted hover:text-ink">
                Répétitions passées ({past.length}) <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${showPast ? 'rotate-180' : ''}`} aria-hidden />
              </button>
              {showPast && (
                <ul className="reveal flex flex-col">
                  {past.map((r) => <OtherRow key={r.id} r={r} onOpen={() => { setSelected(r.id); window.scrollTo({ top: 0, behavior: 'smooth' }) }} />)}
                </ul>
              )}
            </>
          )}
        </section>
      )}
    </div>
  )
}

function OtherRow({ r, onOpen }: { r: RehearsalRow; onOpen: () => void }) {
  const n = r.rehearsal_songs.length
  return (
    <li className="border-b border-line">
      <button onClick={onOpen} className="flex min-h-11 w-full items-center justify-between gap-3 px-0.5 text-left transition-colors duration-500 hover:bg-white/[0.03]">
        <span className="min-w-0">
          <span className="block text-base font-medium">{shortDay(r.date)}</span>
          {(hours(r) || r.place) && <span className="block truncate text-sm text-muted">{[hours(r), r.place].filter(Boolean).join(' · ')}</span>}
        </span>
        <span className="shrink-0 text-sm text-muted">{n ? `${n} morceau${n > 1 ? 'x' : ''}` : 'à programmer'}</span>
      </button>
    </li>
  )
}

function Detail({ r, rehearsals, concerts, onEdit, onChange }: { r: RehearsalRow; rehearsals: RehearsalRow[]; concerts: ConcertRow[]; onEdit: () => void; onChange: () => void }) {
  const { isAdmin } = useAuth()
  const me = useMe()
  const look = useMemberLook()
  const [members, setMembers] = useState<Member[]>([])
  const [presence, setPresence] = useState<Presence[]>([])
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const past = r.date < today()

  const loadSide = useCallback(async () => {
    const [m, p, msg] = await Promise.all([
      supabase.from('profiles').select('id, display_name, active').order('display_name'),
      supabase.from('rehearsal_attendance').select('member_id, presence').eq('rehearsal_id', r.id),
      supabase.from('rehearsal_messages').select('id, author_id, body, song_id, suggestion, created_at, songs(id, title, artist)').eq('rehearsal_id', r.id).order('created_at'),
    ])
    setMembers((m.data ?? []) as Member[])
    setPresence((p.data ?? []) as Presence[])
    setMessages((msg.data ?? []) as unknown as Message[])
  }, [r.id])
  useEffect(() => {
    loadSide()
  }, [loadSide])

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
  // Le prochain concert après cette répétition : ses morceaux sont signalés, et ceux qui ne sont
  // prévus dans aucune répétition d'ici là font l'objet d'une alerte.
  const concert = concerts.find((c) => c.date && c.date >= r.date)
  const concertSongs = new Set(concert?.concert_songs.map((x) => x.song_id) ?? [])
  const missing = useMemo(() => {
    if (!concert?.date || past) return []
    const planned = new Set(rehearsals.filter((x) => x.date >= today() && x.date <= concert.date!).flatMap((x) => x.rehearsal_songs.map((s) => s.song_id)))
    return concert.concert_songs.filter((x) => !planned.has(x.song_id) && x.songs).map((x) => x.songs!)
  }, [concert, rehearsals, past])

  const active = members.filter((m) => m.active)
  const mine = presence.find((p) => p.member_id === me.id)?.presence
  const coming = active.filter((m) => presence.some((p) => p.member_id === m.id && p.presence === 'present'))
  const away = active.filter((m) => presence.some((p) => p.member_id === m.id && p.presence === 'absent'))
  const unknown = active.filter((m) => !presence.some((p) => p.member_id === m.id))
  const first = (m: Member) => m.display_name.split(' ')[0]
  const dot = (id: string, size = 22, muted = false) => {
    const m = members.find((x) => x.id === id)
    return <MemberDot name={m?.display_name ?? 'Ancien membre'} label={look.label(id) ?? '?'} color={look.color(id)} size={size} muted={muted} />
  }

  async function answer(p: 'present' | 'absent') {
    if (await rpc('set_my_presence', { p_rehearsal: r.id, p_presence: mine === p ? null : p })) loadSide()
  }

  const segCls = (on: boolean) => `h-8 rounded-sm px-3 text-sm transition-colors duration-500 disabled:opacity-60 ${on ? 'bg-outline font-medium text-paper' : 'bg-white/[0.06] hover:bg-white/10'}`

  return (
    <div>
      <div className="mt-2 border-y border-line py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-xl leading-tight font-semibold">{longDay(r.date)}</h1>
            {(hours(r) || r.place) && <p className="mt-0.5 text-sm text-muted">{[hours(r), r.place].filter(Boolean).join(' · ')}</p>}
          </div>
          <span className="flex shrink-0 items-center gap-2">
            <span className="rounded-[2px] border border-outline/50 px-1.5 py-0.5 font-display text-[10px] font-medium tracking-[0.08em] text-outline uppercase">{when(r.date)}</span>
            {isAdmin && (
              <button onClick={onEdit} className="ov flex h-8 w-8 items-center justify-center rounded-full text-muted hover:text-ink" aria-label="Modifier la répétition" title="Modifier la date, l’heure, le lieu">
                <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden />
              </button>
            )}
          </span>
        </div>
        {r.note && <p className="mt-2 whitespace-pre-line text-sm text-ink/90">{r.note}</p>}

        {!past && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Ma présence">
            <button className={segCls(mine === 'present')} aria-pressed={mine === 'present'} disabled={busy} onClick={() => answer('present')}>Je viens</button>
            <button className={segCls(mine === 'absent')} aria-pressed={mine === 'absent'} disabled={busy} onClick={() => answer('absent')}>Absent</button>
          </div>
        )}
        {members.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-2 text-sm">
            {coming.map((m) => <span key={m.id}>{dot(m.id)}</span>)}
            {away.map((m) => <span key={m.id}>{dot(m.id, 22, true)}</span>)}
            <span className="ml-1 text-muted">
              {[
                coming.length ? `${coming.length} présent${coming.length > 1 ? 's' : ''}` : null,
                away.length ? `${away.map(first).join(', ')} absent${away.length > 1 ? 's' : ''}` : null,
                unknown.length && !past ? `${unknown.map(first).join(', ')} ?` : null,
              ].filter(Boolean).join(' · ')}
            </span>
          </div>
        )}
      </div>

      {error && <div className="mt-3"><Notice kind="error">{error}</Notice></div>}

      {missing.length > 0 && concert && (
        <div className="reveal mt-3 border-l-2 border-outline bg-outline/[0.06] px-3 py-2 text-sm">
          <p>
            <b className="font-medium">{concert.title}</b> {when(concert.date!).toLowerCase()} : {missing.length === 1 ? '1 morceau du concert n’est' : `${missing.length} morceaux du concert ne sont`} prévu{missing.length > 1 ? 's' : ''} dans aucune répétition.
          </p>
          <ul className="mt-1.5 flex flex-col gap-1">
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
        </div>
      )}

      <div className="flex items-baseline justify-between px-0.5 pt-5 pb-2">
        <h2 className="font-display text-base font-semibold">Programme</h2>
        <span className="flex items-center gap-3 text-sm text-muted">
          {songs.length > 0 && `${songs.length} morceau${songs.length > 1 ? 'x' : ''}`}
          {isAdmin && (
            <button onClick={() => setEditing(!editing)} className="font-medium text-accent-dark hl">{editing ? 'Terminé' : 'Modifier'}</button>
          )}
        </span>
      </div>
      {editing ? (
        <ProgramEditor r={r} onChange={onChange} onError={setError} />
      ) : songs.length === 0 ? (
        <p className="px-0.5 py-2 text-sm text-muted">{isAdmin ? 'Rien de prévu : ajoute les morceaux à travailler avec « Modifier ».' : 'Rien de prévu pour l’instant.'}</p>
      ) : (
        <SongList
          songs={songs}
          numbered
          cueFirst={!past}
          aside={(id) =>
            concertSongs.has(id) ? (
              <span className="shrink-0 rounded-[2px] border border-line px-1.5 py-0.5 font-display text-[9.5px] font-medium tracking-[0.06em] text-muted uppercase" title={`Au programme de ${concert!.title}`}>Concert</span>
            ) : null
          }
        />
      )}

      <Discussion r={r} messages={messages} members={members} dot={dot} programme={new Set(songs.map((s) => s.id))} onChange={async () => { await loadSide(); onChange() }} />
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
    if (error) return onError(error.message)
    onChange()
  }
  function move(i: number, dir: -1 | 1) {
    const order = [...ids]
    const j = i + dir
    if (j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j]!, order[i]!]
    rpc('rehearsal_reorder', { p_rehearsal: r.id, p_songs: order })
  }

  const needle = search.trim().toLowerCase()
  const free = candidates.filter((c) => !ids.includes(c.id) && (!needle || `${c.title} ${c.artist}`.toLowerCase().includes(needle)))
  const iconBtn = 'flex h-8 w-8 items-center justify-center rounded-sm text-muted hover:bg-white/5 hover:text-ink disabled:opacity-30'

  return (
    <div className="reveal flex flex-col gap-3">
      {r.rehearsal_songs.length > 0 && (
        <ol className="flex flex-col">
          {r.rehearsal_songs.map((x, i) => (
            <li key={x.song_id} className="flex items-center gap-1 border-b border-line py-1">
              <span className="w-6 shrink-0 font-display text-xs text-muted tabular-nums">{String(i + 1).padStart(2, '0')}</span>
              <span className="min-w-0 flex-1 truncate text-base">{x.songs?.title}<span className="text-sm text-muted">{x.songs?.artist && ` · ${x.songs.artist}`}</span></span>
              <button className={iconBtn} aria-label="Monter" disabled={busy || i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" aria-hidden /></button>
              <button className={iconBtn} aria-label="Descendre" disabled={busy || i === ids.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" aria-hidden /></button>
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

function Discussion({ r, messages, members, dot, programme, onChange }: {
  r: RehearsalRow
  messages: Message[] | null
  members: Member[]
  dot: (id: string, size?: number) => ReactNode
  programme: Set<string>
  onChange: () => void
}) {
  const { isAdmin } = useAuth()
  const me = useMe()
  const [body, setBody] = useState('')
  const [suggest, setSuggest] = useState(false)
  const [song, setSong] = useState('')
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!suggest || candidates.length) return
    supabase.from('songs').select('id, title, artist, status').in('status', ['au_travail', 'valide', 'archive']).order('title').then(({ data }) => setCandidates((data ?? []) as Candidate[]))
  }, [suggest, candidates.length])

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

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!body.trim() && !song) return
    if (await rpc('post_rehearsal_message', { p_rehearsal: r.id, p_body: body, p_song: song || null })) {
      setBody('')
      setSong('')
      setSuggest(false)
      onChange()
    }
  }
  async function remove(m: Message) {
    if (!confirm('Supprimer ce message ?')) return
    setError(null)
    const { error } = await supabase.from('rehearsal_messages').delete().eq('id', m.id)
    if (error) return setError('Suppression impossible.')
    onChange()
  }

  const name = (id: string | null) => members.find((m) => m.id === id)?.display_name.split(' ')[0] ?? 'Ancien membre'
  const ago = (iso: string) => {
    const d = daysUntil(iso.slice(0, 10))
    return d === 0 ? formatDate(iso, { hour: '2-digit', minute: '2-digit' }) : d === -1 ? 'hier' : formatDate(iso, { day: 'numeric', month: 'short' })
  }
  const open = candidates.filter((c) => !programme.has(c.id))

  return (
    <section className="mt-7">
      <div className="flex items-baseline justify-between px-0.5 pb-1">
        <h2 className="font-display text-base font-semibold">Discussion</h2>
        {messages && messages.length > 0 && <span className="text-sm text-muted">{messages.length}</span>}
      </div>
      {messages === null ? (
        <Spinner />
      ) : (
        <ul className="flex flex-col">
          {messages.map((m) => (
            <li key={m.id} className="flex gap-2.5 border-b border-line/70 py-2.5">
              <span className="pt-0.5">{m.author_id ? dot(m.author_id) : <span className="inline-block w-[22px]" />}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm">
                  <b className="font-medium">{name(m.author_id)}</b> <span className="text-xs text-muted">{ago(m.created_at)}</span>
                </p>
                {m.song_id && m.songs && (
                  <p className="mt-1 border-l-2 border-muted/60 pl-2 text-sm">
                    Propose <b className="font-medium">{m.songs.title}</b>
                    {m.suggestion === 'acceptee' && <span className="ml-2 text-xs text-outline">· ajouté au programme</span>}
                    {m.suggestion === 'refusee' && <span className="ml-2 text-xs text-muted">· pas cette fois</span>}
                  </p>
                )}
                {m.body && <p className="mt-0.5 whitespace-pre-line text-sm text-ink/90">{m.body}</p>}
                {isAdmin && m.suggestion === 'en_attente' && (
                  <div className="mt-1.5 flex gap-1.5">
                    <button disabled={busy} onClick={async () => (await rpc('answer_rehearsal_suggestion', { p_message: m.id, p_accept: true })) && onChange()} className="h-7 rounded-sm bg-outline px-2.5 text-xs font-medium text-paper disabled:opacity-60">Ajouter au programme</button>
                    <button disabled={busy} onClick={async () => (await rpc('answer_rehearsal_suggestion', { p_message: m.id, p_accept: false })) && onChange()} className="h-7 rounded-sm bg-white/[0.06] px-2.5 text-xs disabled:opacity-60">Pas cette fois</button>
                  </div>
                )}
                {!isAdmin && m.suggestion === 'en_attente' && <p className="mt-1 text-xs text-muted">En attente de la réponse de l’admin</p>}
              </div>
              {(m.author_id === me.id || isAdmin) && (
                <button onClick={() => remove(m)} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-muted/70 hover:text-ink" aria-label="Supprimer ce message">
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <div className="mt-2"><Notice kind="error">{error}</Notice></div>}
      <form onSubmit={send} className="mt-3 flex flex-col gap-2">
        {suggest && (
          <select
            value={song}
            onChange={(e) => setSong(e.target.value)}
            aria-label="Morceau à proposer"
            className="min-h-9 w-full rounded-sm border border-line bg-field px-2 text-base"
          >
            <option value="">Choisir un morceau à proposer…</option>
            {open.map((c) => (
              <option key={c.id} value={c.id}>{c.title}{c.artist ? ` · ${c.artist}` : ''}{c.status === 'archive' ? ' (archivé)' : c.status === 'valide' ? ' (classement)' : ''}</option>
            ))}
          </select>
        )}
        <div className="flex items-end gap-2">
          <textarea
            rows={1}
            maxLength={2000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={suggest ? 'Pourquoi ce morceau ? (facultatif)' : 'Écrire un message…'}
            aria-label="Message"
            className="min-h-9 flex-1 resize-y rounded-sm border border-line bg-field px-3 py-2 text-base focus:border-outline"
          />
          <button type="submit" disabled={busy || (!body.trim() && !song)} className="ov flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-outline text-paper disabled:opacity-40" aria-label="Envoyer">
            <Send className="h-4 w-4" strokeWidth={2} aria-hidden />
          </button>
        </div>
        <button type="button" onClick={() => { setSuggest(!suggest); setSong('') }} className="self-start text-sm font-medium text-accent-dark hl">
          {suggest ? 'Annuler la proposition' : '+ Proposer un morceau pour cette répétition'}
        </button>
      </form>
    </section>
  )
}

/** Créer ou modifier une répétition (admin). */
function RehearsalForm({ initial, onSaved, onCancel, onDeleted }: { initial?: Rehearsal; onSaved: (id: string) => void; onCancel: () => void; onDeleted?: () => void }) {
  const [f, setF] = useState({
    date: initial?.date ?? '',
    start: initial?.start_time?.slice(0, 5) ?? '20:00',
    end: initial?.end_time?.slice(0, 5) ?? '23:00',
    place: initial?.place ?? '',
    note: initial?.note ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (f.start && f.end && f.end <= f.start) return setError('L’heure de fin doit être après l’heure de début.')
    setBusy(true)
    setError(null)
    const row = { date: f.date, start_time: f.start || null, end_time: f.end || null, place: f.place.trim() || null, note: f.note.trim() || null }
    const res = initial
      ? await supabase.from('rehearsals').update(row).eq('id', initial.id).select('id').single()
      : await supabase.from('rehearsals').insert(row).select('id').single()
    setBusy(false)
    if (res.error) return setError('Enregistrement impossible.')
    onSaved((res.data as { id: string }).id)
  }
  async function remove() {
    if (!initial || !confirm('Supprimer cette répétition ?\n\nSon programme, les présences et la discussion sont effacés.')) return
    setBusy(true)
    const { error } = await supabase.from('rehearsals').delete().eq('id', initial.id)
    setBusy(false)
    if (error) return setError('Suppression impossible.')
    onDeleted?.()
  }

  return (
    <form onSubmit={submit} className="reveal mt-3 flex flex-col gap-4">
      <Field label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Début" type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
        <Field label="Fin" type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
      </div>
      <Field label="Lieu (facultatif)" maxLength={200} placeholder="ex. Studio du Moulin" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} />
      <Field label="Note pour le groupe (facultatif)" maxLength={1000} placeholder="ex. Apportez vos pédales" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>{busy ? 'Enregistrement…' : initial ? 'Enregistrer' : 'Créer la répétition'}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Annuler</Button>
        {initial && <Button type="button" variant="danger" disabled={busy} onClick={remove}>Supprimer</Button>}
      </div>
    </form>
  )
}
