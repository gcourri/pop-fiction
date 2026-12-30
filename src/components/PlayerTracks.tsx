import { useRef } from 'react'
import type React from 'react'
import { formatDuration } from '../lib/format'
import { INSTRUMENTS, stemInstrument, type Instrument } from '../lib/instruments'
import type { Lineup } from '../lib/lineup'
import { useMemberLook } from '../lib/memberLook'
import { usePlayer } from '../lib/player'
import { DEFAULT_MIX, mixActive, STEM_LABEL, stemGain, type Stem } from '../lib/stems'
import { DotFace } from './MemberDot'
import { Segmented } from './ui'

/** Même ordre que partout : voix, guitare, basse, batterie, clavier, autres. */
const ORDER: Stem[] = INSTRUMENTS.map((x) => x.stem)
const clock = (t: number) => formatDuration(Math.floor(t)) ?? ''

/** Toucher ou glisser pour se déplacer dans le morceau, et déplacer In et Out. */
function useScrub() {
  const p = usePlayer()
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<'seek' | 'a' | 'b' | null>(null)
  const dur = p.duration || 0
  const pct = (t: number | null) => (dur && t != null ? `${Math.min(100, Math.max(0, (t / dur) * 100))}%` : '0%')
  function apply(clientX: number) {
    if (!dur) return
    const r = track.current!.getBoundingClientRect()
    const t = Math.min(dur, Math.max(0, ((clientX - r.left) / r.width) * dur))
    const { a, b } = p.ab
    if (drag.current === 'seek') p.seek(t)
    else if (drag.current === 'a') p.setMarkers({ a: b != null ? Math.min(t, b - 0.5) : t, b })
    else if (drag.current === 'b') p.setMarkers({ a, b: Math.max(t, (a ?? 0) + 0.5) })
  }
  const start = (kind: 'seek' | 'a' | 'b') => (e: React.PointerEvent) => {
    e.stopPropagation()
    drag.current = kind
    track.current?.setPointerCapture(e.pointerId)
    apply(e.clientX)
  }
  const end = () => {
    if (drag.current === 'a' && p.ab.a != null) p.seek(p.ab.a)
    drag.current = null
  }
  const slider = {
    ref: track,
    role: 'slider',
    tabIndex: 0,
    'aria-label': 'Position dans le morceau',
    'aria-valuemin': 0,
    'aria-valuemax': Math.floor(dur),
    'aria-valuenow': Math.floor(p.time),
    'aria-valuetext': clock(p.time),
    onPointerDown: start('seek'),
    onPointerMove: (e: React.PointerEvent) => drag.current && apply(e.clientX),
    onPointerUp: end,
    onPointerCancel: end,
  }
  const from = p.ab.a ?? (p.ab.b != null ? 0 : null)
  const to = p.ab.b ?? (p.ab.a != null ? dur : null)
  return { p, dur, pct, start, slider, from, to }
}

/** In et Out : un trait noir qu'on fait glisser. */
function Marks({ start, pct }: Pick<ReturnType<typeof useScrub>, 'start' | 'pct'>) {
  const { ab } = usePlayer()
  return (['a', 'b'] as const).map((k) => ab[k] != null && (
    <span key={k} onPointerDown={start(k)} className="absolute -top-1 -bottom-1.5 z-10 flex w-7 -translate-x-1/2 cursor-ew-resize touch-none justify-center" style={{ left: pct(ab[k]) }} aria-label={`${k === 'a' ? 'In' : 'Out'} à ${clock(ab[k]!)}`}>
      <span className="w-[2px] bg-ink" />
    </span>
  ))
}

/** Barre de temps sur une ligne ; « slim » : avec les temps de chaque côté, sans In ni Out. */
export function Timeline({ slim = false }: { slim?: boolean }) {
  const { p, dur, pct, start, slider, from, to } = useScrub()
  return (
    <div className={slim ? 'flex items-center gap-1' : ''}>
      {slim && <span className="min-w-8 text-xs text-muted tabular-nums">{clock(p.time)}</span>}
      <div {...slider} className={`relative cursor-pointer touch-none select-none ${slim ? 'mx-2 h-[34px] flex-1' : 'h-16'}`}>
        <div className="absolute inset-x-0 top-1/2 h-[4px] -translate-y-1/2 rounded-full bg-ink/15" />
        {from != null && to != null && <div className="absolute top-1/2 h-4 -translate-y-1/2 rounded-sm bg-ink/15" style={{ left: pct(from), width: `calc(${pct(to)} - ${pct(from)})` }} />}
        <div className="absolute top-1/2 left-0 h-[4px] -translate-y-1/2 rounded-full bg-ink" style={{ width: pct(p.time) }} />
        <div className="absolute top-1/2 h-[15px] w-[15px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink" style={{ left: pct(p.time) }} />
        {!slim && <Marks start={start} pct={pct} />}
      </div>
      {slim && <span className="min-w-8 text-right text-xs text-muted tabular-nums">{dur ? clock(dur) : '--:--'}</span>}
    </div>
  )
}

export function StemsSwitch() {
  const p = usePlayer()
  return <Segmented value={p.stemsOn ? 'pistes' : 'original'} onChange={(k) => p.setStemsOn(k === 'pistes')} label="Mode d'écoute" options={[{ key: 'original', label: 'Original' }, { key: 'pistes', label: p.stemsLoading ? 'Préparation…' : 'Pistes séparées' }]} />
}

