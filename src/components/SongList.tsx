import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { buildQueue, usePlayer, type QueueItem } from '../lib/player'

export interface ListSong {
  id: string
  title: string
  artist: string
}

const PLAY = 'M8 5v14l11-7z'
const PAUSE = 'M6 5h4v14H6zm8 0h4v14h-4z'

/** Liste de morceaux : ▶ lance la lecture à partir de ce morceau et enchaîne la suite. */
export default function SongList({ songs, cueFirst = false, numbered = false }: { songs: ListSong[]; cueFirst?: boolean; numbered?: boolean }) {
  const player = usePlayer()
  const [items, setItems] = useState<QueueItem[] | null>(null)
  const key = songs.map((s) => s.id).join(',')

  useEffect(() => {
    let alive = true
    buildQueue(songs).then(({ items }) => alive && setItems(items))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  // Lecteur toujours présent : on prépare le premier morceau (sans lancer la lecture).
  const { current, cue } = player
  useEffect(() => {
    if (cueFirst && items?.length && !current) cue(items, 0)
  }, [cueFirst, items, current, cue])

  function play(songId: string) {
    if (!items) return
    const i = items.findIndex((it) => it.songId === songId)
    if (i < 0) return
    const sameQueue = player.queue.length === items.length && player.queue.every((q, k) => q.key === items[k]!.key)
    if (sameQueue && player.index === i) return player.toggle()
    if (sameQueue) player.playAt(i)
    else player.playQueue(items, i)
  }

  return (
    <ul className="stagger flex flex-col divide-y divide-line rounded-xl border border-line bg-card">
      {songs.map((s, n) => {
        const playable = items?.some((it) => it.songId === s.id)
        const isCurrent = player.current?.songId === s.id
        return (
          <li key={s.id} className={`flex items-center gap-2 py-1 ${numbered ? 'pr-2 pl-3' : 'px-2'} ${isCurrent && numbered ? 'shadow-[inset_3px_0_0_var(--color-outline)]' : ''}`}>
            {numbered && (
              <span className={`w-9 shrink-0 font-poster text-[28px] leading-none tabular-nums ${isCurrent ? 'text-accent-dark' : 'text-[#5a5650]'}`} aria-hidden>
                {String(n + 1).padStart(2, '0')}
              </span>
            )}
            {playable ? (
              <button
                onClick={() => play(s.id)}
                className={`flex h-11 w-11 shrink-0 items-center justify-center round rounded-full group ${isCurrent ? 'text-accent-dark' : 'text-accent'}`}
                aria-label={isCurrent && player.playing ? `Pause ${s.title}` : `Lire ${s.title}`}
              >
                <span className={`flex h-8 w-8 items-center justify-center round rounded-full ${isCurrent ? 'border border-outline/60 bg-accent-soft' : 'group-hover:bg-accent-soft'}`}>
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
                    <path d={isCurrent && player.playing ? PAUSE : PLAY} />
                  </svg>
                </span>
              </button>
            ) : (
              <Link
                to={`/morceau/${s.id}`}
                className="flex h-11 w-11 shrink-0 items-center justify-center round rounded-full text-muted opacity-35 hover:bg-accent-soft"
                aria-label={`${s.title} : pas encore d’audio. Ouvrir la fiche pour en ajouter un.`}
                title="Pas encore d’audio : ajoute-le sur la fiche du morceau"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
                  <path d={PLAY} />
                </svg>
              </Link>
            )}
            <Link to={`/morceau/${s.id}`} className="flex min-h-11 min-w-0 flex-1 items-center py-1 hl hl-row">
              <span className="min-w-0">
                <span className={`font-semibold ${isCurrent ? 'text-accent-dark' : ''}`}>{s.title}</span>
                {s.artist && <span className="text-muted"> — {s.artist}</span>}
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
