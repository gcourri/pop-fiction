import { MoreHorizontal, SlidersHorizontal } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth, useMe } from '../../lib/auth'
import { youtubeEmbed, youtubeId } from '../../lib/format'
import { removeAudio, uploadAudio } from '../../lib/audio'
import { usePlayer, versionSource } from '../../lib/player'
import { KIND_LABEL, type SongVersion } from '../../lib/types'
import { Button, Notice } from '../ui'

export interface SongLite { id: string; title: string; artist: string; reference_version_id: string | null; play_semitones?: number }

const versionName = (v: SongVersion) => v.label || KIND_LABEL[v.kind]
export const isYouTube = (v: SongVersion) => Boolean(v.url && youtubeId(v.url))

interface Common {
  song: SongLite
  versions: SongVersion[]
  reload: () => void
  onReferenceChange: (id: string | null) => void
}

function useActions({ song, reload, onReferenceChange }: Common) {
  const [error, setError] = useState<string | null>(null)
  async function setReference(v: SongVersion) {
    const { error } = await supabase.from('songs').update({ reference_version_id: v.id }).eq('id', song.id)
    if (error) return setError('Modification impossible.')
    onReferenceChange(v.id)
  }
  async function remove(v: SongVersion) {
    if (!confirm(`Supprimer « ${versionName(v)} » ?`)) return
    const { error } = await supabase.from('song_versions').delete().eq('id', v.id)
    if (error) return setError('Suppression impossible.')
    if (v.audio_path) await removeAudio([v.audio_path, ...Object.values(v.stems ?? {})])
    if (song.reference_version_id === v.id) onReferenceChange(null)
    reload()
  }
  return { error, setReference, remove }
}

function Menu({ v, song, onFirst, onDelete }: { v: SongVersion; song: SongLite; onFirst: () => void; onDelete: () => void }) {
  const me = useMe()
  const { isAdmin } = useAuth()
  const canDelete = v.added_by === me.id || isAdmin
  const canFirst = !v.private && v.id !== song.reference_version_id
  if (!canDelete && !canFirst) return null
  return (
    <details className="relative shrink-0">
      <summary className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-full text-lg text-muted hover:bg-accent-soft" aria-label={`Options pour ${versionName(v)}`}><MoreHorizontal className="h-5 w-5" aria-hidden /></summary>
      <div className="absolute right-0 z-20 mt-1 w-48 overflow-hidden rounded-xl border border-line bg-card py-1 shadow-lg">
        {canFirst && <button onClick={onFirst} className="flex min-h-9 w-full items-center px-4 text-left hover:bg-accent-soft">Mettre en premier</button>}
        {canDelete && <button onClick={onDelete} className="flex min-h-9 w-full items-center px-4 text-left text-red-400 hover:bg-accent-soft">Supprimer</button>}
      </div>
    </details>
  )
}

const first = (ref: string | null) => (a: SongVersion, b: SongVersion) => Number(b.id === ref) - Number(a.id === ref)

