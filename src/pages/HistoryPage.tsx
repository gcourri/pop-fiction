import { AudioLines, ChevronDown, Music, Undo2, Video, Plus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { formatDate } from '../lib/format'
import { useMemberLook } from '../lib/memberLook'
import type { Concert, ConcertAudio, ConcertVideo } from '../lib/types'
import { EmptyState, LoadError, Notice, Spinner } from '../components/ui'
import MemberDot from '../components/MemberDot'
import { VideoCard } from '../components/VideoCard'
import Recordings from '../components/Recordings'
import PastConcert, { AddVideo } from './admin/concerts/PastConcert'

type PastRow = Concert & {
  concert_videos: ConcertVideo[]
  concert_audio: ConcertAudio[]
  concert_songs: { position: number; songs: { id: string; title: string; artist: string } | null }[]
  concert_players: { member_id: string }[]
}
interface Member { id: string; display_name: string; active: boolean }

/** Concerts passés : programme, musiciens, vidéos. */
export function PastConcerts() {
  const [concerts, setConcerts] = useState<PastRow[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    const [c, m] = await Promise.all([
      supabase
        .from('concerts')
        .select('id, title, date, place, status, is_public, concert_videos(id, concert_id, url, title, position, is_public), concert_audio(id, concert_id, title, path, is_public, added_by, created_at), concert_songs(position, songs(id, title, artist)), concert_players(member_id)')
        .eq('status', 'passe')
        .order('date', { ascending: false, nullsFirst: false }),
      supabase.from('profiles').select('id, display_name, active').order('display_name'),
    ])
    setFailed(Boolean(c.error))
    if (c.error) return
    setConcerts((c.data as unknown as PastRow[] | null) ?? [])
    setMembers((m.data as Member[] | null) ?? [])
  }, [])
  useEffect(() => {
    load()
  }, [load])

  if (!concerts) return failed ? <LoadError onRetry={load} /> : <Spinner />
  if (concerts.length === 0) return <>{notice && <Notice kind="ok">{notice}</Notice>}<EmptyState title="Aucun concert passé pour l’instant" text="Un concert arrive ici quand il est clôturé depuis l’onglet À venir." /></>

  return (
    <div className="flex flex-col gap-3">
      {notice && <Notice kind="ok">{notice}</Notice>}
      <ul className="stagger flex flex-col divide-y divide-line overflow-hidden rounded-xl bg-card">
        {concerts.map((c) => (
          <ConcertItem
            key={c.id}
            concert={c}
            members={members}
            open={open === c.id}
            onToggle={() => { setOpen(open === c.id ? null : c.id); setNotice(null) }}
            onChange={(t) => { if (t) setNotice(t); load() }}
          />
        ))}
      </ul>
    </div>
  )
}

