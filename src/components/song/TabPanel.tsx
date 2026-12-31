import { Check, MoreHorizontal, Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth, useMe } from '../../lib/auth'
import { useMemberLook } from '../../lib/memberLook'
import { usePlayer } from '../../lib/player'
import { buildQueue, type QueueItem } from '../../lib/queue'
import { addTab, downloadTab, isPlaced, openPlayerTab, removeTab, TAB_ACCEPT, useSongTab, useTabFile, useTabSync, useTrack } from '../../lib/songTab'
import type { SongVersion } from '../../lib/types'
import MemberDot from '../MemberDot'
import TabIcon from '../TabIcon'
import TabView from '../TabView'
import { Notice, Spinner } from '../ui'
import type { SongLite } from './Versions'

export const tabChip = (on: boolean) =>
  `min-h-8 rounded-md border px-3 text-sm transition-colors duration-500 ${on ? 'border-outline/60 bg-accent-soft text-accent-dark' : 'border-line text-muted hover:text-ink'}`

/** Onglet Tablature : l'ajouter, la voir, la jouer. */
export default function TabPanel({ song, versions }: { song: SongLite; versions: SongVersion[] }) {
  const me = useMe()
  const { isAdmin } = useAuth()
  const look = useMemberLook()
  const p = usePlayer()
  const tab = useSongTab(song.id)
  const { file, failed } = useTabFile(tab)
  /** L'audio qui sera joué ; undefined : on ne sait pas encore. */
  const [item, setItem] = useState<QueueItem | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [whole, setWhole] = useState(false)
  useEffect(() => {
    let on = true
    buildQueue([song]).then((q) => on && setItem(q.items[0] ?? null))
    return () => { on = false }
  }, [song.id, song.reference_version_id, versions])

  const { sync, busy: searching, error: syncError, retry } = useTabSync(tab, file, item ?? null)
  const { index, track, set } = useTrack(tab, file, (sync?.tone ?? 0) + (song.play_semitones ?? 0))

  async function add(f: File | undefined) {
    if (!f) return
    setBusy(true)
    setError(await addTab(song.id, me.id, f))
    setBusy(false)
  }
  function play() {
    if (!item) return
    if (p.current?.songId !== song.id) p.playQueue([item])
    else if (!p.playing) p.toggle()
    openPlayerTab()
  }

  if (tab === undefined) return <Spinner />
  if (!tab)
    return (
      <div>
        <label className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed border-outline/40 px-4 py-7 text-center transition-colors duration-500 hover:border-outline ${busy ? 'pointer-events-none opacity-60' : ''}`}>
          <TabIcon className="mb-1 h-5 w-5 text-outline" />
          <span className="font-medium">{busy ? 'Envoi…' : 'Ajouter une tablature'}</span>
          <span className="text-sm text-muted">Fichier Guitar Pro ou MusicXML</span>
          <input type="file" accept={TAB_ACCEPT} className="sr-only" aria-label="Tablature" disabled={busy} onChange={(e) => { void add(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {error ? <div className="mt-3"><Notice kind="error">{error}</Notice></div> : <p className="mt-3 px-4 text-center text-sm text-muted">Elle se cale toute seule sur l’audio du morceau, et tout le groupe la voit.</p>}
      </div>
    )

  const state = item === null ? 'Ajoute un audio pour qu’elle suive la musique'
    : searching ? 'Calage sur l’audio…'
    : syncError ? null
    : !sync ? ''
    : !isPlaced(sync) ? 'Pas encore calée'
    : sync.quality === 'verifier' ? 'Calée, à vérifier à l’oreille'
    : 'ok'
  const full = whole || item === null
  return (
    <div>
      <div className="flex min-h-9 items-center gap-2 text-sm text-muted">
        <span className="flex min-w-0 flex-1 items-center gap-2" role="status">
          {searching && <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-line border-t-accent" />}
          {state === 'ok' ? <span className="flex items-center gap-1.5 text-ink"><Check className="h-3.5 w-3.5" aria-hidden /> Calée sur l’audio</span> : state}
          {syncError && <>{syncError} <button onClick={retry} className="ov min-h-8 rounded-md border border-line px-2 text-ink">Réessayer</button></>}
        </span>
        {tab.added_by && <MemberDot name={`Ajoutée par ${look.name(tab.added_by) ?? 'un ancien membre'}`} label={look.label(tab.added_by) ?? '?'} color={look.color(tab.added_by)} size={24} />}
        <details className="relative shrink-0">
          <summary className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-full hover:bg-accent-soft" aria-label="Options de la tablature"><MoreHorizontal className="h-5 w-5" aria-hidden /></summary>
          <div className="absolute right-0 z-20 mt-1 w-52 overflow-hidden rounded-xl bg-card py-1 text-ink shadow-lg">
            <button onClick={async () => setError(await downloadTab(tab))} className="flex min-h-9 w-full items-center px-4 text-left hover:bg-accent-soft">Télécharger le fichier</button>
            {(tab.added_by === me.id || isAdmin) && (
              <button onClick={async () => { if (confirm('Supprimer cette tablature pour tout le groupe ?')) setError(await removeTab(tab)) }} className="flex min-h-9 w-full items-center px-4 text-left text-red-400 hover:bg-accent-soft">Supprimer</button>
            )}
          </div>
        </details>
      </div>
      {(error || failed) && <div className="mt-2"><Notice kind="error">{error ?? 'La tablature n’a pas pu être ouverte. Recharge la page.'}</Notice></div>}
      {!file && !failed && <Spinner />}
      {file && track && (
        <div className="reveal">
          {file.tracks.filter((t) => t.strings.length).length > 1 && (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {file.tracks.map((t, i) => t.strings.length > 0 && <button key={i} onClick={() => set({ track: i })} aria-pressed={i === index} className={tabChip(i === index)}>{t.name}</button>)}
            </div>
          )}
          <div className={full ? 'mt-3' : 'pointer-events-none mt-3 max-h-60 overflow-hidden [mask-image:linear-gradient(#000_45%,transparent)]'}>
            <TabView file={file} track={track} />
          </div>
          {item && (
            <button onClick={play} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-outline/60 bg-accent-soft font-medium text-accent-dark transition-colors duration-500 hover:bg-outline/20">
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden /> Jouer avec la tablature
            </button>
          )}
          {item && <button onClick={() => setWhole(!whole)} className="mx-auto mt-2 block min-h-9 px-3 text-sm text-muted hl">{whole ? 'Réduire' : 'Tout voir'}</button>}
        </div>
      )}
    </div>
  )
}
