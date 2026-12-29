import { SoundTouchNode } from '@soundtouchjs/audio-worklet'
import processorUrl from '@soundtouchjs/audio-worklet/processor?url'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import { MAX_SEMITONES } from './tone'
import { DEFAULT_MIX, STEMS, stemGain, type Mix, type Stem } from './stems'
import type { AudioBucket } from './audio'
import type { SongVersion } from './types'

/**
 * Fichier déposé sur le site (path) ou lien direct vers un fichier audio (url).
 * stems : pistes séparées (voix, batterie…) quand le découpage est terminé.
 */
export type Source =
  | { path: string; bucket?: AudioBucket; url?: undefined; stems?: Partial<Record<Stem, string>> }
  | { url: string; path?: undefined; stems?: undefined; bucket?: undefined }

export interface QueueItem {
  key: string
  /** Vide pour un enregistrement de concert, qui n'est pas un morceau. */
  songId: string
  title: string
  artist: string
  label: string
  source: Source
  /** Tonalité du groupe, en demi-tons ; null : sans objet (audio perso, enregistrement de concert). */
  tone: number | null
}

export type LoopMode = 'off' | 'all' | 'one'
export const MIN_RATE = 0.5
export const RATE_STEP = 0.05
/** Retard du son quand la tonalité est changée, en secondes (mesuré : 110 à 135 ms). */
const PITCH_DELAY = 0.125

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
  /** Tonalité enregistrée pour tout le groupe sur ce morceau ; null : sans objet. */
  groupTone: number | null
  /** Tonalités enregistrées depuis l'ouverture du site (par morceau). */
  tones: Map<string, number>
  /** Enregistre la tonalité d'un morceau pour tout le monde. */
  saveTone: (songId: string, n: number) => Promise<boolean>
  /** La tonalité peut-elle être changée pour le morceau en cours ? */
  pitchAvailable: boolean
  loadingTrack: boolean
  error: string | null
  /** Boucle sur un passage (A → B), en secondes. */
  ab: { a: number | null; b: number | null }
  /** Le passage In → Out tourne en boucle ; sinon la lecture s'arrête au Out. */
  abLoop: boolean
  /** remember : garder ce choix pour les prochaines fois. */
  setAbLoop: (on: boolean, remember?: boolean) => void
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
  /** Position entendue à l'instant de l'appel (« time » n'est rafraîchi que quelques fois par seconde). */
  now: () => number
  setLoop: (l: LoopMode) => void
  setRate: (r: number) => void
  setSemitones: (n: number) => void
  /** Le morceau en cours a-t-il ses pistes séparées ? */
  stemsAvailable: boolean
  /** Lecture par pistes séparées (réglage gardé d'un morceau à l'autre). */
  stemsOn: boolean
  setStemsOn: (on: boolean) => void
  mix: Mix
  setMix: (m: Mix) => void
  stop: () => void
}

const AB_LOOP_KEY = 'popfiction:boucle-in-out'
const storedAbLoop = () => {
  try {
    return localStorage.getItem(AB_LOOP_KEY) === '1'
  } catch {
    return false
  }
}

const Ctx = createContext<PlayerState | null>(null)

/**
 * Lien d'écoute → adresse lisible directement par le navigateur, ou null.
 * Fichiers .mp3/.m4a/… directs, Dropbox (converti en lien brut) et Google Drive (lien de téléchargement).
 */
