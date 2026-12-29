import { formatDate } from '../lib/format'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Button, EmptyState, Notice, Spinner } from '../components/ui'
import Singers from '../components/Singers'
import { useSingers } from '../lib/singers'
import SongList, { type ListSong } from '../components/SongList'
import ConcertForm from './admin/concerts/ConcertForm'
import Program from './admin/concerts/Program'
import type { ConcertRow } from './admin/concerts/shared'

export default function ConcertPage() {
  const { isAdmin } = useAuth()
  const [concerts, setConcerts] = useState<ConcertRow[] | undefined>(undefined)
  const [selected, setSelected] = useState<string | null>(null)
  const [program, setProgram] = useState<ListSong[] | null>(null)
  const [members, setMembers] = useState<{ id: string; display_name: string }[]>([])
  const { singers, toggle } = useSingers((program ?? []).map((s) => s.id))
  const [mode, setMode] = useState<'voir' | 'modifier' | 'nouveau'>('voir')
  const [problem, setProblem] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const loadConcerts = useCallback(async (select?: string) => {
    const { data } = await supabase.from('concerts').select('*').eq('status', 'en_preparation').order('date', { ascending: true, nullsFirst: false })
    const list = (data ?? []) as ConcertRow[]
    setConcerts(list)
    setSelected((cur) => (select && list.some((c) => c.id === select) ? select : list.some((c) => c.id === cur) ? cur : (list[0]?.id ?? null)))
  }, [])
  useEffect(() => {
    loadConcerts()
    supabase.from('profiles').select('id, display_name').eq('active', true).order('display_name').then(({ data }) => setMembers((data ?? []) as typeof members))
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

  async function reorder(ids: string[]) {
    const before = program!
    setProgram(ids.map((id) => before.find((s) => s.id === id)!))
    setProblem(null)
    const { error } = await supabase.rpc('concert_reorder', { p_concert: selected, p_songs: ids })
    if (!error) return
    setProgram(before)
    setProblem('L’ordre n’a pas été enregistré. Réessaie.')
  }

  if (concerts === undefined) return <Spinner />
  const concert = concerts.find((c) => c.id === selected)
  const gig = (on: boolean) =>
    `flex min-w-[44%] flex-1 shrink-0 flex-col justify-center gap-0.5 rounded-sm border px-3 py-2.5 text-left transition-colors duration-500 ${
      on ? 'border-ink/70 bg-white/[0.04]' : 'border-line hover:border-muted/60'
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
              <b className="font-display text-sm leading-tight font-medium">{c.title}</b>
              <span className={`text-sm ${on ? 'text-ink/80' : 'text-muted'}`}>{day(c.date)}</span>
            </button>
          )
        })}
        {isAdmin && (
          <button onClick={() => { setMode('nouveau'); setNotice(null) }} className={`${gig(mode === 'nouveau')} !min-w-[76px] !flex-none items-center text-xl`} aria-label="Nouveau concert">+</button>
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
            <h2 className="font-display text-lg font-semibold">Programme</h2>
            {program && program.length > 0 && <span className="text-base text-muted">{program.length} morceau{program.length > 1 ? 'x' : ''}</span>}
          </div>
          {program === null ? <Spinner /> : program.length === 0 ? <EmptyState title="Le programme est vide" /> : <SongList
            songs={program}
            cueFirst
            numbered
            onReorder={isAdmin && program.length > 1 ? reorder : undefined}
            aside={(id) => singers && <Singers title={program.find((s) => s.id === id)!.title} ids={singers.get(id) ?? []} members={members} onToggle={(m) => toggle(id, m)} />}
          />}
          {problem && <div className="mt-3"><Notice kind="error">{problem}</Notice></div>}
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
