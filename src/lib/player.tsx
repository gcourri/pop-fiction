import { SoundTouchNode } from '@soundtouchjs/audio-worklet'
import processorUrl from '@soundtouchjs/audio-worklet/processor?url'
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
export const MAX_SEMITONES = 6

interface PlayerState {
  queue: QueueItem[]
  index: number
  current: QueueItem | null
  playing: boolean
  time: number
  duration: number
  loop: LoopMode
  rate: number
  /** Transposition en demi-tons (0 = tonalité d'origine). */
  semitones: number
  /** La tonalité peut-elle être changée pour le morceau en cours ? */
  pitchAvailable: boolean
  loadingTrack: boolean
  error: string | null
  /** Boucle sur un passage (A → B), en secondes. */
  ab: { a: number | null; b: number | null }
  /** In : pose le marqueur au temps actuel, ou l'enlève s'il est déjà posé. Idem pour Out. */
  setA: () => void
  setB: () => void
  /** Déplacer les marqueurs (glisser sur la barre de temps). */
  setMarkers: (m: { a: number | null; b: number | null }) => void
  clearAB: () => void
  /** Prépare une liste sans lancer la lecture. */
  cue: (items: QueueItem[], start?: number) => void
  playQueue: (items: QueueItem[], start?: number) => void
  playAt: (i: number) => void
  toggle: () => void
  next: () => void
  prev: () => void
  seek: (t: number) => void
  setLoop: (l: LoopMode) => void
  setRate: (r: number) => void
  setSemitones: (n: number) => void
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

/** Le son d'un autre site ne peut être retravaillé que s'il l'autorise : on s'en tient aux fichiers du site et de Supabase. */
function canProcess(source: Source) {
  if (source.path) return true
  try {
    return new URL(source.url!, location.href).origin === location.origin
  } catch {
    return false
  }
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
  const [semitones, setSemitonesState] = useState(0)
  const [fxBroken, setFxBroken] = useState(false)

  // Deux lecteurs : « plain » pour l'écoute normale, « fx » branché sur le changement de tonalité.
  // audio.current désigne celui qui joue. On ne passe par « fx » que si la tonalité est changée,
  // pour garder la lecture écran verrouillé sur téléphone dans le cas normal.
  const audio = useRef<HTMLAudioElement | null>(null)
  const plain = useRef<HTMLAudioElement | null>(null)
  const fx = useRef<HTMLAudioElement | null>(null)
  const graph = useRef<{ ctx: AudioContext; node: SoundTouchNode } | null>(null)
  const srcRef = useRef<string | null>(null)
  const autoplay = useRef(true)
  // Valeurs lues dans les rappels (fin de piste…) sans recréer les écouteurs.
  const live = useRef({ queue, index, loop, rate, ab, semitones, time: 0 })
  live.current = { ...live.current, queue, index, loop, rate, ab, semitones }

  const current = queue[index] ?? null

  // ------------------------------------------------------------------ audio
  if (!plain.current && typeof Audio !== 'undefined') {
    plain.current = new Audio()
    plain.current.preload = 'auto'
    fx.current = new Audio()
    fx.current.preload = 'auto'
    fx.current.crossOrigin = 'anonymous'
    fx.current.preservesPitch = false
    audio.current = plain.current
  }

  const pauseAll = useCallback(() => {
    plain.current?.pause()
    fx.current?.pause()
  }, [])

  const wantFx = useCallback(() => {
    const it = live.current.queue[live.current.index]
    return Boolean(graph.current && it && live.current.semitones !== 0 && canProcess(it.source))
  }, [])

  // Passe d'un lecteur à l'autre en gardant la position et l'état lecture/pause.
  const switchTo = useCallback((el: HTMLAudioElement) => {
    const old = audio.current
    if (!old || old === el || !srcRef.current) return
    const t = old.currentTime
    const wasPlaying = !old.paused
    old.pause()
    audio.current = el
    el.playbackRate = live.current.rate
    const resume = () => {
      el.currentTime = t
      if (wasPlaying) el.play().catch(() => setPlaying(false))
    }
    if (el.src !== srcRef.current) {
      el.src = srcRef.current
      el.addEventListener('loadedmetadata', resume, { once: true })
    } else resume()
  }, [])

  const handleEnded = useCallback(() => {
    const { queue: q, index: i, loop: l, ab: m } = live.current
    // Marqueur In seul : on repart du In à la fin du morceau.
    if (m.a != null && audio.current) {
      audio.current.currentTime = m.a
      void audio.current.play()
      return
    }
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
    const els = [plain.current, fx.current].filter((e): e is HTMLAudioElement => Boolean(e))
    const cleanups = els.map((a) => attach(a))
    return () => cleanups.forEach((c) => c())
  }, [handleEnded])

  function attach(a: HTMLAudioElement) {
    const mine = (fn: () => void) => () => {
      if (audio.current === a) fn()
    }
    const onTime = () => {
      const { ab: l } = live.current
      if (l.b != null && a.currentTime >= l.b) a.currentTime = l.a ?? 0
      live.current.time = a.currentTime
      setTime(a.currentTime)
    }
    const onMeta = () => setDuration(Number.isFinite(a.duration) ? a.duration : 0)
    const onPlay = () => setPlaying(true)
    const onPause = () => setPlaying(false)
    const onErr = () => {
      if (!live.current.queue[live.current.index]) return
      // Le changement de tonalité n'a pas pu lire ce fichier : on revient à la lecture normale.
      if (a === fx.current && plain.current) {
        setFxBroken(true)
        switchTo(plain.current)
        return
      }
      setError('Lecture impossible de ce fichier.')
    }
    const handlers: [string, () => void][] = [
      ['timeupdate', mine(onTime)],
      ['loadedmetadata', mine(onMeta)],
      ['play', mine(onPlay)],
      ['pause', mine(onPause)],
      ['ended', mine(handleEnded)],
      ['error', mine(onErr)],
    ]
    handlers.forEach(([ev, fn]) => a.addEventListener(ev, fn))
    return () => handlers.forEach(([ev, fn]) => a.removeEventListener(ev, fn))
  }

  // ------------------------------------------------------------- chargement
  useEffect(() => {
    if (!current) return
    let cancelled = false
    setError(null)
    setTime(0)
    setDuration(0)
    setAb({ a: null, b: null })
    setFxBroken(false)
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
      srcRef.current = src!
      const a = wantFx() ? fx.current! : plain.current!
      audio.current = a
      a.src = src!
      a.playbackRate = live.current.rate
      setLoadingTrack(false)
      if (autoplay.current) a.play().catch(() => setPlaying(false))
      autoplay.current = true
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
  const cue = useCallback((items: QueueItem[], start = 0) => {
    if (!items.length) return
    autoplay.current = false
    setQueue(items)
    setIndex(Math.min(Math.max(start, 0), items.length - 1))
  }, [])

  const playQueue = useCallback((items: QueueItem[], start = 0) => {
    if (!items.length) return
    autoplay.current = true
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
    if (plain.current) plain.current.playbackRate = r
    if (fx.current) fx.current.playbackRate = r
    if (graph.current) graph.current.node.playbackRate.value = r
  }, [])

  // Appelé depuis un bouton : le navigateur n'autorise le son retravaillé qu'après un geste.
  const setSemitones = useCallback(
    async (n: number) => {
      const v = Math.max(-MAX_SEMITONES, Math.min(MAX_SEMITONES, Math.round(n)))
      setSemitonesState(v)
      live.current.semitones = v
      if (v !== 0 && !graph.current && fx.current) {
        try {
          const ctx = new AudioContext()
          await SoundTouchNode.register(ctx, processorUrl)
          const node = new SoundTouchNode({ context: ctx })
          node.connect(ctx.destination)
          ctx.createMediaElementSource(fx.current).connect(node)
          graph.current = { ctx, node }
        } catch {
          setFxBroken(true)
          return
        }
      }
      if (graph.current) {
        void graph.current.ctx.resume()
        graph.current.node.pitchSemitones.value = v
        graph.current.node.playbackRate.value = live.current.rate
      }
      const target = wantFx() ? fx.current : plain.current
      if (target) switchTo(target)
    },
    [wantFx, switchTo],
  )

  const stop = useCallback(() => {
    pauseAll()
    plain.current?.removeAttribute('src')
    fx.current?.removeAttribute('src')
    srcRef.current = null
    setQueue([])
    setIndex(0)
    setPlaying(false)
  }, [pauseAll])

  // In / Out : poser au temps actuel, ou enlever s'il est déjà posé.
  const setA = useCallback(() => {
    const t = live.current.time
    setAb((cur) => (cur.a != null ? { ...cur, a: null } : { a: t, b: cur.b != null && cur.b > t + 0.5 ? cur.b : null }))
  }, [])
  const setB = useCallback(() => {
    const t = live.current.time
    const cur = live.current.ab
    if (cur.b != null) return setAb({ ...cur, b: null })
    const a = cur.a ?? 0
    if (t <= a + 0.5) return
    setAb({ a: cur.a, b: t })
    // Repartir tout de suite au début du passage.
    if (audio.current) audio.current.currentTime = a
  }, [])
  const setMarkers = useCallback((m: { a: number | null; b: number | null }) => setAb(m), [])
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
        semitones,
        pitchAvailable: Boolean(current && canProcess(current.source) && !fxBroken),
        loadingTrack,
        error,
        ab,
        setA,
        setB,
        setMarkers,
        clearAB,
        cue,
        playQueue,
        playAt: (i) => setIndex(i),
        toggle,
        next,
        prev,
        seek,
        setLoop: setLoopState,
        setRate,
        setSemitones: (n) => void setSemitones(n),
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
