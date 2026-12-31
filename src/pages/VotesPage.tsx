import { ChevronDown, Play, PenLine, Plus, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { refreshPending } from '../lib/pending'
import { supabase } from '../lib/supabase'
import { useAuth, useMe } from '../lib/auth'
import { formatDate } from '../lib/format'
import type { SongStatus, VoteResult } from '../lib/types'
import { EmptyState, Notice, Spinner } from '../components/ui'
import { Dots } from '../components/MemberDot'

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
interface Member { id: string; display_name: string; active: boolean }

interface Data {
  songs: SongRow[]
  votes: VoteRow[]
  members: Map<string, Member>
  links: Map<string, string>
}

const NOTES = [0, 1, 2, 3, 4, 5] as const
const comma = (n: number) => n.toFixed(1).replace('.', ',')
const GREY = 'inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-md bg-box px-3.5 text-sm font-semibold text-ink disabled:opacity-60'
const MINE = 'inline-flex min-h-9 shrink-0 items-center justify-center rounded-md bg-ink px-3.5 text-sm font-semibold text-paper'

export default function VotesPage() {
  const me = useMe()
  const location = useLocation()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    const cols = 'id, title, artist, status, proposed_by, proposed_at, proposal_reason, status_changed_at, vote_rules, reference_version_id'
    const [songsRes, membersRes] = await Promise.all([
      supabase.from('songs').select(cols).in('status', ['en_vote', 'valide']).order('proposed_at'),
      supabase.from('profiles').select('id, display_name, active').order('display_name'),
    ])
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
      links: new Map(((versionsRes.data ?? []) as { id: string; url: string | null }[]).filter((v) => v.url).map((v) => [v.id, v.url!])),
    })
  }, [])

  useEffect(() => {
    load()
  }, [load])
  // Lien direct vers un morceau (#id) : faire défiler jusqu'à lui.
  useEffect(() => {
    if (!data || !location.hash) return
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [data, location.hash])

  const changed = () => {
    load()
    refreshPending()
  }
  const voting = data?.songs.filter((x) => x.status === 'en_vote') ?? []
  const ranked = data?.songs.filter((x) => x.status === 'valide') ?? []
  const iVoted = (x: SongRow) => data!.votes.some((v) => v.song_id === x.id && v.member_id === me.id)
  const todo = voting.filter((x) => !iVoted(x))
  const waiting = voting.filter(iVoted)
  /** Le morceau à noter mis en avant ; on peut en choisir un autre. */
  const [chosen, setChosen] = useState<string | null>(null)
  const lead = todo.find((x) => x.id === chosen) ?? todo.find((x) => x.id === location.hash.slice(1)) ?? todo[0]

  if (data === null) return <Spinner />
  return (
    <div>
      <h1 className="sr-only">Propositions</h1>
      {error && <div className="mb-3"><Notice kind="error">{error}</Notice></div>}
      {notice && <div className="mb-3"><Notice kind="ok">{notice}</Notice></div>}

      {lead && (
        <ul className="stagger flex flex-col gap-2">
          <ToRate key={lead.id} song={lead} data={data} onChange={changed} onNotice={setNotice} />
          {todo.filter((x) => x !== lead).map((x) => (
            <li key={x.id} id={x.id} className="flex scroll-mt-20 items-center justify-between gap-3 rounded-xl bg-card p-3.5">
              <Name song={x} />
              <button onClick={() => { setChosen(x.id); window.scrollTo({ top: 0, behavior: 'smooth' }) }} className={MINE} aria-label={`Noter ${x.title}`}>Noter</button>
            </li>
          ))}
        </ul>
      )}

      <section className={lead ? 'mt-6' : ''}>
        <div className="mb-2.5 flex min-h-9 items-center justify-between gap-3 px-0.5">
          <h2 className="kicker-label">Classement</h2>
          <Link to="/votes/proposer" className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-card px-3 text-sm font-semibold"><Plus className="h-4 w-4" strokeWidth={2} aria-hidden /> Proposer un morceau</Link>
        </div>
        {ranked.length > 0 ? <Ranking data={{ ...data, songs: ranked }} lead={!lead} onChange={changed} onNotice={setNotice} /> : <EmptyState title="Le classement est vide" text="Un morceau y arrive quand tout le monde l’a noté." />}
      </section>

      {waiting.length > 0 && (
        <section className="mt-6">
          <h2 className="kicker-label mb-2.5 px-0.5">Vote en cours</h2>
          <ul className="stagger flex flex-col gap-2">
            {waiting.map((x) => <Rated key={x.id} song={x} data={data} onChange={changed} onNotice={setNotice} />)}
          </ul>
        </section>
      )}
    </div>
  )
}

