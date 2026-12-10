import { Play, X } from 'lucide-react'
import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { youtubeEmbed } from '../lib/format'
import type { ConcertVideo } from '../lib/types'

/** Une vidéo intégrée ; l'admin a l'interrupteur Privé / Public et ✕ pour la retirer. */
export function VideoCard({ video, fallbackTitle, onChange }: { video: ConcertVideo; fallbackTitle: string; onChange: () => void }) {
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
          <Play className="h-5 w-5" aria-hidden /> Ouvrir la vidéo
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
              <span className={`relative h-4 w-7 round rounded-full transition-colors ${video.is_public ? 'bg-green-600' : 'bg-line'}`} aria-hidden>
                <span className={`absolute top-0.5 h-3 w-3 round rounded-full bg-white transition-all ${video.is_public ? 'left-3.5' : 'left-0.5'}`} />
              </span>
              {video.is_public ? 'Public' : 'Privé'}
            </button>
            <button onClick={remove} aria-label={`Retirer ${video.title || 'la vidéo'}`} title="Retirer la vidéo" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-white/10"><X className="h-4 w-4" aria-hidden /></button>
          </>
        ) : (
          video.is_public && <span className="shrink-0 rounded-full bg-green-950/60 px-2.5 py-0.5 text-sm font-semibold text-green-400">Public</span>
        )}
      </div>
      {error && <p className="mt-1 text-sm text-red-400">{error}</p>}
    </li>
  )
}
