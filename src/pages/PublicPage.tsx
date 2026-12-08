import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatDate, youtubeEmbed } from '../lib/format'
import type { Concert, ConcertVideo } from '../lib/types'
import { EmptyState, Logo, Spinner } from '../components/ui'
import { useAuth } from '../lib/auth'

type ConcertWithVideos = Concert & { concert_videos: ConcertVideo[] }

export default function PublicPage() {
  const { session } = useAuth()
  const [concerts, setConcerts] = useState<ConcertWithVideos[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    supabase
      .from('concerts')
      .select('id, title, date, place, status, is_public, concert_videos(id, concert_id, url, title, position)')
      .eq('is_public', true)
      .eq('status', 'passe')
      .order('date', { ascending: false, nullsFirst: false })
      .then(({ data, error }) => {
        if (error) setFailed(true)
        setConcerts((data as ConcertWithVideos[] | null) ?? [])
      })
  }, [])

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4">
        <Logo />
        <Link to={session ? '/' : '/connexion'} className="flex min-h-11 items-center px-2 text-muted underline-offset-4 hover:underline">
          Espace membres
        </Link>
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-16">
        <section className="py-8">
          <h1 className="font-display text-4xl font-bold sm:text-5xl">Pop Fiction</h1>
          <p className="mt-3 text-lg text-muted">
            Un groupe de copains qui reprend les tubes pop rock qu’il aime. Voici nos concerts en vidéo.
          </p>
        </section>

        {concerts === null ? (
          <Spinner />
        ) : concerts.length === 0 ? (
          <EmptyState
            title={failed ? 'Les vidéos ne sont pas disponibles pour le moment' : 'Aucune vidéo pour le moment'}
            text="Revenez après notre prochain concert !"
          />
        ) : (
          <div className="flex flex-col gap-10">
            {concerts.map((c) => (
              <article key={c.id}>
                <h2 className="font-display text-2xl font-bold">{c.title}</h2>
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
                        <a key={v.id} href={v.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
                          ▶ {v.title || 'Voir la vidéo'}
                        </a>
                      )
                    })}
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