function Name({ song, sub }: { song: SongRow; sub?: string }) {
  return (
    <Link to={`/morceau/${song.id}`} className="block min-w-0" title="Voir la fiche">
      <span className="name block truncate text-lg leading-tight">{song.title}</span>
      {(sub ?? song.artist) && <span className={`block text-muted ${sub ? '' : 'truncate'}`}>{sub ?? song.artist}</span>}
    </Link>
  )
}

/** Six cases, de 0 à 5. Tant que je n'ai pas noté elles ont ma couleur ; ensuite, seulement ma note. */
function Notes({ title, mine, busy, strong = false, onRate }: { title: string; /** Dans le bloc noir : les six notes en blanc, à toucher. */ strong?: boolean; mine?: number; busy: boolean; onRate: (n: number) => void }) {
  return (
    <div className="grid grid-cols-6 gap-1.5" role="group" aria-label={`Noter ${title} de 0 à 5`}>
      {NOTES.map((n) => {
        const on = mine === n
        return (
          <button key={n} disabled={busy} aria-pressed={on} aria-label={`${n} sur 5`} onClick={() => !on && onRate(n)}
            className={`name h-11 rounded-md text-lg disabled:opacity-60 ${on ? 'pop' : ''} ${on || strong ? 'bg-ink text-paper' : 'bg-box text-ink'}`}>
            {n}
          </button>
        )
      })}
    </div>
  )
}

/** Enregistrer ma note (et mon mot) ; l'admin peut clore le vote. */
function useVote(song: SongRow, data: Data, onChange: () => void, onNotice: (msg: string) => void) {
  const me = useMe()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const active = [...data.members.values()].filter((m) => m.active)
  const votes = data.votes.filter((v) => v.song_id === song.id)
  const mine = votes.find((v) => v.member_id === me.id)
  async function call(fn: string, args: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) setError(error.message)
    return error ? null : { data: data as unknown }
  }
  async function rate(rating: number, comment?: string) {
    const res = await call('cast_vote', { p_song: song.id, p_rating: rating, ...(comment !== undefined && { p_comment: comment }) })
    if (!res) return false
    if (res.data === 'valide' && song.status === 'en_vote') onNotice(`Tout le monde a noté « ${song.title} » : il entre au classement.`)
    onChange()
    return true
  }
  async function close() {
    const n = votes.filter((v) => data.members.get(v.member_id)?.active).length
    if (!confirm(`Clore le vote sur « ${song.title} » sans attendre les autres ?\n\n${n} sur ${active.length} ont noté. Le morceau entre au classement avec ces notes.`)) return
    if (!(await call('admin_close_vote', { p_song: song.id }))) return
    onNotice(`« ${song.title} » entre au classement.`)
    onChange()
  }
  async function setStatus(to: SongStatus, note: string, done: string) {
    if (!(await call('admin_set_song_status', { p_song: song.id, p_status: to, p_note: note }))) return
    onNotice(done)
    onChange()
  }
  return { busy, error, active, votes, mine, rate, close, setStatus }
}

