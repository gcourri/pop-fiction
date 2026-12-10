import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { formatDuration } from '../../../lib/format'
import { STATUS_LABEL, type SongStatus } from '../../../lib/types'
import { Button, Notice, Spinner } from '../../../components/ui'
import type { ConcertRow } from './shared'

interface ProgSong { song_id: string; position: number; songs: { id: string; title: string; artist: string; duration_sec: number | null } }
interface Candidate { id: string; title: string; artist: string; status: SongStatus }

export default function Program({ concert, onClosedOrDeleted }: { concert: ConcertRow; onClosedOrDeleted: (msg: string) => void }) {
  const [program, setProgram] = useState<ProgSong[] | null>(null)
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [adding, setAdding] = useState(false)
  const [closing, setClosing] = useState(false)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('concert_songs').select('song_id, position, songs(id, title, artist, duration_sec)').eq('concert_id', concert.id).order('position')
    const prog = (data ?? []) as unknown as ProgSong[]
    const ids = prog.map((p) => p.song_id)
    const c = await supabase.from('songs').select('id, title, artist, status').in('status', ['valide', 'au_travail', 'archive']).or(`veto_until.is.null,veto_until.lt.${new Date().toISOString()}`).order('title')
    setCandidates(((c.data ?? []) as Candidate[]).filter((s) => !ids.includes(s.id)))
    setProgram(prog)
  }, [concert.id])
  useEffect(() => {
    load()
  }, [load])

  async function rpc(fn: string, args: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) {
      setError(error.message)
      return false
    }
    return true
  }

  async function move(i: number, dir: -1 | 1) {
    if (!program) return
    const order = program.map((p) => p.song_id)
    const j = i + dir
    if (j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j]!, order[i]!]
    if (await rpc('concert_reorder', { p_concert: concert.id, p_songs: order })) load()
  }

  async function add(s: Candidate) {
    if (await rpc('concert_add_song', { p_concert: concert.id, p_song: s.id })) {
      load()
    }
  }

  async function remove(p: ProgSong) {
    if (!confirm(`Retirer « ${p.songs.title} » du programme ?\n\n`)) return
    if (await rpc('concert_remove_song', { p_concert: concert.id, p_song: p.song_id })) load()
  }

  async function remove_concert() {
    if (!confirm(`Supprimer le concert « ${concert.title} » ?\n\n`)) return
    if (await rpc('concert_delete', { p_concert: concert.id })) onClosedOrDeleted(`Concert « ${concert.title} » supprimé.`)
  }

  if (!program) return <Spinner />
  const totalSec = program.reduce((t, p) => t + (p.songs.duration_sec ?? 0), 0)
  const needle = search.trim().toLowerCase()
  const shownCandidates = candidates.filter((c) => !needle || `${c.title} ${c.artist}`.toLowerCase().includes(needle)).slice(0, 30)

  return (
    <div className="flex flex-col gap-4 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">
          Programme · {program.length} morceau{program.length > 1 ? 'x' : ''}
          {totalSec > 0 && <span className="font-normal text-muted"> · {formatDuration(totalSec)}</span>}
        </h3>
        {!adding && <Button variant="secondary" onClick={() => setAdding(true)}>+ Ajouter un morceau</Button>}
      </div>
      {error && <Notice kind="error">{error}</Notice>}

      {adding && (
        <div className="rounded-xl border border-outline bg-paper p-3">
          <div className="mb-2 flex items-center gap-2">
            <input
              type="search"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Chercher un morceau"
              aria-label="Chercher un morceau"
              className="min-h-11 flex-1 rounded-xl border border-line bg-field px-3 text-base"
            />
            <Button variant="ghost" onClick={() => { setAdding(false); setSearch('') }}>Fermer</Button>
          </div>
          {shownCandidates.length === 0 ? (
            <p className="px-1 py-3 text-muted">{candidates.length === 0 ? 'Aucun morceau disponible : les morceaux validés par le vote arrivent ici.' : 'Aucun morceau ne correspond.'}</p>
          ) : (
            <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
              {shownCandidates.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 rounded-lg bg-card px-3 py-1">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{c.title}</span>
                    <span className="text-sm text-muted">{c.artist}{c.status !== 'valide' && ` · ${STATUS_LABEL[c.status]}`}</span>
                  </span>
                  <Button variant="ghost" disabled={busy} onClick={() => add(c)}>Ajouter</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {program.length === 0 ? (
        <p className="text-muted">Le programme est vide.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {program.map((p, i) => (
            <li key={p.song_id} className="flex items-center gap-1 rounded-xl border border-line bg-card px-2 py-1">
              <span className="w-6 shrink-0 text-center font-semibold text-muted">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate">
                <span className="font-semibold">{p.songs.title}</span>
                {p.songs.artist && <span className="text-muted"> — {p.songs.artist}</span>}
              </span>
              <button aria-label="Monter" disabled={busy || i === 0} onClick={() => move(i, -1)} className="min-h-11 min-w-11 rounded-lg text-xl hover:bg-accent-soft disabled:opacity-30">↑</button>
              <button aria-label="Descendre" disabled={busy || i === program.length - 1} onClick={() => move(i, 1)} className="min-h-11 min-w-11 rounded-lg text-xl hover:bg-accent-soft disabled:opacity-30">↓</button>
              <button aria-label={`Retirer ${p.songs.title}`} disabled={busy} onClick={() => remove(p)} className="min-h-11 min-w-11 rounded-lg text-red-400 hover:bg-red-950/50 disabled:opacity-30">✕</button>
            </li>
          ))}
        </ol>
      )}

      <div className="border-t border-line pt-4">
        {closing ? (
          <CloseConcert concert={concert} program={program} onCancel={() => setClosing(false)} onClosed={onClosedOrDeleted} />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setClosing(true)}>Le concert a eu lieu : clôturer</Button>
            <Button variant="danger" disabled={busy} onClick={remove_concert}>Supprimer le concert</Button>
          </div>
        )}
      </div>
    </div>
  )
}

function CloseConcert({ concert, program, onCancel, onClosed }: { concert: ConcertRow; program: ProgSong[]; onCancel: () => void; onClosed: (msg: string) => void }) {
  const [archive, setArchive] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function close() {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('concert_close', { p_concert: concert.id, p_archive: [...archive] })
    setBusy(false)
    if (error) return setError(error.message)
    onClosed(`« ${concert.title} » est clôturé. Tu peux maintenant ajouter les vidéos dans « Concerts passés ».`)
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="font-semibold">Clôturer « {concert.title} »</p>
      <p className="text-muted">Coche les morceaux à archiver. Les autres restent dans la bibliothèque.</p>
      {program.length > 0 && (
        <ul className="flex flex-col">
          {program.map((p) => (
            <li key={p.song_id}>
              <label className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-accent"
                  checked={archive.has(p.song_id)}
                  onChange={(e) => {
                    const next = new Set(archive)
                    if (e.target.checked) next.add(p.song_id)
                    else next.delete(p.song_id)
                    setArchive(next)
                  }}
                />
                Archiver « {p.songs.title} »
              </label>
            </li>
          ))}
        </ul>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex gap-2">
        <Button disabled={busy} onClick={close}>{busy ? 'Clôture…' : 'Clôturer le concert'}</Button>
        <Button variant="ghost" onClick={onCancel}>Annuler</Button>
      </div>
    </div>
  )
}
