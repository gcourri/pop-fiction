import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth, useMe } from '../../lib/auth'
import { formatDate } from '../../lib/format'
import { removeAudio, uploadAudio } from '../../lib/audio'
import { usePlayer, versionSource } from '../../lib/player'
import { KIND_LABEL, type SongVersion, type VersionKind } from '../../lib/types'
import { Button, Card, Field, Notice, Spinner } from '../ui'

const KINDS = Object.keys(KIND_LABEL) as VersionKind[]

export default function Versions({
  songId,
  referenceId,
  names,
  onReferenceChange,
  song,
}: {
  song: { title: string; artist: string }
  songId: string
  referenceId: string | null
  names: Map<string, string>
  onReferenceChange: (id: string | null) => void
}) {
  const me = useMe()
  const { isAdmin } = useAuth()
  const [versions, setVersions] = useState<SongVersion[] | null>(null)
  const player = usePlayer()
  const [adding, setAdding] = useState<'audio' | 'lien' | null>(null)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('song_versions').select('*').eq('song_id', songId).order('created_at', { ascending: false })
    const list = (data ?? []) as SongVersion[]
    setVersions(list)
  }, [songId])
  useEffect(() => {
    load()
  }, [load])

  async function setReference(v: SongVersion | null) {
    const { error } = await supabase.from('songs').update({ reference_version_id: v?.id ?? null }).eq('id', songId)
    if (error) return setMsg({ kind: 'error', text: error.message })
    onReferenceChange(v?.id ?? null)
  }

  async function remove(v: SongVersion) {
    if (!confirm(`Supprimer « ${v.label || KIND_LABEL[v.kind]} » ?${v.audio_path ? '\n\nLe fichier audio sera effacé définitivement.' : ''}`)) return
    const { error } = await supabase.from('song_versions').delete().eq('id', v.id)
    if (error) return setMsg({ kind: 'error', text: 'Suppression impossible.' })
    if (v.audio_path) await removeAudio([v.audio_path])
    if (referenceId === v.id) onReferenceChange(null)
    setMsg({ kind: 'ok', text: 'Supprimé.' })
    load()
  }

  // Une version de référence d'abord, puis les plus récentes.
  const sorted = (versions ?? []).slice().sort((a, b) => Number(b.id === referenceId) - Number(a.id === referenceId))

  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Écoutes et enregistrements</h2>
        {!adding && (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => { setAdding('audio'); setMsg(null) }}>+ Audio</Button>
            <Button variant="secondary" onClick={() => { setAdding('lien'); setMsg(null) }}>+ Lien</Button>
          </div>
        )}
      </div>

      {adding && (
        <AddVersion
          songId={songId}
          mode={adding}
          meId={me.id}
          onDone={(text) => {
            setAdding(null)
            if (text) {
              setMsg({ kind: 'ok', text })
              load()
            }
          }}
        />
      )}
      {msg && <div className="mb-2"><Notice kind={msg.kind}>{msg.text}</Notice></div>}

      {versions === null ? (
        <Spinner />
      ) : sorted.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-muted">
          Aucune écoute pour l’instant. Ajoute la version originale, un tuto ou l’enregistrement d’une répète.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sorted.map((v) => {
            const canEdit = v.added_by === me.id || isAdmin
            const source = versionSource(v)
            const isCurrent = player.current?.key === `${songId}:${v.id}`
            return (
              <li key={v.id} className={`rounded-xl border bg-card px-4 py-3 ${v.id === referenceId ? 'border-accent' : 'border-line'}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="font-semibold">
                    {v.id === referenceId && <span className="mr-1 text-accent" title="Version de référence">★</span>}
                    {v.label || KIND_LABEL[v.kind]}
                  </p>
                  <span className="text-sm text-muted">{KIND_LABEL[v.kind]}</span>
                </div>
                <p className="text-sm text-muted">
                  {[v.recorded_on && formatDate(v.recorded_on, { day: 'numeric', month: 'short', year: 'numeric' }), v.added_by && `ajouté par ${names.get(v.added_by) ?? 'un membre'}`]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {v.comment && <p className="mt-1 whitespace-pre-line">{v.comment}</p>}
                {source && (
                  <Button
                    variant={isCurrent ? 'primary' : 'secondary'}
                    className="mt-2"
                    onClick={() =>
                      isCurrent
                        ? player.toggle()
                        : player.playQueue([{ key: `${songId}:${v.id}`, songId, title: song.title, artist: song.artist, label: v.label || KIND_LABEL[v.kind], source }])
                    }
                  >
                    {isCurrent && player.playing ? '❚❚ Pause' : '▶ Écouter'}
                  </Button>
                )}
                {v.url && (
                  <a href={v.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
                    ▶ Ouvrir le lien
                  </a>
                )}
                <div className="mt-1 flex flex-wrap gap-x-4">
                  {v.id !== referenceId ? (
                    <button onClick={() => setReference(v)} className="min-h-11 text-accent hover:underline">Choisir comme référence</button>
                  ) : (
                    <button onClick={() => setReference(null)} className="min-h-11 text-muted hover:underline">Retirer la référence</button>
                  )}
                  {canEdit && <button onClick={() => remove(v)} className="min-h-11 text-red-700 hover:underline">Supprimer</button>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function AddVersion({ songId, mode, meId, onDone }: { songId: string; mode: 'audio' | 'lien'; meId: string; onDone: (msg?: string) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [url, setUrl] = useState('')
  const [kind, setKind] = useState<VersionKind>(mode === 'audio' ? 'repetition' : 'originale')
  const [label, setLabel] = useState('')
  const [date, setDate] = useState(mode === 'audio' ? new Date().toISOString().slice(0, 10) : '')
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    let path: string | null = null
    if (mode === 'audio') {
      if (!file) return setError('Choisis un fichier.')
      setBusy(true)
      const up = await uploadAudio(songId, file)
      if (up.error) {
        setBusy(false)
        return setError(up.error)
      }
      path = up.path!
    } else {
      if (!/^https?:\/\/\S+$/i.test(url.trim())) return setError('Le lien doit commencer par http:// ou https://')
      setBusy(true)
    }
    const { error } = await supabase.from('song_versions').insert({
      song_id: songId,
      kind,
      label: label.trim() || null,
      url: mode === 'lien' ? url.trim() : null,
      audio_path: path,
      recorded_on: date || null,
      comment: comment.trim() || null,
      added_by: meId,
    })
    setBusy(false)
    if (error) {
      if (path) await removeAudio([path])
      return setError('Enregistrement impossible. Vérifie les informations et réessaie.')
    }
    onDone(mode === 'audio' ? 'Enregistrement ajouté.' : 'Lien ajouté.')
  }

  const input = 'min-h-11 w-full rounded-xl border border-line bg-white px-3 py-2 text-base'
  return (
    <Card className="mb-3">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <h3 className="font-semibold">{mode === 'audio' ? 'Ajouter un enregistrement' : 'Ajouter un lien'}</h3>
        {mode === 'audio' ? (
          <label className="block">
            <span className="mb-1 block font-medium">Fichier audio</span>
            <input type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.aac,.flac" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} className={input} />
            <span className="mt-1 block text-sm text-muted">mp3, m4a (mémo vocal), wav, ogg… 20 Mo maximum (environ 15 min en mp3).</span>
          </label>
        ) : (
          <Field label="Lien" type="url" inputMode="url" required placeholder="https://www.youtube.com/…" value={url} onChange={(e) => setUrl(e.target.value)} />
        )}
        <label className="block">
          <span className="mb-1 block font-medium">Type</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as VersionKind)} className={input}>
            {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </label>
        <Field label="Titre (facultatif)" maxLength={200} placeholder={mode === 'audio' ? 'ex. Répète du mardi' : 'ex. Tuto basse'} value={label} onChange={(e) => setLabel(e.target.value)} />
        <Field label="Date (facultatif)" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <label className="block">
          <span className="mb-1 block font-medium">Commentaire (facultatif)</span>
          <textarea rows={2} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} className={input} />
        </label>
        {error && <Notice kind="error">{error}</Notice>}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>{busy ? (mode === 'audio' ? 'Envoi du fichier…' : 'Ajout…') : 'Ajouter'}</Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => onDone()}>Annuler</Button>
        </div>
      </form>
    </Card>
  )
}