function ConcertItem({ concert: c, members, open, onToggle, onChange }: { concert: PastRow; members: Member[]; open: boolean; onToggle: () => void; onChange: (msg?: string) => void }) {
  const canEdit = useAuth().can('concerts')
  const look = useMemberLook()
  const [managing, setManaging] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const songs = [...c.concert_songs].sort((a, b) => a.position - b.position).filter((s) => s.songs)
  const videos = [...c.concert_videos].sort((a, b) => a.position - b.position)
  const recordings = [...c.concert_audio].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const players = new Set(c.concert_players.map((p) => p.member_id))
  // L'admin voit tous les membres actifs (+ ceux qui ont joué) et touche une pastille pour corriger.
  const shown = members.filter((m) => players.has(m.id) || (canEdit && m.active))

  async function togglePlayer(id: string) {
    const { error } = players.has(id)
      ? await supabase.from('concert_players').delete().eq('concert_id', c.id).eq('member_id', id)
      : await supabase.from('concert_players').insert({ concert_id: c.id, member_id: id })
    if (error) return setError('Enregistrement impossible. Réessaie.')
    setError(null)
    onChange()
  }

  async function reopen() {
    if (!confirm(`Remettre « ${c.title} » dans les concerts à venir ?\n\nSon programme revient tel quel, et les morceaux archivés à la clôture reprennent leur place. Vidéos et enregistrements sont gardés.`)) return
    const { error } = await supabase.rpc('concert_reopen', { p_concert: c.id })
    if (error) return setError(error.message)
    onChange(`« ${c.title} » est de retour dans les concerts à venir.`)
  }

  return (
    <li>
      <button onClick={onToggle} aria-expanded={open} className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left hover:bg-ink/5">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{c.title}</span>
          <span className="block truncate text-sm text-muted">{[c.date && formatDate(c.date), c.place].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="shrink-0 text-sm text-muted" aria-label={`${songs.length} morceaux, ${videos.length} vidéos, ${recordings.length} enregistrements`}>
          <span className="inline-flex items-center gap-1"><Music className="h-3.5 w-3.5" aria-hidden />{songs.length}</span>
          {videos.length > 0 && <span className="ml-2 inline-flex items-center gap-1"><Video className="h-3.5 w-3.5" aria-hidden />{videos.length}</span>}
          {recordings.length > 0 && <span className="ml-2 inline-flex items-center gap-1"><AudioLines className="h-3.5 w-3.5" aria-hidden />{recordings.length}</span>}
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>

      {open && (
        <div className="reveal flex flex-col gap-5 border-t border-line/60 px-4 pt-3 pb-4">
          {shown.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" aria-label="Qui a joué">
              {shown.map((m) => {
                const on = players.has(m.id)
                const dot = <MemberDot name={m.display_name} label={look.label(m.id) ?? '?'} color={look.color(m.id)} size={30} />
                return canEdit ? (
                  <button key={m.id} onClick={() => togglePlayer(m.id)} aria-pressed={on} className={on ? '' : 'opacity-30'} title={`${m.display_name} : ${on ? 'a joué' : 'n’a pas joué'} — toucher pour changer`}>
                    {dot}
                  </button>
                ) : (
                  <span key={m.id}>{dot}</span>
                )
              })}
            </div>
          )}

          {songs.length > 0 && (
            <ol className="flex flex-col">
              {songs.map((s, i) => (
                <li key={s.songs!.id}>
                  <Link to={`/morceau/${s.songs!.id}`} className="flex min-h-10 items-center gap-3 rounded-lg px-1 hover:bg-ink/5">
                    <span className="w-5 shrink-0 text-right text-sm text-muted">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-medium">{s.songs!.title}</span>
                      {s.songs!.artist && <span className="text-muted"> — {s.songs!.artist}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}

          <Recordings concert={c} list={recordings} onChange={() => onChange()} />

          {videos.length > 0 && (
            <ul className="flex flex-col gap-5">
              {videos.map((v) => <VideoCard key={v.id} video={v} fallbackTitle={c.title} onChange={() => onChange()} />)}
            </ul>
          )}

          {error && <Notice kind="error">{error}</Notice>}
          {canEdit && (
            managing ? (
              <div className="flex flex-col gap-2">
                <PastConcert concert={c} onChange={(t) => onChange(t)} onDeleted={(t) => { setManaging(false); onChange(t) }} />
                <button onClick={() => setManaging(false)} className="min-h-9 self-start font-semibold text-muted hl">Terminé</button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <button onClick={() => setManaging(true)} className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-box px-4 text-sm font-semibold hover:bg-ink/5">
                  <Plus className="h-4 w-4" strokeWidth={2.25} aria-hidden /> Vidéo · Modifier
                </button>
                <button onClick={reopen} className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted hl"><Undo2 className="h-4 w-4" strokeWidth={1.75} aria-hidden /> Remettre à venir</button>
              </div>
            )
          )}
        </div>
      )}
    </li>
  )
}

export function OtherVideos() {
  const canEdit = useAuth().can('concerts')
  const [videos, setVideos] = useState<ConcertVideo[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('concert_videos')
      .select('id, concert_id, url, title, position, is_public, recorded_on')
      .is('concert_id', null)
      .order('recorded_on', { ascending: false, nullsFirst: false })
    setVideos((data as ConcertVideo[] | null) ?? [])
  }, [])
  useEffect(() => {
    load()
  }, [load])

  if (!videos) return <Spinner />
  return (
    <div className="flex flex-col gap-5">
      {notice && <Notice kind="ok">{notice}</Notice>}
      {canEdit &&
        (adding ? (
          <div className="flex flex-col gap-2">
            <AddVideo concertId={null} nextPosition={0} onAdded={() => { setAdding(false); setNotice('Vidéo ajoutée. Elle est privée : passe-la en « Public » pour la partager.'); load() }} />
            <button onClick={() => setAdding(false)} className="min-h-9 self-start font-semibold text-muted hl">Annuler</button>
          </div>
        ) : (
          <button onClick={() => { setAdding(true); setNotice(null) }} className="min-h-9 self-start rounded-md bg-box px-4 text-sm font-semibold hover:bg-ink/5 inline-flex items-center gap-1.5"><Plus className="h-4 w-4" strokeWidth={2.25} aria-hidden /> Vidéo</button>
        ))}
      {videos.length === 0 ? (
        <EmptyState title="Aucune autre vidéo" text="Répétitions, clips… : les vidéos qui ne sont pas d’un concert arrivent ici." />
      ) : (
        <ul className="flex flex-col gap-6">
          {videos.map((v) => (
            <div key={v.id}>
              {v.recorded_on && <p className="mb-1 text-sm text-muted">{formatDate(v.recorded_on)}</p>}
              <VideoCard video={v} fallbackTitle="Vidéo" onChange={load} />
            </div>
          ))}
        </ul>
      )}
    </div>
  )
}
