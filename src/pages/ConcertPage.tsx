import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { formatDate } from '../lib/format'
import type { Concert, Progress } from '../lib/types'
import { Avatar, EmptyState, PageTitle, Spinner } from '../components/ui'

interface ProgramRow {
  position: number
  songs: {
    id: string
    title: string
    artist: string
    duration_sec: number | null
    song_members: { progress: Progress; profiles: { display_name: string; avatar_url: string | null } }[]
  }
}

const RING: Record<Progress, string> = { a_apprendre: 'ring-gray-300', en_cours: 'ring-amber-500', pret: 'ring-green-600' }

function totalDuration(rows: ProgramRow[]) {
  const sec = rows.reduce((t, r) => t + (r.songs.duration_sec ?? 0), 0)
  if (!sec) return null
  const m = Math.round(sec / 60)
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
}

export default function ConcertPage() {
  const [concert, setConcert] = useState<Concert | null | undefined>(undefined)
  const [program, setProgram] = useState<ProgramRow[]>([])

  useEffect(() => {
    ;(async () => {
      const { data: c } = await supabase.from('concerts').select('*').eq('status', 'en_preparation').maybeSingle()
      if (c) {
        const { data } = await supabase
          .from('concert_songs')
          .select('position, songs(id, title, artist, duration_sec, song_members(progress, profiles(display_name, avatar_url)))')
          .eq('concert_id', c.id)
          .order('position')
        setProgram((data ?? []) as unknown as ProgramRow[])
      }
      setConcert(c as Concert | null)
    })()
  }, [])

  if (concert === undefined) return <Spinner />
  if (!concert) return (<div><PageTitle>Concert</PageTitle><EmptyState title="Pas de concert en préparation" /></div>)

  const duration = totalDuration(program)
  return (
    <div>
      <PageTitle>{concert.title}</PageTitle>
      <p className="-mt-3 mb-4 text-muted">
        {[concert.date && formatDate(concert.date), concert.place, `${program.length} morceau${program.length > 1 ? 'x' : ''}`, duration]
          .filter(Boolean)
          .join(' · ')}
      </p>

      {program.length === 0 ? (
        <EmptyState title="Le programme est vide" text="Les morceaux choisis dans la réserve apparaîtront ici." />
      ) : (
        <ol className="flex flex-col gap-2">
          {program.map((r, i) => (
            <li key={r.songs.id} className="flex items-center gap-3 rounded-xl border border-line bg-card px-4 py-3">
              <span className="w-6 shrink-0 text-center font-semibold text-muted">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{r.songs.title}</span>
                <span className="text-muted">{r.songs.artist}</span>
              </span>
              <span className="flex shrink-0 -space-x-1">
                {r.songs.song_members.map((m, k) => (
                  <span key={k} className={`rounded-full ring-2 ${RING[m.progress]}`} title={m.profiles.display_name}>
                    <Avatar name={m.profiles.display_name} url={m.profiles.avatar_url} size={28} />
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
