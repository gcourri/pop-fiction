import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { formatDate, youtubeEmbed } from '../lib/format'
import type { ConcertVideo } from '../lib/types'
import { EmptyState, Notice, Spinner } from '../components/ui'
import PastConcert from './admin/concerts/PastConcert'
import type { ConcertRow } from './admin/concerts/shared'

type Concert = ConcertRow & { concert_videos: ConcertVideo[] }

/** Vidéos des concerts passés. L'admin choisit, vidéo par vidéo, ce qui va sur la page publique. */
export default function VideosPage() {
  const { isAdmin } = useAuth()
  const [concerts, setConcerts] = useState<Concert[] | null>(null)
  const [managing, setManaging] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('concerts')
      .select('id, title, date, place, status, is_public, concert_videos(id, concert_id, url, title, position, is_public)')
      .eq('status', 'passe')
      .order('date', { ascending: false, nullsFirst: false })
    setConcerts((data as Concert[] | null) ?? [])
  }, [])
  useEffect(() => {
    load()
  }, [load])

  if (!concerts) return <Spinner />

  const done = (text: string) => {
    setNotice(text)
    load()
  }

  return (
    <div className="flex flex-col gap-8">
      {notice && <Notice kind="ok">{notice}</Notice>}
      {concerts.length === 0 && (
        <EmptyState
          title="Aucune vidéo pour l’instant"
          text={isAdmin ? 'Un concert arrive ici quand tu le clôtures depuis la page Concerts.' : 'Les vidéos arrivent ici après les concerts.'}
        />
      )}
      {concerts.map((c) => {
        const videos = [...c.concert_videos].sort((a, b) => a.position - b.position)
        return (
          <section key={c.id}>
            <div className="mb-3 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-semibold">{c.title}</h2>
                <p className="text-sm text-muted">{[c.date && formatDate(c.date), c.place].filter(Boolean).join(' · ')}</p>
              </div>
              {isAdmin && (
                <button
                  onClick={() => { setManaging(managing === c.id ? null : c.id); setNotice(null) }}
                  aria-expanded={managing === c.id}
                  className={`min-h-11 shrink-0 rounded-full px-3 text-sm font-semibold ${managing === c.id ? 'bg-accent text-white' : 'text-muted hover:bg-white/10'}`}
                >
                  {managing === c.id ? 'Terminé' : '+ Vidéo ⋯'}
                </button>
              )}
            </div>
            {managing === c.id && (
              <div className="mb-3">
                <PastConcert concert={c} onChange={done} onDeleted={(t) => { setManaging(null); done(t) }} />
              </div>
            )}
            {videos.length === 0 ? (
              <p className="text-sm text-muted">Pas encore de vidéo.</p>
            ) : (
              <ul className="flex flex-col gap-5">
                {videos.map((v) => <VideoCard key={v.id} video={v} fallbackTitle={c.title} onChange={load} />)}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}

function VideoCard({ video, fallbackTitle, onChange }: { video: ConcertVideo; fallbackTitle: string; onChange: () => void }) {
  const { isAdmin } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const src = youtubeEmbed(video.url)

  async function togglePublic() {
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('concert_videos').update({ is_public: !video.is_public }).eq('id', video.id)
    setBusy(false)
    if (error) return setError('Modification impossible.')
    onChange()
  }

  async function remove() {
    if (!confirm(`Retirer la vidéo « ${video.title || video.url} » ?`)) return
    const { error } = await supabase.from('concert_videos').delete().eq('id', video.id)
    if (error) return setError('Suppression impossible.')
    onChange()
  }

  return (
    <li>
      {src ? (
        <div className="aspect-video overflow-hidden rounded-2xl bg-black">
          <iframe
            src={src}
            title={video.title ?? fallbackTitle}
            className="h-full w-full"
            loading="lazy"
            allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
          />
        </div>
      ) : (
        <a href={video.url} target="_blank" rel="noopener noreferrer" className="flex aspect-video items-center justify-center rounded-2xl bg-card text-accent hover:underline">
          ▶ Ouvrir la vidéo
        </a>
      )}
      <div className="mt-2 flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm">{video.title || 'Vidéo'}</span>
        {isAdmin ? (
          <>
            <button
              onClick={togglePublic}
              disabled={busy}
              role="switch"
              aria-checked={video.is_public}
              aria-label="Visible sur la page publique"
              title={video.is_public ? 'Visible sur la page publique — toucher pour la rendre privée' : 'Réservée au groupe — toucher pour la partager sur la page publique'}
              className={`flex min-h-9 shrink-0 items-center gap-2 rounded-full border px-3 text-sm font-semibold disabled:opacity-60 ${video.is_public ? 'border-green-700 bg-green-950/60 text-green-400' : 'border-line text-muted'}`}
            >
              <span className={`relative h-4 w-7 rounded-full transition-colors ${video.is_public ? 'bg-green-600' : 'bg-line'}`} aria-hidden>
                <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${video.is_public ? 'left-3.5' : 'left-0.5'}`} />
              </span>
              {video.is_public ? 'Public' : 'Privé'}
            </button>
            <button onClick={remove} aria-label={`Retirer ${video.title || 'la vidéo'}`} title="Retirer la vidéo" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-white/10">✕</button>
          </>
        ) : (
          video.is_public && <span className="shrink-0 rounded-full bg-green-950/60 px-2.5 py-0.5 text-sm font-semibold text-green-400">Public</span>
        )}
      </div>
      {error && <p className="mt-1 text-sm text-red-400">{error}</p>}
    </li>
  )
}
