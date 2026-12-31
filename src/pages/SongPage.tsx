import { ArrowRight, ChevronLeft, MoreHorizontal, Pause, Play } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { removeAudio } from '../lib/audio'
import { useAuth } from '../lib/auth'
import type { SongStatus, SongVersion } from '../lib/types'
import { EmptyState, LoadError, Notice, Spinner } from '../components/ui'
import { AudioTab, isYouTube, PersoTab, YouTubeTab } from '../components/song/Versions'
import TabPanel from '../components/song/TabPanel'
import SongLyrics from '../components/song/SongLyrics'
import Players from '../components/song/Players'
import ToneRow from '../components/song/ToneRow'
import { useSingers } from '../lib/singers'
import { usePlayer } from '../lib/player'
import { buildQueue, type QueueItem } from '../lib/queue'
import { useSongTab } from '../lib/songTab'
import { Dots } from '../components/MemberDot'
import Played from '../components/song/Played'
import Sheet from '../components/Sheet'
import Thread from '../components/Thread'
import { threadKey, useChatSettings, useThreads } from '../lib/chat'

interface Song {
  id: string
  title: string
  artist: string
  status: SongStatus
  reference_version_id: string | null
  play_semitones: number
  /** Tonalité de l'original, par exemple « Am ». */
  key: string | null
  lyrics_text: string | null
}
interface Member { id: string; display_name: string; active: boolean; instruments: string }
type Tab = 'youtube' | 'audio' | 'tablature' | 'perso' | 'infos' | 'commentaires' | 'concerts'
const titles: Record<Tab, string> = { audio: 'Audio', tablature: 'Tablature', youtube: 'Vidéos', infos: 'Paroles', perso: 'Perso', concerts: 'En concert', commentaires: 'Discussion' }

