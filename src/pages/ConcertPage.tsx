import { formatDate } from '../lib/format'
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
  const gig = (on: boolean) =>
    `flex min-h-[76px] min-w-[44%] flex-1 shrink-0 flex-col justify-center gap-1 rounded-[20px] border px-3.5 py-3 text-left transition-colors duration-500 ${
      on ? 'border-transparent bg-white/[0.06] outline-[1.5px] outline-rec outline-offset-[3px] outline-solid' : 'glass hover:border-outline/40'
    }`
  const day = (d: string | null) => (d ? formatDate(d, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/^./, (c) => c.toUpperCase()) : 'Date à fixer')

  return (
    <div>
      <div className="kicker-label px-0.5 pt-2">Prochaines dates</div>
      <div className="-mx-4 mt-2.5 flex gap-3 overflow-x-auto px-4 py-1.5" role="tablist" aria-label="Concerts à venir">
        {concerts.map((c) => {
          const on = c.id === selected && mode !== 'nouveau'
          return (
            <button key={c.id} role="tab" aria-selected={on} onClick={() => { setSelected(c.id); setMode('voir'); setNotice(null) }} className={gig(on)}>
              <b className="font-display text-base leading-tight font-semibold">{c.title}</b>
              <span className={`text-base ${on ? 'text-ink' : 'text-muted'}`}>{day(c.date)}</span>
            </button>
          )
        })}
        {isAdmin && (
          <button onClick={() => { setMode('nouveau'); setNotice(null) }} className={`${gig(mode === 'nouveau')} !min-w-[76px] !flex-none items-center text-2xl`} aria-label="Nouveau concert">+</button>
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
          <div className="flex items-baseline justify-between px-0.5 pt-5 pb-2.5">
            <h2 className="font-display text-xl font-semibold">Programme</h2>
            {program && program.length > 0 && <span className="text-base text-muted">{program.length} morceau{program.length > 1 ? 'x' : ''}</span>}
          </div>
          {program === null ? <Spinner /> : program.length === 0 ? <EmptyState title="Le programme est vide" /> : <SongList songs={program} cueFirst numbered />}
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
