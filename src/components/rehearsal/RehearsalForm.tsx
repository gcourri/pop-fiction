import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import type { Rehearsal } from '../../lib/types'
import { Button, Field, Notice } from '../ui'

/** Créer ou modifier une répétition (admin) : une date, ou plusieurs dates à choisir ensemble. */
export default function RehearsalForm({ initial, usual = '', onSaved, onCancel, onDeleted }: { initial?: Rehearsal; /** Le lieu habituel, déjà rempli. */ usual?: string; onSaved: (id: string) => void; onCancel: () => void; onDeleted?: () => void }) {
  const { isAdmin } = useAuth()
  const fixing = initial?.status === 'a_fixer'
  const [f, setF] = useState({
    date: initial?.date ?? '',
    start: initial?.start_time?.slice(0, 5) ?? '20:00',
    end: initial?.end_time?.slice(0, 5) ?? '23:00',
    place: initial ? (initial.place ?? '') : usual,
    deadline: initial?.deadline ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!fixing && f.start && f.end && f.end <= f.start) return setError('L’heure de fin doit être après l’heure de début.')
    if (!initial) {
      setBusy(true)
      const { data, error } = await supabase.rpc('propose_rehearsal', { p_place: f.place, p_note: '', p_deadline: f.deadline || null, p_options: [{ date: f.date, start: f.start, end: f.end }] })
      setBusy(false)
      if (error) return setError(error.message)
      return onSaved(data as string)
    }
    setBusy(true)
    const row: Partial<Rehearsal> = fixing
      ? { place: f.place.trim() || null, deadline: f.deadline || null }
      : { date: f.date, start_time: f.start || null, end_time: f.end || null, place: f.place.trim() || null }
    const res = await supabase.from('rehearsals').update(row).eq('id', initial.id).select('id').single()
    setBusy(false)
    if (res.error) return setError('Enregistrement impossible.')
    onSaved(initial.id)
  }
  async function remove() {
    if (!initial || !confirm('Supprimer cette répétition ?\n\nSon programme, les réponses et la discussion sont effacés.')) return
    setBusy(true)
    const { error } = await supabase.from('rehearsals').delete().eq('id', initial.id)
    setBusy(false)
    if (error) return setError('Suppression impossible.')
    onDeleted?.()
  }
  const deadline = <Field label="Répondre avant le (facultatif)" type="date" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} />

  return (
    <form onSubmit={submit} className="reveal flex flex-col gap-4">
      {fixing ? (
        <>
          <p className="text-sm text-muted">Les dates proposées se changent directement dans la répétition.</p>
          {deadline}
        </>
      ) : (
        <>
          <Field label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Début" type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
            <Field label="Fin" type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
          </div>
          {initial && <p className="-mt-2 text-xs text-muted">Changer la date ou l’heure remet les réponses à zéro, et la case le signale au groupe.</p>}
        </>
      )}
      <Field label="Lieu (facultatif)" maxLength={200} placeholder="ex. Studio du Moulin" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} />
      {!initial && deadline}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>{busy ? 'Enregistrement…' : initial ? 'Enregistrer' : 'Proposer cette date'}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Annuler</Button>
        {!initial && <span className="self-center text-sm text-muted">Tu ajouteras les autres ensuite.</span>}
        {isAdmin && initial && <Button type="button" variant="danger" disabled={busy} onClick={remove}>Supprimer</Button>}
      </div>
    </form>
  )
}
