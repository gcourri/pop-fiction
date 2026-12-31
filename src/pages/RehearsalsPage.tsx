import { ChevronDown, Plus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { neverFixed, refreshPending, today } from '../lib/pending'
import { supabase } from '../lib/supabase'
import { useAuth, useMe } from '../lib/auth'
import { threadKey, useThreads } from '../lib/chat'
import { EmptyState, LoadError, Notice, Spinner } from '../components/ui'
import DatePoll from '../components/rehearsal/DatePoll'
import RehearsalForm from '../components/rehearsal/RehearsalForm'
import PollCard from '../components/rehearsal/PollCard'
import RehearsalCard from '../components/rehearsal/RehearsalCard'
import { daysTo, isPast, usualPlace, type Member, type Option, type Presence, type RehearsalRow } from '../components/rehearsal/shared'

const NOBODY = new Map<string, Presence>()

export default function RehearsalsPage() {
  const canEdit = useAuth().can('repetitions')
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const [rehearsals, setRehearsals] = useState<RehearsalRow[] | null>(null)
  const [options, setOptions] = useState<Option[]>([])
  /** Réponses de chacun, par répétition. */
  const [answers, setAnswers] = useState<Map<string, Map<string, Presence>>>(new Map())
  const [members, setMembers] = useState<Member[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [mode, setMode] = useState<'voir' | 'dates' | 'nouvelle' | 'modifier'>('voir')
  /** Ouvrir les dates directement sur « Ajouter une date ». */
  const [adding, setAdding] = useState(false)
  const [showPast, setShowPast] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const threads = useThreads()

  const load = useCallback(async () => {
    const [r, o, a, m] = await Promise.all([
      supabase.from('rehearsals').select('*, rehearsal_songs(song_id, position, songs(id, title, artist))').order('date').order('start_time', { nullsFirst: true }),
      supabase.from('rehearsal_options').select('id, rehearsal_id, date, start_time, end_time, place, option_answers(member_id, answer)').order('date').order('start_time', { nullsFirst: true }),
      supabase.from('rehearsal_attendance').select('rehearsal_id, member_id, presence'),
      supabase.from('profiles').select('id, display_name, active').order('display_name'),
    ])
    // Un échec garde ce qui est affiché, plutôt qu'une page vide.
    const bad = Boolean(r.error || o.error || a.error || m.error)
    setFailed(bad)
    if (bad) return []
    const list = ((r.data ?? []) as unknown as RehearsalRow[]).map((x) => ({ ...x, rehearsal_songs: [...x.rehearsal_songs].sort((a, b) => a.position - b.position) }))
    setRehearsals(list)
    setOptions((o.data ?? []) as unknown as Option[])
    const by = new Map<string, Map<string, Presence>>()
    for (const x of (a.data ?? []) as { rehearsal_id: string; member_id: string; presence: Presence }[]) by.set(x.rehearsal_id, (by.get(x.rehearsal_id) ?? new Map()).set(x.member_id, x.presence))
    setAnswers(by)
    setMembers((m.data ?? []) as Member[])
    return list
  }, [])

  // Un lien partagé (« #/?r=… ») ouvre directement la répétition.
  const linked = params.get('r')
  useEffect(() => {
    load().then((list) => {
      const r = list.find((x) => x.id === linked)
      if (!r) return
      setSelected(r.id)
      if (r.status === 'a_fixer') setMode('dates')
      else if (isPast(r)) setShowPast(true)
    })
  }, [load, linked])

  const reload = async () => {
    await load()
    refreshPending()
  }

  if (!rehearsals) return failed ? <LoadError onRetry={() => void load()} /> : <Spinner />
  const active = members.filter((m) => m.active)
  const optionsOf = (id: string) => options.filter((o) => o.rehearsal_id === id)
  const expired = (r: RehearsalRow) => r.status === 'a_fixer' && neverFixed(optionsOf(r.id))
  const polls = rehearsals.filter((r) => r.status === 'a_fixer' && !expired(r))
  const upcoming = rehearsals.filter((r) => r.status === 'confirmee' && r.date >= today())
  const past = rehearsals.filter((r) => isPast(r) || expired(r)).reverse()
  const current = rehearsals.find((r) => r.id === selected)
  const unread = (id: string) => (threads?.find((t) => t.thread_key === threadKey('repetition', id))?.unread ?? 0) > 0
  /** Il a répondu à toutes les dates proposées. */
  const answered = (id: string, who: string) => optionsOf(id).every((o) => o.option_answers.some((x) => x.member_id === who))
  const waiting = polls.filter((r) => !answered(r.id, me.id))

  // Un seul bloc noir : la répétition du jour, sinon ce qui attend ma réponse, sinon la prochaine.
  const first = upcoming[0]
  const lead = first && daysTo(first.date) === 0 ? first.id : (waiting[0]?.id ?? first?.id)

  const back = () => {
    setMode('voir')
    if (linked) setParams({}, { replace: true })
  }
  const openDates = (id: string, add = false) => {
    setAdding(add)
    setSelected(id)
    setMode('dates')
    window.scrollTo({ top: 0 })
  }
  /** Un seul tableau de dates : la nouvelle s'y ajoute, et la première le crée. */
  const addDate = () => {
    setNotice(null)
    if (polls[0]) openDates(polls[0].id, true)
    else setMode('nouvelle')
  }
  const toggle = (id: string) => {
    setSelected((cur) => (cur === id ? null : id))
    if (linked) setParams({}, { replace: true })
  }
  const card = (r: RehearsalRow, big = false) =>
    r.status === 'a_fixer' ? (
      <PollCard key={r.id} r={r} options={optionsOf(r.id)} lead={r.id === lead} done={answered(r.id, me.id) || expired(r)} answered={active.filter((m) => answered(r.id, m.id)).length} total={active.length} onOpen={() => openDates(r.id)} />
    ) : (
      <RehearsalCard key={r.id} r={r} active={active} answers={answers.get(r.id) ?? NOBODY} lead={r.id === lead} big={big} open={r.id === selected} unread={unread(r.id)} onToggle={() => toggle(r.id)} onEdit={() => { setSelected(r.id); setMode('modifier') }} onChange={reload} />
    )

  if (mode === 'dates' && current?.status === 'a_fixer')
    return <DatePoll key={current.id} r={current} options={optionsOf(current.id)} active={active} unread={unread(current.id)} startAdding={adding} onBack={back} onEdit={() => setMode('modifier')} onChange={reload} onConfirmed={async (n) => { await reload(); setNotice(n > 1 ? `${n} répétitions sont validées.` : 'La répétition est validée.'); setSelected(null); back() }} />

  if (mode === 'nouvelle' || (mode === 'modifier' && current))
    return (
      <div>
        <h1 className="title mb-4">{mode === 'nouvelle' ? 'Proposer une date' : 'Modifier la répétition'}</h1>
        <div className="rounded-xl bg-card p-4">
          {mode === 'nouvelle' ? (
            <RehearsalForm usual={usualPlace(rehearsals)} onCancel={back} onSaved={async (id) => { await reload(); openDates(id, true) }} />
          ) : (
            <RehearsalForm
              initial={current}
              onCancel={() => (current!.status === 'a_fixer' ? setMode('dates') : back())}
              onSaved={async () => { await reload(); if (current!.status === 'a_fixer') setMode('dates'); else back() }}
              onDeleted={async () => { back(); setNotice('Répétition supprimée.'); setSelected(null); await reload() }}
            />
          )}
        </div>
      </div>
    )

  const leading = rehearsals.find((r) => r.id === lead)
  return (
    <div>
      <h1 className="sr-only">Répétitions</h1>
      {notice && <div className="mb-3"><Notice kind="ok">{notice}</Notice></div>}
      {!leading && polls.length === 0 ? (
        <EmptyState title="Pas de répétition prévue" text={canEdit ? 'Propose une première date : tu pourras en ajouter d’autres à côté.' : 'La prochaine date apparaîtra ici.'} />
      ) : (
        <ul className="stagger grid grid-cols-2 gap-2">
          {leading && card(leading, true)}
          {first && first.id !== lead && card(first, true)}
          {polls.filter((r) => r.id !== lead).map((r) => card(r))}
          {upcoming.slice(1).map((r) => card(r))}
        </ul>
      )}
      {canEdit && (
        <button onClick={addDate} className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-card text-sm font-semibold">
          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden /> Proposer une date
        </button>
      )}
      {past.length > 0 && (
        <section className="mt-6">
          <button onClick={() => setShowPast(!showPast)} aria-expanded={showPast} className="flex min-h-9 items-center gap-1.5 px-0.5 font-semibold text-muted hover:text-ink">
            Répétitions passées ({past.length}) <ChevronDown className={`h-4 w-4 transition-transform duration-500 ${showPast ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {showPast && <ul className="stagger mt-2 grid grid-cols-2 gap-2">{past.map((r) => card(r))}</ul>}
        </section>
      )}
    </div>
  )
}

