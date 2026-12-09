import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Concert } from '../lib/types'
import { EmptyState, Spinner } from '../components/ui'
import SongList, { type ListSong } from '../components/SongList'

export default function ConcertPage() {
  const [concerts, setConcerts] = useState<Concert[] | undefined>(undefined)
  const [selected, setSelected] = useState<string | null>(null)
  const [program, setProgram] = useState<ListSong[] | null>(null)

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
      .select('position, songs(id, title, artist)')
      .eq('concert_id', selected)
      .order('position')
      .then(({ data }) => setProgram(((data ?? []) as unknown as { songs: ListSong }[]).map((r) => r.songs)))
  }, [selected])

  if (concerts === undefined) return <Spinner />
  if (concerts.length === 0) return <EmptyState title="Pas de concert en préparation" />

  return (
    <div>
      <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Concerts à venir">
        {concerts.map((c) => (
          <button
            key={c.id}
            role="tab"
            aria-selected={c.id === selected}
            onClick={() => setSelected(c.id)}
            className={`min-h-11 shrink-0 rounded-full border px-4 font-semibold ${c.id === selected ? 'border-accent bg-accent text-white' : 'border-line bg-card text-ink'}`}
          >
            {c.title}
          </button>
        ))}
      </div>
      {program === null ? <Spinner /> : program.length === 0 ? <EmptyState title="Le programme est vide" /> : <SongList songs={program} />}
    </div>
  )
}
