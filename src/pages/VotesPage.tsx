import { ChevronDown, MessageCircle, RotateCcw, ArrowRight } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth, useMe } from '../lib/auth'
import { formatDate } from '../lib/format'
import { STATUS_LABEL, VOTE_LABEL, type SongStatus, type VoteChoice } from '../lib/types'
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
  vote_rules: { majority_ratio?: number; result_members?: number; result_yes?: number } | null
  reference_version_id: string | null
  veto_until: string | null
  /** Statut actuel du morceau (l'historique affiche le statut au moment de la décision). */
  current?: SongStatus
}
interface VoteRow { song_id: string; member_id: string; choice: VoteChoice; comment: string | null }
interface VetoRow { song_id: string; member_id: string; reason: string; created_at: string }
interface Member { id: string; display_name: string; active: boolean }

interface Data {
  songs: SongRow[]
  votes: VoteRow[]
  vetoes: VetoRow[]
  members: Map<string, Member>
  links: Map<string, string>
  vetoesLeft: number
  windowDays: number
  colors: Map<string, string>
  labels: Map<string, string>
}

/** Pastille d'un membre, entourée de la couleur de son vote si on le donne. */
function Dot({ data, id, vote, size }: { data: Data; id: string; vote?: VoteChoice; size?: number }) {
  const m = data.members.get(id)
  return <MemberDot name={m?.display_name ?? 'Ancien membre'} label={data.labels.get(id) ?? '?'} color={data.colors.get(id)} vote={vote} size={size} />
}

/** Qui a voté quoi : les pastilles, entourées de vert (Oui), rouge (Non) ou gris (Sans avis). */
function Voters({ votes, data }: { votes: VoteRow[]; data: Data }) {
  const order: VoteChoice[] = ['oui', 'non', 'sans_avis']
  const sorted = [...votes].sort((a, b) => order.indexOf(a.choice) - order.indexOf(b.choice))
  if (sorted.length === 0) return <p className="text-sm text-muted">Aucun vote.</p>
  return (
    <div className="flex flex-wrap items-center gap-2.5 py-1">
      {sorted.map((v, i) => (
        <span key={v.member_id} className={i > 0 && sorted[i - 1]!.choice !== v.choice ? 'ml-3' : ''}>
          <Dot data={data} id={v.member_id} vote={v.choice} />
        </span>
      ))}
    </div>
  )
}

const PAGE = 20

