import { ChevronLeft } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { Button, Card, Field, Notice, PageTitle } from '../components/ui'

export default function ProposePage() {
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [artist, setArtist] = useState('')
  const [url, setUrl] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.rpc('propose_song', {
      p_title: title,
      p_artist: artist,
      p_url: url.trim() || null,
      p_reason: reason.trim() || null,
    })
    setBusy(false)
    if (error) return setError(error.message)
    navigate(`/votes#${data as string}`)
  }

  return (
    <div>
      <Link to="/votes" className="mb-2 inline-flex min-h-11 items-center gap-1 text-muted hover:underline"><ChevronLeft className="h-4 w-4" aria-hidden /> Votes</Link>
      <PageTitle>Proposer un morceau</PageTitle>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Titre" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          <Field label="Artiste" maxLength={200} value={artist} onChange={(e) => setArtist(e.target.value)} />
          <Field
            label="Lien pour l’écouter (facultatif)"
            type="url"
            inputMode="url"
            placeholder="https://www.youtube.com/…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            hint="YouTube, Spotify, Deezer… Le lien doit commencer par https://"
          />
          <label className="block">
            <span className="mb-1 block font-medium">Pourquoi ce morceau ? (facultatif)</span>
            <textarea
              rows={3}
              maxLength={2000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-xl border border-line bg-field px-3 py-2 text-base text-ink focus:border-outline"
            />
          </label>
          {error && <Notice kind="error">{error}</Notice>}
          <p className="text-muted">Tous les membres actifs voteront. Le vote se termine dès que tout le monde a voté.</p>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>{busy ? 'Envoi…' : 'Proposer'}</Button>
            <Button type="button" variant="ghost" onClick={() => navigate('/votes')}>Annuler</Button>
          </div>
        </form>
      </Card>
    </div>
  )
}
