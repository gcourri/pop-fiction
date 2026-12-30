import { RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { SongStatus } from '../lib/types'
import { EmptyState, Notice, PageTitle, Spinner } from '../components/ui'
import SongList from '../components/SongList'

type Tab = 'cours' | 'archives'
interface Row { id: string; title: string; artist: string; status: SongStatus }

/** Morceaux : ceux qu'on répète (en cours) et ceux qu'on a mis de côté (archivés). */
export default function LibraryPage() {
  const { isAdmin } = useAuth()
  const [tab, setTab] = useState<Tab>('cours')
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const load = useCallback(() => {
    supabase
      .from('songs')
      .select('id, title, artist, status')
      .eq('status', tab === 'cours' ? 'au_travail' : 'archive')
      .order('title')
      .then(({ data }) => setRows((data as Row[]) ?? []))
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
  const tabCls = (on: boolean) => `h-8 flex-1 rounded-sm px-3 text-sm font-medium transition-colors duration-500 ${on ? 'bg-outline/20 text-ink' : 'text-muted hover:text-ink'}`

  return (
    <div>
      <PageTitle>Morceaux</PageTitle>
      <div className="mb-3 flex gap-1 border-b border-line pb-2" role="tablist">
        <button role="tab" aria-selected={tab === 'cours'} className={tabCls(tab === 'cours')} onClick={() => { setTab('cours'); setMsg(null) }}>
          En cours
          {tab === 'cours' && rows && rows.length > 0 && <span className="ml-1.5 inline-grid h-[17px] min-w-[17px] place-items-center rounded-full bg-white/10 px-1 align-[1px] text-[10px]">{rows.length}</span>}
        </button>
        <button role="tab" aria-selected={tab === 'archives'} className={tabCls(tab === 'archives')} onClick={() => { setTab('archives'); setMsg(null) }}>Archivés</button>
      </div>
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Chercher un titre ou un artiste"
        aria-label="Rechercher"
        className="mb-3 min-h-9 w-full rounded-sm border border-line bg-field px-3 py-2 text-base"
      />
      {msg && <div className="mb-3"><Notice kind={msg.kind}>{msg.text}</Notice></div>}

      {rows === null ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <EmptyState
          title={needle ? 'Aucun morceau ne correspond' : tab === 'cours' ? 'Aucun morceau en cours' : 'Aucun morceau archivé'}
          text={!needle && tab === 'cours' ? 'Un morceau passe en cours depuis le classement des votes.' : undefined}
        />
      ) : (
        <SongList
          songs={shown}
          aside={
            tab === 'archives' && isAdmin
              ? (id) => {
                  const r = shown.find((x) => x.id === id)!
                  return (
                    <button disabled={busy} onClick={() => restore(r)} className="ov flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line text-muted hover:text-ink disabled:opacity-50" aria-label={`Remettre ${r.title} en cours`} title="Remettre en cours">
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
