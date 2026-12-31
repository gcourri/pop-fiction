import { ChevronRight, Pencil, Plus } from 'lucide-react'
import { formatDate } from '../lib/format'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Button, EmptyState, LoadError, Notice, Spinner } from '../components/ui'
import Singers from '../components/Singers'
import { useSingers } from '../lib/singers'
import SongList, { type ListSong } from '../components/SongList'
import ConcertForm from './admin/concerts/ConcertForm'
import Program from './admin/concerts/Program'
import type { Concert } from '../lib/types'

type ProgramSong = ListSong & { duration_sec?: number | null }

export default function ConcertPage() {
  const canEdit = useAuth().can('concerts')
  const [concerts, setConcerts] = useState<Concert[] | undefined>(undefined)
  const [selected, setSelected] = useState<string | null>(null)
  const [program, setProgram] = useState<ProgramSong[] | null>(null)
  const [members, setMembers] = useState<{ id: string; display_name: string }[]>([])
  const { singers, toggle, failed: singerFailed } = useSingers((program ?? []).map((s) => s.id))
  const [mode, setMode] = useState<'voir' | 'modifier' | 'nouveau'>('voir')
  const [problem, setProblem] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [failed, setFailed] = useState(false)
  const loadConcerts = useCallback(async (select?: string) => {
    const { data, error } = await supabase.from('concerts').select('*').eq('status', 'en_preparation').order('date', { ascending: true, nullsFirst: false })
    setFailed(Boolean(error))
    if (error) return
    const list = (data ?? []) as Concert[]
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
      .select('position, songs(id, title, artist, duration_sec)')
      .eq('concert_id', selected)
      .order('position')
      .then(({ data, error }) => { if (error) setProblem('Le programme n’a pas pu se charger. Vérifie ta connexion.'); setProgram(((data ?? []) as unknown as { songs: ProgramSong }[]).map((r) => r.songs)) })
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

  if (concerts === undefined) return failed ? <LoadError onRetry={() => void loadConcerts()} /> : <Spinner />
  const concert = concerts.find((c) => c.id === selected)
  const day = (d: string | null) => (d ? formatDate(d, { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase()) : 'Date à fixer')

  const minutes = Math.round((program ?? []).reduce((t, x) => t + (x.duration_sec ?? 0), 0) / 60)

  return (
    <div>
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
        <EmptyState title="Pas de concert en préparation" action={canEdit ? <Button onClick={() => setMode('nouveau')}>Ajouter un concert</Button> : undefined} />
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
          <div className="lead flex min-h-[150px] flex-col justify-between gap-5 rounded-xl p-3.5 pt-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="title">{concert.title}</h2>
              {canEdit && <button onClick={() => { setMode('modifier'); setNotice(null) }} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-box" aria-label="Modifier ce concert" title="Modifier ce concert"><Pencil className="h-4 w-4" strokeWidth={1.8} aria-hidden /></button>}
            </div>
            <div className="flex items-end justify-between gap-3">
              <p>{day(concert.date)}<span className="block text-muted">{concert.place}</span></p>
              {program && program.length > 0 && <p className="shrink-0 text-right text-muted">{program.length} morceau{program.length > 1 ? 'x' : ''}{minutes > 0 && `, ${minutes} min`}</p>}
            </div>
          </div>
          <div className="mt-5 mb-2 flex items-baseline justify-between px-1">
            <h3 className="kicker-label">Programme</h3>
            {program && program.length > 0 && <span className="text-muted">Au chant</span>}
          </div>
          {program === null ? <Spinner /> : program.length === 0 ? <EmptyState title="Le programme est vide" /> : <SongList
            songs={program}
            cueFirst
            numbered
            onReorder={canEdit && program.length > 1 ? reorder : undefined}
            aside={(id) => singers && <Singers title={program.find((s) => s.id === id)!.title} ids={singers.get(id) ?? []} members={members} onToggle={(m) => toggle(id, m)} />}
          />}
          {(problem || singerFailed) && <div className="mt-3"><Notice kind="error">{problem ?? 'Chanteur non enregistré. Réessaie.'}</Notice></div>}
          {(concerts.length > 1 || canEdit) && (
            <ul className="mt-2 flex flex-col gap-2">
              {concerts.filter((c) => c.id !== concert.id).map((c) => (
                <li key={c.id}>
                  <button onClick={() => { setSelected(c.id); setNotice(null); window.scrollTo({ top: 0, behavior: 'smooth' }) }} className="flex w-full items-center justify-between gap-3 rounded-xl bg-card p-3.5 text-left">
                    <span className="min-w-0"><span className="name block truncate text-lg leading-tight">{c.title}</span><span className="block text-muted">{day(c.date)}</span></span>
                    <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
                  </button>
                </li>
              ))}
              {canEdit && <li><button onClick={() => { setMode('nouveau'); setNotice(null) }} className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-card text-sm font-semibold"><Plus className="h-4 w-4" strokeWidth={2} aria-hidden /> Ajouter un concert</button></li>}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
