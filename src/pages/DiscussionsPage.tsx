import { ChevronDown, ChevronLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatDate } from '../lib/format'
import { today } from '../lib/pending'
import type { SongStatus } from '../lib/types'
import { useMemberLook } from '../lib/memberLook'
import { parseKey, useChatSettings, useThreads, when, type ThreadSummary } from '../lib/chat'
import MemberDot from '../components/MemberDot'
import Thread from '../components/Thread'
import { PageTitle, Spinner } from '../components/ui'

interface RehearsalLite { id: string; date: string; place: string | null; status: 'a_fixer' | 'confirmee'; rehearsal_songs: { song_id: string }[]; rehearsal_options: { date: string }[] }
interface SongLite { id: string; title: string; artist: string; status: SongStatus }

/** Une répétition passée reste une semaine, le temps de réagir ; un morceau sans message, un mois. */
const AFTER_REHEARSAL = 7
const QUIET_SONG = 30

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase())
function rehearsalTitle(r: RehearsalLite | undefined) {
  if (!r) return 'Répétition'
  if (r.status === 'a_fixer') return ['Date à choisir', r.place].filter(Boolean).join(' · ')
  return [cap(formatDate(r.date, { weekday: 'long', day: 'numeric', month: 'short' })), r.place].filter(Boolean).join(' · ')
}

const NONE_R = new Map<string, RehearsalLite>()
const NONE_S = new Map<string, SongLite>()

/** Ce que chaque fil désigne : titre des répétitions et des morceaux. */
function useTargets(threads: ThreadSummary[] | null, extra?: { kind: string; target: string | null }) {
  const [rehearsals, setRehearsals] = useState<Map<string, RehearsalLite> | null>(null)
  const [songs, setSongs] = useState<Map<string, SongLite> | null>(null)
  const rIds = [...new Set([...(threads ?? []).map((t) => t.rehearsal_id), extra?.kind === 'repetition' ? extra.target : null].filter((x): x is string => Boolean(x)))].sort().join(',')
  const sIds = [...new Set([...(threads ?? []).map((t) => t.song_id), extra?.kind === 'morceau' ? extra.target : null].filter((x): x is string => Boolean(x)))].sort().join(',')
  useEffect(() => {
    if (!rIds) return
    supabase.from('rehearsals').select('id, date, place, status, rehearsal_songs(song_id), rehearsal_options(date)').in('id', rIds.split(',')).then(({ data }) => setRehearsals(new Map(((data ?? []) as RehearsalLite[]).map((r) => [r.id, r]))))
  }, [rIds])
  useEffect(() => {
    if (!sIds) return
    supabase.from('songs').select('id, title, artist, status').in('id', sIds.split(',')).then(({ data }) => setSongs(new Map(((data ?? []) as SongLite[]).map((s) => [s.id, s]))))
  }, [sIds])
  return { rehearsals: rehearsals ?? NONE_R, songs: songs ?? NONE_S, ready: Boolean((!rIds || rehearsals) && (!sIds || songs)) }
}

export default function DiscussionsPage() {
  const { key } = useParams()
  return key ? <ThreadPage threadKey={key} /> : <ThreadList />
}