/** Le morceau que je dois noter : le bloc noir de la page. */
function ToRate({ song, data, onChange, onNotice }: { song: SongRow; data: Data; onChange: () => void; onNotice: (msg: string) => void }) {
  const canEdit = useAuth().can('repertoire')
  const { busy, error, votes, active, rate, close } = useVote(song, data, onChange, onNotice)
  const [writing, setWriting] = useState(false)
  const [why, setWhy] = useState('')
  const link = song.reference_version_id ? data.links.get(song.reference_version_id) : undefined
  const voted = active.filter((m) => votes.some((v) => v.member_id === m.id)).map((m) => m.id)
  return (
    <li id={song.id} className="lead rounded-xl p-3.5 pt-4">
      <div className="flex items-start justify-between gap-3">
        <Link to={`/morceau/${song.id}`} title="Voir la fiche" className="min-w-0"><h2 className="title">{song.title}<span className="mt-0.5 block text-[1.45rem] text-muted">{song.artist}</span></h2></Link>
        {link && <a href={link} target="_blank" rel="noopener noreferrer" className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-md bg-ink text-paper" aria-label={`Écouter ${song.title}`} title="Écouter"><Play className="h-4 w-4" fill="currentColor" aria-hidden /></a>}
      </div>
      {song.proposal_reason && <p className="mt-2 text-muted">« {song.proposal_reason} »</p>}
      <div className="mt-4"><Notes strong title={song.title} busy={busy} onRate={(n) => rate(n, why.trim() ? why : undefined)} /></div>
      {writing && <input autoFocus value={why} onChange={(e) => setWhy(e.target.value)} maxLength={1000} placeholder="Un mot, envoyé avec ta note" aria-label={`Un mot sur ${song.title}`} className="reveal mt-2 min-h-10 w-full rounded-md bg-box px-3 text-base text-ink placeholder:text-muted" />}
      <div className="mt-3 flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {song.proposed_by && <span className="flex items-center gap-2"><Dots ids={[song.proposed_by]} size={25} /> l’a proposé</span>}
        <span className="flex items-center gap-2">
          {voted.length > 0 && <>Ont noté <Dots ids={voted} size={25} /></>}
          <button onClick={() => setWriting(!writing)} aria-expanded={writing} aria-label={`Ajouter un mot sur ${song.title}`} title="Ajouter un mot" className="-mr-1.5 flex h-8 w-8 items-center justify-center rounded-md"><PenLine className="h-4 w-4" strokeWidth={1.8} aria-hidden /></button>
        </span>
      </div>
      {error && <div className="mt-2"><Notice kind="error">{error}</Notice></div>}
      {canEdit && votes.length > 0 && <button disabled={busy} onClick={close} className="mt-1 min-h-8 text-sm text-muted hover:text-ink">Clore le vote sans attendre les autres</button>}
    </li>
  )
}

/** D'où vient le morceau, l'écouter, et aller à sa fiche. */
function About({ song, data }: { song: SongRow; data: Data }) {
  const link = song.reference_version_id ? data.links.get(song.reference_version_id) : undefined
  return (
    <>
      <div className="flex items-start gap-2.5">
        {song.proposed_by && <Dots ids={[song.proposed_by]} size={25} />}
        <p className="min-w-0 flex-1 pt-0.5">
          {song.proposal_reason && <>« {song.proposal_reason} »</>}
          <span className="block text-sm text-muted">Proposé le {formatDate(song.proposed_at, { day: 'numeric', month: 'long' })}</span>
        </p>
      </div>
      <div className="flex gap-1.5">
        <Link to={`/morceau/${song.id}`} className={`${GREY} flex-1`}>Fiche du morceau</Link>
        {link && <a href={link} target="_blank" rel="noopener noreferrer" className={`${GREY} flex-1`} aria-label={`Écouter ${song.title}`}><Play className="h-3.5 w-3.5" fill="currentColor" aria-hidden /> Écouter</a>}
      </div>
    </>
  )
}

/** Mon mot sur ma note. */
function Word({ comment, busy, onSave }: { comment: string | null; busy: boolean; onSave: (t: string) => void }) {
  const [why, setWhy] = useState(comment ?? '')
  return (
    <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); onSave(why) }}>
      <input value={why} onChange={(e) => setWhy(e.target.value)} maxLength={1000} placeholder="Un mot sur ma note (facultatif)" aria-label="Un mot sur ma note" className="min-h-10 min-w-0 flex-1 rounded-md bg-box px-3 text-base text-ink placeholder:text-muted" />
      {why !== (comment ?? '') && <button type="submit" disabled={busy} className="min-h-10 rounded-md bg-ink px-3 text-sm font-semibold text-paper disabled:opacity-60">Enregistrer</button>}
    </form>
  )
}

