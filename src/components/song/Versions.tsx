import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth, useMe } from '../../lib/auth'
import { youtubeEmbed, youtubeId } from '../../lib/format'
import { removeAudio, uploadAudio } from '../../lib/audio'
import { usePlayer, versionSource } from '../../lib/player'
import { KIND_LABEL, type SongVersion } from '../../lib/types'
import { Button, Notice } from '../ui'

interface Song { id: string; title: string; artist: string; reference_version_id: string | null }

const name = (v: SongVersion) => v.label || KIND_LABEL[v.kind]

/** Vidéo YouTube en haut de la fiche, puis les audios à écouter. */
export default function Versions({ song, onReferenceChange }: { song: Song; onReferenceChange: (id: string | null) => void }) {
  const me = useMe()
  const { isAdmin } = useAuth()
  const player = usePlayer()
  const [versions, setVersions] = useState<SongVersion[] | null>(null)
  const [video, setVideo] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('song_versions').select('*').eq('song_id', song.id).order('created_at', { ascending: false })
    setVersions((data ?? []) as SongVersion[])
  }, [song.id])
  useEffect(() => {
    load()
  }, [load])

  if (!versions) return null
  const ref = song.reference_version_id
  const first = (a: SongVersion, b: SongVersion) => Number(b.id === ref) - Number(a.id === ref)
  const videos = versions.filter((v) => v.url && youtubeId(v.url)).sort(first)
  const listen = versions.filter((v) => !(v.url && youtubeId(v.url))).sort(first)
  const shownVideo = videos.find((v) => v.id === video) ?? videos[0]
  const playable = listen.filter((v) => versionSource(v))

  function play(v: SongVersion) {
    const key = `${song.id}:${v.id}`
    if (player.current?.key === key) return player.toggle()
    const items = playable.map((x) => ({ key: `${song.id}:${x.id}`, songId: song.id, title: song.title, artist: song.artist, label: name(x), source: versionSource(x)! }))
    player.playQueue(items, items.findIndex((i) => i.key === key))
  }

  async function setReference(v: SongVersion) {
    const { error } = await supabase.from('songs').update({ reference_version_id: v.id }).eq('id', song.id)
    if (error) return setError('Modification impossible.')
    onReferenceChange(v.id)
  }

  async function remove(v: SongVersion) {
    if (!confirm(`Supprimer « ${name(v)} » ?`)) return
    const { error } = await supabase.from('song_versions').delete().eq('id', v.id)
    if (error) return setError('Suppression impossible.')
    if (v.audio_path) await removeAudio([v.audio_path])
    if (ref === v.id) onReferenceChange(null)
    load()
  }

  const menu = (v: SongVersion) => {
    const canDelete = v.added_by === me.id || isAdmin
    return (
      <details className="relative shrink-0">
        <summary className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full text-xl text-muted hover:bg-accent-soft" aria-label={`Options pour ${name(v)}`}>⋯</summary>
        <div className="absolute right-0 z-20 mt-1 w-48 overflow-hidden rounded-xl border border-line bg-card py-1 shadow-lg">
          {v.id !== ref && <button onClick={() => setReference(v)} className="flex min-h-11 w-full items-center px-4 text-left hover:bg-accent-soft">Mettre en premier</button>}
          {canDelete && <button onClick={() => remove(v)} className="flex min-h-11 w-full items-center px-4 text-left text-red-700 hover:bg-accent-soft">Supprimer</button>}
        </div>
      </details>
    )
  }

  return (
    <>
      {shownVideo && (
        <section>
          <div className="aspect-video overflow-hidden rounded-xl bg-black">
            <iframe
              key={shownVideo.id}
              src={youtubeEmbed(shownVideo.url!)!}
              title={`${song.title} — vidéo`}
              className="h-full w-full"
              allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
            />
          </div>
          {videos.length > 1 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {videos.map((v) => (
                <span key={v.id} className="flex items-center">
                  <button
                    onClick={() => setVideo(v.id)}
                    className={`min-h-9 rounded-full border px-3 text-sm font-semibold ${v.id === shownVideo.id ? 'border-accent bg-accent text-white' : 'border-line bg-card'}`}
                  >
                    {name(v)}
                  </button>
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      <section>
        <div className="mb-1 flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Écouter</h2>
          {!adding && <Button variant={listen.length ? 'ghost' : 'secondary'} onClick={() => setAdding(true)}>+ Ajouter</Button>}
        </div>
        {adding && <AddVersion songId={song.id} meId={me.id} onDone={(added) => { setAdding(false); if (added) load() }} />}
        {error && <div className="mb-2"><Notice kind="error">{error}</Notice></div>}
        {listen.length === 0 && !adding ? (
          <p className="text-muted">Pas encore d’audio. Touche « + Ajouter » pour déposer un fichier ou coller un lien.</p>
        ) : listen.length === 0 ? null : (
          <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-card">
            {listen.map((v) => {
              const source = versionSource(v)
              const isCurrent = player.current?.key === `${song.id}:${v.id}`
              return (
                <li key={v.id} className="flex items-center gap-2 px-2 py-1">
                  {source ? (
                    <button
                      onClick={() => play(v)}
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${isCurrent ? 'bg-accent text-white' : 'text-accent hover:bg-accent-soft'}`}
                      aria-label={isCurrent && player.playing ? `Pause ${name(v)}` : `Écouter ${name(v)}`}
                    >
                      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden>
                        <path d={isCurrent && player.playing ? 'M6 5h4v14H6zm8 0h4v14h-4z' : 'M8 5v14l11-7z'} />
                      </svg>
                    </button>
                  ) : (
                    <a href={v.url!} target="_blank" rel="noopener noreferrer" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-accent hover:bg-accent-soft" aria-label={`Ouvrir ${name(v)}`}>↗</a>
                  )}
                  <span className={`min-w-0 flex-1 truncate font-semibold ${isCurrent ? 'text-accent-dark' : ''}`}>{name(v)}</span>
                  {menu(v)}
                </li>
              )
            })}
          </ul>
        )}
        {videos.length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-x-4">
            {videos.map((v) => (
              <li key={v.id} className="flex items-center text-sm text-muted">
                YouTube : {name(v)} {menu(v)}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}

function AddVersion({ songId, meId, onDone }: { songId: string; meId: string; onDone: (added: boolean) => void }) {
  const [mode, setMode] = useState<'fichier' | 'lien'>('fichier')
  const [file, setFile] = useState<File | null>(null)
  const [url, setUrl] = useState('')
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    let path: string | null = null
    const link = url.trim()
    if (mode === 'fichier') {
      if (!file) return setError('Choisis un fichier.')
      setBusy(true)
      const up = await uploadAudio(songId, file)
      if (up.error) {
        setBusy(false)
        return setError(up.error)
      }
      path = up.path!
    } else {
      if (!/^https?:\/\/\S+$/i.test(link)) return setError('Le lien doit commencer par https://')
      setBusy(true)
    }
    const { error } = await supabase.from('song_versions').insert({
      song_id: songId,
      kind: mode === 'fichier' ? 'repetition' : youtubeId(link) ? 'originale' : 'autre',
      label: label.trim() || (mode === 'fichier' ? file!.name.replace(/\.[^.]+$/, '').slice(0, 200) : null),
      url: mode === 'lien' ? link : null,
      audio_path: path,
      added_by: meId,
    })
    setBusy(false)
    if (error) {
      if (path) await removeAudio([path])
      return setError('Ajout impossible. Réessaie.')
    }
    onDone(true)
  }

  const input = 'min-h-11 w-full rounded-xl border border-line bg-white px-3 py-2 text-base'
  const tab = (on: boolean) => `min-h-11 flex-1 rounded-lg px-3 font-semibold ${on ? 'bg-card text-ink shadow-sm' : 'text-muted'}`
  return (
    <form onSubmit={submit} className="mb-3 flex flex-col gap-3 rounded-xl border border-line bg-card p-3">
      <div className="flex gap-1 rounded-xl bg-line/60 p-1">
        <button type="button" className={tab(mode === 'fichier')} onClick={() => setMode('fichier')}>Fichier audio</button>
        <button type="button" className={tab(mode === 'lien')} onClick={() => setMode('lien')}>Lien</button>
      </div>
      {mode === 'fichier' ? (
        <input type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.aac,.flac" aria-label="Fichier audio" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className={input} />
      ) : (
        <input type="url" inputMode="url" aria-label="Lien" placeholder="Lien YouTube, Dropbox, Drive, mp3…" value={url} onChange={(e) => setUrl(e.target.value)} className={input} />
      )}
      <input maxLength={200} aria-label="Nom" placeholder="Nom (ex. Répète du mardi)" value={label} onChange={(e) => setLabel(e.target.value)} className={input} />
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{busy ? 'Envoi…' : 'Ajouter'}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => onDone(false)}>Annuler</Button>
      </div>
    </form>
  )
}
