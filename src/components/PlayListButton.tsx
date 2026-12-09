import { useState } from 'react'
import { buildQueue, usePlayer } from '../lib/player'
import { Button } from './ui'

/** Lance la lecture d'une liste de morceaux (programme, bibliothèque…). */
export default function PlayListButton({
  songs,
  label = '▶ Tout lire',
  variant = 'secondary',
}: {
  songs: { id: string; title: string; artist: string }[]
  label?: string
  variant?: 'primary' | 'secondary'
}) {
  const { playQueue } = usePlayer()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  async function play() {
    setBusy(true)
    setNote(null)
    const { items, skipped } = await buildQueue(songs)
    setBusy(false)
    if (!items.length) return setNote('Aucun de ces morceaux n’a encore d’audio ou de vidéo YouTube.')
    playQueue(items)
    if (skipped) setNote(`${skipped} morceau${skipped > 1 ? 'x' : ''} sans audio ni vidéo YouTube ${skipped > 1 ? 'sont ignorés' : 'est ignoré'}.`)
  }

  if (!songs.length) return null
  return (
    <div>
      <Button variant={variant} disabled={busy} onClick={play}>{busy ? 'Préparation…' : label}</Button>
      {note && <p className="mt-1 text-sm text-muted">{note}</p>}
    </div>
  )
}
