import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { formatDuration } from '../lib/format'
import { MAX_SEMITONES, RATES, usePlayer, type LoopMode } from '../lib/player'

const LOOP_NEXT: Record<LoopMode, LoopMode> = { off: 'all', all: 'one', one: 'off' }
const LOOP_LABEL: Record<LoopMode, string> = { off: 'Pas de boucle', all: 'Boucle sur la liste', one: 'Boucle sur ce morceau' }

function I({ d, className = 'h-6 w-6' }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d={d} />
    </svg>
  )
}
const PLAY = 'M8 5v14l11-7z'
const PAUSE = 'M6 5h4v14H6zm8 0h4v14h-4z'
const NEXT = 'M6 18l8.5-6L6 6v12zm10-12v12h2V6h-2z'
const PREV = 'M6 6h2v12H6zm3.5 6 8.5 6V6z'
const CHEVRON_UP = 'M7.4 15.4 12 10.8l4.6 4.6L18 14l-6-6-6 6z'
const CHEVRON_DOWN = 'M7.4 8.6 12 13.2l4.6-4.6L18 10l-6 6-6-6z'
const LOOP = 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z'

export default function PlayerBar() {
  const p = usePlayer()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  // Hauteur du lecteur réduit → marge en bas des pages, pour que rien ne reste caché derrière.
  useEffect(() => {
    const root = document.documentElement
    const el = box.current
    if (!el || open) return
    const ro = new ResizeObserver(() => root.style.setProperty('--player-h', `${el.offsetHeight}px`))
    ro.observe(el)
    return () => ro.disconnect()
  })
  useEffect(() => {
    if (!p.current) document.documentElement.style.setProperty('--player-h', '0px')
  }, [p.current])
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [open])

  if (!p.current) return null
  const c = p.current
  const btn = 'ov flex min-h-11 min-w-11 items-center justify-center rounded disabled:opacity-40'
  const btnSm = 'ov flex h-10 w-10 items-center justify-center rounded disabled:opacity-40'

  return (
    <div
      ref={box}
      className={`fixed z-40 bg-card ${
        open
          ? 'sheet-up player-night inset-x-0 top-0 bottom-0 z-50 overflow-y-auto border-t border-line md:top-auto md:max-h-[85dvh]'
          : 'inset-x-2 mx-auto max-w-[calc(48rem-1rem)] rounded-2xl border border-line bg-card/95 shadow-[0_8px_30px_rgba(0,0,0,0.35)] backdrop-blur-md bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom)+0.5rem)]'
      }`}
      role="region"
      aria-label="Lecteur"
    >
      {open && (
        <div className="sticky top-0 z-10 flex justify-center px-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-1">
          <button onClick={() => setOpen(false)} className="ov flex h-9 w-14 items-center justify-center rounded border border-outline/60 bg-accent-soft text-accent-dark" aria-label="Réduire le lecteur">
            <I d={CHEVRON_DOWN} className="h-6 w-6" />
          </button>
        </div>
      )}
      <div className={`mx-auto w-full max-w-3xl ${open ? 'px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]' : 'flex items-center gap-2 px-2 py-2'}`}>
        {!open ? (
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <button onClick={() => setOpen(true)} className="ov flex h-9 w-9 shrink-0 items-center justify-center rounded border border-outline/60 bg-accent-soft text-accent-dark" aria-label="Agrandir le lecteur">
              <I d={CHEVRON_UP} className="h-6 w-6" />
            </button>
            <button onClick={() => setOpen(true)} className="min-h-11 min-w-0 flex-1 px-1 text-left" aria-label="Ouvrir le lecteur">
              <span className="block truncate font-semibold">{c.title}</span>
              <span className="block truncate text-sm text-muted">{p.error ?? (p.loadingTrack ? 'Chargement…' : c.artist)}</span>
            </button>
            <div className="flex shrink-0 items-center">
              <button className={btn} onClick={p.toggle} aria-label={p.playing ? 'Pause' : 'Lecture'}><I d={p.playing ? PAUSE : PLAY} className="h-7 w-7" /></button>
              <button className={btn} onClick={p.next} disabled={p.index + 1 >= p.queue.length && p.loop === 'off'} aria-label="Suivant"><I d={NEXT} /></button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <Link to={`/morceau/${c.songId}`} onClick={() => setOpen(false)} className="font-display text-2xl font-bold hl">{c.title}</Link>
                <p className="text-muted">{c.artist}</p>
                {p.error && <p className="mt-1 text-red-400">{p.error}</p>}
              </div>
              <div className="flex shrink-0 flex-col items-center gap-1 pt-1">
              <div className="flex items-center gap-1.5">
                <button onClick={p.setA} aria-pressed={p.ab.a != null} aria-label="Début de la boucle (In)" title={p.ab.a != null ? `In ${formatDuration(Math.floor(p.ab.a))} — toucher pour enlever` : 'Début de la boucle'}
                  className={`ov h-8 min-w-9 rounded border px-2 text-sm font-bold ${p.ab.a != null ? 'border-green-600/70 bg-green-950 text-green-400' : 'border-line text-muted'}`}>
                  In
                </button>
                <button onClick={p.setB} aria-pressed={p.ab.b != null} aria-label="Fin de la boucle (Out)" title={p.ab.b != null ? `Out ${formatDuration(Math.floor(p.ab.b))} — toucher pour enlever` : 'Fin de la boucle'}
                  className={`ov h-8 min-w-9 rounded border px-2 text-sm font-bold ${p.ab.b != null ? 'border-outline/60 bg-accent-soft text-accent-dark' : 'border-line text-muted'}`}>
                  Out
                </button>
                {(p.ab.a != null || p.ab.b != null) && (
                  <button onClick={p.clearAB} aria-label="Effacer la boucle In/Out" title="Effacer In et Out" className="ov flex h-8 w-8 items-center justify-center rounded text-muted"><X className="h-4 w-4" aria-hidden /></button>
                )}
              </div>
              <span className="text-[11px] text-muted">Passage en boucle</span>
              </div>
            </div>

            <Timeline />

            <div className="flex items-center justify-center gap-5">
              <button className={btnSm} onClick={p.prev} aria-label="Précédent ou début du morceau"><I d={PREV} className="h-6 w-6" /></button>
              <button className="ov flex h-12 w-12 items-center justify-center round rounded-full border border-outline/60 bg-accent-soft text-accent-dark" onClick={p.toggle} aria-label={p.playing ? 'Pause' : 'Lecture'}>
                <I d={p.playing ? PAUSE : PLAY} className="h-7 w-7" />
              </button>
              <button className={btnSm} onClick={p.next} disabled={p.index + 1 >= p.queue.length && p.loop === 'off'} aria-label="Suivant"><I d={NEXT} className="h-6 w-6" /></button>
            </div>

            <div className="flex items-start justify-center gap-3">
              <label className="flex flex-col items-center gap-1">
              <button
                onClick={() => p.setLoop(LOOP_NEXT[p.loop])}
                aria-label={`${LOOP_LABEL[p.loop]}. Toucher pour changer.`}
                title={LOOP_LABEL[p.loop]}
                className={`ov relative flex h-9 w-9 items-center justify-center rounded border ${p.loop === 'off' ? 'border-line text-muted' : 'border-outline/60 bg-accent-soft text-accent-dark'}`}
              >
                <I d={LOOP} className="h-4 w-4" />
                {p.loop === 'one' && <span className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded border border-outline/60 bg-accent-soft text-[10px] font-bold text-accent-dark">1</span>}
              </button>
              <span className="text-[11px] text-muted">Répéter</span>
              </label>
              <label className="flex flex-col items-center gap-1">
              <select
                value={p.rate}
                onChange={(e) => p.setRate(Number(e.target.value))}
                aria-label="Vitesse de lecture"
                title="Vitesse"
                className={`h-9 appearance-none rounded border bg-transparent px-2.5 text-center text-sm font-semibold ${p.rate !== 1 ? 'border-outline/60 bg-accent-soft text-accent-dark' : 'border-line text-muted'}`}
              >
                {RATES.map((r) => <option key={r} value={r}>{String(r).replace('.', ',')}×</option>)}
              </select>
              <span className="text-[11px] text-muted">Vitesse</span>
              </label>
              <div className="flex flex-col items-center gap-1">
              <PitchControl />
              <span className="text-[11px] text-muted">Ton</span>
              </div>
            </div>

            {p.queue.length > 1 && (
              <section>
                <h2 className="mb-1 font-semibold">À suivre</h2>
                <ol className="flex flex-col">
                  {p.queue.map((q, i) => (
                    <li key={q.key}>
                      <button
                        onClick={() => p.playAt(i)}
                        className={`flex min-h-12 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-accent-soft ${i === p.index ? 'bg-accent-soft font-semibold text-accent-dark' : ''}`}
                        aria-current={i === p.index}
                      >
                        <span className="w-6 shrink-0 text-center text-muted">{i === p.index && p.playing ? '♪' : i + 1}</span>
                        <span className="min-w-0 flex-1 truncate">{q.title}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** Barre de temps : toucher ou glisser pour se déplacer ; marqueurs In (vert) et Out (rouge) déplaçables. */
function Timeline() {
  const p = usePlayer()
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<'seek' | 'a' | 'b' | null>(null)
  const dur = p.duration || 0
  const pct = (t: number | null) => (dur && t != null ? `${Math.min(100, Math.max(0, (t / dur) * 100))}%` : '0%')

  function timeAt(clientX: number) {
    const r = track.current!.getBoundingClientRect()
    return Math.min(dur, Math.max(0, ((clientX - r.left) / r.width) * dur))
  }
  function apply(clientX: number) {
    if (!dur) return
    const t = timeAt(clientX)
    const { a, b } = p.ab
    if (drag.current === 'seek') p.seek(t)
    else if (drag.current === 'a') p.setMarkers({ a: b != null ? Math.min(t, b - 0.5) : t, b })
    else if (drag.current === 'b') p.setMarkers({ a, b: Math.max(t, (a ?? 0) + 0.5) })
  }
  function start(kind: 'seek' | 'a' | 'b') {
    return (e: React.PointerEvent) => {
      e.stopPropagation()
      drag.current = kind
      track.current?.setPointerCapture(e.pointerId)
      apply(e.clientX)
    }
  }
  function end() {
    if (drag.current === 'a' && p.ab.a != null) p.seek(p.ab.a)
    drag.current = null
  }
  function key(e: React.KeyboardEvent) {
    if (e.key === 'ArrowRight') p.seek(Math.min(dur, p.time + 5))
    if (e.key === 'ArrowLeft') p.seek(Math.max(0, p.time - 5))
  }

  const marker = (kind: 'a' | 'b') => {
    const t = kind === 'a' ? p.ab.a : p.ab.b
    if (t == null) return null
    return (
      <div
        onPointerDown={start(kind)}
        className="absolute top-0 bottom-0 z-10 flex w-8 -translate-x-1/2 cursor-ew-resize touch-none flex-col items-center"
        style={{ left: pct(t) }}
        aria-label={`Marqueur ${kind === 'a' ? 'In' : 'Out'} à ${formatDuration(Math.floor(t))}`}
      >
        <span className={`rounded border px-1 text-[11px] font-bold leading-4 ${kind === 'a' ? 'border-green-600/70 bg-green-950 text-green-400' : 'border-outline/60 bg-accent-soft text-accent-dark'}`}>{kind === 'a' ? 'In' : 'Out'}</span>
        <span className={`w-0.5 flex-1 ${kind === 'a' ? 'bg-green-600' : 'bg-accent'}`} />
      </div>
    )
  }

  const regionStart = p.ab.a ?? (p.ab.b != null ? 0 : null)
  const regionEnd = p.ab.b ?? (p.ab.a != null ? dur : null)
  return (
    <div>
      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label="Position dans le morceau"
        aria-valuemin={0}
        aria-valuemax={Math.floor(dur)}
        aria-valuenow={Math.floor(p.time)}
        aria-valuetext={formatDuration(Math.floor(p.time)) ?? ''}
        onKeyDown={key}
        onPointerDown={start('seek')}
        onPointerMove={(e) => drag.current && apply(e.clientX)}
        onPointerUp={end}
        onPointerCancel={end}
        className="relative h-12 cursor-pointer touch-none select-none"
      >
        <div className="absolute inset-x-0 top-7 h-1.5 rounded-full bg-line" />
        {regionStart != null && regionEnd != null && (
          <div className="absolute top-6 h-3.5 rounded bg-gold/35" style={{ left: pct(regionStart), width: `calc(${pct(regionEnd)} - ${pct(regionStart)})` }} />
        )}
        <div className="absolute top-7 left-0 h-1.5 rounded-full bg-accent" style={{ width: pct(p.time) }} />
        <div className="absolute top-[22px] h-4 w-4 -translate-x-1/2 round rounded-full bg-accent shadow" style={{ left: pct(p.time) }} />
        {marker('a')}
        {marker('b')}
      </div>
      <div className="flex justify-between text-sm text-muted">
        <span>{formatDuration(Math.floor(p.time))}</span>
        <span>{dur ? formatDuration(Math.floor(dur)) : '--:--'}</span>
      </div>
    </div>
  )
}

/** ♭ / ♯ : transposer le morceau par demi-tons, sans changer le tempo. Toucher le nombre revient à l'original. */
function PitchControl() {
  const p = usePlayer()
  const n = p.semitones
  const off = !p.pitchAvailable
  const label = n === 0 ? '0' : n > 0 ? `+${n}` : `−${-n}`
  const why = off ? 'Tonalité modifiable seulement pour les fichiers déposés sur le site' : undefined
  const b = 'ov flex h-9 w-8 items-center justify-center text-lg font-semibold disabled:opacity-30'
  return (
    <div
      className={`flex items-center rounded border ${n !== 0 && !off ? 'border-outline/60 bg-accent-soft text-accent-dark' : 'border-line text-muted'}`}
      title={why ?? 'Tonalité (demi-tons)'}
      role="group"
      aria-label="Tonalité"
    >
      <button className={b} disabled={off || n <= -MAX_SEMITONES} onClick={() => p.setSemitones(n - 1)} aria-label="Baisser d'un demi-ton">♭</button>
      <button className="ov h-9 min-w-7 text-sm font-semibold disabled:opacity-30" disabled={off || n === 0} onClick={() => p.setSemitones(0)} aria-label={`Tonalité ${label} demi-ton${Math.abs(n) > 1 ? 's' : ''}${n !== 0 ? ', toucher pour revenir à l’original' : ''}`}>
        {label}
      </button>
      <button className={b} disabled={off || n >= MAX_SEMITONES} onClick={() => p.setSemitones(n + 1)} aria-label="Monter d'un demi-ton">♯</button>
    </div>
  )
}
