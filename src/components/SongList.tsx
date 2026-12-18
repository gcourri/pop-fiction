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
    <ol className="stagger -mx-1.5 flex flex-col gap-1.5">
      {songs.map((s, k) => {
        const playable = items?.some((it) => it.songId === s.id)
        const isCurrent = player.current?.songId === s.id
        return (
          <li
            key={s.id}
            className={`flex min-h-16 items-center gap-3.5 rounded-[18px] border py-2 pr-2 pl-3 transition-colors duration-500 ${isCurrent ? 'active-soft' : 'border-transparent'}`}
          >
            {numbered && (
              <span className={`w-[26px] shrink-0 font-display text-sm tabular-nums ${isCurrent ? 'text-outline' : 'text-muted'}`}>
                {String(k + 1).padStart(2, '0')}
              </span>
            )}
            <Link to={`/morceau/${s.id}`} className="block min-w-0 flex-1 py-1 transition-colors duration-500 hover:text-accent-dark">
              <span className="block truncate text-lg leading-tight font-semibold">
                {isCurrent && (
                  <span className={`eq ${player.playing ? '' : 'paused'}`} aria-hidden><i /><i /><i /><i /></span>
                )}
                {s.title}
              </span>
              {s.artist && <span className="block truncate text-base text-muted">{s.artist}</span>}
            </Link>
            {playable ? (
              <button
                onClick={() => play(s.id)}
                className={`round flex h-12 w-12 shrink-0 items-center justify-center rounded-full border transition-colors duration-500 ${
                  isCurrent ? 'border-outline bg-outline text-paper' : 'border-line bg-white/5 text-ink hover:border-outline/60'
                }`}
                aria-label={isCurrent && player.playing ? `Pause ${s.title}` : `Lire ${s.title}`}
              >
                <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor" aria-hidden>
                  <path d={isCurrent && player.playing ? PAUSE : PLAY} />
                </svg>
              </button>
            ) : (
              <Link
                to={`/morceau/${s.id}`}
                className="round flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-dashed border-muted/40 text-muted/70"
                aria-label={`${s.title} : pas encore d’audio. Ouvrir la fiche pour en ajouter un.`}
                title="Pas encore d’audio : ajoute-le sur la fiche du morceau"
              >
                <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor" aria-hidden>
                  <path d={PLAY} />
                </svg>
              </Link>
            )}
          </li>
        )
      })}
    </ol>
  )
}
