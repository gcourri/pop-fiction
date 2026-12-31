import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { Button, Notice } from '../ui'

/** Paroles et accords du morceau : une seule case, où l'on colle le texte. */
export default function SongLyrics({ songId, text, onSaved }: { songId: string; text: string | null; onSaved: (text: string | null) => void }) {
  const [draft, setDraft] = useState<string | null>(text ? null : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    // Les espaces du début placent les accords : on n'enlève que les lignes vides.
    const next = (draft ?? '').replace(/^(?:[^\S\n]*\n)+/, '').trimEnd() || null
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('songs').update({ lyrics_text: next }).eq('id', songId)
    setBusy(false)
    if (error) return setError('Enregistrement impossible.')
    onSaved(next)
    setDraft(next ? null : '')
  }

  if (draft === null)
    return (
      <section>
        <Button variant="secondary" className="mb-4" onClick={() => setDraft(text ?? '')}>Modifier</Button>
        <pre className="font-mono text-sm whitespace-pre-wrap">{text}</pre>
      </section>
    )
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <textarea
        aria-label="Paroles et accords"
        placeholder="Colle ici les paroles, avec les accords si tu les as."
        maxLength={20000}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        className="h-[46vh] w-full resize-none rounded-md bg-field p-3.5 font-mono text-base placeholder:font-sans lg:text-sm"
      />
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || (!text && !draft.trim())}>Enregistrer</Button>
        {text && <Button type="button" variant="ghost" onClick={() => { setDraft(null); setError(null) }}>Annuler</Button>}
      </div>
    </form>
  )
}
