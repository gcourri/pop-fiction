import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Grip, useSortable } from './sortable'
import { buildQueue, usePlayer, type QueueItem } from '../lib/player'

export interface ListSong {
  id: string
  title: string
  artist: string
}

const PLAY = 'M8 5v14l11-7z'
const PAUSE = 'M6 5h4v14H6zm8 0h4v14h-4z'

/** Liste de morceaux : ▶ lance la lecture à partir de ce morceau et enchaîne la suite. */
export default function SongList({
  songs,
  cueFirst = false,
  numbered = false,
  aside,
  highlight,
  onReorder,
}: {
  songs: ListSong[]
  cueFirst?: boolean
  numbered?: boolean
  /** Glisser-déposer : reçoit les morceaux dans leur nouvel ordre. */
  onReorder?: (ids: string[]) => void
  /** À droite du titre (ex. qui chante). */
  aside?: (songId: string) => ReactNode
  /** Morceaux mis en avant quand rien ne joue (ex. ceux du prochain concert). */
  highlight?: Set<string>
}) {
  const player = usePlayer()
  const [items, setItems] = useState<QueueItem[] | null>(null)
  const sort = useSortable(songs.map((s) => s.id), onReorder ?? (() => {}))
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
    <ol ref={sort.list} className="stagger -mx-1.5 flex flex-col gap-1.5">
      {songs.map((s, k) => {
        const playable = items?.some((it) => it.songId === s.id)
        const isCurrent = player.current?.songId === s.id
        return (
          <li
            key={s.id}
            style={onReorder && sort.rowStyle(k)}
            className={`flex min-h-10 items-center gap-3 rounded-sm border py-1.5 pr-1.5 pl-2.5 transition-colors duration-500 ${isCurrent ? 'active-soft' : highlight?.has(s.id) ? 'border-transparent bg-white/[0.03]' : 'border-transparent'}`}
          >
            {onReorder && <Grip label={s.title} {...sort.handle(k)} />}
            {numbered && (
              <span className={`w-[22px] shrink-0 font-display text-xs tabular-nums ${isCurrent ? 'text-outline' : 'text-muted'}`}>
                {String(k + 1).padStart(2, '0')}
              </span>
            )}
            <Link to={`/morceau/${s.id}`} className="block min-w-0 flex-1 py-1 transition-colors duration-500 hover:text-accent-dark">
              <span className="block truncate text-base leading-tight font-medium">
                {isCurrent && (
                  <span className={`eq ${player.playing ? '' : 'paused'}`} aria-hidden><i /><i /><i /><i /></span>
                )}
                {s.title}
              </span>
              {s.artist && <span className="block truncate text-sm text-muted">{s.artist}</span>}
            </Link>
            {aside?.(s.id)}
            {playable ? (
              <button
                onClick={() => play(s.id)}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors duration-500 ${
                  isCurrent ? 'border-outline bg-outline text-paper' : 'border-line bg-white/5 text-ink hover:border-outline/60'
                }`}
                aria-label={isCurrent && player.playing ? `Pause ${s.title}` : `Lire ${s.title}`}
              >
                <svg viewBox="0 0 24 24" className="h-[13px] w-[13px]" fill="currentColor" aria-hidden>
                  <path d={isCurrent && player.playing ? PAUSE : PLAY} />
                </svg>
              </button>
            ) : (
              <Link
                to={`/morceau/${s.id}`}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-dashed border-muted/40 text-muted/70"
                aria-label={`${s.title} : pas encore d’audio. Ouvrir la fiche pour en ajouter un.`}
                title="Pas encore d’audio : ajoute-le sur la fiche du morceau"
              >
                <svg viewBox="0 0 24 24" className="h-[13px] w-[13px]" fill="currentColor" aria-hidden>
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
