import { ArrowRight, ChevronLeft, MoreHorizontal } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { SongStatus, SongVersion } from '../lib/types'
import { EmptyState, Notice, Spinner } from '../components/ui'
import { AudioTab, isYouTube, PersoTab, YouTubeTab } from '../components/song/Versions'
import TabPanel from '../components/song/TabPanel'
import Info, { type SongInfo } from '../components/song/Info'
import Players from '../components/song/Players'
import ToneRow from '../components/song/ToneRow'
import Singers from '../components/Singers'
import { useSingers } from '../lib/singers'
import { usePlayer } from '../lib/player'
import Played from '../components/song/Played'
import Thread from '../components/Thread'
import { threadKey, useChatSettings, useThreads } from '../lib/chat'

interface Song extends SongInfo {
  id: string
  title: string
  artist: string
  status: SongStatus
  reference_version_id: string | null
  play_semitones: number
}
interface Member { id: string; display_name: string; active: boolean }
type Tab = 'youtube' | 'audio' | 'tablature' | 'perso' | 'infos' | 'commentaires' | 'concerts'

export default function SongPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { isAdmin } = useAuth()
  const [song, setSong] = useState<Song | null | undefined>(undefined)
  const [members, setMembers] = useState<Member[]>([])
  const [versions, setVersions] = useState<SongVersion[]>([])
  const [counts, setCounts] = useState({ comments: 0, concerts: 0 })
  const [tab, setTab] = useState<Tab | null>(null)
  const [error, setError] = useState<string | null>(null)
  const chat = useChatSettings()
  const threads = useThreads()
  const { tones } = usePlayer()
  const { singers, toggle: toggleSinger } = useSingers(id ? [id] : [])
  const unread = (threads?.find((t) => t.thread_key === threadKey('morceau', id ?? null))?.unread ?? 0) > 0

  const loadVersions = useCallback(async () => {
    if (!id) return
    const { data } = await supabase.from('song_versions').select('*').eq('song_id', id).order('created_at', { ascending: false })
    setVersions((data ?? []) as SongVersion[])
  }, [id])

  useEffect(() => {
    if (!id) return
    setTab(null)
    Promise.all([
      supabase.from('songs').select('id, title, artist, status, reference_version_id, play_semitones, key, bpm, duration_sec, notes, lyrics_url, lyrics_text').eq('id', id).maybeSingle(),
      supabase.from('profiles').select('id, display_name, active'),
      supabase.from('messages').select('id', { count: 'exact', head: true }).eq('thread_key', `s:${id}`),
      supabase.from('performances').select('song_id', { count: 'exact', head: true }).eq('song_id', id),
      loadVersions(),
    ]).then(([s, p, c, pf]) => {
      setMembers((p.data ?? []) as Member[])
      setCounts({ comments: c.count ?? 0, concerts: pf.count ?? 0 })
      setSong((s.data as Song | null) ?? null)
    })
  }, [id, loadVersions])

  // Pendant la séparation des instruments : regarder régulièrement si les pistes sont prêtes.
  const separating = versions.some((v) => v.stems_status === 'en_attente' || v.stems_status === 'en_cours')
  useEffect(() => {
    if (!separating) return
    const t = window.setInterval(() => void loadVersions(), 20000)
    return () => window.clearInterval(t)
  }, [separating, loadVersions])

  if (song === undefined) return <Spinner />
  if (song === null)
    return <EmptyState title="Morceau introuvable" action={<Link to="/morceaux" className="font-semibold text-accent-dark">Retour aux morceaux</Link>} />

  async function setStatus(status: SongStatus, note: string) {
    setError(null)
    const { error } = await supabase.rpc('admin_set_song_status', { p_song: song!.id, p_status: status, p_note: note })
    if (error) return setError(error.message)
    setSong({ ...song!, status })
  }

  async function remove() {
    if (!confirm(`Supprimer définitivement « ${song!.title} » ?\n\nSes audios, votes et commentaires seront effacés.`)) return
    const { error } = await supabase.rpc('admin_delete_song', { p_song: song!.id })
    if (error) return setError(error.message)
    navigate('/morceaux', { replace: true })
  }

  const shared = versions.filter((v) => !v.private)
  const common = { song: { ...song, play_semitones: tones.get(song.id) ?? song.play_semitones }, reload: loadVersions, onReferenceChange: (rid: string | null) => setSong({ ...song, reference_version_id: rid }) }
  const nYT = shared.filter(isYouTube).length
  const nAudio = shared.length - nYT
  const nPerso = versions.length - shared.length
  const tabs: { key: Tab; label: string; n?: number; dot?: boolean }[] = [
    { key: 'youtube', label: 'YouTube', n: nYT },
    { key: 'audio', label: 'Audio', n: nAudio },
    { key: 'tablature', label: 'Tablature' },
    { key: 'infos', label: 'Infos' },
    ...(chat?.chat_songs === false ? [] : [{ key: 'commentaires' as Tab, label: 'Discussion', n: counts.comments, dot: unread }]),
    { key: 'perso', label: 'Perso', n: nPerso },
    ...(counts.concerts ? [{ key: 'concerts' as Tab, label: 'En concert', n: counts.concerts }] : []),
  ]
  const archivable = song.status === 'valide' || song.status === 'au_travail'

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <button onClick={() => navigate(-1)} className="inline-flex min-h-9 items-center gap-1 text-muted hl"><ChevronLeft className="h-4 w-4" aria-hidden /> Retour</button>
        {isAdmin && (
          <details className="relative">
            <summary className="flex min-h-9 cursor-pointer list-none items-center rounded-full px-3 text-muted hover:bg-accent-soft">Admin <MoreHorizontal className="ml-1 h-4 w-4" aria-hidden /></summary>
            <div className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-xl border border-line bg-card py-1 shadow-lg">
              {archivable && <button onClick={() => setStatus('archive', 'Archivé')} className="flex min-h-9 w-full items-center px-4 text-left hover:bg-accent-soft">Archiver</button>}
              {song.status === 'valide' && <button onClick={() => setStatus('au_travail', 'Choisi depuis le classement')} className="flex min-h-9 w-full items-center px-4 text-left hover:bg-accent-soft">Passer en cours</button>}
              {song.status === 'archive' && <button onClick={() => setStatus('au_travail', 'Sorti des archives')} className="flex min-h-9 w-full items-center px-4 text-left hover:bg-accent-soft">Remettre en cours</button>}
              {(song.status === 'au_travail' || song.status === 'archive') && (
                <button
                  onClick={() => confirm(`Remettre « ${song.title} » au classement ?\n\nSes notes sont gardées. Il sort des répétitions à venir.`) && setStatus('valide', 'Remis au classement')}
                  className="flex min-h-9 w-full items-center px-4 text-left hover:bg-accent-soft"
                >
                  Remettre au classement
                </button>
              )}
              {song.status !== 'en_vote' && (
                <button
                  onClick={() => confirm(`Remettre « ${song.title} » en vote ?\n\nLes notes sont effacées : tout le monde note à nouveau.`) && setStatus('en_vote', 'Remis en vote par l’admin')}
                  className="flex min-h-9 w-full items-center px-4 text-left hover:bg-accent-soft"
                >
                  Remettre en vote
                </button>
              )}
              <button onClick={remove} className="flex min-h-9 w-full items-center px-4 text-left text-red-400 hover:bg-accent-soft">Supprimer le morceau</button>
            </div>
          </details>
        )}
      </div>

      <div>
        <h1 className="font-display text-xl leading-tight font-semibold">
          {song.title}
          {song.artist && <span className="font-sans text-lg font-normal text-muted"> — {song.artist}</span>}
        </h1>
        {song.status === 'archive' && <p className="mt-1 text-sm font-semibold text-muted">Archivé</p>}
        {song.status === 'en_vote' && <Link to={`/votes#${song.id}`} className="mt-1 inline-flex min-h-9 items-center font-semibold text-accent-dark hl">En vote : noter <ArrowRight className="ml-1 h-4 w-4" aria-hidden /></Link>}
        {song.status === 'valide' && <p className="mt-1 text-sm font-semibold text-muted">Au classement</p>}
        {error && <div className="mt-2"><Notice kind="error">{error}</Notice></div>}
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <Players songId={song.id} members={members} />
        <section className="flex items-center gap-1.5">
          <h2 className="text-sm font-semibold text-muted">Chant</h2>
          {singers && <Singers title={song.title} ids={singers.get(song.id) ?? []} members={members.filter((m) => m.active)} onToggle={(m) => toggleSinger(song.id, m)} size={28} />}
        </section>
        <ToneRow songId={song.id} value={song.play_semitones} songKey={song.key} />
      </div>

      <div className="flex flex-wrap gap-2" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(tab === t.key ? null : t.key)}
            className={`flex min-h-9 items-center gap-1.5 rounded-md border px-4 font-semibold ${tab === t.key ? 'border-outline/60 bg-accent-soft text-accent-dark' : 'border-line bg-card text-ink hover:border-outline'}`}
          >
            {t.label}
            {t.n ? <span className={`rounded-full px-1.5 text-xs ${tab === t.key ? 'bg-white/25' : 'bg-accent-soft text-accent-dark'}`}>{t.n}</span> : null}
            {t.dot && tab !== t.key && <span className="h-2 w-2 rounded-full bg-outline" aria-label="Nouveaux messages" />}
          </button>
        ))}
      </div>

      {tab && (
        <div key={tab} role="tabpanel" className="reveal">
          {tab === 'youtube' && <YouTubeTab {...common} versions={shared} />}
          {tab === 'audio' && <AudioTab {...common} versions={shared} />}
          {tab === 'tablature' && <TabPanel song={common.song} versions={versions} />}
          {tab === 'perso' && <PersoTab {...common} versions={versions} />}
          {tab === 'infos' && <Info songId={song.id} info={song} onSaved={(i) => setSong({ ...song, ...i })} />}
          {tab === 'commentaires' && <Thread kind="morceau" target={song.id} />}
          {tab === 'concerts' && <Played songId={song.id} />}
        </div>
      )}
    </div>
  )
}