/** Onglet YouTube : la vidéo choisie s'affiche, les autres en boutons au-dessus. */
export function YouTubeTab(props: Common) {
  const { song, versions } = props
  const { error, setReference, remove } = useActions(props)
  const [shown, setShown] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const videos = versions.filter(isYouTube).sort(first(song.reference_version_id))
  const v = videos.find((x) => x.id === shown) ?? videos[0]
  return (
    <div className="flex flex-col gap-3">
      {videos.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {videos.map((x) => (
            <button key={x.id} onClick={() => setShown(x.id)} className={`min-h-9 rounded-md border px-3 text-sm font-semibold ${x.id === v?.id ? 'border-outline/60 bg-accent-soft text-accent-dark' : 'border-line bg-card'}`}>
              {versionName(x)}
            </button>
          ))}
        </div>
      )}
      {v && (
        <div>
          <div className="aspect-video overflow-hidden rounded-xl bg-black">
            <iframe key={v.id} src={youtubeEmbed(v.url!)!} title={`${song.title} — ${versionName(v)}`} className="h-full w-full" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted">{versionName(v)}</span>
            <Menu v={v} song={song} onFirst={() => setReference(v)} onDelete={() => remove(v)} />
          </div>
        </div>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {adding ? (
        <AddForm songId={song.id} kinds={['youtube']} onDone={(ok) => { setAdding(false); if (ok) props.reload() }} />
      ) : (
        <div><Button variant="secondary" onClick={() => setAdding(true)}>+ Vidéo YouTube</Button></div>
      )}
    </div>
  )
}

/** Liste d'audios avec ▶ (et liens non lisibles avec ↗). */
export function AudioTab(props: Common) {
  const [adding, setAdding] = useState(false)
  const list = props.versions.filter((v) => !isYouTube(v)).sort(first(props.song.reference_version_id))
  return (
    <div className="flex flex-col gap-3">
      {list.length > 0 && <AudioRows {...props} versions={list} />}
      {adding ? (
        <AddForm songId={props.song.id} kinds={['fichier', 'lien']} onDone={(ok) => { setAdding(false); if (ok) props.reload() }} />
      ) : (
        <div><Button variant="secondary" onClick={() => setAdding(true)}>+ Audio</Button></div>
      )}
    </div>
  )
}

type AddKind = 'fichier' | 'lien' | 'youtube'

function AddForm({ songId, kinds, isPrivate = false, onDone }: { songId: string; kinds: AddKind[]; isPrivate?: boolean; onDone: (added: boolean) => void }) {
  const me = useMe()
  const [mode, setMode] = useState<AddKind>(kinds[0]!)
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
      if (mode === 'youtube' && !youtubeId(link)) return setError('Ce n’est pas un lien YouTube.')
      setBusy(true)
    }
    const { error } = await supabase.from('song_versions').insert({
      song_id: songId,
      kind: mode === 'fichier' ? 'repetition' : mode === 'youtube' ? 'originale' : 'autre',
      label: label.trim() || (mode === 'fichier' ? file!.name.replace(/\.[^.]+$/, '').slice(0, 200) : null),
      url: mode === 'fichier' ? null : link,
      audio_path: path,
      private: isPrivate,
      added_by: me.id,
    })
    setBusy(false)
    if (error) {
      if (path) await removeAudio([path])
      return setError('Ajout impossible. Réessaie.')
    }
    onDone(true)
  }

  const input = 'min-h-9 w-full rounded-xl border border-line bg-field px-3 py-2 text-base'
  const tab = (on: boolean) => `min-h-9 flex-1 rounded-lg px-3 font-semibold ${on ? 'bg-card text-ink shadow-sm' : 'text-muted'}`
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3">
      {kinds.length > 1 && (
        <div className="flex gap-1 rounded-xl bg-line/60 p-1">
          {kinds.map((k) => (
            <button key={k} type="button" className={tab(mode === k)} onClick={() => setMode(k)}>{k === 'fichier' ? 'Fichier audio' : k === 'lien' ? 'Lien' : 'YouTube'}</button>
          ))}
        </div>
      )}
      {mode === 'fichier' ? (
        <input type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.aac,.flac" aria-label="Fichier audio" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className={input} />
      ) : (
        <input type="url" inputMode="url" aria-label="Lien" placeholder={mode === 'youtube' ? 'Lien YouTube' : 'Lien mp3, Dropbox, Drive, tablature…'} value={url} onChange={(e) => setUrl(e.target.value)} className={input} />
      )}
      <input maxLength={200} aria-label="Nom" placeholder={mode === 'youtube' ? 'Nom (ex. Clip officiel, Live 1992)' : 'Nom (ex. Répète du mardi)'} value={label} onChange={(e) => setLabel(e.target.value)} className={input} />
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{busy ? 'Envoi…' : 'Ajouter'}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => onDone(false)}>Annuler</Button>
      </div>
    </form>
  )
}

/** Onglet Perso : vidéos et audios visibles seulement par soi (cover, tablature, tuto…). */
export function PersoTab(props: Common) {
  const [adding, setAdding] = useState(false)
  const mine = props.versions.filter((v) => v.private)
  const videos = mine.filter(isYouTube)
  const others = mine.filter((v) => !isYouTube(v))
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">Visible seulement par toi : ta cover, une tablature, un tuto…</p>
      {videos.length > 0 && <YouTubeOnly {...props} versions={videos} />}
      {others.length > 0 && <AudioRows {...props} versions={others} />}
      {adding ? (
        <AddForm songId={props.song.id} kinds={['youtube', 'lien', 'fichier']} isPrivate onDone={(ok) => { setAdding(false); if (ok) props.reload() }} />
      ) : (
        <div><Button variant="secondary" onClick={() => setAdding(true)}>+ Ajouter</Button></div>
      )}
    </div>
  )
}

