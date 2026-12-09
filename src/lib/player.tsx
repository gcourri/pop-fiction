import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import type { SongVersion } from './types'

/** Fichier déposé sur le site (path) ou lien direct vers un fichier audio (url). */
export type Source = { path: string; url?: undefined } | { url: string; path?: undefined }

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

/**
 * Lien d'écoute → adresse lisible directement par le navigateur, ou null.
 * Fichiers .mp3/.m4a/… directs, Dropbox (converti en lien brut) et Google Drive (lien de téléchargement).
 */
export function audioUrl(raw: string): string | null {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (/(^|\.)dropbox\.com$/.test(u.hostname)) {
    u.searchParams.delete('dl')
    u.searchParams.set('raw', '1')
    return u.toString()
  }
  if (u.hostname === 'drive.google.com') {
    const id = u.pathname.match(/\/file\/d\/([^/]+)/)?.[1] ?? u.searchParams.get('id')
    return id ? `https://drive.google.com/uc?export=download&id=${id}` : null
  }
  return /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm)$/i.test(u.pathname) ? u.toString() : null
}

/** Source jouable d'une version : fichier déposé ou lien audio. YouTube n'est jamais dans le lecteur. */
export function versionSource(v: Pick<SongVersion, 'audio_path' | 'url'>): Source | null {
  if (v.audio_path) return { path: v.audio_path }
  const url = v.url ? audioUrl(v.url) : null
  return url ? { url } : null
}

/**
 * Construit une liste de lecture : pour chaque morceau, l'audio de référence s'il y en a un,
 * sinon le dernier audio ajouté. Les morceaux sans audio sont ignorés (leur nombre est renvoyé).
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
    const pick = [ref, ...mine].find((v) => v && versionSource(v))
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
  // Valeurs lues dans les rappels (fin de piste…) sans recréer les écouteurs.
  const live = useRef({ queue, index, loop, rate, ab, time: 0 })
  live.current = { ...live.current, queue, index, loop, rate, ab }

  const current = queue[index] ?? null

  // ------------------------------------------------------------------ audio
  if (!audio.current && typeof Audio !== 'undefined') {
    audio.current = new Audio()
    audio.current.preload = 'auto'
  }

  const pauseAll = useCallback(() => {
    audio.current?.pause()
  }, [])

  const handleEnded = useCallback(() => {
    const { queue: q, index: i, loop: l } = live.current
    if (l === 'one') {
      if (audio.current) {
        audio.current.currentTime = 0
        void audio.current.play()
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
      if (live.current.queue[live.current.index]) setError('Lecture impossible de ce fichier.')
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

    ;(async () => {
      let src = current.source.url
      if (current.source.path) {
        const { data, error } = await supabase.storage.from('audio').createSignedUrl(current.source.path, 3600)
        if (cancelled) return
        if (error || !data?.signedUrl) {
          setLoadingTrack(false)
          return setError('Fichier introuvable.')
        }
        src = data.signedUrl
      }
      const a = audio.current!
      a.src = src!
      a.playbackRate = live.current.rate
      setLoadingTrack(false)
      a.play().catch(() => setPlaying(false))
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
    if (!live.current.queue[live.current.index]) return
    const a = audio.current!
    if (a.paused) void a.play()
    else a.pause()
  }, [])

  const seek = useCallback((t: number) => {
    if (!live.current.queue[live.current.index] || !audio.current) return
    audio.current.currentTime = t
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
  }, [])

  const stop = useCallback(() => {
    pauseAll()
    if (audio.current) audio.current.removeAttribute('src')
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
      if (audio.current) audio.current.currentTime = a
    }, 0)
  }, [])
  const clearAB = useCallback(() => setAb({ a: null, b: null }), [])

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
