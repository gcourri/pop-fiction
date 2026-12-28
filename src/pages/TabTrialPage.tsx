import { FileUp, Repeat, SlidersHorizontal } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { buildQueue, usePlayer, type QueueItem } from '../lib/player'
import type { TabFile } from '../lib/tab'
import { barAt, barTimes, correct, groupTaps, type Tap } from '../lib/tabSync'
import { runAutoSync, verdict } from '../lib/runAutoSync'
import { transposeTrack } from '../lib/transposeTab'
import TabView from '../components/TabView'
import { Button, Notice } from '../components/ui'

/*
 * Page d'essai (aucun lien n'y mène) : une tablature suit un MP3.
 * Rien n'est envoyé : le fichier reste dans l'appareil, le calage aussi (localStorage).
 */

const store = (audio: string, tab: string) => `essai-tab:${audio}|${tab}`
/** « auto » : calage trouvé par l'ordinateur ; « taps » : repères à la main, qui le corrigent ou le remplacent. */
interface Sync { auto: number[] | null; tone: number; taps: Tap[]; shift: number; /** Quand le ton change : réécrire les cases, ou garder les chiffres (capo, accordage). */ keep: boolean }
const EMPTY: Sync = { auto: null, tone: 0, taps: [], shift: 0, keep: false }
function read(key: string): Sync {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(key) ?? '{}') }
  } catch {
    return EMPTY
  }
}

