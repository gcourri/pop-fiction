import { Check, ChevronLeft, MessageCircle, Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useRpc } from '../../lib/rpc'
import { useAuth, useMe } from '../../lib/auth'
import { formatDate } from '../../lib/format'
import { threadKey } from '../../lib/chat'
import { Button, Field, Notice } from '../ui'
import Answers, { type Answer } from '../Answers'
import Tools from './Tools'
import { GREY, cap, hours, longDay, shortDay, type Member, type Option, type RehearsalRow } from './shared'

const MAX_DATES = 30

/** Les dates proposées, une par ligne. Une journée devient noire quand tout le monde vient. L'admin en retient une ou plusieurs. */
export default function DatePoll({ r, options, active, unread, startAdding, onBack, onEdit, onChange, onConfirmed }: {
  r: RehearsalRow
  options: Option[]
  active: Member[]
  unread: boolean
  startAdding: boolean
  onBack: () => void
  onEdit: () => void
  onChange: () => Promise<void>
  onConfirmed: (n: number) => void
}) {
  const canEdit = useAuth().can('repetitions')
  const me = useMe()
  const navigate = useNavigate()
  const { busy, error, rpc } = useRpc()
  /** Date dont les actions (discuter, retirer) sont ouvertes. */
  const [more, setMore] = useState<string | null>(null)
  /** L'admin coche les dates à garder. */
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [nd, setNd] = useState({ date: '', place: r.place ?? '' })
  const [adding, setAdding] = useState(startAdding)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (adding) form.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [adding])
  /** La date qu'on vient d'ajouter : la page glisse jusqu'à elle. */
  const seen = useRef(new Set(options.map((o) => o.id)))
  useEffect(() => {
    const added = options.find((o) => !seen.current.has(o.id))
    seen.current = new Set(options.map((o) => o.id))
    if (added) document.getElementById(`d-${added.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [options])
  /** Mes réponses, affichées dès le toucher sans attendre le serveur. */
  const [quick, setQuick] = useState<Map<string, Answer | null>>(new Map())
  useEffect(() => setQuick(new Map()), [options])

  const answerOf = (o: Option, id: string): Answer | undefined => {
    if (id === me.id && quick.has(o.id)) return quick.get(o.id) ?? undefined
    return o.option_answers.find((x) => x.member_id === id)?.answer
  }
  const everyone = (o: Option) => active.length > 0 && active.every((m) => answerOf(o, m.id) === 'oui')
  const chosen = options.filter((o) => picked?.has(o.id))

  async function answer(o: Option, a: Answer | null) {
    setQuick((q) => new Map(q).set(o.id, a))
    if (await rpc('answer_option', { p_option: o.id, p_answer: a })) await onChange()
    else setQuick((q) => { const n = new Map(q); n.delete(o.id); return n })
  }
  async function add(e: FormEvent) {
    e.preventDefault()
    if (!nd.date) return
    if (await rpc('add_rehearsal_option', { p_rehearsal: r.id, p_date: nd.date, p_start: options[0]?.start_time ?? null, p_end: options[0]?.end_time ?? null, p_place: nd.place.trim() && nd.place.trim() !== r.place ? nd.place : null })) {
      setNd({ date: '', place: r.place ?? '' })
      await onChange()
    }
  }
  async function validate() {
    const list = chosen.map((o) => `• ${longDay(o.date)}${o.place ?? r.place ? `, ${o.place ?? r.place}` : ''}`).join('\n')
    if (!confirm(`${chosen.length > 1 ? `Valider ces ${chosen.length} répétitions` : 'Valider cette répétition'} ?\n\n${list}\n\nLes autres dates disparaissent. Les réponses sont reprises.`)) return
    if (await rpc('confirm_rehearsal_options', { p_options: chosen.map((o) => o.id) })) onConfirmed(chosen.length)
  }
  const pick = (id: string) => {
    const n = new Set(picked)
    if (!n.delete(id)) n.add(id)
    setPicked(n)
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <button onClick={onBack} className="-ml-1 inline-flex min-h-10 items-center gap-1"><ChevronLeft className="h-[18px] w-[18px]" aria-hidden /> Répétitions</button>
        <Tools id={r.id} unread={unread} onEdit={canEdit ? onEdit : undefined} />
      </div>
      <div className="mt-1 mb-3.5 flex items-end justify-between gap-3">
        <h1 className="title text-[2rem]!">Quelles dates te vont&nbsp;?</h1>
        <p className="shrink-0 text-right text-muted">
          {r.deadline && <span className="block">avant le {shortDay(r.deadline)}</span>}
        </p>
      </div>
      {error && <div className="mb-2"><Notice kind="error">{error}</Notice></div>}
      <ul className="stagger flex flex-col gap-1.5">
        {options.map((o) => {
          const where = [o.place ?? r.place, hours(o)].filter(Boolean).join(', ')
          const on = picked?.has(o.id)
          return (
            <li key={o.id} id={`d-${o.id}`} className={`rounded-xl p-2 transition-colors duration-500 ${everyone(o) ? 'lead' : 'bg-card'}`}>
              <div className="flex items-stretch gap-1.5">
                <button
                  onClick={() => (picked ? pick(o.id) : setMore(more === o.id ? null : o.id))}
                  {...(picked ? { role: 'checkbox', 'aria-checked': Boolean(on), 'aria-label': `Garder le ${longDay(o.date)}` } : { 'aria-expanded': more === o.id, 'aria-label': `${longDay(o.date)}, options` })}
                  className={`flex w-[62px] shrink-0 flex-col justify-center rounded-lg pl-1.5 text-left leading-none ${on ? 'bg-ink text-paper' : ''}`}
                >
                  <span className="flex items-center justify-between pr-2 text-sm">{cap(formatDate(o.date, { weekday: 'short' }))}{on && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />}</span>
                  <span className="name mt-1 text-2xl leading-none">{formatDate(o.date, { day: 'numeric' })}</span>
                  <span className={`mt-1 text-xs ${on ? '' : 'text-muted'}`}>{formatDate(o.date, { month: 'short' })}</span>
                </button>
                <Answers compact members={active} of={(id) => answerOf(o, id)} busy={busy} onAnswer={(a) => answer(o, a)} about={longDay(o.date)} />
              </div>
              {where && <p className="truncate px-1.5 pt-1.5 text-xs text-muted">{where}</p>}
              {more === o.id && !picked && (
                <div className="reveal flex gap-1.5 pt-2">
                  <button onClick={() => navigate(`/discussions/${threadKey('repetition', r.id)}`, { state: { draft: `${longDay(o.date)} : ` } })} className={`${GREY} gap-2`}><MessageCircle className="h-4 w-4" strokeWidth={1.8} aria-hidden /> En discuter</button>
                  {canEdit && options.length > 1 && (
                    <button disabled={busy} onClick={async () => { if (confirm(`Retirer le ${longDay(o.date)} ?`) && (await rpc('remove_rehearsal_option', { p_option: o.id }))) await onChange() }} className={`${GREY} gap-2 text-red-400!`}><Trash2 className="h-4 w-4" strokeWidth={1.8} aria-hidden /> Retirer</button>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {canEdit && (picked ? (
        <div className="reveal mt-3 flex items-center gap-2">
          <Button disabled={busy || !chosen.length} onClick={validate} className="min-h-11 flex-1">{chosen.length > 1 ? `Valider ${chosen.length} dates` : chosen.length === 1 ? `Valider ${formatDate(chosen[0]!.date, { weekday: 'long', day: 'numeric' })}` : 'Touche les dates à garder'}</Button>
          <Button variant="ghost" onClick={() => setPicked(null)}>Annuler</Button>
        </div>
      ) : (
        <div className="mt-3 flex gap-2">
          {options.length < MAX_DATES && <button onClick={() => setAdding(!adding)} aria-expanded={adding} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md bg-card text-sm font-semibold"><Plus className="h-4 w-4" strokeWidth={2} aria-hidden /> Ajouter une date</button>}
          <button onClick={() => { setAdding(false); setMore(null); setPicked(new Set()) }} className="min-h-11 flex-1 rounded-md bg-card text-sm font-semibold">Valider des dates</button>
        </div>
      ))}
      {canEdit && adding && !picked && options.length < MAX_DATES && (
        <form ref={form} onSubmit={add} className="reveal mt-2 grid grid-cols-[1fr_1fr_auto] items-end gap-2 rounded-xl bg-card p-3">
          <Field label="Nouvelle date" type="date" required value={nd.date} onChange={(e) => setNd({ ...nd, date: e.target.value })} />
          <Field label="Lieu" maxLength={200} value={nd.place} onChange={(e) => setNd({ ...nd, place: e.target.value })} />
          <button type="submit" disabled={busy} className="flex h-9 w-9 items-center justify-center rounded-md bg-ink text-paper" aria-label="Ajouter cette date"><Plus className="h-4 w-4" aria-hidden /></button>
        </form>
      )}
    </div>
  )
}

