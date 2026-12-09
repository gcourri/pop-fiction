import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import { youtubeId } from './format'
import { loadYouTube, YT_STATE, type YTPlayer } from './youtube'
import type { SongVersion } from './types'

export type Source = { kind: 'audio'; path: string } | { kind: 'youtube'; videoId: string }

export interface QueueItem {
  key: string
  songId: string
  title: string
  artist: string
  label: string
  source: Source
}

export type LoopMode = 'off' | 'all' | 'one'
export const RATES = [0.5, 0.75, 0.85, 1, 1.25] as const

interface PlayerState {
  queue: QueueItem[]
  index: number
  current: QueueItem | null
  playing: boolean
  time: number
  duration: number
  loop: LoopMode
  rate: number
  loadingTrack: boolean
  error: string | null
  /** Boucle sur un passage (A → B), en secondes. */
  ab: { a: number | null; b: number | null }
  setA: () => void
  setB: () => void
  clearAB: () => void
  /** Élément où le lecteur YouTube doit s'afficher (fourni par la barre de lecture). */
  ytHost: (el: HTMLDivElement | null) => void
  playQueue: (items: QueueItem[], start?: number) => void
  playAt: (i: number) => void
  toggle: () => void
  next: () => void
  prev: () => void
  seek: (t: number) => void
  setLoop: (l: LoopMode) => void
  setRate: (r: number) => void
  stop: () => void
}

const Ctx = createContext<PlayerState | null>(null)

/** Source jouable d'une version : fichier audio ou vidéo YouTube (les autres liens ne sont pas lisibles ici). */
export function versionSource(v: Pick<SongVersion, 'audio_path' | 'url'>): Source | null {
  if (v.audio_path) return { kind: 'audio', path: v.audio_path }
  const id = v.url ? youtubeId(v.url) : null
  return id ? { kind: 'youtube', videoId: id } : null
}

/**
 * Construit une liste de lecture à partir de morceaux. Pour chacun, l'audio passe avant YouTube :
 * 1. la référence si c'est un audio, 2. le dernier audio déposé,
 * 3. la référence si c'est une vidéo YouTube, 4. la dernière vidéo YouTube.
 * Audio et YouTube peuvent se suivre dans la même liste. Les morceaux sans rien de lisible
 * sont ignorés (leur nombre est renvoyé).
 */
