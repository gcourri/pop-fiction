import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../../../lib/supabase'
import { useAuth } from '../../../lib/auth'
import { removeAudio } from '../../../lib/audio'
import { formatDuration, parseDuration } from '../../../lib/format'
import { Button, Card, Field, Notice, Spinner } from '../../../components/ui'
import ConcertForm from './ConcertForm'
import type { Concert } from '../../../lib/types'

interface Video { id: string; url: string; title: string | null; position: number }
interface Perf { id: string; song_id: string; video_url: string | null; start_seconds: number | null; comment: string | null; songs: { title: string } }

export default function PastConcert({ concert, onChange, onDeleted }: { concert: Concert; onChange: (msg: string) => void; onDeleted: (msg: string) => void }) {
  const { isAdmin } = useAuth()
  const [videos, setVideos] = useState<Video[] | null>(null)
  const [perfs, setPerfs] = useState<Perf[]>([])
  const [editing, setEditing] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const load = useCallback(async () => {
    const [v, p] = await Promise.all([
      supabase.from('concert_videos').select('id, url, title, position').eq('concert_id', concert.id).order('position'),
      supabase.from('performances').select('id, song_id, video_url, start_seconds, comment, songs(title)').eq('concert_id', concert.id),
    ])
    const order = await supabase.from('concert_songs').select('song_id, position').eq('concert_id', concert.id)
    const pos = new Map(((order.data ?? []) as { song_id: string; position: number }[]).map((o) => [o.song_id, o.position]))
    setPerfs(((p.data ?? []) as unknown as Perf[]).sort((a, b) => (pos.get(a.song_id) ?? 0) - (pos.get(b.song_id) ?? 0)))
    setVideos((v.data as Video[]) ?? [])
  }, [concert.id])
  useEffect(() => {
    load()
  }, [load])

  async function removeConcert() {
    if (!confirm(`Supprimer définitivement « ${concert.title} » ?\n\nSes vidéos, ses enregistrements et l’historique des morceaux joués ce jour-là seront effacés. Les morceaux eux-mêmes restent.`)) return
    const { data: files } = await supabase.from('concert_audio').select('path').eq('concert_id', concert.id)
    const { error } = await supabase.rpc('concert_delete', { p_concert: concert.id })
    if (error) return setMsg({ kind: 'error', text: error.message })
    await removeAudio(((files ?? []) as { path: string }[]).map((x) => x.path), 'recordings')
    onDeleted(`Concert « ${concert.title} » supprimé.`)
  }

  return (
    <Card className="mt-2 flex flex-col gap-5">
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      {editing ? (
        <ConcertForm
          initial={{ title: concert.title, date: concert.date ?? '', place: concert.place ?? '' }}
          submitLabel="Enregistrer"
          onCancel={() => setEditing(false)}
          onSubmit={async (f) => {
            const { error } = await supabase.from('concerts').update({ title: f.title, date: f.date || null, place: f.place || null }).eq('id', concert.id)
            if (error) return 'Enregistrement impossible.'
            onChange('Concert modifié.')
            return null
          }}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setEditing(true)}>Modifier nom, date, lieu</Button>
        </div>
      )}

      <section>
        <h3 className="mb-2 font-semibold">Ajouter une vidéo</h3>
        <p className="mb-2 text-sm text-muted">Mets la vidéo sur YouTube (en « non répertoriée » si tu veux), puis colle le lien. Elle reste privée tant que tu ne la passes pas en « Public ».</p>
        {videos === null ? (
          <Spinner />
        ) : (
          <>
            <AddVideo concertId={concert.id} nextPosition={videos.length} onAdded={() => { load(); onChange('Vidéo ajoutée. Elle est privée : passe-la en « Public » pour la partager.') }} />
          </>
        )}
      </section>

      {perfs.length > 0 && (
        <section>
          <h3 className="mb-1 font-semibold">Morceaux joués</h3>
          <p className="mb-2 text-muted">Pour chaque morceau, indique la vidéo et le moment où il commence : on pourra le retrouver depuis sa fiche.</p>
          <ul className="flex flex-col gap-2">
            {perfs.map((p) => <PerfRow key={p.id + (p.video_url ?? '') + (p.start_seconds ?? '')} perf={p} videos={videos ?? []} onSaved={load} />)}
          </ul>
        </section>
      )}

      {isAdmin && (
        <div className="border-t border-line pt-4">
          <Button variant="danger" onClick={removeConcert}>Supprimer ce concert</Button>
        </div>
      )}
    </Card>
  )
}

