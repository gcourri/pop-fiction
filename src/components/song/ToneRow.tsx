import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { usePlayer } from '../../lib/player'
import { MAX_SEMITONES, toneLabel, transposeKey } from '../../lib/tone'

/** Tonalité du groupe pour ce morceau : chaque membre la règle ici, tout le monde l'entend ainsi. */
export default function ToneRow({ songId, value, songKey }: { songId: string; value: number; songKey: string | null }) {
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
  const b = 'ov flex h-7 w-7 items-center justify-center rounded-sm bg-white/[0.08] disabled:opacity-30'
  return (
    <section className="flex items-center gap-2" aria-label="Tonalité du groupe">
      <h2 className="text-sm font-semibold text-muted">Ton du groupe</h2>
      <span className="flex items-center gap-1">
        <button className={b} disabled={busy || n <= -MAX_SEMITONES} onClick={() => set(n - 1)} aria-label="Baisser d'un demi-ton pour tous"><Minus className="h-3 w-3" aria-hidden /></button>
        <span className={`w-7 text-center font-display text-sm font-semibold tabular-nums ${n ? 'text-accent' : ''}`}>{toneLabel(n)}</span>
        <button className={b} disabled={busy || n >= MAX_SEMITONES} onClick={() => set(n + 1)} aria-label="Monter d'un demi-ton pour tous"><Plus className="h-3 w-3" aria-hidden /></button>
      </span>
      <span className="text-xs text-muted" role="status">{error ? 'Enregistrement impossible' : n && to ? `${songKey} → ${to}` : n ? '' : (songKey ?? 'original')}</span>
    </section>
  )
}
