import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { formatDate } from '../../lib/format'
import { Notice, PageTitle, Spinner } from '../../components/ui'
import PastConcert from './concerts/PastConcert'
import type { ConcertRow, Msg } from './concerts/shared'

export default function AdminConcerts() {
  const [concerts, setConcerts] = useState<ConcertRow[] | null>(null)
  const [openPast, setOpenPast] = useState<string | null>(null)
  const [msg, setMsg] = useState<Msg>(null)

  const load = useCallback(async () => {
    const c = await supabase.from('concerts').select('id, title, date, place, status, is_public').order('date', { ascending: false, nullsFirst: true })
    setConcerts((c.data as ConcertRow[]) ?? [])
  }, [])
  useEffect(() => {
    load()
  }, [load])

  if (!concerts) return <Spinner />
  const past = concerts.filter((c) => c.status === 'passe')

  function done(text: string) {
    setMsg({ kind: 'ok', text })
    window.scrollTo({ top: 0, behavior: 'smooth' })
    load()
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link to="/admin" className="inline-flex min-h-11 items-center text-muted hover:underline">← Admin</Link>
        <PageTitle>Vidéos des concerts</PageTitle>
        <p className="-mt-3 mb-3 text-muted">Les concerts clôturés : ajoute les vidéos et relie chaque morceau à son moment dans la vidéo.</p>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      </div>

      <section>
        {past.length === 0 ? (
          <p className="text-muted">Aucun pour l’instant. Un concert arrive ici quand tu le clôtures depuis la page Concerts.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {past.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => { setOpenPast(openPast === c.id ? null : c.id); setMsg(null) }}
                  aria-expanded={openPast === c.id}
                  className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border bg-card px-4 py-2 text-left hover:border-accent ${openPast === c.id ? 'border-accent' : 'border-line'}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{c.title}</span>
                    <span className="text-muted">{[c.date && formatDate(c.date), c.place].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className={`shrink-0 text-sm ${c.is_public ? 'font-semibold text-green-800' : 'text-muted'}`}>{c.is_public ? 'Public' : 'Privé'}</span>
                </button>
                {openPast === c.id && <PastConcert concert={c} onChange={done} onDeleted={(t) => { setOpenPast(null); done(t) }} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
