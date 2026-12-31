import { SoundTouchNode } from '@soundtouchjs/audio-worklet'
import processorUrl from '@soundtouchjs/audio-worklet/processor?url'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import { MAX_SEMITONES } from './tone'
import { peaksOf } from './peaks'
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
  /** Ma tonalité pour ce morceau : elle passe avant celle du groupe ; null : aucune. */
  myTone: number | null
  /** Enregistre ma tonalité pour un morceau ; null : revenir à celle du groupe. */
  saveMyTone: (songId: string, n: number | null) => Promise<boolean>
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
  /** Les pistes se préparent ; la version d'origine joue en attendant. */
  stemsLoading: boolean
  /** Forme du son de chaque piste, quand elle est calculée. */
  peaks: Partial<Record<Stem, number[]>>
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

const LAST_KEY = 'popfiction-lecteur'
/** Au retour sur le site : la dernière liste écoutée sur cet appareil, sinon le répertoire en cours. */
async function lastQueue(): Promise<{ items: QueueItem[]; start: number }> {
  type Song = { id: string; title: string; artist: string }
  const cols = 'id, title, artist'
  let saved: { ids: string[]; id: string } | null = null
  try {
    saved = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null')
  } catch { /* stockage indisponible */ }
  if (Array.isArray(saved?.ids) && saved.ids.length) {
    const { ids, id } = saved
    const { data } = await supabase.from('songs').select(cols).in('id', ids)
    const found = new Map(((data ?? []) as Song[]).map((s) => [s.id, s]))
    const { items } = await buildQueue(ids.flatMap((x) => found.get(x) ?? []))
    if (items.length) return { items, start: Math.max(0, items.findIndex((it) => it.songId === id)) }
  }
  const { data } = await supabase.from('songs').select(cols).eq('status', 'au_travail').order('title')
  return { items: (await buildQueue((data ?? []) as Song[])).items, start: 0 }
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

/** D'où sort le son : lecteur simple, son retravaillé (tonalité), ou pistes séparées. */
type Engine = 'plain' | 'fx' | 'stems'

/** Attend qu'un lecteur connaisse son fichier (durée, position réglable). */
function ready(el: HTMLAudioElement) {
  if (el.readyState >= 1) return Promise.resolve()
  return new Promise<void>((ok, ko) => {
    const done = () => {
      el.removeEventListener('loadedmetadata', done)
      el.removeEventListener('error', done)
      if (el.error) ko(new Error('Fichier illisible'))
      else ok()
    }
    el.addEventListener('loadedmetadata', done)
    el.addEventListener('error', done)
  })
}

/** Place un lecteur au temps t ; attend qu'il y soit vraiment (une seconde et demie au plus). */
function placeAt(el: HTMLAudioElement, t: number) {
  return new Promise<void>((ok) => {
    const done = () => {
      window.clearTimeout(limit)
      el.removeEventListener('seeked', done)
      ok()
    }
    const limit = window.setTimeout(done, 1500)
    el.addEventListener('seeked', done)
    el.currentTime = t
  })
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
  const [mine, setMine] = useState<Map<string, number>>(new Map())
  const [fxBroken, setFxBroken] = useState(false)
  const [stemsOn, setStemsOnState] = useState(false)
  const [stemsLoading, setStemsLoading] = useState(false)
  const [peaks, setPeaks] = useState<Partial<Record<Stem, number[]>>>({})
  const [mix, setMixState] = useState<Mix>(DEFAULT_MIX)

  // Deux lecteurs : « plain » pour l'écoute normale, « fx » branché sur le changement de tonalité.
  // audio.current désigne celui qui joue. On ne passe par « fx » que si la tonalité est changée,
  // pour garder la lecture écran verrouillé sur téléphone dans le cas normal.
  const audio = useRef<HTMLAudioElement | null>(null)
  const plain = useRef<HTMLAudioElement | null>(null)
  const fx = useRef<HTMLAudioElement | null>(null)
  const graph = useRef<{ ctx: AudioContext; node: SoundTouchNode } | null>(null)
  const graphPending = useRef<Promise<{ ctx: AudioContext; node: SoundTouchNode }> | null>(null)
  // Pistes séparées : un lecteur par piste, mixés dans le navigateur. Les six fichiers sont
  // téléchargés en entier d'abord, et toujours placés puis lancés ensemble. La voix donne le temps.
  const stemEls = useRef<Record<Stem, HTMLAudioElement> | null>(null)
  const stemGraph = useRef<{ gains: Record<Stem, GainNode>; bus: GainNode } | null>(null)
  const stemFiles = useRef<{ key: string; urls: string[]; abort: AbortController; done: Promise<void> } | null>(null)
  const srcRef = useRef<string | null>(null)
  /** Le lien d'un fichier du groupe n'est valable qu'une heure. */
  const signedAt = useRef(0)
  const autoplay = useRef(true)
  /** Ce que l'utilisateur veut : lecture ou pause. Les arrêts internes (déplacement des pistes) n'y touchent pas. */
  const wantPlay = useRef(false)
  /** Numéros de la dernière demande : une demande plus récente annule la précédente. */
  const swapId = useRef(0)
  const moveId = useRef(0)
  const moving = useRef(false)
  const broken = useRef(false)
  // Valeurs lues dans les rappels (fin de piste…) sans recréer les écouteurs.
  const live = useRef({ queue, index, loop, rate, ab, abLoop, semitones, tones, mine, stemsOn, mix, time: 0 })
  live.current = { ...live.current, queue, index, loop, rate, ab, abLoop, semitones, tones, mine, stemsOn, mix }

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
  const allStems = () => STEMS.map((x) => stemEls.current![x])
  const inStems = () => Boolean(stemEls.current && audio.current === master())
  const engine = (): Engine => (inStems() ? 'stems' : audio.current === fx.current ? 'fx' : 'plain')

  const pauseAll = useCallback(() => {
    moveId.current++
    moving.current = false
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

  const groupOf = (it: QueueItem | undefined) => (it && it.tone !== null ? (live.current.tones.get(it.songId) ?? it.tone) : null)
  const mineOf = (it: QueueItem | undefined) => (it && it.tone !== null ? (live.current.mine.get(it.songId) ?? null) : null)
  /** Tonalité au lancement : la mienne si j'en ai gardé une, sinon celle du groupe. */
  const toneOf = (it: QueueItem | undefined) => mineOf(it) ?? groupOf(it)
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
    // Deux clics rapprochés : le premier a pu finir entre-temps.
    if (stemGraph.current) return stemGraph.current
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

  /** Ce que les réglages demandent pour le morceau en cours. */
  const wanted = useCallback((withStems = true): Engine => {
    const it = live.current.queue[live.current.index]
    if (!it) return 'plain'
    if (withStems && it.source.stems && live.current.stemsOn && stemGraph.current) return 'stems'
    return live.current.semitones !== 0 && graph.current && !broken.current && canProcess(it.source) ? 'fx' : 'plain'
  }, [])

  const dropStems = useCallback(() => {
    const old = stemFiles.current
    stemFiles.current = null
    setPeaks({})
    if (!old) return
    old.abort.abort()
    allStems().forEach((el) => {
      el.removeAttribute('src')
      el.load()
    })
    old.urls.forEach((u) => URL.revokeObjectURL(u))
  }, [])

  /** Télécharge les six pistes du morceau (une seule fois) et les place dans leurs lecteurs. */
  const loadStems = useCallback(
    (it: QueueItem) => {
      if (stemFiles.current?.key === it.key) return stemFiles.current.done
      dropStems()
      const abort = new AbortController()
      const file = { key: it.key, urls: [] as string[], abort, done: Promise.resolve() }
      file.done = (async () => {
        const { data, error } = await supabase.storage.from('audio').createSignedUrls(STEMS.map((x) => it.source.stems![x]!), 3600)
        if (error || !data || data.some((d) => !d.signedUrl)) throw new Error('Pistes introuvables')
        const blobs = await Promise.all(
          data.map(async (d) => {
            const res = await fetch(d.signedUrl!, { signal: abort.signal })
            if (!res.ok) throw new Error('Piste introuvable')
            return res.blob()
          }),
        )
        if (abort.signal.aborted) throw new Error('Annulé')
        const els = allStems()
        blobs.forEach((b, i) => {
          const url = URL.createObjectURL(b)
          file.urls.push(url)
          els[i]!.src = url
          els[i]!.load()
        })
        await Promise.all(els.map(ready))
        // La forme du son arrive ensuite, une piste après l'autre : l'écoute n'attend pas.
        void (async () => {
          for (const [i, x] of STEMS.entries()) {
            const shape = await peaksOf(blobs[i]!).catch(() => null)
            if (abort.signal.aborted) return
            if (shape) setPeaks((cur) => ({ ...cur, [x]: shape }))
          }
        })()
      })()
      stemFiles.current = file
      // Un échec ne reste pas en mémoire : on pourra réessayer.
      file.done.catch(() => {
        if (stemFiles.current === file) dropStems()
      })
      return file.done
    },
    [dropStems],
  )

  const playFailed = (e: unknown) => {
    // Lecture interrompue par une pause ou un autre fichier : ce n'est pas un échec.
    if (e instanceof DOMException && e.name === 'AbortError') return
    wantPlay.current = false
    setPlaying(false)
  }

  /** Va au temps t. Les pistes s'arrêtent, se placent toutes, puis repartent ensemble. */
  const goTo = useCallback(async (t: number) => {
    const el = audio.current
    if (!el) return
    live.current.time = t
    setTime(t)
    if (!inStems()) {
      el.currentTime = t
      return
    }
    const id = ++moveId.current
    moving.current = true
    const els = allStems()
    els.forEach((x) => x.pause())
    await Promise.all(els.map((x) => placeAt(x, t)))
    if (id !== moveId.current) return
    if (wantPlay.current) {
      void graph.current?.ctx.resume()
      await Promise.all(els.map((x) => (t < x.duration ? x.play() : undefined))).catch(playFailed)
    }
    if (id === moveId.current) moving.current = false
  }, [])

  const pauseNow = useCallback(() => {
    wantPlay.current = false
    setPlaying(false)
    if (inStems()) allStems().forEach((x) => x.pause())
    else audio.current?.pause()
  }, [])

  /**
   * Passe à la source que demandent les réglages, à la même position et dans le même état.
   * L'ancienne continue de jouer tant que la nouvelle n'est pas prête.
   */
  const swap = useCallback(async () => {
    const id = ++swapId.current
    const it = live.current.queue[live.current.index]
    if (!it || !srcRef.current) return
    const stale = () => id !== swapId.current

    const move = async (to: Engine) => {
      if (engine() === to) return
      const el = to === 'stems' ? master() : to === 'fx' ? fx.current! : plain.current!
      if (to !== 'stems') {
        if (el.src !== srcRef.current) el.src = srcRef.current!
        await ready(el)
        if (stale()) return
      }
      const t = audio.current!.currentTime
      const old = audio.current!
      pauseAll()
      audio.current = el
      const els = to === 'stems' ? allStems() : [el]
      els.forEach((x) => (x.playbackRate = live.current.rate))
      if (to === 'stems') routeStems()
      if (Number.isFinite(old.duration)) setDuration(old.duration)
      if (to !== 'plain') void graph.current?.ctx.resume()
      await goTo(t)
      if (to !== 'stems' && audio.current === el && wantPlay.current) await el.play().catch(playFailed)
    }

    const to = wanted()
    if (to !== 'stems') {
      setStemsLoading(false)
      // Son retravaillé impossible : on garde ce qui joue.
      await move(to).catch(() => {
        if (to !== 'fx' || stale()) return
        broken.current = true
        setFxBroken(true)
      })
      return
    }
    if (engine() === 'stems') return setStemsLoading(false)
    setStemsLoading(true)
    const files = loadStems(it)
    // En attendant les pistes, la version d'origine suit déjà les autres réglages.
    void files.catch(() => {})
    await move(wanted(false)).catch(() => {})
    try {
      await files
    } catch {
      if (stale()) return
      setStemsLoading(false)
      live.current.stemsOn = false
      setStemsOnState(false)
      return setError('Pistes séparées illisibles : retour à la version d’origine.')
    }
    if (stale()) return
    await move('stems')
    if (!stale()) setStemsLoading(false)
  }, [goTo, loadStems, pauseAll, routeStems, wanted])

  const playNow = useCallback(() => {
    const el = audio.current
    if (!el) return
    wantPlay.current = true
    setPlaying(true)
    if (engine() !== 'plain') void graph.current?.ctx.resume()
    if (inStems()) void goTo(el.ended ? 0 : el.currentTime)
    else void el.play().catch(playFailed)
    if (wanted() !== engine()) void swap()
  }, [goTo, swap, wanted])

  /** Relance le morceau au temps t (fin de morceau, boucle). */
  const restartAt = useCallback(
    (t: number) => {
      wantPlay.current = true
      void goTo(t)
      if (!inStems()) void audio.current?.play().catch(playFailed)
    },
    [goTo],
  )

  const handleEnded = useCallback(() => {
    const { queue: q, index: i, loop: l, ab: m } = live.current
    // En boucle avec le marqueur In seul : on repart du In à la fin du morceau.
    if (live.current.abLoop && m.a != null) return restartAt(m.a)
    if (l === 'one' || (l === 'all' && q.length === 1)) return restartAt(0)
    if (i + 1 < q.length) setIndex(i + 1)
    else if (l === 'all' && q.length) setIndex(0)
    else {
      wantPlay.current = false
      setPlaying(false)
    }
  }, [restartAt])

  useEffect(() => {
    const els = [plain.current, fx.current, stemEls.current?.vocals].filter((e): e is HTMLAudioElement => Boolean(e))
    const cleanups = els.map((a) => attach(a))
    return () => cleanups.forEach((c) => c())
  }, [handleEnded])

  // Les pistes partent ensemble ; si l'une prend du retard, on les recale (au plus toutes les 3 s).
  useEffect(() => {
    if (!playing) return
    let last = 0
    const id = window.setInterval(() => {
      if (!inStems() || moving.current || !wantPlay.current) return
      const times = allStems().filter((x) => !x.ended).map((x) => x.currentTime)
      if (times.length < 2 || Math.max(...times) - Math.min(...times) < 0.05 || Date.now() - last < 3000) return
      last = Date.now()
      void goTo(master().currentTime)
    }, 500)
    return () => window.clearInterval(id)
  }, [playing, goTo])

  /** Arrivée au Out : on repart du In si la boucle est active, sinon la lecture s'arrête là. */
  function atOut(a: HTMLAudioElement) {
    const { ab: m, abLoop: on, time: before } = live.current
    if (m.b == null || a.currentTime < m.b) return
    if (moving.current) return
    if (on) void goTo(m.a ?? 0)
    else if (before < m.b && a.currentTime < m.b + 1 && wantPlay.current) {
      pauseNow()
      void goTo(m.a ?? 0)
    } else return
    live.current.time = a.currentTime
  }

  function attach(a: HTMLAudioElement) {
    const mine = (fn: () => void) => () => {
      if (audio.current === a) fn()
    }
    const onTime = () => {
      if (moving.current) return
      atOut(a)
      live.current.time = a.currentTime
      setTime(a.currentTime)
    }
    const onMeta = () => setDuration(Number.isFinite(a.duration) ? a.duration : 0)
    const onPlay = () => {
      if (wantPlay.current) setPlaying(true)
    }
    // Arrêt venu de l'extérieur (casque débranché, appel…) : tout s'arrête.
    const onPause = () => {
      if (!moving.current && wantPlay.current && a.paused && !a.ended) pauseNow()
    }
    const onErr = () => {
      if (!live.current.queue[live.current.index]) return
      // Le changement de tonalité n'a pas pu lire ce fichier : on revient à la lecture normale.
      if (a === fx.current) {
        broken.current = true
        setFxBroken(true)
        void swap()
        return
      }
      // Pistes illisibles : retour au fichier d'origine.
      if (stemEls.current && a === stemEls.current.vocals) {
        setStemsOnState(false)
        live.current.stemsOn = false
        void swap()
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
    broken.current = false
    setLoadingTrack(true)
    setStemsLoading(false)
    swapId.current++
    pauseAll()
    if (stemFiles.current?.key !== current.key) dropStems()
    srcRef.current = null
    wantPlay.current = autoplay.current
    if (!wantPlay.current) setPlaying(false)
    live.current.time = 0
    // Chaque morceau démarre dans la tonalité gardée (la mienne, sinon celle du groupe).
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
      if (tone !== 0 && wantPlay.current && canProcess(current.source)) {
        try {
          await ensureCtx()
        } catch {
          broken.current = true
          setFxBroken(true)
        }
        if (cancelled) return
      }
      if (graph.current) {
        graph.current.node.pitchSemitones.value = live.current.semitones
        graph.current.node.playbackRate.value = live.current.rate
      }
      // Le morceau part tout de suite ; ses pistes séparées prennent le relais dès qu'elles sont prêtes.
      const a = wanted(false) === 'fx' ? fx.current! : plain.current!
      audio.current = a
      signedAt.current = Date.now()
      // Morceau seulement préparé : on lit sa durée sans télécharger tout le fichier.
      a.preload = wantPlay.current ? 'auto' : 'metadata'
      a.src = src!
      a.playbackRate = live.current.rate
      setLoadingTrack(false)
      autoplay.current = true
      if (wantPlay.current) playNow()
    })()

    return () => {
      cancelled = true
    }
    // Recharger seulement quand la piste change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.key, index, queue])

  // Le lecteur reste à l'écran longtemps : à l'arrêt, le lien du fichier est renouvelé avant d'expirer.
  useEffect(() => {
    const renew = async () => {
      const it = live.current.queue[live.current.index]
      const a = audio.current
      const old = srcRef.current
      if (document.hidden || !it?.source.path || !a || !old || wantPlay.current || moving.current || inStems()) return
      if (Date.now() - signedAt.current < 50 * 60 * 1000) return
      signedAt.current = Date.now()
      const { data } = await supabase.storage.from(it.source.bucket ?? 'audio').createSignedUrl(it.source.path, 3600)
      if (!data?.signedUrl) { signedAt.current = 0; return }
      if (srcRef.current !== old || audio.current !== a) return
      srcRef.current = data.signedUrl
      if (wantPlay.current) return
      const t = a.currentTime
      a.src = data.signedUrl
      a.playbackRate = live.current.rate
      if (t > 0) a.addEventListener('loadedmetadata', () => { a.currentTime = t }, { once: true })
    }
    const timer = window.setInterval(renew, 60 * 1000)
    document.addEventListener('visibilitychange', renew)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', renew)
    }
  }, [])

  // Boucle : « timeupdate » n'arrive que 4 fois par seconde, la musique débordait après le Out.
  useEffect(() => {
    if (!playing || ab.b == null) return
    const id = window.setInterval(() => {
      const el = audio.current
      if (!el || moving.current) return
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

  // Toujours un morceau dans le lecteur : on y remet ce qu'on écoutait, à l'arrêt.
  useEffect(() => {
    let alive = true
    lastQueue().then(({ items, start }) => {
      if (alive && !live.current.queue.length) cue(items, start)
    }).catch(() => {})
    return () => { alive = false }
  }, [cue])
  useEffect(() => {
    if (!playing || !queue[index]) return
    try {
      localStorage.setItem(LAST_KEY, JSON.stringify({ ids: queue.map((q) => q.songId), id: queue[index]!.songId }))
    } catch { /* stockage indisponible */ }
  }, [playing, queue, index])

  const playQueue = useCallback((items: QueueItem[], start = 0) => {
    if (!items.length) return
    autoplay.current = true
    prepareTone(items[start])
    setQueue(items)
    setIndex(Math.min(Math.max(start, 0), items.length - 1))
  }, [prepareTone])

  const playAt = useCallback((i: number) => {
    if (i === live.current.index && srcRef.current) return restartAt(0)
    prepareTone(live.current.queue[i])
    setIndex(i)
  }, [prepareTone, restartAt])

  const toggle = useCallback(() => {
    if (!live.current.queue[live.current.index]) return
    if (wantPlay.current) return pauseNow()
    // Fichier pas encore arrivé : il partira dès qu'il est là.
    if (!srcRef.current) {
      wantPlay.current = true
      return
    }
    // Morceau préparé sans geste : sa tonalité s'applique au premier « Lecture ».
    const { semitones: n, queue: q, index: i } = live.current
    if (n !== 0 && !graph.current && srcRef.current && canProcess(q[i]!.source)) {
      void setSemitonesRef.current(n).then(playNow)
      return
    }
    playNow()
  }, [pauseNow, playNow])

  const seek = useCallback((t: number) => {
    if (!live.current.queue[live.current.index] || !audio.current) return
    const el = audio.current
    const end = Number.isFinite(el.duration) ? el.duration - 0.1 : t
    void goTo(Math.max(0, Math.min(t, end)))
  }, [goTo])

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
          broken.current = true
          setFxBroken(true)
          return
        }
      }
      if (graph.current) {
        void graph.current.ctx.resume()
        graph.current.node.pitchSemitones.value = v
        graph.current.node.playbackRate.value = live.current.rate
      }
      if (inStems()) routeStems()
      await swap()
    },
    [swap, ensureCtx, routeStems],
  )

  const setSemitonesRef = useRef(setSemitones)
  setSemitonesRef.current = setSemitones

  const saveTone = useCallback(async (songId: string, n: number) => {
    const { error } = await supabase.from('songs').update({ play_semitones: n }).eq('id', songId)
    if (error) return false
    const it = live.current.queue[live.current.index]
    // Celui qui écoute dans l'ancienne tonalité du groupe passe à la nouvelle ; un essai en cours n'est pas touché.
    const follow = it?.songId === songId && mineOf(it) === null && live.current.semitones === toneOf(it)
    live.current.tones = new Map(live.current.tones).set(songId, n)
    setTones(live.current.tones)
    if (follow) await setSemitonesRef.current(n)
    return true
  }, [])

  const saveMyTone = useCallback(async (songId: string, n: number | null) => {
    const { error } = n === null
      ? await supabase.from('member_tones').delete().eq('song_id', songId)
      : await supabase.from('member_tones').upsert({ song_id: songId, semitones: n }, { onConflict: 'member_id,song_id' })
    if (error) return false
    const next = new Map(live.current.mine)
    if (n === null) next.delete(songId)
    else next.set(songId, n)
    live.current.mine = next
    setMine(next)
    return true
  }, [])
  useEffect(() => {
    let on = true
    supabase.from('member_tones').select('song_id, semitones').then(({ data }) => {
      if (!on || !data) return
      const it = live.current.queue[live.current.index]
      const follow = it && live.current.semitones === toneOf(it)
      live.current.mine = new Map([...(data as { song_id: string; semitones: number }[]).map((x) => [x.song_id, x.semitones] as const), ...live.current.mine])
      setMine(live.current.mine)
      const n = toneOf(it)
      if (follow && n !== null && n !== live.current.semitones) void setSemitonesRef.current(n)
    })
    return () => { on = false }
  }, [])

  // Appelé depuis un bouton (geste) : passer aux pistes séparées ou revenir au fichier d'origine.
  const setStemsOn = useCallback(
    async (on: boolean) => {
      setStemsOnState(on)
      live.current.stemsOn = on
      setError(null)
      // iPhone : un lecteur ne peut partir tout seul plus tard que s'il a été touché pendant le geste.
      if (on && !stemFiles.current) allStems().forEach((x) => x.load())
      if (on && !stemGraph.current) {
        try {
          await ensureStemGraph()
        } catch {
          live.current.stemsOn = false
          return setStemsOnState(false)
        }
      }
      if (on) {
        void graph.current?.ctx.resume()
        // Morceau pas encore lancé : les pistes se chargeront au moment de l'écouter.
        if (!wantPlay.current && !live.current.time) return
      }
      await swap()
    },
    [ensureStemGraph, swap],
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
    wantPlay.current = false
    swapId.current++
    pauseAll()
    dropStems()
    setStemsLoading(false)
    plain.current?.removeAttribute('src')
    fx.current?.removeAttribute('src')
    srcRef.current = null
    audio.current = plain.current
    setQueue([])
    setIndex(0)
    setPlaying(false)
  }, [pauseAll, dropStems])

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
    if (live.current.abLoop) void goTo(a)
  }, [goTo])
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
        groupTone: groupOf(current ?? undefined),
        myTone: mineOf(current ?? undefined),
        saveMyTone,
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
        stemsLoading,
        peaks,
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
