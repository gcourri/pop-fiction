import { ArrowRight, ChevronDown, MessageCircle, Plus, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth, useMe } from '../lib/auth'
import { formatDate } from '../lib/format'
import type { SongStatus, VoteResult } from '../lib/types'
import { Button, ButtonLink, EmptyState, Notice, Spinner } from '../components/ui'
import MemberDot from '../components/MemberDot'
import { colorMap, memberLabels } from '../lib/members'

interface SongRow {
  id: string
  title: string
  artist: string
  status: SongStatus
  proposed_by: string | null
  proposed_at: string
  proposal_reason: string | null
  status_changed_at: string
  vote_rules: VoteResult | null
  reference_version_id: string | null
}
interface VoteRow { song_id: string; member_id: string; rating: number; comment: string | null }
interface Member { id: string; display_name: string; active: boolean; dot_color?: string | null; dot_label?: string | null }

interface Data {
  songs: SongRow[]
  votes: VoteRow[]
  members: Map<string, Member>
  links: Map<string, string>
  colors: Map<string, string>
  labels: Map<string, string>
}

type Tab = 'noter' | 'classement'

const NOTES = [1, 2, 3, 4, 5] as const
const comma = (n: number) => n.toFixed(1).replace('.', ',')

function Dot({ data, id, note, muted, size }: { data: Data; id: string; note?: number; muted?: boolean; size?: number }) {
  const m = data.members.get(id)
  return <MemberDot name={m?.display_name ?? 'Ancien membre'} label={data.labels.get(id) ?? '?'} color={data.colors.get(id)} note={note} muted={muted} size={size} />
}

export default function VotesPage() {
  const me = useMe()
  const location = useLocation()
  const [tab, setTab] = useState<Tab>(location.hash === '#classement' ? 'classement' : 'noter')
  // Ordre figé au chargement : les morceaux que je n'ai pas encore notés passent en premier.
  const [pending, setPending] = useState<Set<string> | null>(null)
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    const cols = 'id, title, artist, status, proposed_by, proposed_at, proposal_reason, status_changed_at, vote_rules, reference_version_id'
    const songsQ = supabase.from('songs').select(cols).eq('status', tab === 'noter' ? 'en_vote' : 'valide').order(tab === 'noter' ? 'proposed_at' : 'status_changed_at')
    const [songsRes, membersRes] = await Promise.all([songsQ, supabase.from('profiles').select('id, display_name, active, dot_color, dot_label').order('display_name')])
    const songs = (songsRes.data ?? []) as SongRow[]
    const ids = songs.map((s) => s.id)
    const versionIds = songs.map((s) => s.reference_version_id).filter((v): v is string => Boolean(v))
    const [votesRes, versionsRes] = await Promise.all([
      ids.length ? supabase.from('votes').select('song_id, member_id, rating, comment').in('song_id', ids) : Promise.resolve({ data: [] }),
      versionIds.length ? supabase.from('song_versions').select('id, url').in('id', versionIds) : Promise.resolve({ data: [] }),
    ])
    if (songsRes.error) setError('Impossible de charger les votes. Réessaie dans un instant.')
    const members = (membersRes.data ?? []) as Member[]
    setData({
      songs,
      votes: (votesRes.data ?? []) as VoteRow[],
      members: new Map(members.map((m) => [m.id, m])),
      colors: colorMap(members.filter((m) => m.active)),
      labels: memberLabels(members),
      links: new Map(((versionsRes.data ?? []) as { id: string; url: string | null }[]).filter((v) => v.url).map((v) => [v.id, v.url!])),
    })
  }, [tab])

  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    if (tab !== 'noter' || !data || pending) return
    setPending(new Set(data.songs.filter((x) => !data.votes.some((v) => v.song_id === x.id && v.member_id === me.id)).map((x) => x.id)))
  }, [tab, data, pending, me.id])

  // Lien direct vers un morceau (#id) : faire défiler jusqu'à lui.
  useEffect(() => {
    if (!data || !location.hash || location.hash === '#classement') return
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [data, location.hash])

  function go(t: Tab) {
    if (t === tab) return
    setData(null)
    setPending(null)
    setNotice(null)
    setTab(t)
  }

  const tabCls = (on: boolean) => `h-8 flex-1 rounded-sm px-3 text-sm font-medium transition-colors duration-500 ${on ? 'bg-outline/20 text-ink' : 'text-muted hover:text-ink'}`
  const todoCount = data && tab === 'noter' && pending ? data.songs.filter((x) => pending.has(x.id)).length : 0

  return (
    <div>
      <div className="flex items-center justify-between pt-1">
        <h1 className="font-display text-xl leading-none font-medium">Votes</h1>
        <Link to="/votes/proposer" className="ov flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-outline text-paper" aria-label="Proposer un morceau" title="Proposer un morceau">
          <Plus className="h-5 w-5" strokeWidth={2.5} aria-hidden />
        </Link>
      </div>
      <div className="mt-3 mb-2 flex gap-1 border-b border-line pb-2" role="tablist">
        <button role="tab" aria-selected={tab === 'noter'} className={tabCls(tab === 'noter')} onClick={() => go('noter')}>
          À noter
          {todoCount > 0 && <span className="ml-1.5 inline-grid h-[17px] min-w-[17px] place-items-center rounded-full bg-outline px-1 align-[1px] text-[10px] text-paper">{todoCount}</span>}
        </button>
        <button role="tab" aria-selected={tab === 'classement'} className={tabCls(tab === 'classement')} onClick={() => go('classement')}>Classement</button>
      </div>

      {error && <div className="mb-3"><Notice kind="error">{error}</Notice></div>}
      {notice && <div className="mb-3"><Notice kind="ok">{notice}</Notice></div>}

      {data === null ? (
        <Spinner />
      ) : data.songs.length === 0 ? (
        tab === 'noter' ? (
          <EmptyState title="Rien à noter" text="Tu as un morceau en tête ? Propose-le au groupe." action={<ButtonLink to="/votes/proposer" variant="secondary">Proposer un morceau</ButtonLink>} />
        ) : (
          <EmptyState title="Le classement est vide" text="Un morceau y arrive quand tout le monde l’a noté." />
        )
      ) : tab === 'noter' ? (
        <ul className="stagger flex flex-col">
          {[...data.songs]
            .sort((a, b) => Number(pending?.has(b.id) ?? false) - Number(pending?.has(a.id) ?? false))
            .map((x) => (
              <RateCard key={x.id} song={x} data={data} meId={me.id} todo={pending?.has(x.id) ?? false} onChange={load} onNotice={setNotice} />
            ))}
        </ul>
      ) : (
        <Ranking data={data} onChange={load} onNotice={setNotice} />
      )}
    </div>
  )
}

