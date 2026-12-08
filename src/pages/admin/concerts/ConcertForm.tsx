import { useState, type FormEvent } from 'react'
import { Button, Field, Notice } from '../../../components/ui'

export interface ConcertFields { title: string; date: string; place: string }

export default function ConcertForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: ConcertFields
  submitLabel: string
  onSubmit: (f: ConcertFields) => Promise<string | null>
  onCancel?: () => void
}) {
  const [f, setF] = useState<ConcertFields>(initial ?? { title: '', date: '', place: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(await onSubmit({ title: f.title.trim(), date: f.date, place: f.place.trim() }))
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Nom du concert" required maxLength={200} placeholder="ex. Fête de la musique" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      <Field label="Date (facultatif)" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      <Field label="Lieu (facultatif)" maxLength={200} value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} />
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{busy ? 'Enregistrement…' : submitLabel}</Button>
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Annuler</Button>}
      </div>
    </form>
  )
}
