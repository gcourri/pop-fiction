import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { formatDate, formatDuration, videoAt, youtubeEmbed } from '../../lib/format'

interface Row { video_url: string | null; start_seconds: number | null; concerts: { id: string; title: string; date: string | null } }

/** Les concerts où le groupe a joué ce morceau, avec la vidéo qui démarre au bon moment. */
export default function Played({ songId }: { songId: string }) {
  const [rows, setRows] = useState<Row[]>([])
  const [playing, setPlaying] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('performances')
      .select('video_url, start_seconds, concerts(id, title, date)')
      .eq('song_id', songId)
      .then(({ data }) => setRows(((data ?? []) as unknown as Row[]).sort((a, b) => (b.concerts.date ?? '').localeCompare(a.concerts.date ?? ''))))
  }, [songId])

  if (rows.length === 0) return null
  return (
    <section>
      <h2 className="mb-2 text-lg font-semibold">Joué en concert</h2>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => {
          const embed = r.video_url ? youtubeEmbed(r.video_url, r.start_seconds) : null
          const open = playing === r.concerts.id
          return (
            <li key={r.concerts.id} className="rounded-xl border border-line bg-card px-4 py-2">
              <div className="flex min-h-11 items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{r.concerts.title}</span>
                  <span className="text-sm text-muted">
                    {[r.concerts.date && formatDate(r.concerts.date), r.video_url && r.start_seconds ? `à ${formatDuration(r.start_seconds)} dans la vidéo` : null].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {r.video_url &&
                  (embed ? (
                    <button onClick={() => setPlaying(open ? null : r.concerts.id)} className="min-h-11 shrink-0 font-semibold text-accent hover:underline">
                      {open ? 'Fermer' : '▶ Regarder'}
                    </button>
                  ) : (
                    <a href={videoAt(r.video_url, r.start_seconds)} target="_blank" rel="noopener noreferrer" className="shrink-0 font-semibold text-accent hover:underline">▶ Voir</a>
                  ))}
              </div>
              {open && embed && (
                <div className="mt-2 mb-1 aspect-video overflow-hidden rounded-xl bg-black">
                  <iframe
                    src={`${embed}${embed.includes('?') ? '&' : '?'}autoplay=1`}
                    title={`${r.concerts.title} — vidéo`}
                    className="h-full w-full"
                    allow="autoplay; accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                    allowFullScreen
                  />
                </div>
              )}
              {!r.video_url && <p className="pb-1 text-sm text-muted">Pas encore de vidéo reliée.</p>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
