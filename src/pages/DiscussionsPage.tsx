import { ChevronLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatDate } from '../lib/format'
import { useMemberLook } from '../lib/memberLook'
import { parseKey, useChatSettings, useThreads, when, type ThreadSummary } from '../lib/chat'
import MemberDot from '../components/MemberDot'
import Thread from '../components/Thread'
import { Spinner } from '../components/ui'

interface RehearsalLite { id: string; date: string; place: string | null; status: 'a_fixer' | 'confirmee'; rehearsal_songs: { song_id: string }[] }
interface SongLite { id: string; title: string; artist: string }

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase())
function rehearsalTitle(r: RehearsalLite | undefined) {
  if (!r) return 'Répétition'
  if (r.status === 'a_fixer') return ['Date à choisir', r.place].filter(Boolean).join(' · ')
  return [cap(formatDate(r.date, { weekday: 'long', day: 'numeric', month: 'short' })), r.place].filter(Boolean).join(' · ')
}

/** Ce que chaque fil désigne : titre des répétitions et des morceaux. */
function useTargets(threads: ThreadSummary[] | null, extra?: { kind: string; target: string | null }) {
  const [rehearsals, setRehearsals] = useState<Map<string, RehearsalLite>>(new Map())
  const [songs, setSongs] = useState<Map<string, SongLite>>(new Map())
  const rIds = [...new Set([...(threads ?? []).map((t) => t.rehearsal_id), extra?.kind === 'repetition' ? extra.target : null].filter((x): x is string => Boolean(x)))].sort().join(',')
  const sIds = [...new Set([...(threads ?? []).map((t) => t.song_id), extra?.kind === 'morceau' ? extra.target : null].filter((x): x is string => Boolean(x)))].sort().join(',')
  useEffect(() => {
    if (!rIds) return
    supabase.from('rehearsals').select('id, date, place, status, rehearsal_songs(song_id)').in('id', rIds.split(',')).then(({ data }) => setRehearsals(new Map(((data ?? []) as RehearsalLite[]).map((r) => [r.id, r]))))
  }, [rIds])
  useEffect(() => {
    if (!sIds) return
    supabase.from('songs').select('id, title, artist').in('id', sIds.split(',')).then(({ data }) => setSongs(new Map(((data ?? []) as SongLite[]).map((s) => [s.id, s]))))
  }, [sIds])
  return { rehearsals, songs }
}

export default function DiscussionsPage() {
  const { key } = useParams()
  return key ? <ThreadPage threadKey={key} /> : <ThreadList />
}

function ThreadList() {
  const threads = useThreads()
  const settings = useChatSettings()
  const look = useMemberLook()
  const { rehearsals, songs } = useTargets(threads)
  if (!threads || !settings) return <Spinner />

  const general = threads.find((t) => t.kind === 'general')
  const reps = threads.filter((t) => t.kind === 'repetition')
  const mus = settings.chat_songs ? threads.filter((t) => t.kind === 'morceau') : []

  const row = (t: ThreadSummary | undefined, key: string, title: string) => (
    <li key={key}>
      <Link to={`/discussions/${key}`} className="flex min-h-14 items-center gap-3 border-b border-line px-0.5 py-2.5 transition-colors duration-500 hover:bg-white/[0.03]">
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[15px] ${t?.unread ? 'font-semibold' : 'font-medium'}`}>{title}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
            {t?.last_author && !t.last_system && <MemberDot name={look.name(t.last_author) ?? 'Ancien membre'} label={look.label(t.last_author) ?? '?'} color={look.color(t.last_author)} size={18} />}
            <span className="truncate">{t ? t.last_body || 'Proposition de morceau' : 'Pas encore de message'}</span>
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {t && <span className="text-xs text-muted">{when(t.last_at)}</span>}
          {t?.unread ? <span className="h-2 w-2 rounded-full bg-outline" aria-label={`${t.unread} non lu${t.unread > 1 ? 's' : ''}`} /> : <span className="h-2" />}
        </span>
      </Link>
    </li>
  )
  const group = (label: string, items: ThreadSummary[], title: (t: ThreadSummary) => string) =>
    items.length > 0 && (
      <section className="mt-5">
        <h2 className="kicker-label px-0.5 pb-1">{label}</h2>
        <ul className="stagger">{items.map((t) => row(t, t.thread_key, title(t)))}</ul>
      </section>
    )

  return (
    <div>
      <div className="kicker-label px-0.5 pt-1">Discussions</div>
      {settings.chat_general && <ul className="mt-3">{row(general, 'general', 'Général')}</ul>}
      {group('Répétitions', reps, (t) => rehearsalTitle(rehearsals.get(t.rehearsal_id!)))}
      {group('Morceaux', mus, (t) => {
        const s = songs.get(t.song_id!)
        return s ? [s.title, s.artist].filter(Boolean).join(' · ') : 'Morceau'
      })}
      {reps.length + mus.length === 0 && <p className="mt-6 px-0.5 text-sm text-muted">Les discussions des répétitions et des morceaux apparaîtront ici dès que quelqu’un y écrira.</p>}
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