export function AddVideo({ concertId, nextPosition, onAdded }: { concertId: string | null; nextPosition: number; onAdded: () => void }) {
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!/^https?:\/\/\S+$/i.test(url.trim())) return setError('Le lien doit commencer par https://')
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('concert_videos').insert({ concert_id: concertId, url: url.trim(), title: title.trim() || null, position: nextPosition, recorded_on: concertId ? null : date || null })
    setBusy(false)
    if (error) return setError('Ajout impossible.')
    setUrl('')
    setTitle('')
    setDate('')
    onAdded()
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-xl border border-dashed border-line p-3">
      <Field label="Lien de la vidéo" type="url" inputMode="url" required placeholder="https://youtu.be/…" value={url} onChange={(e) => setUrl(e.target.value)} />
      <Field label={concertId ? 'Titre (facultatif)' : 'Titre'} required={!concertId} maxLength={200} placeholder={concertId ? 'ex. Le concert en entier, Rappel…' : 'ex. Répétition du 30 novembre'} value={title} onChange={(e) => setTitle(e.target.value)} />
      {!concertId && <Field label="Date (facultatif)" type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
      {error && <Notice kind="error">{error}</Notice>}
      <div><Button type="submit" variant="secondary" disabled={busy}>Ajouter la vidéo</Button></div>
    </form>
  )
}

function PerfRow({ perf, videos, onSaved }: { perf: Perf; videos: Video[]; onSaved: () => void }) {
  const [video, setVideo] = useState(perf.video_url ?? '')
  const [start, setStart] = useState(formatDuration(perf.start_seconds))
  const [error, setError] = useState<string | null>(null)
  const dirty = video !== (perf.video_url ?? '') || start !== formatDuration(perf.start_seconds)

  async function save() {
    const sec = start.trim() ? parseDuration(start) : null
    if (start.trim() && sec === null) return setError('Moment illisible : écris par exemple 12:34')
    setError(null)
    const { error } = await supabase.from('performances').update({ video_url: video || null, start_seconds: video ? sec : null }).eq('id', perf.id)
    if (error) return setError('Enregistrement impossible.')
    onSaved()
  }

  const select = 'min-h-9 min-w-0 flex-1 rounded-xl border border-line bg-field px-3 text-base'
  return (
    <li className="rounded-xl bg-paper px-3 py-2">
      <p className="font-medium">{perf.songs.title}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <select value={video} onChange={(e) => setVideo(e.target.value)} className={select} aria-label={`Vidéo de ${perf.songs.title}`}>
          <option value="">Pas de vidéo</option>
          {videos.map((v) => <option key={v.id} value={v.url}>{v.title || v.url}</option>)}
          {perf.video_url && !videos.some((v) => v.url === perf.video_url) && <option value={perf.video_url}>{perf.video_url}</option>}
        </select>
        {video && (
          <input value={start} onChange={(e) => setStart(e.target.value)} placeholder="début 12:34" aria-label="Début dans la vidéo" inputMode="numeric" className="min-h-9 w-28 rounded-xl border border-line bg-field px-3 text-base" />
        )}
        {dirty && <Button variant="secondary" onClick={save}>Enregistrer</Button>}
      </div>
      {error && <p className="mt-1 text-sm text-red-400">{error}</p>}
    </li>
  )
}