export default function VotesPage() {
  const me = useMe()
  const location = useLocation()
  const [tab, setTab] = useState<'cours' | 'historique'>('cours')
  const [limit, setLimit] = useState(PAGE)
  const [more, setMore] = useState(false)
  // Ordre figé au chargement de l'onglet : les morceaux où je n'avais pas voté passent en premier.
  const [pending, setPending] = useState<Set<string> | null>(null)
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    const cols = 'id, title, artist, status, proposed_by, proposed_at, proposal_reason, status_changed_at, vote_rules, reference_version_id, veto_until'
    // Historique : chaque fin de vote (validé, refusé, veto) inscrite dans le journal, la plus récente d'abord.
    const songsQ =
      tab === 'cours'
        ? supabase
            .from('songs')
            .select(cols)
            .or(`status.eq.en_vote,and(status.eq.valide,veto_until.gt.${new Date().toISOString()})`)
            .order('proposed_at')
        : supabase
            .from('song_events')
            .select(`created_at, to_status, songs(${cols})`)
            .eq('from_status', 'en_vote')
            .in('to_status', ['valide', 'refuse', 'veto'])
            .order('created_at', { ascending: false })
            .range(0, limit)

    const [songsRes, membersRes, leftRes, setRes] = await Promise.all([
      songsQ,
      supabase.from('profiles').select('id, display_name, active, dot_color, dot_label').order('display_name'),
      supabase.rpc('my_vetoes_left'),
      supabase.from('settings').select('veto_window_days').eq('id', 1).maybeSingle(),
    ])
    let songs: SongRow[]
    if (tab === 'cours') songs = (songsRes.data ?? []) as SongRow[]
    else {
      const rows = (songsRes.data ?? []) as unknown as { created_at: string; to_status: SongStatus; songs: SongRow | null }[]
      setMore(rows.length > limit)
      songs = rows
        .slice(0, limit)
        .filter((r) => r.songs)
        // Un morceau validé puis bloqué par un veto s'affiche « Veto ».
        .map((r) => ({ ...r.songs!, current: r.songs!.status, status: r.to_status === 'valide' && r.songs!.status === 'veto' ? 'veto' : r.to_status, status_changed_at: r.created_at }))
    }
    const ids = songs.map((s) => s.id)
    const versionIds = songs.map((s) => s.reference_version_id).filter((v): v is string => Boolean(v))
    const [votesRes, vetoesRes, versionsRes] = await Promise.all([
      ids.length ? supabase.from('votes').select('song_id, member_id, choice, comment').in('song_id', ids) : Promise.resolve({ data: [] }),
      ids.length ? supabase.from('vetoes').select('song_id, member_id, reason, created_at').in('song_id', ids) : Promise.resolve({ data: [] }),
      versionIds.length ? supabase.from('song_versions').select('id, url').in('id', versionIds) : Promise.resolve({ data: [] }),
    ])
    if (songsRes.error) setError('Impossible de charger les votes. Réessaie dans un instant.')
    setData({
      songs,
      votes: (votesRes.data ?? []) as VoteRow[],
      vetoes: (vetoesRes.data ?? []) as VetoRow[],
      members: new Map(((membersRes.data ?? []) as Member[]).map((m) => [m.id, m])),
      colors: colorMap(((membersRes.data ?? []) as Member[]).filter((m) => m.active)),
      labels: memberLabels((membersRes.data ?? []) as Member[]),
      links: new Map(((versionsRes.data ?? []) as { id: string; url: string | null }[]).filter((v) => v.url).map((v) => [v.id, v.url!])),
      vetoesLeft: typeof leftRes.data === 'number' ? leftRes.data : 0,
      windowDays: (setRes.data as { veto_window_days?: number } | null)?.veto_window_days ?? 7,
    })
  }, [tab, limit])

  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    if (tab !== 'cours' || !data || pending) return
    setPending(new Set(data.songs.filter((x) => x.status === 'en_vote' && !data.votes.some((v) => v.song_id === x.id && v.member_id === me.id)).map((x) => x.id)))
  }, [tab, data, pending, me.id])

  // Lien depuis l'accueil (#id du morceau) : faire défiler jusqu'à la carte.
  useEffect(() => {
    if (!data || !location.hash) return
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [data, location.hash])

  const tabCls = (on: boolean) => `h-[46px] flex-1 rounded-full px-3 text-base font-bold transition-colors duration-500 ${on ? 'bg-ink text-paper' : 'text-muted hover:text-ink'}`
  const todoCount = data && tab === 'cours' ? data.songs.filter((x) => x.status === 'en_vote' && pending?.has(x.id)).length : 0

  return (
    <div>
      <div className="flex items-center justify-between pt-1">
        <h1 className="font-display text-[30px] leading-none font-bold">Votes</h1>
        <Link to="/votes/proposer" className="round ov flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-outline text-paper" aria-label="Proposer un morceau" title="Proposer un morceau">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
        </Link>
      </div>
      <div className="glass mt-3 mb-3 flex rounded-full p-[5px]" role="tablist">
        <button role="tab" aria-selected={tab === 'cours'} className={tabCls(tab === 'cours')} onClick={() => { setData(null); setPending(null); setTab('cours'); setNotice(null) }}>
          En cours
          {todoCount > 0 && <span className="ml-1.5 inline-grid h-[22px] min-w-[22px] place-items-center rounded-full bg-outline px-1 align-[1px] text-[13px] text-paper">{todoCount}</span>}
        </button>
        <button role="tab" aria-selected={tab === 'historique'} className={tabCls(tab === 'historique')} onClick={() => { setData(null); setLimit(PAGE); setTab('historique'); setNotice(null) }}>Terminés</button>
      </div>

      {error && <div className="mb-3"><Notice kind="error">{error}</Notice></div>}
      {notice && <div className="mb-3"><Notice kind="ok">{notice}</Notice></div>}

      {data === null ? (
        <Spinner />
      ) : data.songs.length === 0 ? (
        <EmptyState
          title={tab === 'cours' ? 'Aucun vote en cours' : 'Aucun résultat pour l’instant'}
          text={tab === 'cours' ? 'Tu as un morceau en tête ? Propose-le au groupe.' : undefined}
          action={tab === 'cours' ? <ButtonLink to="/votes/proposer" variant="secondary">Proposer un morceau</ButtonLink> : undefined}
        />
      ) : (
        tab === 'cours' ? (
          <div className="flex flex-col gap-3">
            {[true, false].map((todo) => {
              const list = data.songs.filter((x) => x.status === 'en_vote' && (pending?.has(x.id) ?? false) === todo)
              if (!list.length) return null
              return (
                <section key={String(todo)}>
                  <ul className="stagger flex flex-col gap-3">
                    {list.map((x) => (
                      <OpenVoteCard key={x.id} song={x} data={data} meId={me.id} highlight={todo} onChange={load} onNotice={setNotice} />
                    ))}
                  </ul>
                </section>
              )
            })}
            {data.songs.some((x) => x.status === 'valide') && (
              <section>
                <h2 className="kicker-label mt-3 mb-2 px-0.5">Validés · délai de veto</h2>
                <ul className="stagger flex flex-col gap-3">
                  {data.songs.filter((x) => x.status === 'valide').map((x) => (
                    <VetoWindowCard key={x.id} song={x} data={data} meId={me.id} onChange={load} onNotice={setNotice} />
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : (
          <ul className="stagger flex flex-col">
            {data.songs.map((x) => <ResultCard key={x.id + x.status_changed_at} song={x} data={data} onChange={load} onNotice={setNotice} />)}
          </ul>
        )
      )}
      {tab === 'historique' && data && more && (
        <div className="mt-4 flex justify-center">
          <Button variant="secondary" onClick={() => setLimit((l) => l + PAGE)}>Voir 20 de plus</Button>
        </div>
      )}
    </div>
  )
}

function OpenVoteCard({ song, data, meId, highlight, onChange, onNotice }: { song: SongRow; data: Data; meId: string; highlight: boolean; onChange: () => void; onNotice: (msg: string) => void }) {
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [why, setWhy] = useState<string | null>(null)
  const [unfold, setUnfold] = useState(false)
  const { isAdmin } = useAuth()

  const active = [...data.members.values()].filter((m) => m.active)
  const votes = data.votes.filter((v) => v.song_id === song.id && data.members.get(v.member_id)?.active)
  const myVote = votes.find((v) => v.member_id === meId)
  const mine = myVote?.choice
  const voted = new Set(votes.map((v) => v.member_id))
  const waiting = active.filter((m) => !voted.has(m.id))
  const ratio = song.vote_rules?.majority_ratio ?? 0.5
  const link = song.reference_version_id ? data.links.get(song.reference_version_id) : undefined

  async function vote(choice: VoteChoice, comment?: string) {
    setBusy(true)
    setError(null)
    const { data: status, error } = await supabase.rpc('cast_vote', { p_song: song.id, p_choice: choice, ...(comment !== undefined && { p_comment: comment }) })
    setBusy(false)
    if (error) return setError(error.message)
    setWhy(null)
    if (status === 'valide') onNotice(`Tout le monde a voté : « ${song.title} » est validé ! Ceux qui ont voté Non ont ${data.windowDays} jours pour poser un veto.`)
    else if (status === 'refuse') onNotice(`Tout le monde a voté : « ${song.title} » n’a pas obtenu assez de oui.`)
    onChange()
  }

  async function force(to: 'valide' | 'refuse') {
    const yes = votes.filter((v) => v.choice === 'oui').length
    const no = votes.filter((v) => v.choice === 'non').length
    const what = to === 'valide' ? 'Valider' : 'Refuser'
    if (!confirm(`${what} « ${song.title} » sans attendre la fin du vote ?\n\nPour l’instant : ${yes} oui, ${no} non, ${votes.length}/${active.length} ont voté.`)) return
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('admin_set_song_status', {
      p_song: song.id,
      p_status: to,
      p_note: `${to === 'valide' ? 'Validé' : 'Refusé'} par un admin avant la fin du vote (${yes} oui, ${no} non, ${votes.length}/${active.length} votes)`,
    })
    setBusy(false)
    if (error) return setError(error.message)
    onNotice(to === 'valide' ? `« ${song.title} » est validé et rejoint la bibliothèque.` : `« ${song.title} » est refusé.`)
    onChange()
  }

  const choiceCls = (c: VoteChoice) => {
    const on = mine === c
    const colors: Record<VoteChoice, string> = {
      oui: on ? 'bg-yes text-paper border-yes' : 'border-yes text-yes hover:bg-yes-soft',
      non: on ? 'bg-ink text-paper border-ink' : 'border-[rgba(200,215,240,0.30)] hover:bg-white/10',
      sans_avis: on ? 'bg-muted text-paper border-muted' : 'border-[rgba(200,215,240,0.30)] hover:bg-white/10',
    }
    return `h-[52px] rounded-2xl border-[1.5px] bg-white/[0.04] px-2 text-[17px] font-bold transition-colors duration-500 disabled:opacity-60 ${colors[c]}`
  }
  const proposer = song.proposed_by ? data.members.get(song.proposed_by)?.display_name : undefined
  const by = [song.artist, proposer && `proposé par ${proposer.split(' ')[0]}`].filter(Boolean).join(' · ')

  // Déjà voté : une ligne compacte (titre, nombre de votes, mon choix) qui s'ouvre au clic.
  if (!highlight && mine && !unfold) {
    return (
      <li id={song.id} className="glass scroll-mt-28 rounded-[26px]">
        <button onClick={() => setUnfold(true)} aria-expanded={false} className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-display text-lg leading-tight font-semibold">{song.title}</span>
            <span className="block truncate text-base text-muted">{[song.artist, `${votes.length}/${active.length} votes`].filter(Boolean).join(' · ')}</span>
          </span>
          <span className={`flex h-11 shrink-0 items-center gap-1.5 rounded-[14px] px-4 text-[17px] font-bold ${mine === 'oui' ? 'bg-yes text-paper' : mine === 'non' ? 'bg-ink text-paper' : 'bg-muted text-paper'}`}>
            {mine === 'oui' && <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={3} aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
            {VOTE_LABEL[mine]}
          </span>
        </button>
      </li>
    )
  }

  return (
    <li id={song.id} className={`glass scroll-mt-28 rounded-[26px] px-4 pt-4 pb-3.5 ${highlight ? '!border-outline/45' : ''}`}>
      {highlight && (
        <div className="flex items-center gap-2 font-display text-[13px] tracking-[0.2em] text-outline uppercase">
          <span className="h-2 w-2 rounded-full bg-current" aria-hidden />À voter
        </div>
      )}
      <div className="mt-2 flex items-start gap-2">
        <Link to={`/morceau/${song.id}`} className="hl block min-w-0 flex-1">
          <span className="block font-display text-[22px] leading-tight font-semibold">{song.title}</span>
          {by && <span className="mt-0.5 block text-base text-muted">{by}</span>}
        </Link>
        {link && (
          <a href={link} target="_blank" rel="noopener noreferrer" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-accent hover:bg-accent-soft" aria-label={`Écouter ${song.title}`} title="Écouter">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden><path d="M8 5v14l11-7z" /></svg>
          </a>
        )}
      </div>

      <div className="mt-3.5 grid grid-cols-[1fr_1fr_1.25fr] gap-2" role="group" aria-label={`Voter pour ${song.title}`}>
        {(['oui', 'non', 'sans_avis'] as VoteChoice[]).map((c) => (
          <button key={c} className={`${choiceCls(c)} ${mine === c ? 'pop' : ''}`} disabled={busy} aria-pressed={mine === c} onClick={() => vote(c)}>
            {c === 'oui' && mine === c ? '✓ ' : ''}{VOTE_LABEL[c]}
          </button>
        ))}
      </div>

      <div className="mt-3 flex items-center gap-2.5 text-base">
        <p className="shrink-0"><b className="font-display text-[15px] font-semibold">{votes.length}/{active.length}</b> votes</p>
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
          <span className="block h-full rounded-full bg-outline transition-[width] duration-700" style={{ width: `${active.length ? (votes.length / active.length) * 100 : 0}%` }} />
        </span>
        <button onClick={() => setMore(!more)} aria-expanded={more} className="flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-semibold text-muted hover:text-ink">
          {more ? 'Moins' : 'Plus'} <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${more ? 'rotate-180' : ''}`} aria-hidden />
        </button>
      </div>
      {waiting.length > 0 && (
        <div aria-label={`Il manque ${waiting.map((m) => m.display_name).join(', ')}`}>
          <p className="mt-1 text-base text-muted">Il manque :</p>
          <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-2">
            {waiting.map((m) => (
              <span key={m.id} className="flex items-center gap-[7px] text-base">
                <Dot data={data} id={m.id} size={32} />{m.display_name.split(' ')[0]}
              </span>
            ))}
          </div>
        </div>
      )}

      {error && <div className="mt-3"><Notice kind="error">{error}</Notice></div>}

      {mine &&
        (why === null ? (
          <div className="mt-2 flex items-center gap-2">
            {myVote?.comment && <p className="min-w-0 flex-1 rounded-xl bg-paper px-3 py-2 text-sm">{myVote.comment}</p>}
            <button onClick={() => setWhy(myVote?.comment ?? '')} className="flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-semibold text-accent-dark hl">
              <MessageCircle className="h-4 w-4" strokeWidth={2.25} aria-hidden /> {myVote?.comment ? 'Modifier' : 'Ajouter un commentaire'}
            </button>
          </div>
        ) : (
          <form
            className="mt-3 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              vote(mine, why)
            }}
          >
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Ton commentaire (vote « {VOTE_LABEL[mine]} »)</span>
              <textarea
                autoFocus
                rows={2}
                maxLength={1000}
                value={why}
                onChange={(e) => setWhy(e.target.value)}
                placeholder="ex. Trop aigu pour moi, parfait pour finir le concert…"
                className="w-full rounded-xl border border-line bg-field px-3 py-2 text-base focus:border-outline"
              />
            </label>
            <div className="flex gap-2">
              <Button type="submit" variant="secondary" disabled={busy}>Enregistrer</Button>
              <Button type="button" variant="ghost" onClick={() => setWhy(null)}>Annuler</Button>
            </div>
          </form>
        ))}

      {more && (
        <div className="reveal mt-2 flex flex-col gap-1 border-t border-line pt-3 text-sm">
          <div className="flex items-start gap-3">
            <span className="pt-0.5">{song.proposed_by ? <Dot data={data} id={song.proposed_by} /> : <span className="inline-block w-7" />}</span>
            <div className="min-w-0 flex-1">
              {song.proposal_reason && <p className="whitespace-pre-line italic">« {song.proposal_reason} »</p>}
              <p className="text-muted">Proposé le {formatDate(song.proposed_at, { day: 'numeric', month: 'long' })}</p>
            </div>
          </div>
          <p className="text-muted">Validé s’il y a {majorityText(ratio)} (Sans avis ne compte pas).</p>
          <Explanations votes={votes.filter((v) => v.member_id !== meId)} data={data} />
      {isAdmin && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-paper px-3 py-2">
          <span className="text-sm font-semibold text-muted">Admin :</span>
          <Button variant="secondary" disabled={busy} onClick={() => force('valide')}>Valider maintenant</Button>
          <Button variant="ghost" disabled={busy} onClick={() => force('refuse')}>Refuser</Button>
        </div>
      )}
        </div>
      )}
    </li>
  )
}

function majorityText(ratio: number) {
  return Math.abs(ratio - 0.5) < 1e-9 ? 'plus de Oui que de Non' : `plus de ${Math.round(ratio * 100)} % de Oui parmi les Oui et les Non`
}

function VetoWindowCard({ song, data, meId, onChange, onNotice }: { song: SongRow; data: Data; meId: string; onChange: () => void; onNotice: (msg: string) => void }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const votes = data.votes.filter((v) => v.song_id === song.id)
  const votedNo = votes.some((v) => v.member_id === meId && v.choice === 'non')
  const until = formatDate(song.veto_until!, { weekday: 'long', day: 'numeric', month: 'long' })

  async function veto(e: FormEvent) {
    e.preventDefault()
    if (!confirm(`Poser un veto sur « ${song.title} » ?\n\nLe morceau ne sera pas ajouté au répertoire.`)) return
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('veto_song', { p_song: song.id, p_reason: reason })
    setBusy(false)
    if (error) return setError(error.message)
    onNotice(`Veto posé : « ${song.title} » ne rejoindra pas le répertoire.`)
    onChange()
  }

  return (
    <li id={song.id} className="scroll-mt-28 glass rounded-[26px] p-4">
      <div className="flex items-center gap-2">
        <Link to={`/morceau/${song.id}`} className="min-w-0 flex-1 hl">
          <span className="font-semibold">{song.title}</span>
          {song.artist && <span className="text-muted"> — {song.artist}</span>}
        </Link>
        <span className="shrink-0 rounded-full border border-yes/60 bg-yes-soft px-2.5 py-0.5 text-sm font-semibold text-yes-light">Retenu</span>
      </div>
      <div className="mt-3"><Voters votes={votes} data={data} /></div>
      <p className="mt-2 text-sm text-muted">Entre dans la bibliothèque {until}</p>
      {error && <div className="mt-3"><Notice kind="error">{error}</Notice></div>}
      {votedNo &&
        (open ? (
          <form onSubmit={veto} className="mt-3 flex flex-col gap-3">
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Pourquoi un veto ? (obligatoire)</span>
              <textarea
                required
                autoFocus
                minLength={3}
                maxLength={2000}
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full rounded-xl border border-line bg-field px-3 py-2 text-base focus:border-outline"
              />
            </label>
            <div className="flex gap-2">
              <Button type="submit" variant="danger" disabled={busy}>Confirmer le veto</Button>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Annuler</Button>
            </div>
          </form>
        ) : data.vetoesLeft > 0 ? (
          <button onClick={() => setOpen(true)} className="mt-1 min-h-11 text-sm font-semibold text-accent-dark hl">
            Poser un veto ({data.vetoesLeft} restant{data.vetoesLeft > 1 ? 's' : ''}) jusqu’au {until}
          </button>
        ) : (
          <p className="mt-2 text-sm text-muted">Tu n’as plus de veto disponible pour le moment.</p>
        ))}
    </li>
  )
}

function ResultCard({ song, data, onChange, onNotice }: { song: SongRow; data: Data; onChange: () => void; onNotice: (msg: string) => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { isAdmin } = useAuth()
  const votes = data.votes.filter((v) => v.song_id === song.id)
  const vetoes = data.vetoes.filter((v) => v.song_id === song.id)
  const badge: Record<string, { label: string; cls: string }> = {
    valide: { label: 'Retenu', cls: 'border border-yes text-yes' },
    refuse: { label: 'Refusé', cls: 'border border-[#f2788a]/70 text-[#f2788a]' },
    veto: { label: 'Veto', cls: 'border border-[rgba(200,215,240,0.30)] bg-white/[0.06] text-ink' },
  }
  const b = badge[song.status] ?? { label: STATUS_LABEL[song.status], cls: 'border border-line text-muted' }
  const canRevote = isAdmin && (song.current === 'refuse' || song.current === 'veto')

  async function revote() {
    if (!confirm(`Remettre « ${song.title} » en vote ?\n\nLes anciens votes et vetos sont effacés : tout le monde revote.`)) return
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('admin_set_song_status', { p_song: song.id, p_status: 'en_vote', p_note: 'Remis en vote par un admin' })
    setBusy(false)
    if (error) return setError(error.message)
    onNotice(`« ${song.title} » est de nouveau en vote.`)
    onChange()
  }

  return (
    <li id={song.id} className="scroll-mt-20 border-b border-line">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-1 py-2 text-left transition-colors duration-500 hover:bg-white/[0.04]">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px] font-bold">{song.title}</span>
          {song.artist && <span className="block truncate text-base text-muted">{song.artist}</span>}
        </span>
        <span className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-[13px] font-display text-[13px] font-semibold tracking-[0.05em] uppercase ${b.cls}`}>
          <span className="h-[7px] w-[7px] rounded-full bg-current" aria-hidden />{b.label}
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div className="reveal flex flex-col gap-4 border-t border-line/60 px-4 pt-3 pb-4 text-sm">
          <Voters votes={votes} data={data} />
          {vetoes.length > 0 && (
            <ul className="flex flex-col gap-2">
              {vetoes.map((v) => (
                <li key={v.member_id + v.created_at} className="flex items-start gap-3">
                  <span className="pt-1"><Dot data={data} id={v.member_id} vote="non" /></span>
                  <p className="min-w-0 flex-1 rounded-2xl rounded-tl-sm bg-accent-soft px-3 py-2 text-accent-dark"><span className="font-bold">Veto</span> · {v.reason}</p>
                </li>
              ))}
            </ul>
          )}
          <Explanations votes={votes} data={data} />
          {song.proposal_reason && (
            <div className="flex items-start gap-3">
              <span className="pt-1">{song.proposed_by ? <Dot data={data} id={song.proposed_by} /> : <span className="inline-block w-7" />}</span>
              <p className="min-w-0 flex-1 italic text-muted">« {song.proposal_reason} »</p>
            </div>
          )}
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 whitespace-nowrap text-sm text-muted">
              {song.proposed_by && !song.proposal_reason && <Dot data={data} id={song.proposed_by} size={24} />}
              {formatDate(song.status_changed_at, { day: 'numeric', month: 'short', year: 'numeric' })}
            </span>
            {canRevote ? (
              <button disabled={busy} onClick={revote} className="ml-auto min-h-11 rounded-full border border-line px-3 text-sm font-semibold hover:bg-white/5 disabled:opacity-60 inline-flex items-center gap-1.5"><RotateCcw className="h-4 w-4" strokeWidth={2.25} aria-hidden /> Remettre en vote</button>
            ) : null}
            <Link
              to={`/morceau/${song.id}`}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/5 text-lg text-accent hover:bg-accent-soft"
              aria-label={`Voir la fiche de ${song.title}`}
              title="Voir la fiche du morceau"
            >
              <ArrowRight className="h-5 w-5" aria-hidden />
            </Link>
          </div>
        </div>
      )}
    </li>
  )
}

function Explanations({ votes, data }: { votes: VoteRow[]; data: Data }) {
  const withText = votes.filter((v) => v.comment)
  if (withText.length === 0) return null
  return (
    <ul className="flex flex-col gap-2">
      {withText.map((v) => (
        <li key={v.member_id} className="flex items-start gap-3">
          <span className="pt-1"><Dot data={data} id={v.member_id} vote={v.choice} /></span>
          <p className="min-w-0 flex-1 rounded-2xl rounded-tl-sm bg-paper px-3 py-2">{v.comment}</p>
        </li>
      ))}
    </ul>
  )
}
