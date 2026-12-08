import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { formatDate } from '../lib/format'
import { STATUS_LABEL, type SongStatus } from '../lib/types'
import { EmptyState, PageTitle, Spinner } from '../components/ui'

interface Row { id: string; title: string; artist: string; status: SongStatus; vote_deadline: string | null; status_changed_at: string }

export default function VotesPage() {
  const [tab, setTab] = useState<'cours' | 'resultats'>('cours')
  const [rows, setRows] = useState<Row[] | null>(null)

  useEffect(() => {
    setRows(null)
    const since = new Date(Date.now() - 30 * 86400000).toISOString()
    const q = supabase.from('songs').select('id, title, artist, status, vote_deadline, status_changed_at')
    ;(tab === 'cours'
      ? q.eq('status', 'en_vote').order('vote_deadline')
      : q.in('status', ['valide', 'refuse', 'veto']).gte('status_changed_at', since).order('status_changed_at', { ascending: false })
    ).then(({ data }) => setRows((data as Row[]) ?? []))
  }, [tab])

  const tabCls = (on: boolean) =>
    `min-h-11 flex-1 rounded-lg px-3 font-semibold ${on ? 'bg-card text-ink shadow-sm' : 'text-muted'}`

  return (
    <div>
      <PageTitle>Votes</PageTitle>
      <div className="mb-4 flex gap-1 rounded-xl bg-line/60 p-1" role="tablist">
        <button role="tab" aria-selected={tab === 'cours'} className={tabCls(tab === 'cours')} onClick={() => setTab('cours')}>En cours</button>
        <button role="tab" aria-selected={tab === 'resultats'} className={tabCls(tab === 'resultats')} onClick={() => setTab('resultats')}>Résultats récents</button>
      </div>

      {rows === null ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <EmptyState
          title={tab === 'cours' ? 'Aucun vote en cours' : 'Aucun résultat ces 30 derniers jours'}
          text="Proposer un morceau sera possible très bientôt (prochaine mise à jour du site)."
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((s) => (
            <li key={s.id} id={s.id} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-2">
              <span>
                <span className="block font-semibold">{s.title}</span>
                <span className="text-muted">{s.artist}</span>
              </span>
              <span className="shrink-0 text-right text-muted">
                {tab === 'cours'
                  ? s.vote_deadline && `jusqu’au ${formatDate(s.vote_deadline, { day: 'numeric', month: 'short' })}`
                  : STATUS_LABEL[s.status]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