const flip = (list: Stem[], x: Stem) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])
const BARS = 72

/** Le morceau entier en une forme du son, faite des pistes qu'on entend. Toucher ou glisser pour s'y déplacer ; In et Out aussi. */
export function Wave() {
  const { p, dur, pct, start, slider, from, to } = useScrub()
  const heights = Array.from({ length: BARS }, (_, i) => ORDER.reduce((sum, x) => sum + (p.peaks[x]?.[i] ?? 0) * stemGain(p.mix, x), 0))
  // L'échelle vient de toutes les pistes à fond : baisser une piste se voit.
  const full = Math.max(0.001, ...Array.from({ length: BARS }, (_, i) => ORDER.reduce((sum, x) => sum + (p.peaks[x]?.[i] ?? 0), 0)))
  return (
    <div className="rounded-xl bg-card px-3 py-2">
      <div {...slider} className={`relative h-12 cursor-pointer touch-none select-none transition-opacity duration-500 ${p.stemsLoading ? 'opacity-50' : ''}`}>
        <div className="flex h-full items-center gap-[2px]" aria-hidden>
          {heights.map((v, i) => {
            const t = ((i + 0.5) / BARS) * dur
            const on = from == null || to == null ? t <= p.time : t >= from && t <= to
            return <i key={i} className={`flex-1 rounded-[1px] transition-[height] duration-500 ${on ? 'bg-ink' : 'bg-ink/25'}`} style={{ height: `${Math.max(7, (v / full) * 100)}%` }} />
          })}
        </div>
        <Marks start={start} pct={pct} />
        <span className="pointer-events-none absolute -inset-y-1 z-10 w-1 -translate-x-1/2 rounded-[2px] bg-white shadow-[0_0_0_1.5px_#0d0d0c]" style={{ left: pct(p.time) }} aria-hidden />
      </div>
    </div>
  )
}

/** Une bande par instrument, à sa couleur : on la tire pour régler le volume. M coupe, S la laisse seule. */
export function Bands({ lineup, singers = [], compact = false }: { lineup?: Lineup | null; singers?: string[]; compact?: boolean }) {
  const p = usePlayer()
  const look = useMemberLook()
  const m = p.mix
  const who = (k: Instrument) => (k === 'voix' ? singers : (lineup?.get(k) ?? []))
  const key = (on: boolean) => `w-8 shrink-0 rounded-md text-[13px] font-semibold transition-colors duration-300 ${on ? 'bg-ink text-paper' : 'bg-card text-ink'}`
  return (
    <div>
      <ul className="flex flex-col gap-[5px]">
        {ORDER.map((x) => {
          const { key: k, color } = stemInstrument(x)
          const off = stemGain(m, x) === 0
          return (
            <li key={x} className={`flex gap-1.5 ${compact ? 'h-8' : 'h-[42px]'}`}>
              <div className="relative min-w-0 flex-1 overflow-hidden rounded-[10px] bg-[#dcdcd6] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
                <span className="absolute inset-y-0 left-0 border-r-[3px] border-[#0d0d0c] transition-colors duration-500" style={{ width: `max(3px, ${m.vol[x] * 100}%)`, background: off ? '#c9c9c2' : color }} aria-hidden />
                <span className="pointer-events-none absolute inset-0 flex items-center justify-between pr-2.5 pl-3" aria-hidden>
                  <span className={`name text-sm ${off ? 'text-muted line-through' : 'text-[#0d0d0c]'}`}>{STEM_LABEL[x]}</span>
                  <span className="flex gap-[3px]">{who(k).map((id) => <DotFace key={id} label={look.label(id) ?? '?'} color={look.color(id)} size={compact ? 20 : 23} ring />)}</span>
                </span>
                <input type="range" min={0} max={1} step={0.05} value={m.vol[x]} aria-label={`Volume ${STEM_LABEL[x]}`} style={{ touchAction: 'pan-y' }}
                  onChange={(e) => p.setMix({ ...m, mute: m.mute.filter((y) => y !== x), vol: { ...m.vol, [x]: Number(e.target.value) } })} className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0" />
              </div>
              <button onClick={() => p.setMix({ ...m, mute: flip(m.mute, x) })} aria-pressed={m.mute.includes(x)} aria-label={`Couper ${STEM_LABEL[x]}`} title="Couper" className={key(m.mute.includes(x))}>M</button>
              <button onClick={() => p.setMix({ ...m, solo: flip(m.solo, x) })} aria-pressed={m.solo.includes(x)} aria-label={`${STEM_LABEL[x]} seul`} title="Seul" className={key(m.solo.includes(x))}>S</button>
            </li>
          )
        })}
      </ul>
      {mixActive(m) && <button onClick={() => p.setMix(DEFAULT_MIX)} className="reveal mt-1 ml-auto block min-h-8 text-sm text-muted">Tout remettre</button>}
    </div>
  )
}

/** Les mêmes réglages sous la tablature. */
export function Mixer() {
  const p = usePlayer()
  return (
    <section aria-label="Pistes séparées">
      <StemsSwitch />
      {p.stemsOn && <div className="reveal mt-2"><Bands compact /></div>}
    </section>
  )
}