/** Un morceau à noter : cinq boutons, un mot facultatif, qui a déjà noté. */
function RateCard({ song, data, meId, todo, onChange, onNotice }: { song: SongRow; data: Data; meId: string; todo: boolean; onChange: () => void; onNotice: (msg: string) => void }) {
  const { isAdmin } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [why, setWhy] = useState<string | null>(null)
  const [unfold, setUnfold] = useState(false)
  const [more, setMore] = useState(false)

  const active = [...data.members.values()].filter((m) => m.active)
  const votes = data.votes.filter((v) => v.song_id === song.id && data.members.get(v.member_id)?.active)
  const mine = votes.find((v) => v.member_id === meId)
  const voted = new Set(votes.map((v) => v.member_id))
  const waiting = active.filter((m) => !voted.has(m.id))
  const link = song.reference_version_id ? data.links.get(song.reference_version_id) : undefined
  const proposer = song.proposed_by ? data.members.get(song.proposed_by)?.display_name : undefined
  const by = song.artist

  async function rate(rating: number, comment?: string) {
    setBusy(true)
    setError(null)
    const { data: status, error } = await supabase.rpc('cast_vote', { p_song: song.id, p_rating: rating, ...(comment !== undefined && { p_comment: comment }) })
    setBusy(false)
    if (error) return setError(error.message)
    setWhy(null)
    if (status === 'valide') onNotice(`Tout le monde a noté « ${song.title} » : il entre au classement.`)
    onChange()
  }

  async function close() {
    if (!confirm(`Clore le vote sur « ${song.title} » sans attendre les autres ?\n\n${votes.length}/${active.length} ont noté. Le morceau entre au classement avec ces notes.`)) return
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('admin_close_vote', { p_song: song.id })
    setBusy(false)
    if (error) return setError(error.message)
    onNotice(`« ${song.title} » entre au classement.`)
    onChange()
  }

  // Déjà noté : une ligne compacte (titre, nombre de notes, ma note) qui s'ouvre au clic.
  if (!todo && mine && !unfold) {
    return (
      <li id={song.id} className="scroll-mt-28 border-b border-line">
        <button onClick={() => setUnfold(true)} aria-expanded={false} className="flex w-full items-center gap-3 px-1 py-3 text-left transition-colors duration-500 hover:bg-white/[0.03]">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-display text-base leading-tight font-medium">{song.title}</span>
            <span className="block truncate text-sm text-muted">{[song.artist, `${votes.length}/${active.length} notes`].filter(Boolean).join(' · ')}</span>
          </span>
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-sm bg-outline font-display text-sm font-semibold text-paper" aria-label={`Ta note : ${mine.rating} sur 5`}>{mine.rating}</span>
        </button>
      </li>
    )
  }

  return (
    <li id={song.id} className={`scroll-mt-28 border-b border-line px-1 pt-3 pb-4 ${todo ? 'bg-white/[0.03]' : ''}`}>
      <div className="flex items-start gap-2">
        <Link to={`/morceau/${song.id}`} className="hl block min-w-0 flex-1">
          <span className="block font-display text-base leading-tight font-medium">{song.title}</span>
          {by && <span className="mt-0.5 block text-sm text-muted">{by}</span>}
        </Link>
        {song.proposed_by && (
          <span className="pt-0.5">
            <MemberDot name={`Proposé par ${proposer ?? 'un ancien membre'}`} label={data.labels.get(song.proposed_by) ?? '?'} color={data.colors.get(song.proposed_by)} size={24} />
          </span>
        )}
        {link && (
          <a href={link} target="_blank" rel="noopener noreferrer" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-accent hover:bg-accent-soft" aria-label={`Écouter ${song.title}`} title="Écouter">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden><path d="M8 5v14l11-7z" /></svg>
          </a>
        )}
      </div>

      <div className="mt-3 grid grid-cols-5 gap-1.5" role="group" aria-label={`Noter ${song.title} de 1 à 5`}>
        {NOTES.map((n) => {
          const on = mine?.rating === n
          return (
            <button
              key={n}
              disabled={busy}
              aria-pressed={on}
              aria-label={`${n} sur 5`}
              onClick={() => rate(n)}
              className={`h-9 rounded-sm font-display text-base font-semibold transition-colors duration-500 disabled:opacity-60 ${on ? 'pop bg-outline text-paper' : 'bg-white/[0.06] hover:bg-white/10'}`}
            >
              {n}
            </button>
          )
        })}
      </div>

      {error && <div className="mt-3"><Notice kind="error">{error}</Notice></div>}

      {mine &&
        (why === null ? (
          <div className="mt-2 flex items-center gap-2">
            {mine.comment && <p className="min-w-0 flex-1 rounded-sm bg-paper px-3 py-2 text-sm">{mine.comment}</p>}
            <button onClick={() => setWhy(mine.comment ?? '')} className="flex min-h-9 shrink-0 items-center gap-1.5 text-sm font-medium text-accent-dark hl">
              <MessageCircle className="h-4 w-4" strokeWidth={2} aria-hidden /> {mine.comment ? 'Modifier' : 'Ajouter un mot'}
            </button>
          </div>
        ) : (
          <form
            className="mt-3 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              rate(mine.rating, why)
            }}
          >
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Un mot sur ta note (facultatif)</span>
              <textarea
                autoFocus
                rows={2}
                maxLength={1000}
                value={why}
                onChange={(e) => setWhy(e.target.value)}
                placeholder="ex. Trop aigu pour moi, parfait pour finir le concert…"
                className="w-full rounded-sm border border-line bg-field px-3 py-2 text-base focus:border-outline"
              />
            </label>
            <div className="flex gap-2">
              <Button type="submit" variant="secondary" disabled={busy}>Enregistrer</Button>
              <Button type="button" variant="ghost" onClick={() => setWhy(null)}>Annuler</Button>
            </div>
          </form>
        ))}

      <div className="mt-3 flex items-center gap-2.5 text-sm">
        <p className="shrink-0"><b className="font-display text-sm font-medium">{votes.length}/{active.length}</b> notes</p>
        <span className="h-[3px] min-w-6 flex-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
          <span className="block h-full rounded-full bg-outline transition-[width] duration-700" style={{ width: `${active.length ? (votes.length / active.length) * 100 : 0}%` }} />
        </span>
        {waiting.length > 0 && (
          <span className="flex shrink-0 items-center gap-1" aria-label={`Pas encore noté : ${waiting.map((m) => m.display_name).join(', ')}`}>
            {waiting.map((m) => <MemberDot key={m.id} name={`${m.display_name} · pas encore noté`} label={data.labels.get(m.id) ?? '?'} color={data.colors.get(m.id)} size={22} dashed />)}
          </span>
        )}
        <button onClick={() => setMore(!more)} aria-expanded={more} className="flex min-h-9 shrink-0 items-center gap-1 px-1 text-xs font-medium text-muted hover:text-ink">
          {more ? 'Moins' : 'Plus'} <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${more ? 'rotate-180' : ''}`} aria-hidden />
        </button>
      </div>

      {more && (
        <div className="reveal mt-3 flex flex-col gap-2 border-t border-line pt-3 text-sm">
          {song.proposal_reason && <p className="whitespace-pre-line italic">« {song.proposal_reason} »</p>}
          <p className="text-muted">Proposé le {formatDate(song.proposed_at, { day: 'numeric', month: 'long' })} · notes cachées jusqu’à la fin du vote</p>
          {isAdmin && (
            <div className="mt-1">
              <Button variant="secondary" disabled={busy || votes.length === 0} onClick={close}>Clore le vote maintenant</Button>
            </div>
          )}
        </div>
      )}
    </li>
  )
}

/** Le classement : les morceaux notés, du mieux au moins bien noté. */
function Ranking({ data, onChange, onNotice }: { data: Data; onChange: () => void; onNotice: (msg: string) => void }) {
  const avg = (s: SongRow) => s.vote_rules?.result_avg ?? 0
  const count = (s: SongRow) => s.vote_rules?.result_count ?? 0
  const sorted = [...data.songs].sort((a, b) => avg(b) - avg(a) || count(b) - count(a) || a.title.localeCompare(b.title))
  return (
    <>
      <ol className="stagger flex flex-col">
        {sorted.map((s, i) => <RankRow key={s.id} rank={i + 1} song={s} data={data} onChange={onChange} onNotice={onNotice} />)}
      </ol>
    </>
  )
}

function RankRow({ rank, song, data, onChange, onNotice }: { rank: number; song: SongRow; data: Data; onChange: () => void; onNotice: (msg: string) => void }) {
  const { isAdmin } = useAuth()
  const me = useMe()
  const mine = data.votes.find((v) => v.song_id === song.id && v.member_id === me.id)
  const [why, setWhy] = useState<string | null>(null)

  async function rate(rating: number, comment?: string) {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('cast_vote', { p_song: song.id, p_rating: rating, ...(comment !== undefined && { p_comment: comment }) })
    setBusy(false)
    if (error) return setError(error.message)
    setWhy(null)
    onChange()
  }
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const votes = data.votes.filter((v) => v.song_id === song.id).sort((a, b) => b.rating - a.rating)
  const avg = song.vote_rules?.result_avg ?? 0
  const n = song.vote_rules?.result_count ?? votes.length

  async function setStatus(to: SongStatus, note: string, done: string) {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('admin_set_song_status', { p_song: song.id, p_status: to, p_note: note })
    setBusy(false)
    if (error) return setError(error.message)
    onNotice(done)
    onChange()
  }

  return (
    <li id={song.id} className="scroll-mt-20 border-b border-line">
      <div className="flex items-center gap-3 py-2.5">
        <span className={`w-5 shrink-0 text-center font-display text-base font-semibold tabular-nums ${rank <= 3 ? 'text-outline' : 'text-muted'}`}>{rank}</span>
        <span className="min-w-0 flex-1">
          <Link to={`/morceau/${song.id}`} className="hl block min-w-0" title="Voir la fiche">
            <span className="block truncate text-base font-medium">{song.title}</span>
            {song.artist && <span className="block truncate text-sm text-muted">{song.artist}</span>}
          </Link>
          <button onClick={() => setOpen(!open)} className="mt-1.5 flex gap-1" aria-hidden tabIndex={-1}>
            {votes.map((v) => <Dot key={v.member_id} data={data} id={v.member_id} size={16} />)}
          </button>
        </span>
        <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Détail des notes de ${song.title}`} className="flex shrink-0 items-center gap-3 text-left">
          <span className="w-14 shrink-0 text-right">
            <b className="block font-display text-lg leading-none font-semibold tabular-nums">{comma(avg)}</b>
            <span className="mt-1 block h-[3px] overflow-hidden rounded-full bg-white/10" aria-hidden>
              <span className="block h-full rounded-full bg-outline" style={{ width: `${(avg / 5) * 100}%` }} />
            </span>
            <span className="mt-1 block text-[11px] text-muted">{n} note{n > 1 ? 's' : ''}</span>
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        {isAdmin && (
          <button
            disabled={busy}
            onClick={() => setStatus('au_travail', 'Choisi depuis le classement', `« ${song.title} » passe en cours : il est dans Morceaux et peut être programmé en répétition.`)}
            className="ov flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-outline/60 text-outline disabled:opacity-50"
            aria-label={`Passer ${song.title} en cours`}
            title="Passer en cours"
          >
            <Plus className="h-4 w-4" strokeWidth={2} aria-hidden />
          </button>
        )}
      </div>
      {open && (
        <div className="reveal flex flex-col gap-2.5 pb-4 pl-8 text-sm">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-muted">{mine ? 'Ma note' : 'Noter'}</span>
            <span className="flex gap-1" role="group" aria-label={`Ma note pour ${song.title}`}>
              {[1, 2, 3, 4, 5].map((n) => {
                const on = mine?.rating === n
                return (
                  <button key={n} disabled={busy} aria-pressed={on} onClick={() => !on && rate(n)} className={`h-7 w-7 rounded-sm font-display text-sm font-semibold transition-colors duration-500 disabled:opacity-60 ${on ? 'pop bg-outline text-paper' : 'bg-white/[0.06] hover:bg-white/10'}`}>
                    {n}
                  </button>
                )
              })}
            </span>
            {mine && why === null && (
              <button onClick={() => setWhy(mine.comment ?? '')} className="flex min-h-7 items-center gap-1 text-accent-dark hl">
                <MessageCircle className="h-3.5 w-3.5" strokeWidth={2} aria-hidden /> {mine.comment ? 'Modifier mon mot' : 'Ajouter un mot'}
              </button>
            )}
          </div>
          {mine && why !== null && (
            <form onSubmit={(e) => { e.preventDefault(); rate(mine.rating, why) }} className="flex flex-col gap-2">
              <textarea value={why} onChange={(e) => setWhy(e.target.value)} maxLength={1000} rows={2} autoFocus className="w-full rounded-sm border border-line bg-field px-3 py-2 text-base focus:border-outline" aria-label="Un mot sur ta note" />
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="min-h-8 rounded-sm bg-outline px-3 text-xs font-medium text-paper disabled:opacity-60">Enregistrer</button>
                <button type="button" onClick={() => setWhy(null)} className="min-h-8 px-2 text-xs text-muted hl">Annuler</button>
              </div>
            </form>
          )}
          <ul className="flex flex-col gap-2 border-t border-line/60 pt-2.5">
            {votes.map((v) => (
              <li key={v.member_id} className="flex items-start gap-2.5">
                <Dot data={data} id={v.member_id} note={v.rating} size={22} />
                <b className="w-3 pt-0.5 font-display text-sm font-semibold">{v.rating}</b>
                {v.comment ? <p className="min-w-0 flex-1 pt-0.5 text-ink/90">« {v.comment} »</p> : <span className="pt-0.5 text-muted">—</span>}
              </li>
            ))}
          </ul>
          {song.proposal_reason && (
            <div className="flex items-start gap-2.5 border-t border-line/60 pt-2.5">
              {song.proposed_by ? <Dot data={data} id={song.proposed_by} size={22} /> : <span className="inline-block w-[22px]" />}
              <p className="min-w-0 flex-1 italic text-muted">Proposé : « {song.proposal_reason} »</p>
            </div>
          )}
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-muted">Classé le {formatDate(song.status_changed_at, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            <span className="flex items-center gap-2">
              {isAdmin && (
                <button
                  disabled={busy}
                  onClick={() => confirm(`Remettre « ${song.title} » en vote ?\n\nLes notes sont effacées : tout le monde note à nouveau.`) && setStatus('en_vote', 'Remis en vote par l’admin', `« ${song.title} » est de nouveau en vote.`)}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-sm border border-line px-2.5 text-xs font-medium hover:bg-white/5 disabled:opacity-60"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} aria-hidden /> Remettre en vote
                </button>
              )}
              <Link to={`/morceau/${song.id}`} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-accent hover:bg-accent-soft" aria-label={`Voir la fiche de ${song.title}`} title="Voir la fiche">
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </span>
          </div>
        </div>
      )}
    </li>
  )
}