export default function SongPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { isAdmin, can } = useAuth()
  const canEdit = can('repertoire')
  const [song, setSong] = useState<Song | null | undefined>(undefined)
  const [members, setMembers] = useState<Member[]>([])
  const [versions, setVersions] = useState<SongVersion[]>([])
  const [counts, setCounts] = useState({ comments: 0, concerts: 0 })
  // La fenêtre ouverte est dans l'adresse : « retour » sur le téléphone la ferme, sans quitter la fiche.
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const asked = params.get('voir')
  const tab = asked && Object.hasOwn(titles, asked) ? (asked as Tab) : null
  /** Reste le temps de la descente. */
  const [shown, setShown] = useState<Tab | null>(tab)
  if (tab && shown !== tab) setShown(tab)
  useEffect(() => {
    if (tab || !shown) return
    const t = window.setTimeout(() => setShown(null), 380)
    return () => window.clearTimeout(t)
  }, [tab, shown])
  const setTab = (t: Tab) => setParams({ voir: t }, { state: { fenetre: true } })
  const closeTab = () => {
    if (!tab) return
    if ((location.state as { fenetre?: boolean } | null)?.fenetre) navigate(-1)
    else setParams({}, { replace: true })
  }
  const [error, setError] = useState<string | null>(null)
  const chat = useChatSettings()
  const threads = useThreads()
  const player = usePlayer()
  const { tones } = player
  const tabFile = useSongTab(id)
  /** Ce qu'« Écouter » lance : la version de référence. */
  const [listen, setListen] = useState<QueueItem | null>(null)
  const { singers, toggle: toggleSinger, failed: singerFailed } = useSingers(id ? [id] : [])
  const thread = threads?.find((t) => t.thread_key === threadKey('morceau', id ?? null))
  const unread = (thread?.unread ?? 0) > 0

  const loadVersions = useCallback(async () => {
    if (!id) return
    const { data } = await supabase.from('song_versions').select('*').eq('song_id', id).order('created_at', { ascending: false })
    setVersions((data ?? []) as SongVersion[])
  }, [id])

  const [failed, setFailed] = useState(false)
  const load = useCallback(() => {
    if (!id) return
    setFailed(false)
    Promise.all([
      supabase.from('songs').select('id, title, artist, status, reference_version_id, play_semitones, key, lyrics_text').eq('id', id).maybeSingle(),
      supabase.from('profiles').select('id, display_name, active, instruments'),
      supabase.from('messages').select('id', { count: 'exact', head: true }).eq('thread_key', `s:${id}`),
      supabase.from('performances').select('song_id', { count: 'exact', head: true }).eq('song_id', id),
      loadVersions(),
    ]).then(([s, p, c, pf]) => {
      setMembers((p.data ?? []) as Member[])
      setCounts({ comments: c.count ?? 0, concerts: pf.count ?? 0 })
      if (s.error) return setFailed(true)
      setSong((s.data as Song | null) ?? null)
    })
  }, [id, loadVersions])
  useEffect(load, [load])

  // Pendant la séparation des instruments : regarder régulièrement si les pistes sont prêtes.
  const separating = versions.some((v) => v.stems_status === 'en_attente' || v.stems_status === 'en_cours')
  useEffect(() => {
    if (!separating) return
    const t = window.setInterval(() => void loadVersions(), 20000)
    return () => window.clearInterval(t)
  }, [separating, loadVersions])

  const { title, artist, reference_version_id } = song ?? {}
  useEffect(() => {
    if (!id || title === undefined) return
    let on = true
    buildQueue([{ id, title, artist: artist ?? '' }]).then(({ items }) => on && setListen(items[0] ?? null))
    return () => { on = false }
  }, [id, title, artist, reference_version_id, versions])

  if (song === undefined) return failed ? <LoadError onRetry={load} /> : <Spinner />
  if (song === null)
    return <EmptyState title="Morceau introuvable" action={<Link to="/morceaux" className="font-semibold text-accent-dark">Retour au répertoire</Link>} />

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
    await removeAudio(versions.flatMap((v) => (v.audio_path ? [v.audio_path, ...Object.values(v.stems ?? {})] : [])))
    if (tabFile) await supabase.storage.from('tabs').remove([tabFile.path])
    navigate('/morceaux', { replace: true })
  }

  const shared = versions.filter((v) => !v.private)
  const common = { song: { ...song, play_semitones: tones.get(song.id) ?? song.play_semitones }, reload: loadVersions, onReferenceChange: (rid: string | null) => setSong({ ...song, reference_version_id: rid }) }
  const nYT = shared.filter(isYouTube).length
  const nAudio = shared.length - nYT
  const nPerso = versions.length - shared.length
  const links = (n: number) => (n ? `${n} lien${n > 1 ? 's' : ''} YouTube` : 'Aucune')
  const tabs: { key: Tab; label: string; sub: string }[] = [
    { key: 'audio', label: 'Audio', sub: shared.some((v) => v.stems_status === 'pret') ? 'Pistes séparées' : nAudio ? `${nAudio} fichier${nAudio > 1 ? 's' : ''}` : 'Aucun fichier' },
    { key: 'tablature', label: 'Tablature', sub: tabFile ? 'Prête' : 'Aucune' },
    { key: 'youtube', label: 'Vidéos', sub: links(nYT) },
    { key: 'infos', label: 'Paroles', sub: song.lyrics_text ? 'Prêtes' : 'Aucune' },
    { key: 'perso', label: 'Perso', sub: nPerso ? `${nPerso} rien que pour toi` : 'Rien que pour toi' },
    ...(counts.concerts ? [{ key: 'concerts' as Tab, label: 'En concert', sub: `${counts.concerts} fois` }] : []),
  ]
  const discussion = chat?.chat_songs !== false
  const playing = player.current?.songId === song.id && player.playing
  const archivable = song.status === 'valide' || song.status === 'au_travail'

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <button onClick={() => navigate(-1)} className="inline-flex min-h-9 items-center gap-1"><ChevronLeft className="h-4 w-4" aria-hidden /> Retour</button>
        {canEdit && (
          <details className="relative">
            <summary className="flex min-h-9 cursor-pointer list-none items-center rounded-full px-3 text-muted hover:bg-accent-soft">Gérer <MoreHorizontal className="ml-1 h-4 w-4" aria-hidden /></summary>
            <div className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-xl bg-card py-1 shadow-[0_12px_32px_-12px_rgba(13,13,12,0.45)]">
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
              {isAdmin && song.status !== 'en_vote' && (
                <button
                  onClick={() => confirm(`Remettre « ${song.title} » en vote ?\n\nLes notes sont effacées : tout le monde note à nouveau.`) && setStatus('en_vote', 'Remis en vote par l’admin')}
                  className="flex min-h-9 w-full items-center px-4 text-left hover:bg-accent-soft"
                >
                  Remettre en vote
                </button>
              )}
              {isAdmin && <button onClick={remove} className="flex min-h-9 w-full items-center px-4 text-left text-red-400 hover:bg-accent-soft">Supprimer le morceau</button>}
            </div>
          </details>
        )}
      </div>

      <div className="lead flex flex-col justify-between gap-6 rounded-xl p-3.5 pt-4">
        <h1 className="title">
          {song.title}
          {song.artist && <span className="mt-0.5 block text-[1.45rem] text-muted">{song.artist}</span>}
        </h1>
        <div className="flex items-end justify-between gap-3">
          <ToneRow songId={song.id} value={song.play_semitones} songKey={song.key} onKey={(key) => setSong({ ...song, key })} />
          {listen && (
            <button onClick={() => (player.current?.songId === song.id ? player.toggle() : player.playQueue([listen], 0))} className="flex min-h-11 shrink-0 items-center gap-2 rounded-md bg-ink px-4 font-semibold text-paper">
              {playing ? <Pause className="h-4 w-4 fill-current" strokeWidth={0} aria-hidden /> : <Play className="h-4 w-4 fill-current" strokeWidth={0} aria-hidden />}
              {playing ? 'Pause' : 'Écouter'}
            </button>
          )}
        </div>
      </div>
      {song.status === 'archive' && <p className="rounded-xl bg-card p-3.5 font-semibold">Ce morceau est archivé.</p>}
      {song.status === 'valide' && <Link to={`/votes#${song.id}`} className="rounded-xl bg-card p-3.5 font-semibold">Au classement, pas encore choisi</Link>}
      {song.status === 'en_vote' && <Link to={`/votes#${song.id}`} className="flex items-center justify-between rounded-xl bg-card p-3.5 font-semibold">En vote <span className="inline-flex items-center gap-1">Voir <ArrowRight className="h-4 w-4" aria-hidden /></span></Link>}
      {error && <Notice kind="error">{error}</Notice>}

      <Players songId={song.id} members={members} singers={singers?.get(song.id) ?? []} onSinger={(m) => toggleSinger(song.id, m)} failed={singerFailed} />

      <div className="grid grid-cols-2 gap-2">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)} className="flex min-h-[86px] flex-col justify-between rounded-xl bg-card p-3.5 text-left last:odd:col-span-2 last:odd:min-h-0 last:odd:gap-0.5">
            <span className="name text-lg leading-tight">{t.label}</span>
            <span className="text-sm text-muted">{t.sub}</span>
          </button>
        ))}
      </div>
      {discussion && (
        <button onClick={() => setTab('commentaires')} className="flex items-center justify-between gap-3 rounded-xl bg-card p-3.5 text-left">
          <span className="min-w-0">
            <span className="name flex items-center gap-2 text-lg leading-tight">Discussion{unread && <span className="h-2.5 w-2.5 rounded-full bg-ink" aria-label="Nouveaux messages" />}</span>
            <span className="block truncate text-muted">{thread?.last_body ?? (counts.comments ? `${counts.comments} message${counts.comments > 1 ? 's' : ''}` : 'Pas encore de message')}</span>
          </span>
          {thread?.last_author && !thread.last_system && <Dots ids={[thread.last_author]} size={30} />}
        </button>
      )}

      {shown && (
        <Sheet key={shown} title={titles[shown]} closing={!tab} onClose={closeTab}>
          {shown === 'youtube' && <YouTubeTab {...common} versions={shared} />}
          {shown === 'audio' && <AudioTab {...common} versions={shared} />}
          {shown === 'tablature' && <TabPanel song={common.song} versions={versions} />}
          {shown === 'perso' && <PersoTab {...common} versions={versions} />}
          {shown === 'infos' && <SongLyrics songId={song.id} text={song.lyrics_text} onSaved={(lyrics_text) => setSong({ ...song, lyrics_text })} />}
          {shown === 'commentaires' && <Thread kind="morceau" target={song.id} />}
          {shown === 'concerts' && <Played songId={song.id} />}
        </Sheet>
      )}
    </div>
  )
}
