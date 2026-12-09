import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { formatDuration, parseDuration } from '../../lib/format'
import { Button, Field, Notice } from '../ui'

export interface SongInfo {
  key: string | null
  bpm: number | null
  duration_sec: number | null
  notes: string | null
  lyrics_url: string | null
  lyrics_text: string | null
}

export default function Info({ songId, info, onSaved }: { songId: string; info: SongInfo; onSaved: (i: SongInfo) => void }) {
  const [editing, setEditing] = useState(false)
  const [f, setF] = useState({ key: '', bpm: '', duration: '', notes: '', lyrics_url: '', lyrics_text: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function start() {
    setF({
      key: info.key ?? '',
      bpm: info.bpm ? String(info.bpm) : '',
      duration: formatDuration(info.duration_sec),
      notes: info.notes ?? '',
      lyrics_url: info.lyrics_url ?? '',
      lyrics_text: info.lyrics_text ?? '',
    })
    setError(null)
    setEditing(true)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const duration = f.duration.trim() ? parseDuration(f.duration) : null
    if (f.duration.trim() && (duration === null || duration > 3600)) return setError('Durée illisible : écris par exemple 3:45')
    const bpm = f.bpm.trim() ? Number(f.bpm) : null
    if (bpm !== null && (!Number.isInteger(bpm) || bpm < 20 || bpm > 400)) return setError('Tempo entre 20 et 400.')
    if (f.lyrics_url.trim() && !/^https?:\/\/\S+$/i.test(f.lyrics_url.trim())) return setError('Le lien des paroles doit commencer par https://')
    const next: SongInfo = {
      key: f.key.trim() || null,
      bpm,
      duration_sec: duration,
      notes: f.notes.trim() || null,
      lyrics_url: f.lyrics_url.trim() || null,
      lyrics_text: f.lyrics_text.trim() || null,
    }
    setBusy(true)
    const { error } = await supabase.from('songs').update(next).eq('id', songId)
    setBusy(false)
    if (error) return setError('Enregistrement impossible.')
    onSaved(next)
    setEditing(false)
  }

  const facts = [info.key && `Tonalité ${info.key}`, info.bpm && `${info.bpm} bpm`, info.duration_sec != null && formatDuration(info.duration_sec)].filter(Boolean) as string[]
  const empty = !facts.length && !info.notes && !info.lyrics_url && !info.lyrics_text
  const area = 'w-full rounded-xl border border-line bg-white px-3 py-2 text-base'

  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Infos</h2>
        {!editing && <Button variant="ghost" onClick={start}>{empty ? '+ Ajouter' : 'Modifier'}</Button>}
      </div>
      {editing ? (
        <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-4">
          <div className="grid grid-cols-3 gap-2">
            <Field label="Tonalité" maxLength={20} placeholder="Am" value={f.key} onChange={(e) => setF({ ...f, key: e.target.value })} />
            <Field label="Tempo" inputMode="numeric" placeholder="120" value={f.bpm} onChange={(e) => setF({ ...f, bpm: e.target.value })} />
            <Field label="Durée" placeholder="3:45" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} />
          </div>
          <label className="block">
            <span className="mb-1 block font-medium">Notes (structure, arrangements…)</span>
            <textarea rows={3} maxLength={4000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className={area} />
          </label>
          <Field label="Lien vers les paroles ou accords" type="url" inputMode="url" placeholder="https://…" value={f.lyrics_url} onChange={(e) => setF({ ...f, lyrics_url: e.target.value })} />
          <label className="block">
            <span className="mb-1 block font-medium">Paroles / accords (texte)</span>
            <textarea rows={6} maxLength={20000} value={f.lyrics_text} onChange={(e) => setF({ ...f, lyrics_text: e.target.value })} className={`${area} font-mono text-sm`} />
          </label>
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>Enregistrer</Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>Annuler</Button>
          </div>
        </form>
      ) : empty ? (
        <p className="text-muted">Rien pour l’instant.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {facts.length > 0 && <p className="flex flex-wrap gap-1.5">{facts.map((f) => <span key={f} className="rounded-full bg-accent-soft px-3 py-1 font-semibold text-accent-dark">{f}</span>)}</p>}
          {info.notes && <p className="whitespace-pre-line">{info.notes}</p>}
          {info.lyrics_url && (
            <a href={info.lyrics_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">Paroles / accords ↗</a>
          )}
          {info.lyrics_text && (
            <details className="rounded-xl border border-line bg-card px-4 py-2">
              <summary className="min-h-11 cursor-pointer py-2 font-semibold">Paroles / accords</summary>
              <pre className="overflow-x-auto pb-2 font-mono text-sm whitespace-pre-wrap">{info.lyrics_text}</pre>
            </details>
          )}
        </div>
      )}
    </section>
  )
}