export async function buildQueue(songs: { id: string; title: string; artist: string }[]): Promise<{ items: QueueItem[]; skipped: number }> {
  if (!songs.length) return { items: [], skipped: 0 }
  const ids = songs.map((s) => s.id)
  const [vRes, sRes] = await Promise.all([
    supabase.from('song_versions').select('id, song_id, kind, label, url, audio_path, created_at').in('song_id', ids).order('created_at', { ascending: false }),
    supabase.from('songs').select('id, reference_version_id').in('id', ids),
  ])
  const versions = (vRes.data ?? []) as (Pick<SongVersion, 'id' | 'song_id' | 'kind' | 'label' | 'url' | 'audio_path'>)[]
  const refs = new Map(((sRes.data ?? []) as { id: string; reference_version_id: string | null }[]).map((s) => [s.id, s.reference_version_id]))
  const items: QueueItem[] = []
  for (const s of songs) {
    const mine = versions.filter((v) => v.song_id === s.id)
    const ref = mine.find((v) => v.id === refs.get(s.id))
    const audio = mine.filter((v) => v.audio_path)
    const pick = [ref?.audio_path ? ref : undefined, ...audio, ref, ...mine].find((v) => v && versionSource(v))
    if (!pick) continue
    items.push({ key: `${s.id}:${pick.id}`, songId: s.id, title: s.title, artist: s.artist, label: pick.label || '', source: versionSource(pick)! })
  }
  return { items, skipped: songs.length - items.length }
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [loop, setLoopState] = useState<LoopMode>('off')
  const [rate, setRateState] = useState(1)
  const [loadingTrack, setLoadingTrack] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ab, setAb] = useState<{ a: number | null; b: number | null }>({ a: null, b: null })

  const audio = useRef<HTMLAudioElement | null>(null)
  const yt = useRef<YTPlayer | null>(null)
  const ytEl = useRef<HTMLDivElement | null>(null)
  const ytMount = useRef<HTMLDivElement | null>(null)
  const ytPoll = useRef<number | null>(null)
  // Valeurs lues dans les rappels (fin de piste…) sans recréer les écouteurs.
  const live = useRef({ queue, index, loop, rate, ab, time: 0 })
  live.current = { ...live.current, queue, index, loop, rate, ab }

  const current = queue[index] ?? null

  // ------------------------------------------------------------------ audio
  if (!audio.current && typeof Audio !== 'undefined') {
    audio.current = new Audio()
    audio.current.preload = 'auto'
  }

  const stopYtPoll = () => {
    if (ytPoll.current) window.clearInterval(ytPoll.current)
    ytPoll.current = null
  }

  const pauseAll = useCallback(() => {
    audio.current?.pause()
    try {
      yt.current?.pauseVideo()
    } catch {
      /* lecteur pas prêt */
    }
  }, [])

  const handleEnded = useCallback(() => {
    const { queue: q, index: i, loop: l } = live.current
    if (l === 'one') {
      if (q[i]?.source.kind === 'audio' && audio.current) {
        audio.current.currentTime = 0
        void audio.current.play()
      } else {
        yt.current?.seekTo(0, true)
        yt.current?.playVideo()
      }
      return
    }
    if (i + 1 < q.length) setIndex(i + 1)
    else if (l === 'all' && q.length) setIndex(0)
    else setPlaying(false)
  }, [])

  useEffect(() => {
    const a = audio.current
    if (!a) return
    const onTime = () => {
      const { ab: l } = live.current
      if (l.a != null && l.b != null && a.currentTime >= l.b) a.currentTime = l.a
      live.current.time = a.currentTime
      setTime(a.currentTime)
    }
    const onMeta = () => setDuration(Number.isFinite(a.duration) ? a.duration : 0)
    const onPlay = () => setPlaying(true)
    const onPause = () => setPlaying(false)
    const onErr = () => {
      if (live.current.queue[live.current.index]?.source.kind === 'audio') setError('Lecture impossible de ce fichier.')
    }
    a.addEventListener('timeupdate', onTime)
    a.addEventListener('loadedmetadata', onMeta)
    a.addEventListener('play', onPlay)
    a.addEventListener('pause', onPause)
    a.addEventListener('ended', handleEnded)
    a.addEventListener('error', onErr)
    return () => {
      a.removeEventListener('timeupdate', onTime)
      a.removeEventListener('loadedmetadata', onMeta)
      a.removeEventListener('play', onPlay)
      a.removeEventListener('pause', onPause)
      a.removeEventListener('ended', handleEnded)
      a.removeEventListener('error', onErr)
    }
  }, [handleEnded])

  // ------------------------------------------------------------- chargement
  useEffect(() => {
    if (!current) return
    let cancelled = false
    setError(null)
    setTime(0)
    setDuration(0)
    setAb({ a: null, b: null })
    setLoadingTrack(true)
    pauseAll()
    stopYtPoll()

    ;(async () => {
      if (current.source.kind === 'audio') {
        const { data, error } = await supabase.storage.from('audio').createSignedUrl(current.source.path, 3600)
        if (cancelled) return
        if (error || !data?.signedUrl) {
          setLoadingTrack(false)
          return setError('Fichier introuvable.')
        }
        const a = audio.current!
        a.src = data.signedUrl
        a.playbackRate = live.current.rate
        setLoadingTrack(false)
        a.play().catch(() => setPlaying(false))
      } else {
        try {
          const YT = await loadYouTube()
          if (cancelled) return
          const videoId = current.source.videoId
          if (yt.current) {
            yt.current.loadVideoById({ videoId })
          } else if (ytEl.current) {
            const mount = document.createElement('div')
            ytEl.current.appendChild(mount)
            ytMount.current = mount
            yt.current = new YT.Player(mount, {
              videoId,
              width: '100%',
              height: '100%',
              playerVars: { playsinline: 1, rel: 0, autoplay: 1 },
              events: {
                onReady: () => {
                  yt.current?.setPlaybackRate(live.current.rate)
                  yt.current?.playVideo()
                },
                onStateChange: (e) => {
                  if (e.data === YT_STATE.PLAYING) setPlaying(true)
                  if (e.data === YT_STATE.PAUSED) setPlaying(false)
                  if (e.data === YT_STATE.ENDED) handleEnded()
                },
                onError: () => setError('Cette vidéo ne peut pas être lue ici (restriction du propriétaire).'),
              },
            })
          }
          setLoadingTrack(false)
          ytPoll.current = window.setInterval(() => {
            try {
              const t = yt.current?.getCurrentTime() ?? 0
              const { ab: l } = live.current
              if (l.a != null && l.b != null && t >= l.b) yt.current?.seekTo(l.a, true)
              live.current.time = t
              setTime(t)
              setDuration(yt.current?.getDuration() ?? 0)
            } catch {
              /* pas prêt */
            }
          }, 200)
        } catch {
          if (!cancelled) {
            setLoadingTrack(false)
            setError('YouTube ne répond pas.')
          }
        }
      }
    })()

    return () => {
      cancelled = true
    }
    // Recharger seulement quand la piste change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.key, index, queue])

  // Écran verrouillé / casque : titre et commandes.
  useEffect(() => {
    if (!('mediaSession' in navigator) || !current) return
    navigator.mediaSession.metadata = new MediaMetadata({ title: current.title, artist: current.artist, album: 'Pop Fiction' })
    navigator.mediaSession.setActionHandler('previoustrack', () => prevRef.current())
    navigator.mediaSession.setActionHandler('nexttrack', () => nextRef.current())
    navigator.mediaSession.setActionHandler('play', () => toggleRef.current())
    navigator.mediaSession.setActionHandler('pause', () => toggleRef.current())
  }, [current])

  // ---------------------------------------------------------------- actions
  const playQueue = useCallback((items: QueueItem[], start = 0) => {
    if (!items.length) return
    setQueue(items)
    setIndex(Math.min(Math.max(start, 0), items.length - 1))
  }, [])

  const toggle = useCallback(() => {
    const it = live.current.queue[live.current.index]
    if (!it) return
    if (it.source.kind === 'audio') {
      const a = audio.current!
      if (a.paused) void a.play()
      else a.pause()
    } else if (yt.current) {
      if (yt.current.getPlayerState() === YT_STATE.PLAYING) yt.current.pauseVideo()
      else yt.current.playVideo()
    }
  }, [])

  const seek = useCallback((t: number) => {
    const it = live.current.queue[live.current.index]
    if (!it) return
    if (it.source.kind === 'audio' && audio.current) audio.current.currentTime = t
    else yt.current?.seekTo(t, true)
    setTime(t)
  }, [])

  const next = useCallback(() => {
    const { queue: q, index: i, loop: l } = live.current
    if (i + 1 < q.length) setIndex(i + 1)
    else if (l !== 'off' && q.length) setIndex(0)
  }, [])

  const prev = useCallback(() => {
    const { index: i } = live.current
    // Au-delà de 3 s : revenir au début du morceau, comme sur un lecteur classique.
    if (time > 3 || i === 0) seek(0)
    else setIndex(i - 1)
  }, [time, seek])

  const nextRef = useRef(next)
  const prevRef = useRef(prev)
  const toggleRef = useRef(toggle)
  nextRef.current = next
  prevRef.current = prev
  toggleRef.current = toggle

  const setRate = useCallback((r: number) => {
    setRateState(r)
    if (audio.current) audio.current.playbackRate = r
    try {
      yt.current?.setPlaybackRate(r)
    } catch {
      /* pas prêt */
    }
  }, [])

  const stop = useCallback(() => {
    pauseAll()
    stopYtPoll()
    if (audio.current) audio.current.removeAttribute('src')
    try {
      yt.current?.destroy()
    } catch {
      /* déjà détruit */
    }
    yt.current = null
    ytMount.current?.remove()
    ytMount.current = null
    setQueue([])
    setIndex(0)
    setPlaying(false)
  }, [pauseAll])

  // Boucle A-B : A = maintenant ; B = maintenant (doit être après A).
  const setA = useCallback(() => {
    const t = live.current.time
    setAb((cur) => ({ a: t, b: cur.b != null && cur.b > t + 0.5 ? cur.b : null }))
  }, [])
  const setB = useCallback(() => {
    const t = live.current.time
    setAb((cur) => {
      const a = cur.a ?? 0
      if (t <= a + 0.5) return cur
      return { a, b: t }
    })
    // Repartir tout de suite au début du passage.
    const a = live.current.ab.a ?? 0
    window.setTimeout(() => {
      if (live.current.queue[live.current.index]?.source.kind === 'audio' && audio.current) audio.current.currentTime = a
      else yt.current?.seekTo(a, true)
    }, 0)
  }, [])
  const clearAB = useCallback(() => setAb({ a: null, b: null }), [])

  const ytHost = useCallback((el: HTMLDivElement | null) => {
    ytEl.current = el
  }, [])

  return (
    <Ctx.Provider
      value={{
        queue,
        index,
        current,
        playing,
        time,
        duration,
        loop,
        rate,
        loadingTrack,
        error,
        ab,
        setA,
        setB,
        clearAB,
        ytHost,
        playQueue,
        playAt: (i) => setIndex(i),
        toggle,
        next,
        prev,
        seek,
        setLoop: setLoopState,
        setRate,
        stop,
      }}
    >
      {children}
    </Ctx.Provider>
  )
}

export function usePlayer() {
  const c = useContext(Ctx)
  if (!c) throw new Error('usePlayer doit être utilisé dans <PlayerProvider>')
  return c
}