export default function TabTrialPage() {
  const p = usePlayer()
  const [file, setFile] = useState<TabFile | null>(null)
  const [fileName, setFileName] = useState('')
  const [trackIndex, setTrackIndex] = useState(0)
  const [item, setItem] = useState<QueueItem | null>(null)
  const [songs, setSongs] = useState<QueueItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [sync, setSync] = useState<Sync>(EMPTY)
  const { auto, taps, shift } = sync
  const [phase, setPhase] = useState<'cherche' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const search = useRef<AbortController | null>(null)
  const [calibrating, setCalibrating] = useState(false)
  const [nextBar, setNextBar] = useState(0)
  const [warn, setWarn] = useState<string | null>(null)
  const [looping, setLooping] = useState(false)
  const [loop, setLoop] = useState<[number, number] | null>(null)
  const blob = useRef<string | null>(null)

  useEffect(() => {
    supabase.from('songs').select('id, title, artist').in('status', ['au_travail', 'valide', 'en_vote', 'archive']).order('title').then(async ({ data }) => setSongs((await buildQueue((data ?? []) as { id: string; title: string; artist: string }[])).items))
  }, [])
  useEffect(() => () => { if (blob.current) URL.revokeObjectURL(blob.current) }, [])

  const key = item && file ? store(item.key, fileName) : null
  useEffect(() => {
    search.current?.abort()
    setPhase(null)
    setMessage(null)
    setWarn(null)
    if (!key) return
    const s = read(key)
    setSync(s)
    setLoop(null)
    setCalibrating(false)
    setNextBar(0)
    if (!s.auto && !s.taps.length) void automatic()
    return () => search.current?.abort()
  }, [key])
  function save(change: Partial<Sync>) {
    setSync((old) => {
      const s = { ...old, ...change }
      if (key) localStorage.setItem(key, JSON.stringify(s))
      return s
    })
  }

  async function automatic() {
    if (!item || !file) return
    search.current?.abort()
    const ctl = (search.current = new AbortController())
    setPhase('cherche')
    setMessage(null)
    let failed = 'Le calage automatique n’a pas pu lire ce MP3. Cale à la main.'
    try {
      const r = await runAutoSync(item, file, ctl.signal)
      if (ctl.signal.aborted) return
      const v = r ? verdict(r) : 'rate'
      if (r && v !== 'rate') {
        save({ auto: r.times.map((t) => Math.round(t * 1000) / 1000), tone: r.shift, taps: [], shift: 0 })
        const bad = r.doubtful.filter((b) => b > 0 && b < file.bars.length - 1)
        setMessage(v === 'ok' ? 'Calé automatiquement.' : bad.length ? `Calé automatiquement, à vérifier vers la mesure ${file.bars[bad[0]!]!.number}.` : 'Calé automatiquement, mais sans certitude : vérifie à l’oreille.')
        setCalibrating(false)
        setPhase(null)
        return
      }
      failed = 'La musique ne ressemble pas assez à la tablature. Vérifie que c’est la même version, ou cale à la main.'
    } catch {
      if (ctl.signal.aborted) return
    }
    setPhase(null)
    setMessage(failed)
    setCalibrating(true)
  }

  const starts = useMemo(() => file?.bars.map((b) => b.start) ?? [], [file])
  /** Début des mesures, sans le décalage général. */
  const place = (t: Tap[]) => (!file ? null : auto && auto.length === starts.length + 1 ? correct(auto, t) : barTimes(starts, file.end, t))
  const times = useMemo(() => place(taps)?.map((t) => t + shift) ?? null, [file, starts, auto, taps, shift])
  const mine = Boolean(item && p.current?.key === item.key)

  async function pickTab(f: File | undefined) {
    if (!f) return
    setError(null)
    try {
      const { readTab } = await import('../lib/tab')
      const t = readTab(new Uint8Array(await f.arrayBuffer()))
      const i = t.tracks.findIndex((x) => x.strings.length)
      if (i < 0) return setError('Ce fichier ne contient pas de guitare ni de basse. La batterie et le clavier ne sont pas encore dessinés.')
      setTrackIndex(i)
      setFileName(f.name)
      setFile(t)
    } catch {
      setError('Fichier illisible. Il faut un fichier Guitar Pro (.gp, .gp3, .gp4, .gp5, .gpx) ou MusicXML.')
    }
  }
  function pickAudio(f: File | undefined) {
    if (!f) return
    if (blob.current) URL.revokeObjectURL(blob.current)
    blob.current = URL.createObjectURL(f)
    const it: QueueItem = { key: `fichier:${f.name}`, songId: '', title: f.name.replace(/\.\w+$/, ''), artist: '', label: 'Essai', source: { url: blob.current } }
    setItem(it)
    p.cue([it])
  }
  function pickSong(k: string) {
    const it = songs.find((s) => s.key === k)
    if (!it) return
    setItem(it)
    p.cue([it])
  }

  function tap() {
    if (!file || !mine || !p.playing) return
    const t = p.now() - shift
    // Repère d'un autre endroit du morceau : s'il tombe loin de ce qui était prévu, la structure diffère.
    const near = taps.some((x) => Math.abs(x.bar - nextBar) <= 1)
    const base = place(taps)
    if (base && !near && !auto) {
      const bar = starts[1] ? (file.end - starts[0]!) / starts.length : 2
      const gap = t - base[nextBar]!
      setWarn(Math.abs(gap) > bar * 0.6 ? `Il y a ${Math.abs(gap).toFixed(1).replace('.', ',')} s d’écart avec ce qui était prévu. Soit ce n’est pas la bonne mesure, soit le MP3 et la tablature n’ont pas la même structure.` : null)
    }
    const kept = near ? taps : taps.filter((x) => Math.abs(x.bar - nextBar) > 8)
    save({ taps: [...kept.filter((x) => x.bar !== nextBar), { bar: nextBar, time: t }] })
    setNextBar(Math.min(nextBar + 1, file.bars.length - 1))
  }
  /** Se préparer à caler à partir d'une mesure : la musique repart un peu avant. */
  function goTo(bar: number) {
    if (!file) return
    setNextBar(bar)
    const t = place(taps)
    if (t) p.seek(Math.max(0, t[Math.max(0, bar - 2)]! + shift - 0.2))
    if (!p.playing) p.toggle()
  }

  function onBar(i: number) {
    if (calibrating) return goTo(i)
    if (!times || !mine) return
    if (looping) {
      if (loop && loop[0] === loop[1] && i !== loop[0]) {
        const l: [number, number] = [Math.min(loop[0], i), Math.max(loop[0], i)]
        setLoop(l)
        setLooping(false)
        p.setMarkers({ a: times[l[0]]! + 0.005, b: times[l[1] + 1]! })
        p.seek(times[l[0]]! + 0.005)
      } else setLoop([i, i])
      return
    }
    p.seek(Math.max(0, times[i]!))
  }

  const groups = groupTaps(taps)
  /** Écart entre ce qu'on entend et la tablature, en demi-tons. */
  const gap = (mine ? p.semitones : 0) + sync.tone
  const original = file?.tracks[trackIndex]
  const moved = useMemo(() => (original && gap && !sync.keep ? transposeTrack(original, gap) : null), [original, gap, sync.keep])
  const track = moved?.track ?? original
  const endBar = file ? Math.max(0, file.bars.length - 9) : 0
  const endDone = groups.some((g) => g.length >= 3 && g[0]!.bar >= file!.bars.length * 0.6)
  const startDone = groups.some((g) => g.length >= 3 && g[0]!.bar < file!.bars.length * 0.4)
  const tuning = track ? `Accordage ${[...track.strings].reverse().join(' ')}${track.capo ? ` · capo ${track.capo}` : ''}` : ''
  // Garder les chiffres : un capo si le son monte (ou un capo moins haut), sinon s'accorder plus bas.
  const capo = (original?.capo ?? 0) + gap
  const trick = capo > 0 ? `Capo en case ${capo}` : capo === 0 ? 'Sans capo' : `Accorder plus bas (−${-capo})`
  const pick = 'flex min-h-12 w-full items-center gap-3 rounded-[4px] border border-line bg-white/[0.02] px-3 text-left text-sm'
  const chip = (on: boolean) => `min-h-9 rounded-[3px] border px-3 text-sm transition-colors duration-500 ${on ? 'border-outline/60 bg-accent-soft text-accent-dark' : 'border-line text-muted hover:text-ink'}`

  return (
    <div>
      <div className="kicker-label px-0.5 pt-1">Essai tablature</div>
      {!(file && item) && <p className="mt-2 text-sm text-muted">Choisis une tablature et le MP3 du même morceau. Le fichier reste sur ton appareil, rien n’est envoyé.</p>}

      <details open={!(file && item)} className="mt-3">
        <summary className="cursor-pointer text-sm text-muted">{file && item ? `${fileName} · ${item.title}` : 'Fichiers'}</summary>
        <div className="mt-2 flex flex-col gap-2">
          <label className={`${pick} cursor-pointer`}>
            <FileUp className="h-4 w-4 text-outline" strokeWidth={1.6} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{fileName || 'Tablature (Guitar Pro ou MusicXML)'}</span>
            <input type="file" className="sr-only" aria-label="Tablature" onChange={(e) => pickTab(e.target.files?.[0])} />
          </label>
          <select value={item && !item.key.startsWith('fichier:') ? item.key : ''} onChange={(e) => pickSong(e.target.value)} aria-label="MP3 du site" className={`${pick} bg-field text-base`}>
            <option value="">MP3 déjà sur le site…</option>
            {songs.map((s) => <option key={s.key} value={s.key}>{s.title}{s.artist ? ` · ${s.artist}` : ''}</option>)}
          </select>
          <label className={`${pick} cursor-pointer`}>
            <FileUp className="h-4 w-4 text-outline" strokeWidth={1.6} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{item?.key.startsWith('fichier:') ? item.title : 'ou un MP3 de ton appareil'}</span>
            <input type="file" accept="audio/*" className="sr-only" aria-label="MP3" onChange={(e) => pickAudio(e.target.files?.[0])} />
          </label>
        </div>
      </details>
      {error && <div className="mt-3"><Notice kind="error">{error}</Notice></div>}

      {file && track && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            {file.tracks.map((t, i) => t.strings.length > 0 && <button key={i} onClick={() => setTrackIndex(i)} aria-pressed={i === trackIndex} className={chip(i === trackIndex)}>{t.name}</button>)}
          </div>
          <p className="mt-2 text-xs text-muted">{tuning}</p>
          {gap !== 0 && (
            <div className="mt-3">
              <p className="text-xs text-muted">
                Son {Math.abs(gap)} demi-ton{Math.abs(gap) > 1 ? 's' : ''} {gap > 0 ? 'au-dessus' : 'en dessous'} de la tablature d’origine
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Tablature et tonalité">
                <button onClick={() => save({ keep: false })} aria-pressed={!sync.keep} className={chip(!sync.keep)}>Adapter les cases</button>
                <button onClick={() => save({ keep: true })} aria-pressed={sync.keep} className={chip(sync.keep)}>{trick}</button>
              </div>
              {moved && moved.raised + moved.dropped > 0 && (
                <p className="mt-1.5 text-xs text-muted">
                  {[moved.raised && `${moved.raised} note${moved.raised > 1 ? 's' : ''} trop grave${moved.raised > 1 ? 's' : ''}, écrite${moved.raised > 1 ? 's' : ''} une octave plus haut`, moved.dropped && `${moved.dropped} note${moved.dropped > 1 ? 's' : ''} retirée${moved.dropped > 1 ? 's' : ''} pour rester jouable`].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
          )}

          {item && !calibrating && phase !== 'cherche' && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <button onClick={() => { if (loop) { setLoop(null); p.clearAB() } setLooping(!looping && !loop) }} aria-pressed={looping || Boolean(loop)} className={`${chip(looping || Boolean(loop))} flex items-center gap-2`}><Repeat className="h-3.5 w-3.5" aria-hidden />{loop && !looping ? 'Enlever la boucle' : 'Boucle'}</button>
              <button onClick={() => { setNextBar(Math.max(0, times ? barAt(times, p.now()) : 0)); setCalibrating(true) }} className={`${chip(false)} flex items-center gap-2`}><SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />{auto ? 'Corriger' : 'Caler'}</button>
              {looping && <span className="text-sm text-muted">{loop ? 'Touche la dernière mesure' : 'Touche la première mesure'}</span>}
            </div>
          )}

          {item && phase === 'cherche' && (
            <p className="mt-3 flex items-center gap-2 text-sm text-muted" role="status">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-line border-t-accent" />
              Calage automatique en cours, tu peux déjà écouter…
            </p>
          )}
          {item && !calibrating && phase !== 'cherche' && message && <p className="mt-3 text-sm text-muted">{message}</p>}

          {item && calibrating && (
            <section className="sticky top-0 z-20 -mx-1 mt-3 rounded-[4px] border border-outline/50 bg-card p-3" aria-label="Calage">
              <p className="text-sm">
                {auto ? 'Touche la mesure où ça ne tombe pas juste : la musique repart un peu avant. Puis tape au début de chaque mesure, jusqu’à ce que ça retombe juste.' : !startDone ? '1. Lance la musique, puis tape au début de chaque mesure, au moins 4 fois de suite.' : !endDone ? '2. Fais pareil vers la fin, sinon le curseur se décale peu à peu.' : 'C’est calé. Écoute le résultat, et ajoute un repère au milieu si ça dérive.'}
              </p>
              {message && !taps.length && !auto && <p className="mt-1 text-sm text-amber-300">{message}</p>}
              {!p.playing || !mine ? (
                <button onClick={() => (mine ? p.toggle() : p.playQueue([item]))} className="mt-2 flex h-20 w-full items-center justify-center rounded-[4px] border border-outline/50 font-display text-lg font-semibold text-outline">Lancer la musique</button>
              ) : (
                <button onPointerDown={(e) => { e.preventDefault(); tap() }} onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); tap() } }} className="mt-2 flex h-20 w-full touch-manipulation flex-col items-center justify-center rounded-[4px] border border-outline/50 bg-outline/[0.06] text-outline select-none active:bg-outline/20">
                  <b className="font-display text-xl font-semibold">Mesure {file.bars[nextBar]!.number}</b>
                  <span className="text-xs text-muted">tape sur son premier temps</span>
                </button>
              )}
              {(taps.length > 0 || !auto) && (
                <p className="mt-2 text-xs text-muted">
                  {taps.length ? `${taps.length} repère${taps.length > 1 ? 's' : ''} : ${groups.map((g) => (g.length > 1 ? `mesures ${file.bars[g[0]!.bar]!.number} à ${file.bars[g.at(-1)!.bar]!.number}` : `mesure ${file.bars[g[0]!.bar]!.number}`)).join(', ')}. ` : ''}Pour partir d’une autre mesure, touche-la dans la tablature.
                </p>
              )}
              {warn && <p className="mt-2 text-sm text-amber-300">{warn}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                {!auto && startDone && !endDone && <Button type="button" variant="secondary" onClick={() => goTo(endBar)}>Aller vers la fin</Button>}
                {(auto || startDone) && <Button type="button" onClick={() => { setCalibrating(false); setWarn(null); setMessage(null); const g = auto && groups.at(-1); p.seek(Math.max(0, times![g ? Math.max(0, g[0]!.bar - 1) : 0]! - (g ? 0 : 1))) }}>Écouter le résultat</Button>}
                {taps.length > 0 && <Button type="button" variant="ghost" onClick={() => { save({ taps: [], shift: 0 }); setNextBar(0); setWarn(null); if (!auto) p.seek(0) }}>{auto ? 'Annuler mes corrections' : 'Recommencer'}</Button>}
              </div>
              {times && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                  Tout le curseur
                  <button onClick={() => save({ shift: shift - 0.03 })} className="min-h-8 rounded-[3px] border border-line px-2.5">plus tôt</button>
                  <button onClick={() => save({ shift: shift + 0.03 })} className="min-h-8 rounded-[3px] border border-line px-2.5">plus tard</button>
                  {Math.abs(shift) > 0.001 && <span>{shift > 0 ? '+' : ''}{Math.round(shift * 1000)} ms</span>}
                </div>
              )}
              <button
                onClick={() => {
                  setWarn(null)
                  if (auto) { save({ auto: null, taps: [], shift: 0 }); setMessage(null); setNextBar(0); p.seek(0) } else void automatic()
                }}
                disabled={phase === 'cherche'}
                className="ov mt-2 min-h-9 rounded-[3px] px-1 text-sm text-muted disabled:opacity-40"
              >
                {auto ? 'Tout caler à la main' : 'Caler automatiquement'}
              </button>
            </section>
          )}

          <div className="mt-4">
            <TabView file={file} track={track} times={mine ? times : null} now={p.now} mark={calibrating ? nextBar : null} loop={loop} onBar={onBar} />
          </div>
          {times && mine && <span className="sr-only" data-testid="mesure">{barAt(times, p.time) + 1}</span>}
        </>
      )}
    </div>
  )
}
