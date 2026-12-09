import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { SongStatus } from '../lib/types'
import { EmptyState, Notice, Spinner } from '../components/ui'
import Versions from '../components/song/Versions'
import Info, { type SongInfo } from '../components/song/Info'
import Players from '../components/song/Players'
import Played from '../components/song/Played'

interface Song extends SongInfo {
  id: string
  title: string
  artist: string
  status: SongStatus
  reference_version_id: string | null
}
interface Member { id: string; display_name: string; active: boolean }

export default function SongPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { isAdmin } = useAuth()
  const [song, setSong] = useState<Song | null | undefined>(undefined)
  const [members, setMembers] = useState<Member[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    Promise.all([
      supabase.from('songs').select('id, title, artist, status, reference_version_id, key, bpm, duration_sec, notes, lyrics_url, lyrics_text').eq('id', id).maybeSingle(),
      supabase.from('profiles').select('id, display_name, active'),
    ]).then(([s, p]) => {
      setMembers((p.data ?? []) as Member[])
      setSong((s.data as Song | null) ?? null)
    })
  }, [id])

  if (song === undefined) return <Spinner />
  if (song === null)
    return <EmptyState title="Morceau introuvable" action={<Link to="/bibliotheque" className="font-semibold text-accent">Retour à la bibliothèque</Link>} />

  async function setStatus(status: SongStatus, note: string) {
    setError(null)
    const { error } = await supabase.rpc('admin_set_song_status', { p_song: song!.id, p_status: status, p_note: note })
    if (error) return setError(error.message)
    setSong({ ...song!, status })
  }

  async function remove() {
    if (!confirm(`Supprimer définitivement « ${song!.title} » ?\n\nSes audios, votes et commentaires seront effacés.`)) return
    const { error } = await supabase.rpc('admin_delete_song', { p_song: song!.id })
    if (error) return setError(error.message)
    navigate('/bibliotheque', { replace: true })
  }

  const archivable = song.status === 'valide' || song.status === 'au_travail'
  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex items-center justify-between">
          <button onClick={() => navigate(-1)} className="inline-flex min-h-11 items-center text-muted hover:underline">← Retour</button>
          {isAdmin && (
            <details className="relative">
              <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-full px-3 text-muted hover:bg-accent-soft">Admin ⋯</summary>
              <div className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-xl border border-line bg-card py-1 shadow-lg">
                {archivable && <button onClick={() => setStatus('archive', 'Archivé')} className="flex min-h-11 w-full items-center px-4 text-left hover:bg-accent-soft">Archiver</button>}
                {song.status === 'archive' && <button onClick={() => setStatus('valide', 'Sorti des archives')} className="flex min-h-11 w-full items-center px-4 text-left hover:bg-accent-soft">Sortir des archives</button>}
                <button onClick={remove} className="flex min-h-11 w-full items-center px-4 text-left text-red-700 hover:bg-accent-soft">Supprimer le morceau</button>
              </div>
            </details>
          )}
        </div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">{song.title}</h1>
        {song.artist && <p className="text-lg text-muted">{song.artist}</p>}
        {song.status === 'archive' && <p className="mt-1 text-sm font-semibold text-muted">Archivé</p>}
        {song.status === 'en_vote' && <Link to={`/votes#${song.id}`} className="mt-1 inline-flex min-h-11 items-center font-semibold text-accent hover:underline">En vote : voter →</Link>}
        {error && <div className="mt-2"><Notice kind="error">{error}</Notice></div>}
      </div>

      <Players songId={song.id} members={members} />
      <Versions song={song} onReferenceChange={(rid) => setSong({ ...song, reference_version_id: rid })} />
      <Info songId={song.id} info={song} onSaved={(i) => setSong({ ...song, ...i })} />
      <Played songId={song.id} />
    </div>
  )
}
