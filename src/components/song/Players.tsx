import { useState } from 'react'
import { useAuth } from '../../lib/auth'
import { INSTRUMENTS, type Instrument } from '../../lib/instruments'
import { useLineup } from '../../lib/lineup'
import { Dots } from '../MemberDot'
import { PickMembers } from '../Singers'

interface Member { id: string; display_name: string; active: boolean; instruments?: string | null }

/** Qui joue : une colonne par instrument, avec les pastilles (toujours à leur couleur). Le chant se change par tous, le reste par l'admin. */
export default function Players({ songId, members, singers, onSinger, failed }: { songId: string; members: Member[]; singers: string[]; onSinger: (id: string) => void; /** Le dernier changement de chanteur n'a pas été enregistré. */ failed: boolean }) {
  const { isAdmin } = useAuth()
  const { lineup, toggle } = useLineup(songId, members)
  const [editing, setEditing] = useState<Instrument | null>(null)
  const [error, setError] = useState(false)
  if (!lineup) return null
  const active = members.filter((m) => m.active)
  const on = (k: Instrument) => (k === 'voix' ? singers : (lineup.get(k) ?? []))
  const shown = INSTRUMENTS.filter((x) => on(x.key).length > 0)
  return (
    <section className="rounded-xl bg-card p-3.5">
      <div className="mb-2.5 flex items-center justify-between">
        <h2 className="name text-lg leading-tight">Qui joue</h2>
        <button onClick={() => { setEditing(editing ? null : 'voix'); setError(false) }} aria-expanded={Boolean(editing)} className="-my-1.5 min-h-9 text-sm font-semibold text-muted hover:text-ink">{editing ? 'Terminé' : isAdmin ? 'Modifier' : 'Qui chante ?'}</button>
      </div>
      {editing ? (
        <div className="reveal flex flex-col gap-3">
          {isAdmin && (
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Instrument">
              {INSTRUMENTS.map((x) => (
                <button key={x.key} onClick={() => setEditing(x.key)} aria-pressed={editing === x.key} className="min-h-9 rounded-md text-sm font-semibold text-[#0d0d0c]" style={{ background: x.color, boxShadow: editing === x.key ? '0 0 0 2px var(--color-card), 0 0 0 3.5px var(--color-ink)' : undefined }}>{x.label}</button>
              ))}
            </div>
          )}
          <PickMembers members={active} chosen={on(editing)} onToggle={async (id) => (editing === 'voix' ? onSinger(id) : setError(!(await toggle(id, editing))))} />
          {(error || failed) && <p className="text-sm text-red-400" role="alert">Enregistrement impossible. Réessaie.</p>}
        </div>
      ) : shown.length === 0 ? (
        <p className="text-muted">Personne pour l’instant.</p>
      ) : (
        <ul className="flex flex-wrap gap-x-7 gap-y-3">
          {shown.map((x) => <li key={x.key}><span className="mb-1.5 block text-sm text-muted">{x.label}</span><Dots ids={on(x.key)} size={29} /></li>)}
        </ul>
      )}
    </section>
  )
}