function YouTubeOnly(props: Common) {
  const { song } = props
  const { setReference, remove } = useActions(props)
  return (
    <ul className="flex flex-col gap-3">
      {props.versions.map((v) => (
        <li key={v.id}>
          <div className="aspect-video overflow-hidden rounded-xl bg-black">
            <iframe src={youtubeEmbed(v.url!)!} title={`${song.title} — ${versionName(v)}`} className="h-full w-full" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted">{versionName(v)}</span>
            <Menu v={v} song={song} onFirst={() => setReference(v)} onDelete={() => remove(v)} />
          </div>
        </li>
      ))}
    </ul>
  )
}

function AudioRows(props: Common) {
  const { song } = props
  const player = usePlayer()
  const { setReference, remove } = useActions(props)
  const playable = props.versions.filter((v) => versionSource(v))
  function play(v: SongVersion) {
    const key = `${song.id}:${v.id}`
    if (player.current?.key === key) return player.toggle()
    const items = playable.map((x) => ({ key: `${song.id}:${x.id}`, songId: song.id, title: song.title, artist: song.artist, label: versionName(x), source: versionSource(x)!, tone: x.private ? null : (song.play_semitones ?? 0) }))
    player.playQueue(items, items.findIndex((i) => i.key === key))
  }
  return (
    <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-card">
      {props.versions.map((v) => {
        const isCurrent = player.current?.key === `${song.id}:${v.id}`
        return (
          <li key={v.id} className="flex items-center gap-2 px-2 py-1">
            {versionSource(v) ? (
              <button onClick={() => play(v)} className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full group ${isCurrent ? 'text-accent-dark' : 'text-accent'}`} aria-label={`Écouter ${versionName(v)}`}>
                <span className={`flex h-8 w-8 items-center justify-center rounded-full ${isCurrent ? 'border border-outline/60 bg-accent-soft' : 'group-hover:bg-accent-soft'}`}><svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden><path d={isCurrent && player.playing ? 'M6 5h4v14H6zm8 0h4v14h-4z' : 'M8 5v14l11-7z'} /></svg></span>
              </button>
            ) : (
              <a href={v.url!} target="_blank" rel="noopener noreferrer" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-accent hover:bg-accent-soft" aria-label={`Ouvrir ${versionName(v)}`}>↗</a>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{versionName(v)}</span>
              {!v.private && <StemsState v={v} reload={props.reload} />}
            </span>
            <Menu v={v} song={song} onFirst={() => setReference(v)} onDelete={() => remove(v)} />
          </li>
        )
      })}
    </ul>
  )
}

/** Séparation des instruments d'un fichier déposé : bouton, travail en cours, prêt, échec. */
function StemsState({ v, reload }: { v: SongVersion; reload: () => void }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  if (!v.audio_path) return null
  async function ask() {
    setBusy(true)
    setNote(null)
    const { data, error } = await supabase.rpc('request_stems', { p_version: v.id })
    setBusy(false)
    if (error) return setNote('Impossible de lancer la séparation.')
    if (data === 'sans_lancement') setNote('En attente : le lancement automatique n’est pas encore réglé.')
    reload()
  }
  const link = 'ov shrink-0 rounded-sm px-1.5 text-accent disabled:opacity-40'
  const stuck = v.stems_updated_at != null && Date.now() - new Date(v.stems_updated_at).getTime() > 45 * 60 * 1000
  let body
  if (v.stems_status === 'pret') body = <span>Pistes séparées · voix, batterie, basse…</span>
  else if (v.stems_status === 'echec')
    body = (
      <>
        <span className="truncate" title={v.stems_error ?? undefined}>Séparation impossible</span>
        <button disabled={busy} onClick={ask} className={link}>Relancer</button>
      </>
    )
  else if (v.stems_status === 'en_attente' || v.stems_status === 'en_cours')
    body = (
      <>
        <span className="pulse-soft inline-block h-[5px] w-[5px] shrink-0 rounded-full bg-accent" aria-hidden />
        <span className="truncate">Séparation des instruments en cours…</span>
        {stuck && <button disabled={busy} onClick={ask} className={link}>Relancer</button>}
      </>
    )
  else
    body = (
      <button disabled={busy} onClick={ask} className="ov -ml-1 flex items-center gap-1 rounded-sm px-1 text-accent disabled:opacity-40">
        <SlidersHorizontal className="h-3 w-3" aria-hidden />
        {busy ? 'Lancement…' : 'Séparer les pistes'}
      </button>
    )
  return (
    <span className="block text-xs text-muted">
      <span className="flex min-h-5 items-center gap-1.5">{body}</span>
      {note && <span className="block">{note}</span>}
    </span>
  )
}
