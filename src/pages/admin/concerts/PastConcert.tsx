import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../../../lib/supabase'
import { formatDuration, parseDuration, youtubeId } from '../../../lib/format'
import { Button, Card, Field, Notice, Spinner } from '../../../components/ui'
import ConcertForm from './ConcertForm'
import type { ConcertRow, Msg } from './shared'

interface Video { id: string; url: string; title: string | null; position: number }
interface Perf { id: string; song_id: string; video_url: string | null; start_seconds: number | null; comment: string | null; songs: { title: string } }

export default function PastConcert({ concert, onChange, onDeleted }: { concert: ConcertRow; onChange: (msg: string) => void; onDeleted: (msg: string) => void }) {
  const [videos, setVideos] = useState<Video[] | null>(null)
  const [perfs, setPerfs] = useState<Perf[]>([])
  const [editing, setEditing] = useState(false)
  const [msg, setMsg] = useState<Msg>(null)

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

  async function togglePublic() {
    const { error } = await supabase.from('concerts').update({ is_public: !concert.is_public }).eq('id', concert.id)
    if (error) return setMsg({ kind: 'error', text: 'Modification impossible.' })
    onChange(concert.is_public ? `« ${concert.title} » n’est plus sur la page publique.` : `« ${concert.title} » est maintenant visible sur la page publique.`)
  }

  async function removeVideo(v: Video) {
    if (!confirm(`Retirer la vidéo « ${v.title || v.url} » ?`)) return
    await supabase.from('concert_videos').delete().eq('id', v.id)
    load()
  }

  async function removeConcert() {
    if (!confirm(`Supprimer définitivement « ${concert.title} » ?\n\nSes vidéos et l’historique des morceaux joués ce jour-là seront effacés. Les morceaux eux-mêmes restent.`)) return
    const { error } = await supabase.rpc('concert_delete', { p_concert: concert.id })
    if (error) return setMsg({ kind: 'error', text: error.message })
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
          <Button variant={concert.is_public ? 'secondary' : 'primary'} onClick={togglePublic}>
            {concert.is_public ? 'Retirer de la page publique' : 'Mettre sur la page publique'}
          </Button>
        </div>
      )}

      <section>
        <h3 className="mb-2 text-lg font-semibold">Vidéos</h3>
        {videos === null ? (
          <Spinner />
        ) : (
          <>
            {videos.length === 0 && <p className="mb-2 text-muted">Aucune vidéo. Mets les vidéos sur YouTube (en « non répertoriée » si tu veux), puis colle le lien ici.</p>}
            <ul className="mb-3 flex flex-col gap-2">
              {videos.map((v) => (
                <li key={v.id} className="flex items-center justify-between gap-2 rounded-xl bg-paper px-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{v.title || 'Vidéo'}</span>
                    <a href={v.url} target="_blank" rel="noopener noreferrer" className="block truncate text-sm text-accent hover:underline">{v.url}</a>
                    {!youtubeId(v.url) && <span className="text-sm text-amber-300">Pas un lien YouTube : il apparaîtra comme simple lien sur la page publique.</span>}
                  </span>
                  <button onClick={() => removeVideo(v)} className="min-h-11 shrink-0 text-red-400 hover:underline">Retirer</button>
                </li>
              ))}
            </ul>
            <AddVideo concertId={concert.id} nextPosition={videos.length} onAdded={load} />
          </>
        )}
      </section>

      {perfs.length > 0 && (
        <section>
          <h3 className="mb-1 text-lg font-semibold">Morceaux joués</h3>
          <p className="mb-2 text-muted">Pour chaque morceau, indique la vidéo et le moment où il commence : on pourra le retrouver depuis sa fiche.</p>
          <ul className="flex flex-col gap-2">
            {perfs.map((p) => <PerfRow key={p.id + (p.video_url ?? '') + (p.start_seconds ?? '')} perf={p} videos={videos ?? []} onSaved={load} />)}
          </ul>
        </section>
      )}

      <div className="border-t border-line pt-4">
        <Button variant="danger" onClick={removeConcert}>Supprimer ce concert</Button>
      </div>
    </Card>
  )
}

function AddVideo({ concertId, nextPosition, onAdded }: { concertId: string; nextPosition: number; onAdded: () => void }) {
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!/^https?:\/\/\S+$/i.test(url.trim())) return setError('Le lien doit commencer par https://')
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('concert_videos').insert({ concert_id: concertId, url: url.trim(), title: title.trim() || null, position: nextPosition })
    setBusy(false)
    if (error) return setError('Ajout impossible.')
    setUrl('')
    setTitle('')
    onAdded()
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-xl border border-dashed border-line p-3">
      <Field label="Lien de la vidéo" type="url" inputMode="url" required placeholder="https://youtu.be/…" value={url} onChange={(e) => setUrl(e.target.value)} />
      <Field label="Titre (facultatif)" maxLength={200} placeholder="ex. Le concert en entier, Rappel…" value={title} onChange={(e) => setTitle(e.target.value)} />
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

  const select = 'min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-field px-3 text-base'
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
          <input value={start} onChange={(e) => setStart(e.target.value)} placeholder="début 12:34" aria-label="Début dans la vidéo" inputMode="numeric" className="min-h-11 w-28 rounded-xl border border-line bg-field px-3 text-base" />
        )}
        {dirty && <Button variant="secondary" onClick={save}>Enregistrer</Button>}
      </div>
      {error && <p className="mt-1 text-sm text-red-400">{error}</p>}
    </li>
  )
}