function ThreadList() {
  const threads = useThreads()
  const settings = useChatSettings()
  const look = useMemberLook()
  const { rehearsals, songs, ready } = useTargets(threads)
  const [showDone, setShowDone] = useState(false)
  if (!threads || !settings || !ready) return <Spinner />

  /** Rangé tout seul : répétition passée, morceau archivé ou sans message depuis longtemps. Un non-lu reste visible. */
  function done(t: ThreadSummary) {
    if (t.unread || t.kind === 'general') return false
    if (t.kind === 'repetition') {
      const r = rehearsals.get(t.rehearsal_id!)
      if (!r) return false
      const last = r.status === 'confirmee' ? r.date : r.rehearsal_options.map((o) => o.date).sort().at(-1)
      return Boolean(last && last < today(AFTER_REHEARSAL))
    }
    const s = songs.get(t.song_id!)
    return s?.status === 'archive' || s?.status === 'refuse' || s?.status === 'veto' || Date.now() - new Date(t.last_at).getTime() > QUIET_SONG * 86400000
  }

  const general = threads.find((t) => t.kind === 'general')
  const shown = threads.filter((t) => t.kind === 'repetition' || (t.kind === 'morceau' && settings.chat_songs))
  const over = shown.filter(done)
  const reps = shown.filter((t) => t.kind === 'repetition' && !done(t))
  const mus = shown.filter((t) => t.kind === 'morceau' && !done(t))
  const titleOf = (t: ThreadSummary) => {
    if (t.kind === 'repetition') return rehearsalTitle(rehearsals.get(t.rehearsal_id!))
    const s = songs.get(t.song_id!)
    return s ? [s.title, s.artist].filter(Boolean).join(' · ') : 'Morceau'
  }

  const row = (t: ThreadSummary | undefined, key: string, title: string) => (
    <li key={key}>
      <Link to={`/discussions/${key}`} className="flex min-h-16 items-center gap-3 py-2.5">
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[1.05rem] leading-tight ${t?.unread ? 'name' : 'font-medium'}`}>{title}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
            {t?.last_author && !t.last_system && <MemberDot name={look.name(t.last_author) ?? 'Ancien membre'} label={look.label(t.last_author) ?? '?'} color={look.color(t.last_author)} size={22} />}
            <span className="truncate">{t ? t.last_body || 'Proposition de morceau' : 'Pas encore de message'}</span>
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {t && <span className="text-xs text-muted">{when(t.last_at)}</span>}
          {t?.unread ? <span className="h-2.5 w-2.5 rounded-full bg-ink" aria-label={`${t.unread} non lu${t.unread > 1 ? 's' : ''}`} /> : <span className="h-2" />}
        </span>
      </Link>
    </li>
  )
  const group = (label: string, items: ThreadSummary[]) =>
    items.length > 0 && (
      <section className="mt-5">
        <h2 className="kicker-label px-1 pb-2">{label}</h2>
        <ul className="stagger divide-y divide-line rounded-xl bg-card px-3.5">{items.map((t) => row(t, t.thread_key, titleOf(t)))}</ul>
      </section>
    )

  return (
    <div>
      <PageTitle>Discussions</PageTitle>
      {settings.chat_general && <ul className="mt-3 divide-y divide-line rounded-xl bg-card px-3.5">{row(general, 'general', 'Général')}</ul>}
      {group('Répétitions', reps)}
      {group('Morceaux', mus)}
      {shown.length === 0 && <p className="mt-6 px-0.5 text-sm text-muted">Les discussions des répétitions et des morceaux apparaîtront ici dès que quelqu’un y écrira.</p>}
      {over.length > 0 && (
        <section className="mt-7">
          <button onClick={() => setShowDone(!showDone)} aria-expanded={showDone} className="flex min-h-9 items-center gap-1.5 px-0.5 text-sm font-medium text-muted hover:text-ink">
            Terminées ({over.length}) <ChevronDown className={`h-4 w-4 transition-transform duration-500 ${showDone ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {showDone && <ul className="stagger mt-1 divide-y divide-line rounded-xl bg-card px-3.5">{over.map((t) => row(t, t.thread_key, titleOf(t)))}</ul>}
        </section>
      )}
    </div>
  )
}

function ThreadPage({ threadKey }: { threadKey: string }) {
  const navigate = useNavigate()
  /** Début de message, quand on vient d'une date à choisir. */
  const draft = (useLocation().state as { draft?: string } | null)?.draft
  const parsed = parseKey(threadKey)
  const { rehearsals, songs } = useTargets(null, parsed ?? undefined)
  if (!parsed) return <p className="text-muted">Discussion introuvable.</p>

  const programme = parsed.kind === 'repetition' ? new Set(rehearsals.get(parsed.target!)?.rehearsal_songs?.map((x) => x.song_id)) : undefined
  let title = 'Général'
  let link: { to: string; label: string } | null = null
  if (parsed.kind === 'repetition') {
    title = rehearsalTitle(rehearsals.get(parsed.target!))
    link = { to: `/?r=${parsed.target}`, label: 'Voir la répétition' }
  } else if (parsed.kind === 'morceau') {
    const s = songs.get(parsed.target!)
    title = s ? [s.title, s.artist].filter(Boolean).join(' · ') : 'Morceau'
    link = { to: `/morceau/${parsed.target}`, label: 'Voir le morceau' }
  }

  return (
    <div>
      <div className="flex items-center gap-2 pt-1">
        <button onClick={() => navigate('/discussions')} className="-ml-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted hover:text-ink" aria-label="Toutes les discussions">
          <ChevronLeft className="h-5 w-5" aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-base font-semibold">{title}</h1>
          {link && <Link to={link.to} className="text-xs text-accent-dark hl">{link.label}</Link>}
        </div>
      </div>
      <div className="mt-3">
        <Thread key={threadKey} kind={parsed.kind} target={parsed.target} draft={draft} programme={programme} />
      </div>
    </div>
  )
}
