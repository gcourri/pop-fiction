import { Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useRpc } from '../../lib/rpc'
import { Notice } from '../ui'
import { Grip, useSortable } from '../sortable'
import type { Candidate, RehearsalRow } from './shared'

/** L'admin compose le programme : ajouter, retirer, changer l'ordre. */
export default function ProgramEditor({ r, onChange }: { r: RehearsalRow; onChange: () => void }) {
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [search, setSearch] = useState('')
  const { busy, error, rpc } = useRpc()
  const ids = r.rehearsal_songs.map((x) => x.song_id)

  useEffect(() => {
    supabase.from('songs').select('id, title, artist, status').in('status', ['au_travail', 'valide']).order('title').then(({ data }) => setCandidates((data ?? []) as Candidate[]))
  }, [])

  async function save(fn: string, args: Record<string, unknown>) {
    if (await rpc(fn, args)) onChange()
    else setOrder(null)
  }
  // Ordre affiché tout de suite, avant la réponse du serveur.
  const [order, setOrder] = useState<string[] | null>(null)
  const key = ids.join(',')
  useEffect(() => setOrder(null), [key])
  const rows = order && order.length === ids.length ? order.map((id) => r.rehearsal_songs.find((x) => x.song_id === id)!).filter(Boolean) : r.rehearsal_songs
  const sort = useSortable(rows.map((x) => x.song_id), (next) => {
    setOrder(next)
    void save('rehearsal_reorder', { p_rehearsal: r.id, p_songs: next })
  })

  const needle = search.trim().toLowerCase()
  const free = candidates.filter((c) => !ids.includes(c.id) && (!needle || `${c.title} ${c.artist}`.toLowerCase().includes(needle)))
  const iconBtn = 'flex h-8 w-8 items-center justify-center rounded-sm text-muted hover:bg-ink/5 hover:text-ink disabled:opacity-30'

  return (
    <div className="reveal flex flex-col gap-3">
      {error && <Notice kind="error">{error}</Notice>}
      {r.rehearsal_songs.length > 0 && (
        <ol ref={sort.list} className="flex flex-col">
          {rows.map((x, i) => (
            <li key={x.song_id} style={sort.rowStyle(i)} className="flex items-center gap-1 border-b border-line py-1">
              <Grip label={x.songs?.title ?? ''} {...sort.handle(i)} />
              <span className="w-6 shrink-0 text-muted tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-base">{x.songs?.title}<span className="text-sm text-muted">{x.songs?.artist && ` ${x.songs.artist}`}</span></span>
              <button className={iconBtn} aria-label={`Retirer ${x.songs?.title}`} disabled={busy} onClick={() => void save('rehearsal_remove_song', { p_rehearsal: r.id, p_song: x.song_id })}><X className="h-4 w-4" aria-hidden /></button>
            </li>
          ))}
        </ol>
      )}
      <div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Ajouter : chercher un morceau en cours ou du classement"
          aria-label="Chercher un morceau à ajouter"
          className="min-h-9 w-full rounded-sm border border-transparent bg-box px-3 text-base"
        />
        <ul className="mt-1 flex max-h-72 flex-col overflow-y-auto">
          {free.slice(0, 40).map((c) => (
            <li key={c.id}>
              <button disabled={busy} onClick={() => void save('rehearsal_add_song', { p_rehearsal: r.id, p_song: c.id })} className="flex min-h-10 w-full items-center gap-2 px-1 text-left transition-colors duration-500 hover:bg-ink/[0.04] disabled:opacity-50">
                <Plus className="h-4 w-4 shrink-0 text-outline" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{c.title}<span className="text-sm text-muted">{c.artist && ` ${c.artist}`}</span></span>
                {c.status === 'valide' && <span className="shrink-0 text-[11px] text-muted">classement</span>}
              </button>
            </li>
          ))}
          {free.length === 0 && <li className="px-1 py-2 text-sm text-muted">{needle ? 'Aucun morceau ne correspond.' : 'Tous les morceaux en cours sont déjà au programme.'}</li>}
        </ul>
      </div>
    </div>
  )
}

