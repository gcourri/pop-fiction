import { useCallback, useEffect, useRef } from 'react'
import { barRuns, barStarts, type ChordGrid } from './chords'
import { usePlayer } from './player'

export interface Strum { at: number; end: number; chord: number }
/** Un accord joué à chaque début de mesure et à chaque changement. */
export function strums(g: ChordGrid): Strum[] {
  return barStarts(g).flatMap((s) => barRuns(g, s)).filter((r) => r.chord >= 0).map((r) => ({ at: g.beats[r.from]!, end: g.beats[r.to]!, chord: r.chord }))
}
/** Notes MIDI : la basse, puis les trois notes de l'accord dans l'octave du milieu. */
export function chordNotes(chord: number, tone: number): number[] {
  const root = (((chord + tone) % 12) + 12) % 12
  const up = (n: number, low: number) => low + ((((n - low) % 12) + 12) % 12)
  return [up(root, 40), ...[0, chord > 11 ? 3 : 4, 7].map((n) => up(root + n, 55)).sort((a, b) => a - b)]
}

const AHEAD = 0.12
/** Joue une note douce, proche d'un piano électrique. */
function note(ctx: BaseAudioContext, out: AudioNode, midi: number, at: number, length: number, level: number) {
  const f = 440 * 2 ** ((midi - 69) / 12)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(level, at + 0.012)
  g.gain.setTargetAtTime(level * 0.35, at + 0.012, 0.5)
  g.gain.setTargetAtTime(0, at + length, 0.05)
  g.connect(out)
  for (const [k, v] of [[1, 1], [2, 0.35], [3, 0.12]] as const) {
    const o = ctx.createOscillator()
    const p = ctx.createGain()
    o.frequency.value = f * k
    p.gain.value = v
    o.connect(p).connect(g)
    o.start(at)
    o.stop(at + length + 0.4)
  }
}
export function playChord(ctx: BaseAudioContext, out: AudioNode, chord: number, tone: number, at: number, length: number) {
  chordNotes(chord, tone).forEach((m, i) => note(ctx, out, m, at + i * 0.008, length, i ? 0.1 : 0.16))
}

/** Joue la grille par-dessus la musique. `start` est à appeler dans le toucher : le téléphone l'exige. */
export function useChordSound(grid: ChordGrid, on: boolean) {
  const { now, playing, rate, semitones } = usePlayer()
  const ctx = useRef<AudioContext | null>(null)
  const start = useCallback(() => {
    ctx.current ??= new AudioContext()
    void ctx.current.resume()
  }, [])
  /** Fait entendre un accord une fois, quand la musique est arrêtée. */
  const preview = (chord: number) => {
    if (!on || playing || chord < 0 || !ctx.current) return
    start()
    playChord(ctx.current, ctx.current.destination, chord, semitones, ctx.current.currentTime + 0.02, 0.9)
  }
  useEffect(() => () => void ctx.current?.close(), [])

  useEffect(() => {
    const c = ctx.current
    if (!on || !playing || !c) return
    void c.resume()
    const list = strums(grid)
    let bus: GainNode | null = null
    let upTo = -1
    let last = { t: now(), at: c.currentTime }
    const cut = () => {
      if (!bus) return
      const b = bus
      b.gain.setTargetAtTime(0, c.currentTime, 0.02)
      window.setTimeout(() => b.disconnect(), 200)
      bus = null
    }
    const tick = () => {
      if (c.state !== 'running') return
      const t = now()
      // Saut dans le morceau : on se tait et on reprend l'accord en cours.
      const jump = Math.abs(t - last.t - (c.currentTime - last.at) * rate) > 0.25
      last = { t, at: c.currentTime }
      if (jump) cut()
      if (!bus) {
        bus = c.createGain()
        bus.connect(c.destination)
        const cur = list.find((s) => s.at <= t && s.end > t + 0.15)
        if (cur) playChord(c, bus, cur.chord, semitones, c.currentTime + 0.01, (cur.end - t) / rate - 0.03)
        upTo = t
      }
      const to = t + AHEAD * rate
      for (const s of list) if (s.at > upTo && s.at <= to) playChord(c, bus, s.chord, semitones, Math.max(c.currentTime, c.currentTime + (s.at - t) / rate), (s.end - s.at) / rate - 0.03)
      upTo = Math.max(upTo, to)
    }
    tick()
    const timer = window.setInterval(tick, 30)
    return () => {
      window.clearInterval(timer)
      cut()
    }
  }, [on, playing, grid, rate, semitones, now])
  return { start, preview }
}
