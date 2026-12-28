import { X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type React from 'react'
import { Logo } from './ui'
import { formatDuration } from '../lib/format'
import { MAX_SEMITONES, RATES, usePlayer, type LoopMode } from '../lib/player'
import { onOpenPlayerTab, useSongTab } from '../lib/songTab'
import TabIcon from './TabIcon'
import { DEFAULT_MIX, mixActive, STEM_LABEL, STEMS, stemGain, type Stem } from '../lib/stems'

const PlayerTab = lazy(() => import('./PlayerTab'))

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
  const [open, setOpenRaw] = useState(false)
  const [closing, setClosing] = useState(false)
  /** Ouvrir tout de suite ; fermer en laissant le temps à l'animation de descente. */
  const setOpen = (v: boolean) => {
    if (v) return setOpenRaw(true)
    setClosing(true)
    window.setTimeout(() => { setClosing(false); setOpenRaw(false) }, 520)
  }
  const box = useRef<HTMLDivElement>(null)
  const tab = useSongTab(p.current?.songId)
  const [tabOn, setTabOn] = useState(false)
  useEffect(() => onOpenPlayerTab(() => { setTabOn(true); setOpenRaw(true) }), [])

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
  const canNext = !(p.index + 1 >= p.queue.length && p.loop === 'off')
  const ring = 'ov flex items-center justify-center rounded-full border border-line bg-white/5 disabled:opacity-35'

  return (
    <div
      ref={box}
      className={`fixed ${
        open
          ? `${closing ? 'sheet-down' : 'sheet-up'} player-night inset-0 z-50 overflow-y-auto`
          : 'mini-in inset-x-3 z-40 mx-auto max-w-[calc(48rem-1.5rem)] overflow-hidden rounded-md border border-line bg-[rgba(32,32,37,0.9)] shadow-[0_14px_30px_-14px_rgba(0,0,0,0.7)] backdrop-blur-md bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom)+0.5rem)] lg:left-[calc(220px+0.75rem)] lg:max-w-3xl'
      }`}
      role="region"
      aria-label="Lecteur"
    >
      {!open ? (
        <div className="relative flex h-[58px] items-center gap-1 pr-1.5 pl-3.5">
          <button onClick={() => setOpen(true)} className="min-h-10 min-w-0 flex-1 text-left" aria-label="Ouvrir le lecteur">
            <span className="block truncate font-display text-sm font-medium">{c.title}</span>
            <span className="block truncate text-xs text-muted">{p.error ?? (p.loadingTrack ? 'Chargement…' : c.artist)}</span>
          </button>
          <button className="ov flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-paper" onClick={p.toggle} aria-label={p.playing ? 'Pause' : 'Lecture'}>
            <I d={p.playing ? PAUSE : PLAY} className="h-4 w-4" />
          </button>
          <button className="ov flex h-9 w-9 shrink-0 items-center justify-center rounded-full disabled:opacity-35" onClick={p.next} disabled={!canNext} aria-label="Suivant"><I d={NEXT} className="h-4 w-4" /></button>
          <button className="ov flex h-9 w-9 shrink-0 items-center justify-center rounded-full" onClick={() => setOpen(true)} aria-label="Agrandir le lecteur"><I d={CHEVRON_UP} className="h-5 w-5" /></button>
          <div className="absolute right-3 bottom-0 left-3 h-[2px] overflow-hidden rounded-full bg-white/12">
            <div className="h-full bg-accent" style={{ width: p.duration ? `${Math.min(100, (p.time / p.duration) * 100)}%` : '0%' }} />
          </div>
        </div>
      ) : tab && tabOn ? (
        <Suspense fallback={null}>
          <PlayerTab key={c.key} item={c} tab={tab} onReduce={() => setOpen(false)} onHide={() => setTabOn(false)} />
        </Suspense>
      ) : (
        <div className="mx-auto w-full max-w-md px-3.5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between gap-2">
            <button onClick={() => setOpen(false)} className={`${ring} h-9 w-9`} aria-label="Réduire le lecteur"><I d={CHEVRON_DOWN} className="h-5 w-5" /></button>
            <div className="min-w-0 text-center">
              <p className="text-sm font-medium">En lecture</p>
              {p.queue.length > 1 && <p className="text-xs text-muted">Morceau {p.index + 1} sur {p.queue.length}</p>}
            </div>
            {tab ? (
              <button onClick={() => setTabOn(true)} className="ov reveal flex h-9 w-9 items-center justify-center rounded-full border border-outline/70 text-outline" aria-label="Voir la tablature" title="Tablature"><TabIcon className="h-4 w-4" /></button>
            ) : <span className="h-9 w-9" aria-hidden />}
          </div>

          <div className="relative mt-1 grid h-[120px] place-items-center">
            <div className="absolute h-[140px] w-[200px] rounded-full bg-[radial-gradient(closest-side,rgba(236,228,212,0.07),transparent)]" />
            <Logo className="relative h-[48px]" />
          </div>

          <div className="px-4 text-center">
            <Link to={`/morceau/${c.songId}`} onClick={() => setOpen(false)} className="font-display text-xl leading-tight font-medium">{c.title}</Link>
            <p className="mt-1 text-sm text-muted">{c.artist}</p>
            {p.error && <p className="mt-1 text-red-400">{p.error}</p>}
          </div>

          <div className="mt-4 rounded-sm border-t border-line px-1 pt-3 pb-2">
            <div className="flex items-center justify-end gap-1.5">
              <button onClick={p.setA} aria-pressed={p.ab.a != null} aria-label="Début de la boucle (In)" title={p.ab.a != null ? `In ${formatDuration(Math.floor(p.ab.a))} — toucher pour enlever` : 'Début de la boucle'}
                className={`ov h-7 min-w-10 rounded-sm px-2 font-display text-[10px] font-semibold tracking-wider ${p.ab.a != null ? 'bg-accent text-paper' : 'bg-white/[0.06] text-muted'}`}>IN</button>
              <button onClick={p.setB} aria-pressed={p.ab.b != null} aria-label="Fin de la boucle (Out)" title={p.ab.b != null ? `Out ${formatDuration(Math.floor(p.ab.b))} — toucher pour enlever` : 'Fin de la boucle'}
                className={`ov h-7 min-w-10 rounded-sm px-2 font-display text-[10px] font-semibold tracking-wider ${p.ab.b != null ? 'bg-ink text-paper' : 'bg-white/[0.06] text-muted'}`}>OUT</button>
              {(p.ab.a != null || p.ab.b != null) && (
                <button onClick={p.clearAB} aria-label="Effacer la boucle In/Out" title="Effacer In et Out" className="ov flex h-7 w-7 items-center justify-center rounded-sm text-muted"><X className="h-3.5 w-3.5" aria-hidden /></button>
              )}
            </div>

            <Timeline />

            <div className="mt-1 flex items-center justify-center gap-4">
              <button className={`${ring} h-9 w-9`} onClick={p.prev} aria-label="Précédent ou début du morceau"><I d={PREV} className="h-[14px] w-[14px]" /></button>
              <button className={`ov flex h-11 w-11 items-center justify-center rounded-full bg-accent text-paper`} onClick={p.toggle} aria-label={p.playing ? 'Pause' : 'Lecture'}>
                <I d={p.playing ? PAUSE : PLAY} className="h-[18px] w-[18px]" />
              </button>
              <button className={`${ring} h-9 w-9`} onClick={p.next} disabled={!canNext} aria-label="Suivant"><I d={NEXT} className="h-[14px] w-[14px]" /></button>
            </div>

            <div className="mt-3 grid grid-cols-[1fr_1fr_1.3fr] gap-1.5">
              <Knob label="Répéter" on={p.loop !== 'off'} word={p.loop === 'one' ? 'Morceau' : p.loop === 'all' ? 'Programme' : 'Non'}>
                <button
                  onClick={() => p.setLoop(LOOP_NEXT[p.loop])}
                  aria-label={`${LOOP_LABEL[p.loop]}. Toucher pour changer.`}
                  title={LOOP_LABEL[p.loop]}
                  className={`ov relative flex h-7 w-7 items-center justify-center rounded-sm ${p.loop === 'off' ? 'bg-white/[0.06] text-muted' : 'bg-accent/15 text-accent'}`}
                >
                  <I d={LOOP} className="h-[15px] w-[15px]" />
                  {p.loop === 'one' && <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[9px] font-semibold text-paper">1</span>}
                </button>
              </Knob>
              <Knob label="Vitesse" on={p.rate !== 1} word={p.rate === 1 ? 'Normale' : p.rate < 1 ? 'Ralentie' : 'Accélérée'}>
                <select
                  value={p.rate}
                  onChange={(e) => p.setRate(Number(e.target.value))}
                  aria-label="Vitesse de lecture"
                  className={`h-7 appearance-none bg-transparent px-1 text-center text-sm font-medium ${p.rate !== 1 ? 'text-accent' : ''}`}
                >
                  {RATES.map((r) => <option key={r} value={r} className="bg-paper text-base">{String(r).replace('.', ',')}×</option>)}
                </select>
              </Knob>
              <Knob label="Ton" on={p.semitones !== 0} word={p.semitones === 0 ? 'Original' : `${p.semitones > 0 ? '+' : '−'}${Math.abs(p.semitones)} demi-ton${Math.abs(p.semitones) > 1 ? 's' : ''}`}>
                <PitchControl />
              </Knob>
            </div>
            {p.stemsAvailable && <Mixer />}
          </div>

          {p.queue.length > 1 && (
            <section className="mt-5 px-1">
              <h2 className="mb-1 text-xs tracking-[0.22em] text-muted uppercase">À suivre</h2>
              <ol className="flex flex-col gap-1">
                {p.queue.map((q, i) => (
                  <li key={q.key}>
                    <button
                      onClick={() => p.playAt(i)}
                      className={`flex min-h-10 w-full items-center gap-3 rounded-sm border px-3 text-left text-sm ${i === p.index ? 'border-accent/45 bg-accent/10 font-medium' : 'border-transparent'}`}
                      aria-current={i === p.index}
                    >
                      <span className={`w-7 shrink-0 font-display text-sm ${i === p.index ? 'text-accent' : 'text-muted'}`}>{String(i + 1).padStart(2, '0')}</span>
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
  )
}

/** Pistes séparées : volume, coupé (M) et seul (S) pour chaque instrument. */
export function Mixer() {
  const p = usePlayer()
  const m = p.mix
  const toggle = (list: Stem[], x: Stem) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])
  const chip = (on: boolean, tone: string) =>
    `ov h-6 w-6 shrink-0 rounded-sm font-display text-[10px] font-semibold ${on ? tone : 'bg-white/[0.06] text-muted'}`
  return (
    <section className="mt-3 rounded-sm bg-black/15 px-2.5 pt-2 pb-2.5" aria-label="Pistes séparées">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[9px] tracking-[0.1em] text-muted uppercase">
          <span className={`mr-1 inline-block h-[5px] w-[5px] rounded-full align-[2px] ${p.stemsOn ? 'bg-accent' : 'bg-white/30'}`} />
          Pistes
        </span>
        <div className="flex rounded-sm bg-white/[0.05] p-0.5 text-[11px]" role="group" aria-label="Mode d'écoute">
          {([false, true] as const).map((on) => (
            <button key={String(on)} onClick={() => p.setStemsOn(on)} aria-pressed={p.stemsOn === on}
              className={`ov h-6 rounded-[2px] px-2.5 ${p.stemsOn === on ? 'bg-white/10 text-ink' : 'text-muted'}`}>
              {on ? 'Séparées' : 'Original'}
            </button>
          ))}
        </div>
      </div>
      {p.stemsOn && (
        <ul className="reveal mt-2 flex flex-col gap-1">
          {STEMS.map((x) => {
            const silent = stemGain(m, x) === 0
            return (
              <li key={x} className="flex items-center gap-2">
                <span className={`w-[58px] shrink-0 text-xs ${silent ? 'text-muted' : ''}`}>{STEM_LABEL[x]}</span>
                <input type="range" min={0} max={1} step={0.05} value={m.vol[x]} aria-label={`Volume ${STEM_LABEL[x]}`}
                  onChange={(e) => p.setMix({ ...m, vol: { ...m.vol, [x]: Number(e.target.value) } })}
                  className={`h-6 min-w-0 flex-1 accent-[var(--color-accent)] ${silent ? 'opacity-40' : ''}`} />
                <button onClick={() => p.setMix({ ...m, mute: toggle(m.mute, x) })} aria-pressed={m.mute.includes(x)} aria-label={`Couper ${STEM_LABEL[x]}`} title="Couper"
                  className={chip(m.mute.includes(x), 'bg-ink text-paper')}>M</button>
                <button onClick={() => p.setMix({ ...m, solo: toggle(m.solo, x) })} aria-pressed={m.solo.includes(x)} aria-label={`${STEM_LABEL[x]} seul`} title="Seul"
                  className={chip(m.solo.includes(x), 'bg-accent text-paper')}>S</button>
              </li>
            )
          })}
          {mixActive(m) && (
            <li className="flex justify-end">
              <button onClick={() => p.setMix(DEFAULT_MIX)} className="ov h-6 rounded-sm px-2 text-[11px] text-muted">Tout remettre</button>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}

function Knob({ label, on, word, children }: { label: string; on: boolean; word: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-sm bg-black/15 px-1 py-1.5 text-center">
      <span className="text-[9px] tracking-[0.1em] whitespace-nowrap text-muted uppercase">
        <span className={`mr-1 inline-block h-[5px] w-[5px] rounded-full align-[2px] ${on ? 'bg-accent' : 'bg-white/30'}`} />
        {label}
      </span>
      <div className="mt-1 flex h-7 items-center justify-center">{children}</div>
      <span className="mt-0.5 text-[11px] text-muted">{word}</span>
    </div>
  )
}

/** Barre de temps : toucher ou glisser pour se déplacer ; marqueurs In (couleur d’accent) et Out (blanc) déplaçables. « slim » : une ligne, sans les marqueurs. */
export function Timeline({ slim = false }: { slim?: boolean }) {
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
        className="absolute top-0 bottom-1 z-10 flex w-12 -translate-x-1/2 cursor-ew-resize touch-none flex-col items-center"
        style={{ left: pct(t) }}
        aria-label={`Marqueur ${kind === 'a' ? 'In' : 'Out'} à ${formatDuration(Math.floor(t))}`}
      >
        <span className={`grid h-5 min-w-9 place-items-center rounded-sm px-1 font-display text-[9px] font-semibold ${kind === 'a' ? 'bg-accent text-paper' : 'bg-ink text-paper'}`}>{kind === 'a' ? 'IN' : 'OUT'}</span>
        <span className={`w-[2px] flex-1 rounded-full ${kind === 'a' ? 'bg-accent' : 'bg-ink'}`} />
      </div>
    )
  }

  const regionStart = p.ab.a ?? (p.ab.b != null ? 0 : null)
  const regionEnd = p.ab.b ?? (p.ab.a != null ? dur : null)
  const line = slim ? 'top-[15px]' : 'top-8'
  const knob = slim ? 'top-[9px]' : 'top-[26px]'
  const clock = (t: number) => formatDuration(Math.floor(t))
  return (
    <div className={slim ? 'flex items-center gap-1' : ''}>
      {slim && <span className="min-w-8 text-xs text-muted tabular-nums">{clock(p.time)}</span>}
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
        className={`relative mx-2 cursor-pointer touch-none select-none ${slim ? 'h-[34px] flex-1' : 'h-[56px]'}`}
      >
        <div className={`absolute inset-x-0 ${line} h-[3px] rounded-full bg-white/12`} />
        {regionStart != null && regionEnd != null && (
          <div className={`absolute ${knob} h-4 rounded-sm border border-accent/45 bg-accent/15`} style={{ left: pct(regionStart), width: `calc(${pct(regionEnd)} - ${pct(regionStart)})` }} />
        )}
        <div className={`absolute ${line} left-0 h-[3px] rounded-full bg-accent`} style={{ width: pct(p.time) }} />
        <div className={`absolute ${knob} h-[15px] w-[15px] -translate-x-1/2 rounded-full bg-ink shadow-[0_0_0_3px_rgba(0,0,0,0.35)]`} style={{ left: pct(p.time) }} />
        {!slim && marker('a')}
        {!slim && marker('b')}
      </div>
      {slim ? <span className="min-w-8 text-right text-xs text-muted tabular-nums">{dur ? clock(dur) : '--:--'}</span> : <div className="mx-2 -mt-1 flex justify-between text-xs text-muted tabular-nums">
        <span className="font-medium text-ink">{formatDuration(Math.floor(p.time))}</span>
        {(p.ab.a != null || p.ab.b != null) && <span className="text-ink">Boucle {formatDuration(Math.floor(p.ab.a ?? 0))} → {formatDuration(Math.floor(p.ab.b ?? dur))}</span>}
        <span>{dur ? formatDuration(Math.floor(dur)) : '--:--'}</span>
      </div>}
    </div>
  )
}

/** ♭ / ♯ : transposer le morceau par demi-tons, sans changer le tempo. Toucher le nombre revient à l'original. */
export function PitchControl() {
  const p = usePlayer()
  const n = p.semitones
  const off = !p.pitchAvailable
  const label = n === 0 ? '0' : n > 0 ? `+${n}` : `−${-n}`
  const why = off ? 'Tonalité modifiable seulement pour les fichiers déposés sur le site' : undefined
  const b = 'ov flex h-7 w-7 items-center justify-center rounded-sm bg-white/[0.08] text-sm font-medium disabled:opacity-30'
  return (
    <div
      className={`flex items-center gap-1 ${n !== 0 && !off ? 'text-accent' : ''}`}
      title={why ?? 'Tonalité (demi-tons)'}
      role="group"
      aria-label="Tonalité"
    >
      <button className={b} disabled={off || n <= -MAX_SEMITONES} onClick={() => p.setSemitones(n - 1)} aria-label="Baisser d'un demi-ton">♭</button>
      <button className="ov h-7 min-w-5 text-sm font-medium disabled:opacity-60" disabled={off || n === 0} onClick={() => p.setSemitones(0)} aria-label={`Tonalité ${label} demi-ton${Math.abs(n) > 1 ? 's' : ''}${n !== 0 ? ', toucher pour revenir à l’original' : ''}`}>
        {label}
      </button>
      <button className={b} disabled={off || n >= MAX_SEMITONES} onClick={() => p.setSemitones(n + 1)} aria-label="Monter d'un demi-ton">♯</button>
    </div>
  )
}