function audioUrl(raw: string): string | null {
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
export function versionSource(v: Pick<SongVersion, 'audio_path' | 'url' | 'stems_status' | 'stems'>): Source | null {
  if (v.audio_path) return v.stems_status === 'pret' && v.stems && STEMS.every((x) => v.stems![x]) ? { path: v.audio_path, stems: v.stems } : { path: v.audio_path }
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
    supabase.from('song_versions').select('id, song_id, kind, label, url, audio_path, created_at, stems_status, stems').in('song_id', ids).order('created_at', { ascending: false }),
    supabase.from('songs').select('id, reference_version_id, play_semitones').in('id', ids),
  ])
  const versions = (vRes.data ?? []) as (Pick<SongVersion, 'id' | 'song_id' | 'kind' | 'label' | 'url' | 'audio_path' | 'stems_status' | 'stems'>)[]
  const infos = new Map(((sRes.data ?? []) as { id: string; reference_version_id: string | null; play_semitones: number | null }[]).map((s) => [s.id, s]))
  const items: QueueItem[] = []
  for (const s of songs) {
    const mine = versions.filter((v) => v.song_id === s.id)
    const ref = mine.find((v) => v.id === infos.get(s.id)?.reference_version_id)
    const pick = [ref, ...mine].find((v) => v && versionSource(v))
    if (!pick) continue
    items.push({ key: `${s.id}:${pick.id}`, songId: s.id, title: s.title, artist: s.artist, label: pick.label || '', source: versionSource(pick)!, tone: infos.get(s.id)?.play_semitones ?? 0 })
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
  const [abLoop, setAbLoopState] = useState(storedAbLoop)
  const [semitones, setSemitonesState] = useState(0)
  // Tonalités enregistrées depuis l'ouverture du site : elles priment sur celles de la liste de lecture.
  const [tones, setTones] = useState<Map<string, number>>(new Map())
  const [fxBroken, setFxBroken] = useState(false)
  const [stemsOn, setStemsOnState] = useState(false)
  const [mix, setMixState] = useState<Mix>(DEFAULT_MIX)

  // Deux lecteurs : « plain » pour l'écoute normale, « fx » branché sur le changement de tonalité.
  // audio.current désigne celui qui joue. On ne passe par « fx » que si la tonalité est changée,
  // pour garder la lecture écran verrouillé sur téléphone dans le cas normal.
  const audio = useRef<HTMLAudioElement | null>(null)
  const plain = useRef<HTMLAudioElement | null>(null)
  const fx = useRef<HTMLAudioElement | null>(null)
  const graph = useRef<{ ctx: AudioContext; node: SoundTouchNode } | null>(null)
  const graphPending = useRef<Promise<{ ctx: AudioContext; node: SoundTouchNode }> | null>(null)
  // Pistes séparées : un lecteur par piste, mixés dans le navigateur. Le premier (voix) mène,
  // les autres le suivent (lecture, pause, position).
  const stemEls = useRef<Record<Stem, HTMLAudioElement> | null>(null)
  const stemGraph = useRef<{ gains: Record<Stem, GainNode>; bus: GainNode } | null>(null)
  const stemSrcs = useRef<{ key: string; urls: Record<Stem, string> } | null>(null)
  const srcRef = useRef<string | null>(null)
  const autoplay = useRef(true)
  // Valeurs lues dans les rappels (fin de piste…) sans recréer les écouteurs.
  const live = useRef({ queue, index, loop, rate, ab, abLoop, semitones, tones, stemsOn, mix, time: 0 })
  live.current = { ...live.current, queue, index, loop, rate, ab, abLoop, semitones, tones, stemsOn, mix }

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
    stemEls.current = Object.fromEntries(
      STEMS.map((x) => {
        const a = new Audio()
        a.preload = 'auto'
        a.crossOrigin = 'anonymous'
        return [x, a]
      }),
    ) as Record<Stem, HTMLAudioElement>
  }
  const master = () => stemEls.current!.vocals
  const followers = () => STEMS.slice(1).map((x) => stemEls.current![x])
  const inStems = () => Boolean(stemEls.current && audio.current === master())

  const pauseAll = useCallback(() => {
    plain.current?.pause()
    fx.current?.pause()
    if (stemEls.current) STEMS.forEach((x) => stemEls.current![x].pause())
  }, [])

  /** Le son retravaillé (tonalité, pistes) passe par Web Audio, à créer après un geste. */
  const ensureCtx = useCallback(() => {
    if (graph.current) return Promise.resolve(graph.current)
    graphPending.current ??= (async () => {
      const ctx = new AudioContext()
      await SoundTouchNode.register(ctx, processorUrl)
      const node = new SoundTouchNode({ context: ctx })
      node.connect(ctx.destination)
      ctx.createMediaElementSource(fx.current!).connect(node)
      graph.current = { ctx, node }
      return graph.current
    })()
    graphPending.current.catch(() => (graphPending.current = null))
    return graphPending.current
  }, [])

  const toneOf = (it: QueueItem | undefined) => (it && it.tone !== null ? (live.current.tones.get(it.songId) ?? it.tone) : null)
  /** Morceau à lancer dans une autre tonalité : on prépare le son retravaillé pendant le geste. */
  const prepareTone = useCallback(
    (it: QueueItem | undefined) => {
      if (!it || !toneOf(it) || !canProcess(it.source)) return
      if (graph.current) void graph.current.ctx.resume()
      else void ensureCtx().then((g) => g.ctx.resume()).catch(() => {})
    },
    [ensureCtx],
  )

  const ensureStemGraph = useCallback(async () => {
    if (stemGraph.current) return stemGraph.current
    const { ctx } = await ensureCtx()
    const bus = ctx.createGain()
    const gains = Object.fromEntries(
      STEMS.map((x) => {
        const g = ctx.createGain()
        g.gain.value = stemGain(live.current.mix, x)
        ctx.createMediaElementSource(stemEls.current![x]).connect(g)
        g.connect(bus)
        return [x, g]
      }),
    ) as Record<Stem, GainNode>
    stemGraph.current = { gains, bus }
    return stemGraph.current
  }, [ensureCtx])

  /** Pistes : directement vers les haut-parleurs, ou par le changement de tonalité. */
  const routeStems = useCallback(() => {
    const sg = stemGraph.current
    const g = graph.current
    if (!sg || !g) return
    sg.bus.disconnect()
    const shifted = live.current.semitones !== 0
    sg.bus.connect(shifted ? g.node : g.ctx.destination)
    STEMS.forEach((x) => (stemEls.current![x].preservesPitch = !shifted))
    if (shifted) {
      g.node.pitchSemitones.value = live.current.semitones
      g.node.playbackRate.value = live.current.rate
    }
  }, [])

  const wantFx = useCallback(() => {
    const it = live.current.queue[live.current.index]
    return Boolean(graph.current && it && live.current.semitones !== 0 && canProcess(it.source))
  }, [])
  const wantStems = useCallback(() => {
    const it = live.current.queue[live.current.index]
    return Boolean(stemGraph.current && it?.source.stems && live.current.stemsOn)
  }, [])

  /** Adresses signées des six pistes du morceau en cours (gardées pour le morceau). */
  const stemUrls = useCallback(async (it: QueueItem) => {
    if (stemSrcs.current?.key === it.key) return stemSrcs.current.urls
    const paths = STEMS.map((x) => it.source.stems![x]!)
    const { data, error } = await supabase.storage.from('audio').createSignedUrls(paths, 3600)
    if (error || !data || data.some((d) => !d.signedUrl)) return null
    const urls = Object.fromEntries(STEMS.map((x, i) => [x, data[i]!.signedUrl])) as Record<Stem, string>
    stemSrcs.current = { key: it.key, urls }
    return urls
  }, [])

  /** Charge les pistes à la position t et lance la lecture si demandé. */
  const startStems = useCallback(
    (urls: Record<Stem, string>, t: number, play: boolean) => {
      const els = stemEls.current!
      audio.current = master()
      routeStems()
      let waiting = STEMS.length
      const go = () => {
        if (--waiting > 0) return
        STEMS.forEach((x) => (els[x].currentTime = t))
        if (play) {
          void graph.current?.ctx.resume()
          Promise.all(STEMS.map((x) => els[x].play())).catch(() => setPlaying(false))
        }
      }
      STEMS.forEach((x) => {
        const el = els[x]
        el.playbackRate = live.current.rate
        if (el.src !== urls[x]) {
          el.src = urls[x]
          el.addEventListener('loadedmetadata', go, { once: true })
        } else go()
      })
    },
    [routeStems],
  )

  // Passe d'un lecteur à l'autre en gardant la position et l'état lecture/pause.
  const switchTo = useCallback((el: HTMLAudioElement) => {
    const old = audio.current
    if (!old || old === el || !srcRef.current) return
    const t = old.currentTime
    const wasPlaying = !old.paused
    if (inStems()) STEMS.forEach((x) => stemEls.current![x].pause())
    else old.pause()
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
    // En boucle avec le marqueur In seul : on repart du In à la fin du morceau.
    if (live.current.abLoop && m.a != null && audio.current) {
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
    const els = [plain.current, fx.current, stemEls.current?.vocals].filter((e): e is HTMLAudioElement => Boolean(e))
    const cleanups = els.map((a) => attach(a))
    const m = stemEls.current?.vocals
    if (m) {
      // Les autres pistes suivent la piste meneuse.
      const follow = (fn: (f: HTMLAudioElement) => void) => () => {
        if (audio.current === m) followers().forEach(fn)
      }
      const onPlay = follow((f) => {
        f.currentTime = m.currentTime
        void f.play().catch(() => {})
      })
      const onPause = follow((f) => f.pause())
      const onSeek = follow((f) => (f.currentTime = m.currentTime))
      const onTime = follow((f) => {
        if (!m.paused && Math.abs(f.currentTime - m.currentTime) > 0.08) f.currentTime = m.currentTime
        if (!m.paused && f.paused && !f.ended) void f.play().catch(() => {})
      })
      const h: [string, () => void][] = [['play', onPlay], ['pause', onPause], ['seeking', onSeek], ['timeupdate', onTime]]
      h.forEach(([e, fn]) => m.addEventListener(e, fn))
      cleanups.push(() => h.forEach(([e, fn]) => m.removeEventListener(e, fn)))
    }
    return () => cleanups.forEach((c) => c())
  }, [handleEnded])

  /** Arrivée au Out : on repart du In si la boucle est active, sinon la lecture s'arrête là. */
  function atOut(a: HTMLAudioElement) {
    const { ab: m, abLoop: on, time: before } = live.current
    if (m.b == null || a.currentTime < m.b) return
    if (on) {
      a.currentTime = m.a ?? 0
    } else if (before < m.b && a.currentTime < m.b + 1 && !a.paused) {
      a.pause()
      a.currentTime = m.a ?? 0
    } else return
    live.current.time = a.currentTime
  }

  function attach(a: HTMLAudioElement) {
    const mine = (fn: () => void) => () => {
      if (audio.current === a) fn()
    }
    const onTime = () => {
      atOut(a)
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
      // Pistes illisibles : retour au fichier d'origine.
      if (stemEls.current && a === stemEls.current.vocals && plain.current) {
        setStemsOnState(false)
        live.current.stemsOn = false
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
    setAbLoopState(storedAbLoop())
    setFxBroken(false)
    setLoadingTrack(true)
    pauseAll()
    live.current.time = 0
    // Chaque morceau démarre dans la tonalité choisie par le groupe.
    const tone = toneOf(current) ?? 0
    live.current.semitones = tone
    setSemitonesState(tone)

    ;(async () => {
      let src = current.source.url
      if (current.source.path) {
        const { data, error } = await supabase.storage.from(current.source.bucket ?? 'audio').createSignedUrl(current.source.path, 3600)
        if (cancelled) return
        if (error || !data?.signedUrl) {
          setLoadingTrack(false)
          return setError('Fichier introuvable.')
        }
        src = data.signedUrl
      }
      srcRef.current = src!
      if (tone !== 0 && autoplay.current && canProcess(current.source)) {
        try {
          await ensureCtx()
        } catch {
          setFxBroken(true)
        }
        if (cancelled) return
      }
      if (graph.current) {
        graph.current.node.pitchSemitones.value = live.current.semitones
        graph.current.node.playbackRate.value = live.current.rate
      }
      if (wantStems()) {
        const urls = await stemUrls(current)
        if (cancelled) return
        if (urls) {
          setLoadingTrack(false)
          startStems(urls, 0, autoplay.current)
          autoplay.current = true
          return
        }
      }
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

  // Boucle : « timeupdate » n'arrive que 4 fois par seconde, la musique débordait après le Out.
  useEffect(() => {
    if (!playing || ab.b == null) return
    const id = window.setInterval(() => {
      const el = audio.current
      if (!el) return
      atOut(el)
      live.current.time = el.currentTime
    }, 15)
    return () => window.clearInterval(id)
  }, [playing, ab])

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
    prepareTone(items[start])
    setQueue(items)
    setIndex(Math.min(Math.max(start, 0), items.length - 1))
  }, [prepareTone])

  const playAt = useCallback((i: number) => {
    prepareTone(live.current.queue[i])
    setIndex(i)
  }, [prepareTone])

  const toggle = useCallback(() => {
    if (!live.current.queue[live.current.index]) return
    const a = audio.current!
    if (!a.paused) return a.pause()
    // Morceau préparé sans geste : sa tonalité s'applique au premier « Lecture ».
    const { semitones: n, queue: q, index: i } = live.current
    if (n !== 0 && !graph.current && srcRef.current && canProcess(q[i]!.source)) {
      void setSemitonesRef.current(n).then(() => audio.current!.play())
      return
    }
    void a.play()
  }, [])

  const seek = useCallback((t: number) => {
    if (!live.current.queue[live.current.index] || !audio.current) return
    audio.current.currentTime = t
    live.current.time = t
    setTime(t)
  }, [])

  const now = useCallback(() => {
    const el = audio.current
    if (!el) return 0
    // Le changement de tonalité garde un peu de son en réserve : on entend le passage avec ce retard.
    const shifted = live.current.semitones !== 0 && el !== plain.current
    return shifted ? Math.max(0, el.currentTime - PITCH_DELAY * live.current.rate) : el.currentTime
  }, [])

  const next = useCallback(() => {
    const { queue: q, index: i, loop: l } = live.current
    if (i + 1 < q.length) playAt(i + 1)
    else if (l !== 'off' && q.length) playAt(0)
  }, [playAt])

  const prev = useCallback(() => {
    const { index: i } = live.current
    // Au-delà de 3 s : revenir au début du morceau, comme sur un lecteur classique.
    if (time > 3 || i === 0) seek(0)
    else playAt(i - 1)
  }, [time, seek, playAt])

  const nextRef = useRef(next)
  const prevRef = useRef(prev)
  const toggleRef = useRef(toggle)
  nextRef.current = next
  prevRef.current = prev
  toggleRef.current = toggle

  const setRate = useCallback((v: number) => {
    const r = Math.round(Math.min(1, Math.max(MIN_RATE, v)) * 100) / 100
    live.current.rate = r
    setRateState(r)
    if (plain.current) plain.current.playbackRate = r
    if (fx.current) fx.current.playbackRate = r
    if (stemEls.current) STEMS.forEach((x) => (stemEls.current![x].playbackRate = r))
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
          await ensureCtx()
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
      if (inStems()) return routeStems()
      const target = wantFx() ? fx.current : plain.current
      if (target) switchTo(target)
    },
    [wantFx, switchTo, ensureCtx, routeStems],
  )

  const setSemitonesRef = useRef(setSemitones)
  setSemitonesRef.current = setSemitones

  const saveTone = useCallback(async (songId: string, n: number) => {
    const { error } = await supabase.from('songs').update({ play_semitones: n }).eq('id', songId)
    if (error) return false
    const it = live.current.queue[live.current.index]
    // Celui qui écoute dans l'ancienne tonalité du groupe passe à la nouvelle ; un essai en cours n'est pas touché.
    const follow = it?.songId === songId && live.current.semitones === toneOf(it)
    live.current.tones = new Map(live.current.tones).set(songId, n)
    setTones(live.current.tones)
    if (follow) await setSemitonesRef.current(n)
    return true
  }, [])

  // Appelé depuis un bouton (geste) : passer aux pistes séparées ou revenir au fichier d'origine.
  const setStemsOn = useCallback(
    async (on: boolean) => {
      setStemsOnState(on)
      live.current.stemsOn = on
      const it = live.current.queue[live.current.index]
      const old = audio.current
      if (!it || !old) return
      if (on && it.source.stems && !inStems()) {
        try {
          await ensureStemGraph()
        } catch {
          setStemsOnState(false)
          live.current.stemsOn = false
          return
        }
        const urls = await stemUrls(it)
        if (!urls) return setError('Pistes introuvables.')
        const t = old.currentTime
        const wasPlaying = !old.paused
        old.pause()
        startStems(urls, t, wasPlaying)
      } else if (!on && inStems()) {
        const target = wantFx() ? fx.current : plain.current
        if (target) switchTo(target)
      }
    },
    [ensureStemGraph, stemUrls, startStems, switchTo, wantFx],
  )

  const setMix = useCallback((m: Mix) => {
    setMixState(m)
    live.current.mix = m
    const sg = stemGraph.current
    if (!sg || !graph.current) return
    const t = graph.current.ctx.currentTime
    STEMS.forEach((x) => sg.gains[x].gain.setTargetAtTime(stemGain(m, x), t, 0.04))
  }, [])

  const stop = useCallback(() => {
    pauseAll()
    plain.current?.removeAttribute('src')
    fx.current?.removeAttribute('src')
    if (stemEls.current) STEMS.forEach((x) => stemEls.current![x].removeAttribute('src'))
    srcRef.current = null
    audio.current = plain.current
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
    // En boucle : repartir tout de suite au début du passage.
    if (live.current.abLoop && audio.current) audio.current.currentTime = a
  }, [])
  const setMarkers = useCallback((m: { a: number | null; b: number | null }) => setAb(m), [])
  const clearAB = useCallback(() => {
    setAb({ a: null, b: null })
    setAbLoopState(storedAbLoop())
  }, [])
  const setAbLoop = useCallback((on: boolean, remember = true) => {
    live.current.abLoop = on
    setAbLoopState(on)
    if (!remember) return
    try {
      localStorage.setItem(AB_LOOP_KEY, on ? '1' : '0')
    } catch {
      /* navigation privée */
    }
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
        semitones,
        groupTone: toneOf(current ?? undefined),
        tones,
        saveTone,
        pitchAvailable: Boolean(current && canProcess(current.source) && !fxBroken),
        loadingTrack,
        error,
        ab,
        abLoop,
        setAbLoop,
        setA,
        setB,
        setMarkers,
        clearAB,
        cue,
        playQueue,
        playAt,
        toggle,
        next,
        prev,
        seek,
        now,
        setLoop: setLoopState,
        setRate,
        setSemitones: (n) => void setSemitones(n),
        stemsAvailable: Boolean(current?.source.stems),
        stemsOn,
        setStemsOn: (on) => void setStemsOn(on),
        mix,
        setMix,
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
