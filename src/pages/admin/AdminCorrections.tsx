import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { formatDate } from '../../lib/format'
import { removeAudio } from '../../lib/audio'
import { STATUS_LABEL, type SongStatus } from '../../lib/types'
import { Button, Card, EmptyState, Field, Notice, PageTitle, Spinner } from '../../components/ui'

interface Row { id: string; title: string; artist: string; status: SongStatus; status_changed_at: string }
interface EventRow { id: string; from_status: SongStatus | null; to_status: SongStatus; note: string | null; created_at: string; actor_id: string | null }

const ALL: SongStatus[] = ['en_vote', 'valide', 'au_travail', 'archive', 'refuse', 'veto']
type Filter = 'tous' | SongStatus

export default function AdminCorrections() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('tous')
  const [openId, setOpenId] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('songs').select('id, title, artist, status, status_changed_at').order('title')
    setRows((data as Row[]) ?? [])
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const needle = search.trim().toLowerCase()
  const shown = (rows ?? []).filter(
    (r) => (filter === 'tous' || r.status === filter) && (!needle || `${r.title} ${r.artist}`.toLowerCase().includes(needle)),
  )

  return (
    <div>
      <Link to="/admin" className="mb-2 inline-flex min-h-11 items-center text-muted hover:underline">← Admin</Link>
      <PageTitle>Corrections</PageTitle>
      <p className="-mt-2 mb-4 text-muted">Changer le statut d’un morceau, l’archiver, corriger son nom ou le supprimer. Chaque changement est noté dans l’historique.</p>

      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Chercher un titre ou un artiste"
        aria-label="Rechercher"
        className="mb-3 min-h-11 w-full rounded-xl border border-line bg-white px-3 py-2 text-base"
      />
      <label className="mb-4 flex items-center gap-2">
        <span className="font-medium">Statut</span>
        <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="min-h-11 flex-1 rounded-xl border border-line bg-white px-3 text-base">
          <option value="tous">Tous</option>
          {ALL.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
      </label>

      {msg && <div className="mb-3"><Notice kind={msg.kind}>{msg.text}</Notice></div>}

      {rows === null ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <EmptyState title={rows.length === 0 ? 'Aucun morceau pour l’instant' : 'Aucun morceau ne correspond'} />
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((s) => (
            <li key={s.id}>
              <button
                onClick={() => { setOpenId(openId === s.id ? null : s.id); setMsg(null) }}
                aria-expanded={openId === s.id}
                className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border bg-card px-4 py-2 text-left hover:border-accent ${openId === s.id ? 'border-accent' : 'border-line'}`}
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{s.title}</span>
                  <span className="text-muted">{s.artist}</span>
                </span>
                <span className="shrink-0 text-muted">{STATUS_LABEL[s.status]}</span>
              </button>
              {openId === s.id && (
                <SongEditor
                  song={s}
                  onDone={(text) => {
                    setMsg({ kind: 'ok', text })
                    setOpenId(null)
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                    load()
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function SongEditor({ song, onDone }: { song: Row; onDone: (msg: string) => void }) {
  const [title, setTitle] = useState(song.title)
  const [artist, setArtist] = useState(song.artist)
  const [status, setStatus] = useState<SongStatus | ''>('')
  const [note, setNote] = useState('')
  const [events, setEvents] = useState<EventRow[] | null>(null)
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([
      supabase.from('song_events').select('id, from_status, to_status, note, created_at, actor_id').eq('song_id', song.id).order('created_at', { ascending: false }),
      supabase.from('profiles').select('id, display_name'),
    ]).then(([ev, pr]) => {
      setEvents((ev.data as EventRow[]) ?? [])
      setNames(new Map(((pr.data ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name])))
    })
  }, [song.id])

  async function changeStatus(to: SongStatus, n: string) {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('admin_set_song_status', { p_song: song.id, p_status: to, p_note: n.trim() || null })
    setBusy(false)
    if (error) return setError(error.message)
    onDone(`« ${song.title} » : ${STATUS_LABEL[to]}.`)
  }

  function submitStatus(e: FormEvent) {
    e.preventDefault()
    if (!status) return
    const extra = status === 'en_vote' ? '\n\nLes votes et vetos actuels seront effacés et le vote recommence à zéro (les vetos sont rendus).' : ''
    if (!confirm(`Passer « ${song.title} » de « ${STATUS_LABEL[song.status]} » à « ${STATUS_LABEL[status]} » ?${extra}`)) return
    changeStatus(status, note)
  }

  async function saveName(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('songs').update({ title: title.trim(), artist: artist.trim() }).eq('id', song.id)
    setBusy(false)
    if (error) return setError('Impossible d’enregistrer : le titre ne peut pas être vide.')
    onDone(`Nom corrigé : « ${title.trim()} ».`)
  }

  async function remove() {
    if (!confirm(`Supprimer définitivement « ${song.title} » ?\n\nSes votes, vetos, liens, enregistrements audio, commentaires et sa place dans les programmes de concert seront effacés. C’est irréversible.\n\nPour un morceau qu’on ne joue plus, préfère « Archiver ».`)) return
    setBusy(true)
    setError(null)
    const { data: files } = await supabase.from('song_versions').select('audio_path').eq('song_id', song.id).not('audio_path', 'is', null)
    const { error } = await supabase.rpc('admin_delete_song', { p_song: song.id })
    setBusy(false)
    if (error) return setError(error.message)
    await removeAudio(((files ?? []) as { audio_path: string }[]).map((f) => f.audio_path))
    onDone(`« ${song.title} » a été supprimé.`)
  }

  const select = 'min-h-11 w-full rounded-xl border border-line bg-white px-3 text-base'
  return (
    <Card className="mt-2 flex flex-col gap-5">
      {error && <Notice kind="error">{error}</Notice>}

      <section>
        <h2 className="mb-2 text-lg font-semibold">Statut : {STATUS_LABEL[song.status]}</h2>
        <div className="mb-3 flex flex-wrap gap-2">
          {song.status !== 'archive' && (
            <Button variant="secondary" disabled={busy} onClick={() => confirm(`Archiver « ${song.title} » ?`) && changeStatus('archive', '')}>Archiver</Button>
          )}
          {song.status === 'archive' && (
            <Button variant="secondary" disabled={busy} onClick={() => changeStatus('valide', 'Désarchivé')}>Remettre dans la réserve</Button>
          )}
        </div>
        <form onSubmit={submitStatus} className="flex flex-col gap-3">
          <label className="block">
            <span className="mb-1 block font-medium">Autre statut</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as SongStatus)} className={select}>
              <option value="">Choisir…</option>
              {ALL.filter((s) => s !== song.status).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </label>
          {status === 'en_vote' && <Notice>Le vote recommencera à zéro : votes et vetos actuels effacés, majorité actuelle appliquée.</Notice>}
          <Field label="Note pour l’historique (facultatif)" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. Erreur de clic, veto levé après discussion" />
          <div><Button type="submit" disabled={busy || !status}>Changer le statut</Button></div>
        </form>
      </section>

      <section className="border-t border-line pt-4">
        <h2 className="mb-2 text-lg font-semibold">Corriger le nom</h2>
        <form onSubmit={saveName} className="flex flex-col gap-3">
          <Field label="Titre" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          <Field label="Artiste" maxLength={200} value={artist} onChange={(e) => setArtist(e.target.value)} />
          <div><Button type="submit" variant="secondary" disabled={busy || (title.trim() === song.title && artist.trim() === song.artist)}>Enregistrer</Button></div>
        </form>
      </section>

      <section className="border-t border-line pt-4">
        <h2 className="mb-2 text-lg font-semibold">Historique</h2>
        {events === null ? (
          <Spinner />
        ) : events.length === 0 ? (
          <p className="text-muted">Aucun changement enregistré.</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {events.map((e) => (
              <li key={e.id} className="rounded-xl bg-paper px-3 py-2">
                <p className="font-medium">
                  {e.from_status ? `${STATUS_LABEL[e.from_status]} → ` : ''}{STATUS_LABEL[e.to_status]}
                </p>
                <p className="text-sm text-muted">
                  {formatDate(e.created_at, { day: 'numeric', month: 'short', year: 'numeric' })}
                  {e.actor_id ? ` · ${names.get(e.actor_id) ?? 'membre'}` : ' · automatique'}
                </p>
                {e.note && <p className="mt-1">{e.note}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="border-t border-line pt-4">
        <Button variant="danger" disabled={busy} onClick={remove}>Supprimer le morceau</Button>
        <p className="mt-1 text-sm text-muted">Pour les erreurs ou les propositions de test uniquement.</p>
      </section>
    </Card>
  )
}
