import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { formatDate } from '../../lib/format'
import { Button, Card, Notice, PageTitle, Spinner } from '../../components/ui'
import ConcertForm from './concerts/ConcertForm'
import Program from './concerts/Program'
import PastConcert from './concerts/PastConcert'
import type { ConcertRow, MemberLite, Msg } from './concerts/shared'

export default function AdminConcerts() {
  const [concerts, setConcerts] = useState<ConcertRow[] | null>(null)
  const [members, setMembers] = useState<MemberLite[]>([])
  const [creating, setCreating] = useState(false)
  const [openPast, setOpenPast] = useState<string | null>(null)
  const [msg, setMsg] = useState<Msg>(null)

  const load = useCallback(async () => {
    const [c, m] = await Promise.all([
      supabase.from('concerts').select('id, title, date, place, status, is_public').order('date', { ascending: false, nullsFirst: true }),
      supabase.from('profiles').select('id, display_name, instruments, active').order('display_name'),
    ])
    setConcerts((c.data as ConcertRow[]) ?? [])
    setMembers((m.data as MemberLite[]) ?? [])
  }, [])
  useEffect(() => {
    load()
  }, [load])

  if (!concerts) return <Spinner />
  // Concerts à venir : le plus proche d'abord, ceux sans date à la fin.
  const upcoming = concerts
    .filter((c) => c.status === 'en_preparation')
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'))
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
        <PageTitle>Concerts et vidéos</PageTitle>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      </div>

      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Concerts en préparation</h2>
          {!creating && <Button onClick={() => { setCreating(true); setMsg(null) }}>Nouveau concert</Button>}
        </div>
        {creating && (
          <Card className="mb-3">
            <h3 className="mb-3 font-semibold">Nouveau concert</h3>
            <ConcertForm
              submitLabel="Créer le concert"
              onCancel={() => setCreating(false)}
              onSubmit={async (f) => {
                const { error } = await supabase.from('concerts').insert({ title: f.title, date: f.date || null, place: f.place || null })
                if (error) return 'Création impossible.'
                setCreating(false)
                done(`Concert « ${f.title} » créé. Ajoute maintenant les morceaux du programme.`)
                return null
              }}
            />
          </Card>
        )}
        {upcoming.length === 0 && !creating ? (
          <p className="text-muted">Aucun concert en préparation.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {upcoming.map((c) => (
              <li key={c.id}><PrepConcert concert={c} members={members} onChange={done} /></li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">Concerts passés</h2>
        {past.length === 0 ? (
          <p className="text-muted">Aucun pour l’instant. Un concert arrive ici quand tu le clôtures.</p>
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

function PrepConcert({ concert, members, onChange }: { concert: ConcertRow; members: MemberLite[]; onChange: (msg: string) => void }) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const when = [concert.date && formatDate(concert.date), concert.place].filter(Boolean).join(' · ') || 'Date et lieu à préciser'
  return (
    <Card className={`flex flex-col gap-4 ${open ? 'border-accent' : ''}`}>
      {editing ? (
        <ConcertForm
          initial={{ title: concert.title, date: concert.date ?? '', place: concert.place ?? '' }}
          submitLabel="Enregistrer"
          onCancel={() => setEditing(false)}
          onSubmit={async (f) => {
            const { error } = await supabase.from('concerts').update({ title: f.title, date: f.date || null, place: f.place || null }).eq('id', concert.id)
            if (error) return 'Enregistrement impossible.'
            setEditing(false)
            onChange('Concert modifié.')
            return null
          }}
        />
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <button className="min-h-11 min-w-0 flex-1 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
            <span className="block font-display text-xl font-bold">{concert.title}</span>
            <span className="text-muted">{when}</span>
          </button>
          {open ? (
            <Button variant="secondary" onClick={() => setEditing(true)}>Modifier</Button>
          ) : (
            <Button variant="secondary" onClick={() => setOpen(true)}>Programme</Button>
          )}
        </div>
      )}
      {open && <Program concert={concert} members={members} onClosedOrDeleted={onChange} />}
    </Card>
  )
}
