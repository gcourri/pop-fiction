import { neverFixed } from '../../lib/pending'
import { formatDate } from '../../lib/format'
import { GREY, MINE, cap, shortDay, type Option, type RehearsalRow } from './shared'

/** Des dates à choisir : noir tant que j'ai à répondre, puis une simple ligne. */
export default function PollCard({ r, options, lead, done, answered, total, onOpen }: { r: RehearsalRow; options: Option[]; lead: boolean; done: boolean; answered: number; total: number; onOpen: () => void }) {
  const n = options.length
  const what = `${n} date${n > 1 ? 's' : ''}`
  if (!lead)
    return (
      <li className="col-span-2 flex items-center justify-between gap-3 rounded-xl bg-card p-3.5">
        <span className="min-w-0">
          <span className="name block text-lg leading-tight">{what} {done ? `proposée${n > 1 ? 's' : ''}` : 'à choisir'}</span>
          <span className="mt-0.5 block text-muted">{neverFixed(options) ? 'Aucune date validée' : done ? `Tu as répondu, ${answered} sur ${total}` : r.deadline ? `avant le ${shortDay(r.deadline)}` : (r.place ?? '')}</span>
        </span>
        <button onClick={onOpen} className={done ? GREY : MINE}>{neverFixed(options) ? 'Voir' : done ? 'Modifier' : 'Répondre'}</button>
      </li>
    )
  return (
    <li className="lead col-span-2 rounded-xl p-3.5 pt-4">
      <h2 className="title text-[2.1rem]!">{what} à choisir{(r.deadline || r.place) && <span className="block text-muted">{r.deadline ? `avant le ${shortDay(r.deadline)}` : r.place}</span>}</h2>
      <button onClick={onOpen} tabIndex={-1} aria-hidden className="mt-4 grid w-full grid-cols-6 gap-1.5">
        {options.slice(0, n > 6 ? 5 : 6).map((o) => (
          <span key={o.id} className="flex h-[52px] flex-col items-center justify-center rounded-md bg-box leading-none">
            <span className="text-[11px] text-muted">{cap(formatDate(o.date, { weekday: 'short' }))}</span>
            <span className="name mt-1 text-lg">{formatDate(o.date, { day: 'numeric' })}</span>
          </span>
        ))}
        {n > 6 && <span className="name flex h-[52px] items-center justify-center rounded-md bg-box">+{n - 5}</span>}
      </button>
      <button onClick={onOpen} className={`${MINE} mt-2.5 min-h-11! w-full text-base!`}>Répondre</button>
    </li>
  )
}

