import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useMe } from '../lib/auth'
import { buildQueue, usePlayer, type QueueItem } from '../lib/player'
import { PROGRESS_LABEL, type Progress } from '../lib/types'

export interface ProgramSong {
  id: string
  title: string
  artist: string
  duration_sec: number | null
  song_members: { member_id: string; progress: Progress; profiles: { display_name: string; active: boolean } }[]
}

const NEXT: Record<Progress, Progress> = { a_apprendre: 'en_cours', en_cours: 'pret', pret: 'a_apprendre' }
const DOT: Record<Progress, string> = { a_apprendre: 'bg-gray-300', en_cours: 'bg-amber-500', pret: 'bg-green-600' }
const CHIP: Record<Progress, string> = {
  a_apprendre: 'border-gray-300 bg-gray-50 text-gray-700',
  en_cours: 'border-amber-300 bg-amber-50 text-amber-900',
  pret: 'border-green-300 bg-green-50 text-green-900',
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden>
      <path d={d} />
    </svg>
  )
}
const PLAY = 'M8 5v14l11-7z'
const PAUSE = 'M6 5h4v14H6zm8 0h4v14h-4z'
const LOOP_ONE = 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4zm-4-2V9h-1l-2 1v1h1.5v4H13z'

/** Programme d'un concert : écoute morceau par morceau, et où en est chacun. */
export default function ConcertProgram({ songs }: { songs: ProgramSong[] }) {
  const me = useMe()
  const player = usePlayer()
  const [items, setItems] = useState<QueueItem[] | null>(null)
  const [rows, setRows] = useState(songs)

  useEffect(() => setRows(songs), [songs])
  useEffect(() => {
    buildQueue(songs).then(({ items }) => setItems(items))
  }, [songs])

  async function bump(songId: string, current: Progress) {
    const progress = NEXT[current]
    setRows((list) => list.map((s) => (s.id !== songId ? s : { ...s, song_members: s.song_members.map((m) => (m.member_id === me.id ? { ...m, progress } : m)) })))
    await supabase.from('song_members').update({ progress }).eq('song_id', songId).eq('member_id', me.id)
  }

  function play(songId: string, loopOne: boolean) {
    if (!items) return
    const i = items.findIndex((it) => it.songId === songId)
    if (i < 0) return
    const sameQueue = player.queue.length === items.length && player.queue.every((q, k) => q.key === items[k]!.key)
    if (sameQueue && player.index === i) {
      if (!loopOne) return player.toggle()
      player.setLoop(player.loop === 'one' ? 'off' : 'one')
      if (!player.playing) player.toggle()
      return
    }
    player.setLoop(loopOne ? 'one' : player.loop === 'one' ? 'off' : player.loop)
    if (sameQueue) player.playAt(i)
    else player.playQueue(items, i)
  }

  const active = (s: ProgramSong) => s.song_members.filter((m) => m.profiles.active)
  const readySongs = rows.filter((s) => active(s).length > 0 && active(s).every((m) => m.progress === 'pret')).length
  const mineTotal = rows.filter((s) => active(s).some((m) => m.member_id === me.id))
  const mineReady = mineTotal.filter((s) => active(s).find((m) => m.member_id === me.id)?.progress === 'pret').length

  return (
    <div>
      <div className="mb-3 rounded-xl bg-accent-soft px-4 py-3">
        <p className="font-semibold">
          Prêts pour tout le groupe : {readySongs}/{rows.length}
          {mineTotal.length > 0 && <span className="font-normal"> · toi : {mineReady}/{mineTotal.length}</span>}
        </p>
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {(['a_apprendre', 'en_cours', 'pret'] as Progress[]).map((p) => (
            <span key={p} className="flex items-center gap-1.5"><span className={`h-3 w-3 rounded-full ${DOT[p]}`} />{PROGRESS_LABEL[p]}</span>
          ))}
          <span className="text-muted">· touche ta pastille pour avancer</span>
        </p>
      </div>

      <ol className="flex flex-col gap-2">
        {rows.map((s, i) => {
          const item = items?.find((it) => it.songId === s.id)
          const isCurrent = player.current?.songId === s.id
          const members = active(s).sort((a, b) => Number(b.member_id === me.id) - Number(a.member_id === me.id) || a.profiles.display_name.localeCompare(b.profiles.display_name))
          return (
            <li key={s.id} className={`rounded-xl border bg-card px-3 py-3 ${isCurrent ? 'border-accent' : 'border-line'}`}>
              <div className="flex items-center gap-2">
                <span className="w-6 shrink-0 text-center font-semibold text-muted">{isCurrent && player.playing ? '♪' : i + 1}</span>
                <Link to={`/morceau/${s.id}`} className="min-w-0 flex-1 hover:underline">
                  <span className="block truncate font-semibold">{s.title}</span>
                  <span className="block truncate text-sm text-muted">
                    {s.artist}
                    {items === null ? '' : item ? ` · ${item.source.kind === 'audio' ? '🎧 audio' : '▶️ YouTube'}${item.label ? ` (${item.label})` : ''}` : ' · rien à écouter'}
                  </span>
                </Link>
                {item && (
                  <>
                    <button
                      onClick={() => play(s.id, true)}
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${isCurrent && player.loop === 'one' ? 'bg-accent-soft text-accent-dark' : 'text-muted hover:bg-accent-soft'}`}
                      aria-label={`Lire ${s.title} en boucle`}
                      title="Lire ce morceau en boucle"
                    >
                      <Icon d={LOOP_ONE} />
                    </button>
                    <button
                      onClick={() => play(s.id, false)}
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${isCurrent ? 'bg-accent text-white' : 'border border-line text-accent hover:bg-accent-soft'}`}
                      aria-label={isCurrent && player.playing ? `Pause ${s.title}` : `Lire ${s.title} puis la suite du programme`}
                    >
                      <Icon d={isCurrent && player.playing ? PAUSE : PLAY} />
                    </button>
                  </>
                )}
              </div>
              {members.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5 pl-8">
                  {members.map((m) => {
                    const mine = m.member_id === me.id
                    const label = `${mine ? 'Toi' : m.profiles.display_name.split(' ')[0]}`
                    return (
                      <li key={m.member_id}>
                        {mine ? (
                          <button
                            onClick={() => bump(s.id, m.progress)}
                            className={`flex min-h-9 items-center gap-1.5 rounded-full border-2 px-2.5 text-sm font-semibold ${CHIP[m.progress]}`}
                            aria-label={`Ta progression : ${PROGRESS_LABEL[m.progress]}. Toucher pour changer.`}
                          >
                            <span className={`h-2.5 w-2.5 rounded-full ${DOT[m.progress]}`} />{label}
                          </button>
                        ) : (
                          <span className={`flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 text-sm ${CHIP[m.progress]}`} title={`${m.profiles.display_name} : ${PROGRESS_LABEL[m.progress]}`}>
                            <span className={`h-2.5 w-2.5 rounded-full ${DOT[m.progress]}`} />{label}
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