/** Déjà noté : une ligne blanche, qui dit ma note et qui manque. La toucher ouvre le détail. */
function Rated({ song, data, onChange, onNotice }: { song: SongRow; data: Data; onChange: () => void; onNotice: (msg: string) => void }) {
  const canEdit = useAuth().can('repertoire')
  const { busy, error, votes, active, mine, rate, close } = useVote(song, data, onChange, onNotice)
  const [open, setOpen] = useState(false)
  const has = (id: string) => votes.some((v) => v.member_id === id)
  const missing = active.filter((m) => !has(m.id)).map((m) => m.display_name)
  const who = missing.length > 2 ? `${missing.length} réponses` : missing.join(' et ')
  if (!mine) return null
  return (
    <li id={song.id} className="scroll-mt-20 rounded-xl bg-card px-3.5">
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`${song.title}, détail du vote`} className="flex w-full items-center justify-between gap-3 py-3.5 text-left">
        <span className="min-w-0">
          <span className="name block truncate text-lg leading-tight">{song.title}</span>
          <span className="block text-muted">Tu as mis {mine.rating}.{who && ` Il manque ${who}.`}</span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform duration-500 ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div className="reveal flex flex-col gap-3 pb-4">
          <div>
            <p className="mb-1.5 font-semibold">Ma note</p>
            <Notes title={song.title} mine={mine.rating} busy={busy} onRate={(n) => rate(n)} />
          </div>
          <Word comment={mine.comment} busy={busy} onSave={(t) => rate(mine.rating, t)} />
          <span className="flex items-center gap-2 text-muted">Ont noté <Dots ids={active.filter((m) => has(m.id)).map((m) => m.id)} size={25} /></span>
          <About song={song} data={data} />
          {canEdit && <button disabled={busy} onClick={close} className="min-h-8 self-start text-sm text-muted hover:text-ink">Clore le vote sans attendre les autres</button>}
        </div>
      )}
      {error && <div className="pb-3"><Notice kind="error">{error}</Notice></div>}
    </li>
  )
}

/** Le classement, du mieux au moins bien noté. Le premier est en noir quand rien n'attend ma note. */
function Ranking({ data, lead, onChange, onNotice }: { data: Data; lead: boolean; onChange: () => void; onNotice: (msg: string) => void }) {
  const avg = (s: SongRow) => s.vote_rules?.result_avg ?? 0
  const count = (s: SongRow) => s.vote_rules?.result_count ?? 0
  const sorted = [...data.songs].sort((a, b) => avg(b) - avg(a) || count(b) - count(a) || a.title.localeCompare(b.title))
  const rest = lead ? sorted.slice(1) : sorted
  const row = (s: SongRow, first = false) => <RankRow key={s.id} song={s} lead={first} data={data} onChange={onChange} onNotice={onNotice} />
  return (
    <ol>
      {lead && row(sorted[0]!, true)}
      {rest.length > 0 && <li className={lead ? 'mt-1.5' : ''}><ol start={lead ? 2 : 1} className="stagger divide-y divide-line rounded-xl bg-card px-3.5">{rest.map((s) => row(s))}</ol></li>}
    </ol>
  )
}

