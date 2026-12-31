import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { usePlayer } from '../../lib/player'
import { MAX_SEMITONES, toneLabel, toneWords, transposeKey } from '../../lib/tone'

/** Tonalité du groupe pour ce morceau : chaque membre la règle ici, tout le monde l'entend ainsi. */
export default function ToneRow({ songId, value, songKey, onKey }: { songId: string; value: number; songKey: string | null; onKey: (key: string | null) => void }) {
  const p = usePlayer()
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const n = p.tones.get(songId) ?? value
  const to = transposeKey(songKey, n)
  async function set(v: number) {
    setBusy(true)
    setError(!(await p.saveTone(songId, v)))
    setBusy(false)
  }
  /** Tonalité de l'original, en train d'être écrite ; null : pas ouverte. */
  const [draft, setDraft] = useState<string | null>(null)
  async function saveKey() {
    const key = draft?.trim() || null
    setDraft(null)
    if (draft === null || key === songKey) return
    const { error } = await supabase.from('songs').update({ key }).eq('id', songId)
    setError(Boolean(error))
    if (!error) onKey(key)
  }
  const b = 'flex h-9 w-9 items-center justify-center rounded-md bg-box disabled:opacity-30'
  return (
    <section aria-label="Tonalité du groupe">
      <h2 className="mb-1.5 flex min-h-7 flex-wrap items-center gap-x-1.5 text-muted">
        Tonalité du groupe
        {error ? <span className="text-red-400" role="alert">pas enregistré</span>
          : draft !== null ? (
            <input autoFocus value={draft} maxLength={20} placeholder="Am" aria-label="Tonalité de l’original" autoCapitalize="characters" autoComplete="off"
              onChange={(e) => setDraft(e.target.value)} onBlur={saveKey} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setDraft(null) }}
              className="h-7 w-16 rounded-sm bg-box px-2 text-base text-ink" />
          )
          : <button onClick={() => setDraft(songKey ?? '')} aria-label={songKey ? `Tonalité de l’original : ${songKey}. Modifier` : 'Écrire la tonalité de l’original'} className="flex min-h-7 items-center rounded-sm bg-box px-2 text-ink">{songKey ? (n && to ? `${songKey} → ${to}` : songKey) : '+ Am ?'}</button>}
      </h2>
      <span className="flex items-center gap-1">
        <button className={b} disabled={busy || n <= -MAX_SEMITONES} onClick={() => set(n - 1)} aria-label="Baisser d'un demi-ton pour tous"><Minus className="h-3.5 w-3.5" aria-hidden /></button>
        <span className="w-[4.2rem] text-center leading-none" role="status" aria-label={toneWords(n)}><span className="name block text-lg leading-none tabular-nums">{toneLabel(n)}</span><span className="mt-1 block text-[11px] text-muted">demi-ton{Math.abs(n) > 1 ? 's' : ''}</span></span>
        <button className={b} disabled={busy || n >= MAX_SEMITONES} onClick={() => set(n + 1)} aria-label="Monter d'un demi-ton pour tous"><Plus className="h-3.5 w-3.5" aria-hidden /></button>
      </span>
    </section>
  )
}
