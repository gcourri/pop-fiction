import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatDate } from '../lib/format'
import { STATUS_LABEL, type SongStatus } from '../lib/types'
import { EmptyState, Spinner } from '../components/ui'
import Versions from '../components/song/Versions'
import Info, { type SongInfo } from '../components/song/Info'
import Players from '../components/song/Players'
import Played from '../components/song/Played'
import Comments from '../components/song/Comments'
import { useMe } from '../lib/auth'

interface Song extends SongInfo {
  id: string
  title: string
  artist: string
  status: SongStatus
  proposed_by: string | null
  proposed_at: string
  proposal_reason: string | null
  reference_version_id: string | null
}

export default function SongPage() {
  const { id } = useParams()
  const me = useMe()
  const navigate = useNavigate()
  const [song, setSong] = useState<Song | null | undefined>(undefined)
  const [names, setNames] = useState<Map<string, string>>(new Map())

  useEffect(() => {
    if (!id) return
    Promise.all([
      supabase.from('songs').select('id, title, artist, status, proposed_by, proposed_at, proposal_reason, reference_version_id, key, bpm, duration_sec, notes, lyrics_url, lyrics_text').eq('id', id).maybeSingle(),
      supabase.from('profiles').select('id, display_name'),
    ]).then(([s, p]) => {
      setNames(new Map(((p.data ?? []) as { id: string; display_name: string }[]).map((m) => [m.id, m.display_name])))
      setSong((s.data as Song | null) ?? null)
    })
  }, [id])

  if (song === undefined) return <Spinner />
  if (song === null)
    return <EmptyState title="Morceau introuvable" text="Il a peut-être été supprimé." action={<Link to="/bibliotheque" className="font-semibold text-accent">Retour à la bibliothèque</Link>} />

  return (
    <div className="flex flex-col gap-6">
      <div>
        <button onClick={() => navigate(-1)} className="mb-2 inline-flex min-h-11 items-center text-muted hover:underline">← Retour</button>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">{song.title}</h1>
        {song.artist && <p className="text-lg text-muted">{song.artist}</p>}
        <p className="mt-2">
          <span className="rounded-full bg-accent-soft px-3 py-1 text-sm font-semibold text-accent-dark">{STATUS_LABEL[song.status]}</span>
          {song.status === 'en_vote' && <Link to={`/votes#${song.id}`} className="ml-3 font-semibold text-accent hover:underline">Voter →</Link>}
        </p>
        <p className="mt-2 text-sm text-muted">
          Proposé {song.proposed_by ? `par ${names.get(song.proposed_by) ?? 'un ancien membre'} ` : ''}le {formatDate(song.proposed_at)}
        </p>
        {song.proposal_reason && <p className="mt-1 whitespace-pre-line italic">« {song.proposal_reason} »</p>}
      </div>

      <Players songId={song.id} meId={me.id} editable={song.status === 'au_travail'} />
      <Info songId={song.id} info={song} onSaved={(i) => setSong({ ...song, ...i })} />
      <Versions song={song} songId={song.id} referenceId={song.reference_version_id} names={names} onReferenceChange={(rid) => setSong({ ...song, reference_version_id: rid })} />
      <Played songId={song.id} />
      <Comments songId={song.id} names={names} />
    </div>
  )
}
