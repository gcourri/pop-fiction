import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatDate, videoAt } from '../lib/format'
import type { Concert } from '../lib/types'
import { ButtonLink, EmptyState, PageTitle, Spinner } from '../components/ui'
import ConcertProgram, { type ProgramSong } from '../components/ConcertProgram'
import PlayListButton from '../components/PlayListButton'

interface ProgramRow {
  position: number
  songs: ProgramSong
}

function totalDuration(rows: ProgramRow[]) {
  const sec = rows.reduce((t, r) => t + (r.songs.duration_sec ?? 0), 0)
  if (!sec) return null
  const m = Math.round(sec / 60)
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
}

const cache = new WeakMap<ProgramRow[], ProgramSong[]>()
/** Liste stable des morceaux (évite de recalculer la file de lecture à chaque rendu). */
function songsOf(program: ProgramRow[]) {
  if (!cache.has(program)) cache.set(program, program.map((r) => r.songs))
  return cache.get(program)!
}

export default function ConcertPage() {
  const [concerts, setConcerts] = useState<Concert[] | undefined>(undefined)
  const [selected, setSelected] = useState<string | null>(null)
  const [program, setProgram] = useState<ProgramRow[] | null>(null)

  useEffect(() => {
    supabase
      .from('concerts')
      .select('*')
      .eq('status', 'en_preparation')
      .order('date', { ascending: true, nullsFirst: false })
      .then(({ data }) => {
        const list = (data ?? []) as Concert[]
        setConcerts(list)
        setSelected(list[0]?.id ?? null)
      })
  }, [])

  useEffect(() => {
    if (!selected) return
    setProgram(null)
    supabase
      .from('concert_songs')
      .select('position, songs(id, title, artist, duration_sec, song_members(member_id, progress, profiles(display_name, active)))')
      .eq('concert_id', selected)
      .order('position')
      .then(({ data }) => setProgram((data ?? []) as unknown as ProgramRow[]))
  }, [selected])

  if (concerts === undefined) return <Spinner />
  const concert = concerts.find((c) => c.id === selected)
  if (!concert)
    return (
      <div className="flex flex-col gap-6">
        <div><PageTitle>Concerts</PageTitle><EmptyState title="Pas de concert en préparation" /></div>
        <PastConcerts />
      </div>
    )
  if (!program) return <Spinner />

  const duration = totalDuration(program)
  return (
    <div>
      {concerts.length > 1 && (
        <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Concerts à venir">
          {concerts.map((c) => (
            <button
              key={c.id}
              role="tab"
              aria-selected={c.id === selected}
              onClick={() => setSelected(c.id)}
              className={`min-h-11 shrink-0 rounded-full border px-4 font-semibold ${c.id === selected ? 'border-accent bg-accent text-white' : 'border-line bg-card text-ink'}`}
            >
              {c.title}{c.date ? ` · ${formatDate(c.date, { day: 'numeric', month: 'short' })}` : ''}
            </button>
          ))}
        </div>
      )}
      <PageTitle>{concert.title}</PageTitle>
      <p className="-mt-3 mb-4 text-muted">
        {[concert.date && formatDate(concert.date), concert.place, `${program.length} morceau${program.length > 1 ? 'x' : ''}`, duration]
          .filter(Boolean)
          .join(' · ')}
      </p>

      {program.length > 0 && (
        <div className="mb-4 flex flex-wrap items-start gap-2">
          <PlayListButton songs={songsOf(program)} label="▶ Lire tout le programme" variant="primary" />
          <ButtonLink to={`/scene/${concert.id}`} variant="secondary">🎤 Mode scène</ButtonLink>
        </div>
      )}
      {program.length === 0 ? (
        <EmptyState title="Le programme est vide" text="Les morceaux choisis dans la réserve apparaîtront ici." />
      ) : (
        <ConcertProgram songs={songsOf(program)} />
      )}
      <div className="mt-8"><PastConcerts /></div>
    </div>
  )
}

interface PastRow {
  id: string
  title: string
  date: string | null
  place: string | null
  concert_videos: { id: string; url: string; title: string | null; position: number }[]
  performances: { song_id: string; video_url: string | null; start_seconds: number | null; songs: { title: string } }[]
}

function PastConcerts() {
  const [rows, setRows] = useState<PastRow[] | null>(null)
  useEffect(() => {
    supabase
      .from('concerts')
      .select('id, title, date, place, concert_videos(id, url, title, position), performances(song_id, video_url, start_seconds, songs(title))')
      .eq('status', 'passe')
      .order('date', { ascending: false, nullsFirst: false })
      .then(({ data }) => setRows((data ?? []) as unknown as PastRow[]))
  }, [])
  if (!rows || rows.length === 0) return null
  return (
    <section>
      <h2 className="mb-2 text-lg font-semibold">Concerts passés</h2>
      <ul className="flex flex-col gap-2">
        {rows.map((c) => (
          <li key={c.id}>
            <details className="rounded-xl border border-line bg-card px-4 py-2">
              <summary className="flex min-h-11 cursor-pointer flex-col justify-center">
                <span className="font-semibold">{c.title}</span>
                <span className="text-sm text-muted">{[c.date && formatDate(c.date), c.place, `${c.performances.length} morceau${c.performances.length > 1 ? 'x' : ''}`].filter(Boolean).join(' · ')}</span>
              </summary>
              {c.concert_videos.length > 0 && (
                <ul className="mt-2 flex flex-col">
                  {[...c.concert_videos].sort((a, b) => a.position - b.position).map((v) => (
                    <li key={v.id}><a href={v.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">▶ {v.title || 'Vidéo'}</a></li>
                  ))}
                </ul>
              )}
              <ul className="mt-1 mb-2 flex flex-col">
                {c.performances.map((p) => (
                  <li key={p.song_id} className="flex min-h-11 items-center justify-between gap-2">
                    <Link to={`/morceau/${p.song_id}`} className="min-w-0 truncate hover:underline">{p.songs.title}</Link>
                    {p.video_url && <a href={videoAt(p.video_url, p.start_seconds)} target="_blank" rel="noopener noreferrer" className="shrink-0 text-accent hover:underline">▶ Voir</a>}
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </section>
  )
}
