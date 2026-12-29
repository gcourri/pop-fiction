import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatDate, youtubeEmbed } from '../lib/format'
import type { Concert, ConcertAudio, ConcertVideo } from '../lib/types'
import { EmptyState, Logo, Spinner } from '../components/ui'
import { useAuth } from '../lib/auth'

type ConcertWithVideos = Concert & { concert_videos: ConcertVideo[]; concert_audio: ConcertAudio[] }

/** Enregistrement partagé : le fichier n'est demandé qu'au moment d'afficher la page. */
function Recording({ audio, target }: { audio: ConcertAudio; target: boolean }) {
  const [src, setSrc] = useState<string | null>(null)
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    supabase.storage.from('recordings').createSignedUrl(audio.path, 6 * 3600).then(({ data }) => setSrc(data?.signedUrl ?? null))
  }, [audio.path])
  useEffect(() => {
    if (target) box.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [target])
  return (
    <figure ref={box} className={`rounded-[4px] border p-3 ${target ? 'border-outline/60 bg-outline/[0.05]' : 'border-line'}`}>
      <figcaption className="mb-2 text-sm font-medium">{audio.title}</figcaption>
      <audio controls preload="none" src={src ?? undefined} className="block h-10 w-full" />
    </figure>
  )
}

export default function PublicPage() {
  const { session } = useAuth()
  const [params] = useSearchParams()
  const [concerts, setConcerts] = useState<ConcertWithVideos[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [others, setOthers] = useState<ConcertVideo[]>([])

  useEffect(() => {
    supabase
      .from('concert_videos')
      .select('id, concert_id, url, title, position, is_public, recorded_on')
      .is('concert_id', null)
      .eq('is_public', true)
      .order('recorded_on', { ascending: false, nullsFirst: false })
      .then(({ data }) => setOthers((data as ConcertVideo[] | null) ?? []))
  }, [])

  useEffect(() => {
    supabase
      .from('concerts')
      .select('id, title, date, place, status, is_public, concert_videos(id, concert_id, url, title, position, is_public), concert_audio(id, concert_id, title, path, is_public, created_at)')
      .eq('status', 'passe')
      .order('date', { ascending: false, nullsFirst: false })
      .then(({ data, error }) => {
        if (error) setFailed(true)
        // Seulement les vidéos partagées (un membre connecté voit aussi les autres dans l'onglet Vidéos).
        const rows = ((data as ConcertWithVideos[] | null) ?? [])
          .map((c) => ({ ...c, concert_videos: c.concert_videos.filter((v) => v.is_public), concert_audio: c.concert_audio.filter((a) => a.is_public) }))
          .filter((c) => c.concert_videos.length + c.concert_audio.length > 0)
        setConcerts(rows)
      })
  }, [])

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4">
        <Logo className="h-12" />
        <Link to={session ? '/' : '/connexion'} className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-card hover:text-ink" aria-label="Espace membres" title="Espace membres">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21a8 8 0 0 1 16 0" />
          </svg>
        </Link>
      </header>

      <main className="mx-auto max-w-3xl px-4 pt-4 pb-16">

        {concerts === null ? (
          <Spinner />
        ) : concerts.length === 0 && others.length === 0 ? (
          <EmptyState
            title={failed ? 'Les vidéos ne sont pas disponibles pour le moment' : 'Aucune vidéo pour le moment'}
            text="Revenez après notre prochain concert !"
          />
        ) : (
          <div className="flex flex-col gap-10">
            {others.length > 0 && (
              <article>
                <h2 className="font-display text-xl font-semibold">Autres vidéos</h2>
                <div className="mt-3 flex flex-col gap-4">
                  {others.map((v) => {
                    const src = youtubeEmbed(v.url)
                    return src ? (
                      <figure key={v.id}>
                        <div className="aspect-video overflow-hidden rounded-2xl bg-black">
                          <iframe src={src} title={v.title ?? 'Vidéo'} className="h-full w-full" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen />
                        </div>
                        <figcaption className="mt-1 text-muted">{[v.title, v.recorded_on && formatDate(v.recorded_on)].filter(Boolean).join(' · ')}</figcaption>
                      </figure>
                    ) : (
                      <a key={v.id} href={v.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center font-semibold text-accent-dark hl">▶ {v.title || 'Voir la vidéo'}</a>
                    )
                  })}
                </div>
              </article>
            )}
            {concerts.map((c) => (
              <article key={c.id}>
                <h2 className="font-display text-xl font-semibold">{c.title}</h2>
                <p className="text-muted">{[formatDate(c.date), c.place].filter(Boolean).join(' · ')}</p>
                <div className="mt-3 flex flex-col gap-4">
                  {[...c.concert_videos]
                    .sort((a, b) => a.position - b.position)
                    .map((v) => {
                      const src = youtubeEmbed(v.url)
                      return src ? (
                        <figure key={v.id}>
                          <div className="aspect-video overflow-hidden rounded-2xl bg-black">
                            <iframe
                              src={src}
                              title={v.title ?? c.title}
                              className="h-full w-full"
                              loading="lazy"
                              allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                              allowFullScreen
                            />
                          </div>
                          {v.title && <figcaption className="mt-1 text-muted">{v.title}</figcaption>}
                        </figure>
                      ) : (
                        <a key={v.id} href={v.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center font-semibold text-accent-dark hl">
                          ▶ {v.title || 'Voir la vidéo'}
                        </a>
                      )
                    })}
                  {[...c.concert_audio].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((a) => <Recording key={a.id} audio={a} target={params.get('son') === a.id} />)}
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
