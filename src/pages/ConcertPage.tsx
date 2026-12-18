import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Button, EmptyState, Notice, Spinner } from '../components/ui'
import SongList, { type ListSong } from '../components/SongList'
import ConcertForm from './admin/concerts/ConcertForm'
import Program from './admin/concerts/Program'
import type { ConcertRow } from './admin/concerts/shared'

export default function ConcertPage() {
  const { isAdmin } = useAuth()
  const [concerts, setConcerts] = useState<ConcertRow[] | undefined>(undefined)
  const [selected, setSelected] = useState<string | null>(null)
  const [program, setProgram] = useState<ListSong[] | null>(null)
  const [mode, setMode] = useState<'voir' | 'modifier' | 'nouveau'>('voir')
  const [notice, setNotice] = useState<string | null>(null)

  const loadConcerts = useCallback(async (select?: string) => {
    const { data } = await supabase.from('concerts').select('*').eq('status', 'en_preparation').order('date', { ascending: true, nullsFirst: false })
    const list = (data ?? []) as ConcertRow[]
    setConcerts(list)
    setSelected((cur) => (select && list.some((c) => c.id === select) ? select : list.some((c) => c.id === cur) ? cur : (list[0]?.id ?? null)))
  }, [])
  useEffect(() => {
    loadConcerts()
  }, [loadConcerts])

  useEffect(() => {
    if (!selected || mode !== 'voir') return
    setProgram(null)
    supabase
      .from('concert_songs')
      .select('position, songs(id, title, artist)')
      .eq('concert_id', selected)
      .order('position')
      .then(({ data }) => setProgram(((data ?? []) as unknown as { songs: ListSong }[]).map((r) => r.songs)))
  }, [selected, mode])

  if (concerts === undefined) return <Spinner />
  const concert = concerts.find((c) => c.id === selected)
  const pill = (on: boolean) => `min-h-11 shrink-0 rounded-full border px-4 font-semibold ${on ? 'border-outline/60 bg-accent-soft text-accent-dark' : 'border-line bg-card text-ink'}`

  return (
    <div>
      <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Concerts à venir">
        {concerts.map((c) => (
          <button key={c.id} role="tab" aria-selected={c.id === selected && mode !== 'nouveau'} onClick={() => { setSelected(c.id); setMode('voir'); setNotice(null) }} className={pill(c.id === selected && mode !== 'nouveau')}>
            {c.title}
          </button>
        ))}
        {isAdmin && (
          <button onClick={() => { setMode('nouveau'); setNotice(null) }} className={pill(mode === 'nouveau')} aria-label="Nouveau concert">+ Concert</button>
        )}
      </div>
      {notice && <div className="mb-3"><Notice kind="ok">{notice}</Notice></div>}

      {mode === 'nouveau' ? (
        <ConcertForm
          submitLabel="Créer le concert"
          onCancel={() => setMode('voir')}
          onSubmit={async (f) => {
            const { data, error } = await supabase.from('concerts').insert({ title: f.title, date: f.date || null, place: f.place || null }).select('id').single()
            if (error) return 'Création impossible.'
            await loadConcerts((data as { id: string }).id)
            setMode('modifier')
            return null
          }}
        />
      ) : !concert ? (
        <EmptyState title="Pas de concert en préparation" />
      ) : mode === 'modifier' ? (
        <div className="flex flex-col gap-4">
          <ConcertForm
            key={concert.id}
            initial={{ title: concert.title, date: concert.date ?? '', place: concert.place ?? '' }}
            submitLabel="Enregistrer"
            onSubmit={async (f) => {
              const { error } = await supabase.from('concerts').update({ title: f.title, date: f.date || null, place: f.place || null }).eq('id', concert.id)
              if (error) return 'Enregistrement impossible.'
              await loadConcerts(concert.id)
              return null
            }}
          />
          <Program
            concert={concert}
            onClosedOrDeleted={async (msg) => {
              setNotice(msg)
              setMode('voir')
              await loadConcerts()
            }}
          />
          <Button variant="secondary" onClick={() => setMode('voir')}>Terminé</Button>
        </div>
      ) : (
        <>
          {program === null ? <Spinner /> : program.length === 0 ? <EmptyState title="Le programme est vide" /> : <SongList songs={program} cueFirst />}
          {isAdmin && (
            <div className="mt-4">
              <Button variant="ghost" onClick={() => { setMode('modifier'); setNotice(null) }}>Modifier ce concert</Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