function RankRow({ song, lead, data, onChange, onNotice }: { song: SongRow; lead: boolean; data: Data; onChange: () => void; onNotice: (msg: string) => void }) {
  const { isAdmin, can } = useAuth()
  const canEdit = can('repertoire')
  const { busy, error, votes, mine, rate, setStatus } = useVote(song, data, onChange, onNotice)
  const [open, setOpen] = useState(false)
  const avg = song.vote_rules?.result_avg ?? 0
  const sorted = [...votes].sort((a, b) => b.rating - a.rating)
  return (
    <li id={song.id} className={`scroll-mt-20 ${lead ? 'lead rounded-xl px-3.5 py-1' : ''}`}>
      <div className={`flex items-center gap-2 ${lead ? 'min-h-[72px]' : 'min-h-[60px]'}`}>
        <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`${song.title}, ${comma(avg)} de moyenne, détail`} className="flex min-h-[inherit] min-w-0 flex-1 items-center gap-3.5 text-left">
          <span className={`shrink-0 tabular-nums ${lead ? 'title min-w-14' : 'name min-w-10 text-[1.45rem]'}`}>{comma(avg)}</span>
          <span className="min-w-0 flex-1">
            <span className={`name block truncate leading-tight ${lead ? 'text-[1.4rem]' : 'text-[1.1rem]'}`}>{song.title}</span>
            {song.artist && <span className="block truncate text-muted">{song.artist}</span>}
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform duration-500 ${open ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        {canEdit && (
          <button disabled={busy} onClick={() => setStatus('au_travail', 'Choisi depuis le classement', `« ${song.title} » passe en cours : il est dans le Répertoire et peut être programmé en répétition.`)}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md disabled:opacity-50 ${lead ? 'bg-ink text-paper' : '-mr-2 text-ink'}`} aria-label={`Passer ${song.title} en cours`} title="Passer en cours">
            <Plus className="h-[19px] w-[19px]" strokeWidth={2} aria-hidden />
          </button>
        )}
      </div>
      {error && <div className="pb-3"><Notice kind="error">{error}</Notice></div>}
      {open && (
        <div className="reveal flex flex-col gap-3 pb-4">
          <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Notes de chacun">
            {sorted.map((v) => <li key={v.member_id} className="flex items-center gap-1.5"><Dots ids={[v.member_id]} size={27} /><span className="name text-lg tabular-nums">{v.rating}</span></li>)}
          </ul>
          {sorted.some((v) => v.comment) && (
            <ul className="flex flex-col gap-2">
              {sorted.filter((v) => v.comment).map((v) => <li key={v.member_id} className="flex items-start gap-2.5"><Dots ids={[v.member_id]} size={25} /><p className="min-w-0 flex-1 pt-0.5">{v.comment}</p></li>)}
            </ul>
          )}
          <div>
            <p className="mb-1.5 font-semibold">{mine ? 'Changer ma note' : 'Noter'}</p>
            <Notes title={song.title} mine={mine?.rating} busy={busy} onRate={(n) => rate(n)} />
          </div>
          {mine && <Word key={mine.comment} comment={mine.comment} busy={busy} onSave={(t) => rate(mine.rating, t)} />}
          <About song={song} data={data} />
          {isAdmin && (
            <button disabled={busy} onClick={() => confirm(`Remettre « ${song.title} » en vote ?\n\nLes notes sont effacées : tout le monde note à nouveau.`) && setStatus('en_vote', 'Remis en vote par l’admin', `« ${song.title} » est de nouveau en vote.`)} className="inline-flex min-h-8 items-center gap-1.5 self-start text-sm text-muted hover:text-ink">
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden /> Remettre en vote
            </button>
          )}
        </div>
      )}
    </li>
  )
}
