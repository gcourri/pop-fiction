import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { STATUS_LABEL, type SongStatus } from '../lib/types'
import { EmptyState, PageTitle, Spinner } from '../components/ui'
import PlayListButton from '../components/PlayListButton'

type Tab = 'reserve' | 'archives' | 'tout'
interface Row { id: string; title: string; artist: string; status: SongStatus }

export default function LibraryPage() {
  const [tab, setTab] = useState<Tab>('reserve')
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)

  useEffect(() => {
    setRows(null)
    let q = supabase.from('songs').select('id, title, artist, status').order('title')
    if (tab === 'reserve') q = q.eq('status', 'valide')
    if (tab === 'archives') q = q.eq('status', 'archive')
    q.then(({ data }) => setRows((data as Row[]) ?? []))
  }, [tab])

  const needle = search.trim().toLowerCase()
  const shown = (rows ?? []).filter((r) => !needle || `${r.title} ${r.artist}`.toLowerCase().includes(needle))
  const tabCls = (on: boolean) => `min-h-11 flex-1 rounded-lg px-2 font-semibold ${on ? 'bg-card text-ink shadow-sm' : 'text-muted'}`

  return (
    <div>
      <PageTitle>Bibliothèque</PageTitle>
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Chercher un titre ou un artiste"
        aria-label="Rechercher"
        className="mb-3 min-h-11 w-full rounded-xl border border-line bg-white px-3 py-2 text-base"
      />
      <div className="mb-4 flex gap-1 rounded-xl bg-line/60 p-1" role="tablist">
        {(['reserve', 'archives', 'tout'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tabCls(tab === t)} onClick={() => setTab(t)}>
            {t === 'reserve' ? 'Réserve' : t === 'archives' ? 'Archives' : 'Tout'}
          </button>
        ))}
      </div>

      {rows === null ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <EmptyState
          title={needle ? 'Aucun morceau ne correspond' : tab === 'reserve' ? 'La réserve est vide' : tab === 'archives' ? 'Aucun morceau archivé' : 'Aucun morceau pour l’instant'}
          text={needle ? undefined : 'Les morceaux validés par le groupe arriveront ici.'}
        />
      ) : (
        <>
        <div className="mb-3"><PlayListButton songs={shown} label={`▶ Tout lire (${shown.length})`} /></div>
        <ul className="flex flex-col gap-2">
          {shown.map((s) => (
            <li key={s.id}>
              <Link to={`/morceau/${s.id}`} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-2 hover:border-accent">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{s.title}</span>
                  <span className="text-muted">{s.artist}</span>
                </span>
                {tab === 'tout' && <span className="shrink-0 text-muted">{STATUS_LABEL[s.status]}</span>}
              </Link>
            </li>
          ))}
        </ul>
        </>
      )}
    </div>
  )
}
