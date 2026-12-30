import { SlidersHorizontal } from 'lucide-react'
import { useRef, useState } from 'react'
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

/** Volume, coupé et seul, pour une piste. */
function Level({ x }: { x: Stem }) {
  const p = usePlayer()
  const m = p.mix
  const chip = (on: boolean) => `min-h-8 shrink-0 rounded-md px-2.5 text-[13px] font-semibold ${on ? 'bg-ink text-paper' : 'bg-box text-ink'}`
  return (
    <span className="flex items-center gap-2">
      <input type="range" min={0} max={1} step={0.05} value={m.vol[x]} aria-label={`Volume ${STEM_LABEL[x]}`} onChange={(e) => p.setMix({ ...m, vol: { ...m.vol, [x]: Number(e.target.value) } })} className="h-8 min-w-0 flex-1 accent-ink" />
      <button onClick={() => p.setMix({ ...m, mute: flip(m.mute, x) })} aria-pressed={m.mute.includes(x)} aria-label={`Couper ${STEM_LABEL[x]}`} className={chip(m.mute.includes(x))}>Couper</button>
      <button onClick={() => p.setMix({ ...m, solo: flip(m.solo, x) })} aria-pressed={m.solo.includes(x)} aria-label={`${STEM_LABEL[x]} seul`} className={chip(m.solo.includes(x))}>Seul</button>
    </span>
  )
}

/**
 * Les pistes, une bande par instrument à sa couleur, avec la forme du son. Toucher le nom coupe la piste ;
 * les curseurs ouvrent le volume. In, Out et la position traversent toutes les bandes.
 */
export function Lanes({ lineup, singers }: { lineup: Lineup | null; singers: string[] }) {
  const { p, dur, pct, start, slider, from, to } = useScrub()
  const look = useMemberLook()
  const [open, setOpen] = useState<Stem | null>(null)
  const m = p.mix
  const who = (k: Instrument) => (k === 'voix' ? singers : (lineup?.get(k) ?? []))
  return (
    <div>
      <div {...slider} style={{ touchAction: 'pan-y' }} className={`relative flex cursor-pointer flex-col gap-[5px] select-none transition-opacity duration-500 ${p.stemsLoading ? 'opacity-50' : ''}`}>
        {ORDER.map((x) => {
          const { key, color } = stemInstrument(x)
          const off = stemGain(m, x) === 0
          const shape = p.peaks[x]
          return (
            <div key={x} className="relative h-[54px] overflow-hidden rounded-xl transition-colors duration-500" style={{ background: off ? '#dcdcd6' : color }}>
              <div className="absolute inset-x-0 bottom-1.5 flex h-6 items-center gap-[2px]" aria-hidden>
                {(shape ?? FLAT).map((v, i, all) => {
                  const t = ((i + 0.5) / all.length) * dur
                  const inside = from == null || to == null ? t <= p.time : t >= from && t <= to
                  return <i key={i} className="flex-1 rounded-[1px] transition-[height] duration-700" style={{ height: `${Math.max(9, v * 100)}%`, background: off ? '#b9b9b1' : inside ? '#0d0d0c' : 'rgba(13,13,12,.27)' }} />
                })}
              </div>
              <div className="absolute inset-x-0 top-0 z-20 flex items-start justify-between pr-1 pl-0.5" >
                <button onPointerDown={(e) => e.stopPropagation()} onClick={() => p.setMix(m.solo.length ? { ...m, solo: flip(m.solo, x) } : { ...m, mute: flip(m.mute, x) })} aria-pressed={!off} aria-label={off ? `Remettre ${STEM_LABEL[x]}` : `Couper ${STEM_LABEL[x]}`} title={off ? 'Remettre' : 'Couper'}
                  className={`name h-7 px-2 text-left text-[13px] leading-none ${off ? 'text-muted line-through' : 'text-[#0d0d0c]'}`}>{STEM_LABEL[x]}</button>
                <span className="flex items-center gap-[3px] pt-[3px]">
                  {who(key).map((id) => <span key={id} title={look.name(id)}><DotFace label={look.label(id) ?? '?'} color={look.color(id)} size={22} ring /></span>)}
                  <button onPointerDown={(e) => e.stopPropagation()} onClick={() => setOpen(open === x ? null : x)} aria-expanded={open === x} aria-label={`Volume de ${STEM_LABEL[x]}`} title="Volume" className="flex h-7 w-7 items-center justify-center text-[#0d0d0c]"><SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={2} aria-hidden /></button>
                </span>
              </div>
            </div>
          )
        })}
        <Marks start={start} pct={pct} />
        <span className="pointer-events-none absolute -top-[3px] -bottom-1.5 z-10 w-1 -translate-x-1/2 rounded-[2px] bg-white shadow-[0_0_0_1.5px_#0d0d0c]" style={{ left: pct(p.time) }} aria-hidden />
      </div>
      {open && (
        <div className="reveal mt-3 rounded-xl bg-card px-3 py-2">
          <span className="name flex justify-between text-sm">{STEM_LABEL[open]}{mixActive(m) && <button onClick={() => p.setMix(DEFAULT_MIX)} className="font-medium text-muted">Tout remettre</button>}</span>
          <Level x={open} />
        </div>
      )}
    </div>
  )
}
const FLAT = Array.from({ length: 72 }, () => 0)

/** Les mêmes réglages en liste, sous la tablature. */
export function Mixer() {
  const p = usePlayer()
  return (
    <section aria-label="Pistes séparées">
      <StemsSwitch />
      {p.stemsOn && (
        <ul className="reveal mt-2 flex flex-col">
          {ORDER.map((x) => (
            <li key={x} className="grid grid-cols-[72px_1fr] items-center">
              <span className="flex items-center gap-1.5 text-[13px] font-semibold"><i className="h-3 w-3 rounded-[3px]" style={{ background: stemInstrument(x).color }} aria-hidden />{STEM_LABEL[x]}</span>
              <Level x={x} />
            </li>
          ))}
          {mixActive(p.mix) && <li className="text-right"><button onClick={() => p.setMix(DEFAULT_MIX)} className="min-h-8 text-sm text-muted">Tout remettre</button></li>}
        </ul>
      )}
    </section>
  )
}
