import { RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { SongStatus } from '../lib/types'
import { EmptyState, LoadError, Notice, PageTitle, Segmented, Spinner } from '../components/ui'
import SongList from '../components/SongList'

type Tab = 'cours' | 'archives'
interface Row { id: string; title: string; artist: string; status: SongStatus }

/** Morceaux : ceux qu'on répète (en cours) et ceux qu'on a mis de côté (archivés). */
export default function LibraryPage() {
  const canEdit = useAuth().can('repertoire')
  const [tab, setTab] = useState<Tab>('cours')
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const [failed, setFailed] = useState(false)
  const load = useCallback(() => {
    setFailed(false)
    supabase
      .from('songs')
      .select('id, title, artist, status')
      .eq('status', tab === 'cours' ? 'au_travail' : 'archive')
      .order('title')
      .then(({ data, error }) => (error ? setFailed(true) : setRows((data as Row[]) ?? [])))
  }, [tab])
  useEffect(() => {
    setRows(null)
    load()
  }, [load])

  async function restore(r: Row) {
    setBusy(true)
    setMsg(null)
    const { error } = await supabase.rpc('admin_set_song_status', { p_song: r.id, p_status: 'au_travail', p_note: 'Sorti des archives' })
    setBusy(false)
    if (error) return setMsg({ kind: 'error', text: error.message })
    setMsg({ kind: 'ok', text: `« ${r.title} » est de nouveau en cours.` })
    load()
  }

  const needle = search.trim().toLowerCase()
  const shown = (rows ?? []).filter((r) => !needle || `${r.title} ${r.artist}`.toLowerCase().includes(needle))

  return (
    <div>
      <PageTitle>Répertoire</PageTitle>
      <Segmented value={tab} onChange={(k) => { setTab(k); setMsg(null) }} label="Répertoire" className="mb-2" options={[{ key: 'cours', label: tab === 'cours' && rows?.length ? `En cours (${rows.length})` : 'En cours' }, { key: 'archives', label: 'Archivés' }]} />
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Chercher un titre ou un artiste"
        aria-label="Rechercher"
        className="mb-2 min-h-11 w-full rounded-xl bg-card px-3.5 text-base placeholder:text-muted"
      />
      {msg && <div className="mb-3"><Notice kind={msg.kind}>{msg.text}</Notice></div>}

      {rows === null ? (
        failed ? <LoadError onRetry={load} /> : <Spinner />
      ) : shown.length === 0 ? (
        <EmptyState
          title={needle ? 'Aucun morceau ne correspond' : tab === 'cours' ? 'Aucun morceau en cours' : 'Aucun morceau archivé'}
          text={!needle && tab === 'cours' ? 'Un morceau passe en cours depuis le classement des votes.' : undefined}
        />
      ) : (
        <SongList
          songs={shown}
          aside={
            tab === 'archives' && canEdit
              ? (id) => {
                  const r = shown.find((x) => x.id === id)!
                  return (
                    <button disabled={busy} onClick={() => restore(r)} className="ov flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-box text-ink hover:text-ink disabled:opacity-50" aria-label={`Remettre ${r.title} en cours`} title="Remettre en cours">
                      <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                    </button>
                  )
                }
              : undefined
          }
        />
      )}
    </div>
  )
}
