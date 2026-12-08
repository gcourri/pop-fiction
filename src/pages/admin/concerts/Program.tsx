import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../../lib/supabase'
import { formatDuration } from '../../../lib/format'
import { PROGRESS_LABEL, STATUS_LABEL, type Progress, type SongStatus } from '../../../lib/types'
import { Button, Notice, Spinner } from '../../../components/ui'
import type { ConcertRow, MemberLite } from './shared'

interface ProgSong { song_id: string; position: number; songs: { id: string; title: string; artist: string; duration_sec: number | null } }
interface Assignment { song_id: string; member_id: string; part: string | null; progress: Progress }
interface Candidate { id: string; title: string; artist: string; status: SongStatus }

export default function Program({ concert, members, onClosedOrDeleted }: { concert: ConcertRow; members: MemberLite[]; onClosedOrDeleted: (msg: string) => void }) {
  const [program, setProgram] = useState<ProgSong[] | null>(null)
  const [assign, setAssign] = useState<Assignment[]>([])
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [openSong, setOpenSong] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [closing, setClosing] = useState(false)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('concert_songs').select('song_id, position, songs(id, title, artist, duration_sec)').eq('concert_id', concert.id).order('position')
    const prog = (data ?? []) as unknown as ProgSong[]
    const ids = prog.map((p) => p.song_id)
    const [a, c] = await Promise.all([
      ids.length ? supabase.from('song_members').select('song_id, member_id, part, progress').in('song_id', ids) : Promise.resolve({ data: [] }),
      supabase.from('songs').select('id, title, artist, status').in('status', ['valide', 'au_travail', 'archive']).order('title'),
    ])
    setAssign((a.data ?? []) as Assignment[])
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
      setOpenSong(s.id)
      load()
    }
  }

  async function remove(p: ProgSong) {
    if (!confirm(`Retirer « ${p.songs.title} » du programme ?\n\nIl retourne dans la réserve. La progression de chacun est gardée.`)) return
    if (await rpc('concert_remove_song', { p_concert: concert.id, p_song: p.song_id })) load()
  }

  async function toggleMember(songId: string, m: MemberLite, on: boolean) {
    setError(null)
    const { error } = on
      ? await supabase.from('song_members').insert({ song_id: songId, member_id: m.id })
      : await supabase.from('song_members').delete().eq('song_id', songId).eq('member_id', m.id)
    if (error) setError('Modification impossible.')
    load()
  }

  async function setPart(songId: string, memberId: string, part: string) {
    await supabase.from('song_members').update({ part: part.trim() || null }).eq('song_id', songId).eq('member_id', memberId)
    load()
  }

  async function remove_concert() {
    if (!confirm(`Supprimer le concert « ${concert.title} » ?\n\nLes morceaux du programme retournent dans la réserve.`)) return
    if (await rpc('concert_delete', { p_concert: concert.id })) onClosedOrDeleted(`Concert « ${concert.title} » supprimé.`)
  }

  if (!program) return <Spinner />
  const active = members.filter((m) => m.active)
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
        <div className="rounded-xl border border-accent bg-paper p-3">
          <div className="mb-2 flex items-center gap-2">
            <input
              type="search"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Chercher dans la réserve et les archives"
              aria-label="Chercher un morceau"
              className="min-h-11 flex-1 rounded-xl border border-line bg-white px-3 text-base"
            />
            <Button variant="ghost" onClick={() => { setAdding(false); setSearch('') }}>Fermer</Button>
          </div>
          {shownCandidates.length === 0 ? (
            <p className="px-1 py-3 text-muted">{candidates.length === 0 ? 'La réserve est vide : les morceaux validés par le vote arrivent ici.' : 'Aucun morceau ne correspond.'}</p>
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
        <p className="text-muted">Le programme est vide. Ajoute des morceaux de la réserve : ils passeront « à travailler » pour tout le groupe.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {program.map((p, i) => {
            const rows = assign.filter((a) => a.song_id === p.song_id)
            const ready = rows.filter((r) => r.progress === 'pret').length
            const open = openSong === p.song_id
            return (
              <li key={p.song_id} className={`rounded-xl border bg-card ${open ? 'border-accent' : 'border-line'}`}>
                <div className="flex items-center gap-2 px-2 py-2">
                  <span className="w-6 shrink-0 text-center font-semibold text-muted">{i + 1}</span>
                  <button className="min-h-11 min-w-0 flex-1 text-left" onClick={() => setOpenSong(open ? null : p.song_id)} aria-expanded={open}>
                    <span className="block truncate font-semibold">{p.songs.title}</span>
                    <span className="text-sm text-muted">
                      {rows.length === 0 ? 'Personne attribué' : `${ready}/${rows.length} prêts`}
                      {p.songs.duration_sec ? ` · ${formatDuration(p.songs.duration_sec)}` : ''}
                    </span>
                  </button>
                  <button aria-label="Monter" disabled={busy || i === 0} onClick={() => move(i, -1)} className="min-h-11 min-w-11 rounded-lg text-xl hover:bg-accent-soft disabled:opacity-30">↑</button>
                  <button aria-label="Descendre" disabled={busy || i === program.length - 1} onClick={() => move(i, 1)} className="min-h-11 min-w-11 rounded-lg text-xl hover:bg-accent-soft disabled:opacity-30">↓</button>
                </div>
                {open && (
                  <div className="border-t border-line px-4 py-3">
                    <p className="mb-2 font-medium">Qui joue ce morceau ?</p>
                    <ul className="flex flex-col gap-2">
                      {active.map((m) => {
                        const row = rows.find((r) => r.member_id === m.id)
                        return (
                          <li key={m.id} className="flex flex-wrap items-center gap-2">
                            <label className="flex min-h-11 w-32 shrink-0 items-center gap-2">
                              <input type="checkbox" className="h-5 w-5 accent-accent" checked={Boolean(row)} onChange={(e) => toggleMember(p.song_id, m, e.target.checked)} />
                              <span>{m.display_name}</span>
                            </label>
                            {row && (
                              <>
                                <input
                                  defaultValue={row.part ?? ''}
                                  maxLength={100}
                                  placeholder={m.instruments || 'partie'}
                                  aria-label={`Partie de ${m.display_name}`}
                                  onBlur={(e) => e.target.value.trim() !== (row.part ?? '') && setPart(p.song_id, m.id, e.target.value)}
                                  className="min-h-11 min-w-32 flex-1 rounded-xl border border-line bg-white px-3 text-base"
                                />
                                <span className="w-full text-sm text-muted sm:w-auto">{PROGRESS_LABEL[row.progress]}</span>
                              </>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                    <div className="mt-3 flex flex-wrap gap-x-4">
                      <Link to={`/morceau/${p.song_id}`} className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">Fiche du morceau</Link>
                      <button disabled={busy} onClick={() => remove(p)} className="min-h-11 text-red-700 hover:underline">Retirer du programme</button>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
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
      <p className="text-muted">Les morceaux joués retournent dans la réserve. Coche ceux qu’il faut plutôt archiver (on ne les rejouera pas de sitôt).</p>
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
