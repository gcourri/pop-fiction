import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { SongStatus } from '../lib/types'
import { EmptyState, Spinner } from '../components/ui'
import SongList from '../components/SongList'

type Tab = 'morceaux' | 'archives'
interface Row { id: string; title: string; artist: string; status: SongStatus }

export default function LibraryPage() {
  const [tab, setTab] = useState<Tab>('morceaux')
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)

  useEffect(() => {
    setRows(null)
    let q = supabase.from('songs').select('id, title, artist, status').order('title')
    // Un morceau validé n'entre dans la bibliothèque qu'après son délai de veto.
    q = tab === 'morceaux' ? q.in('status', ['valide', 'au_travail']).or(`veto_until.is.null,veto_until.lt.${new Date().toISOString()}`) : q.eq('status', 'archive')
    q.then(({ data }) => setRows((data as Row[]) ?? []))
  }, [tab])

  const needle = search.trim().toLowerCase()
  const shown = (rows ?? []).filter((r) => !needle || `${r.title} ${r.artist}`.toLowerCase().includes(needle))
  const tabCls = (on: boolean) => `min-h-11 flex-1 rounded-lg px-2 font-semibold ${on ? 'bg-card text-ink shadow-sm' : 'text-muted'}`

  return (
    <div>
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Chercher un titre ou un artiste"
        aria-label="Rechercher"
        className="mb-3 min-h-11 w-full rounded-xl border border-line bg-field px-3 py-2 text-base"
      />
      <div className="mb-4 flex gap-1 rounded-xl bg-line/60 p-1" role="tablist">
        {(['morceaux', 'archives'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tabCls(tab === t)} onClick={() => setTab(t)}>
            {t === 'morceaux' ? 'Morceaux' : 'Archives'}
          </button>
        ))}
      </div>

      {rows === null ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <EmptyState
          title={needle ? 'Aucun morceau ne correspond' : tab === 'morceaux' ? 'Aucun morceau pour l’instant' : 'Aucun morceau archivé'}
        />
      ) : (
        <SongList songs={shown} />
      )}
    </div>
  )
}
