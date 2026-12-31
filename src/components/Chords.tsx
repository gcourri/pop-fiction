import { Pencil } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { usePlayer } from '../lib/player'

export interface Chord { from: number; to: number; c: number; sure: boolean }
export interface Grid { beats: number[]; first: number; chords: Chord[] }
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
export const chordName = (c: number, tone: number) => NAMES[(((c % 12) + tone) % 12 + 12) % 12] + (c > 11 ? 'm' : '')
const load = (): Grid | null => JSON.parse(localStorage.getItem('maquette-accords') ?? 'null')
const chip = (on: boolean) => `ov flex h-10 items-center justify-center rounded-md text-sm font-semibold ${on ? 'bg-ink text-paper' : 'bg-ink/[0.07]'}`

function useAt(g: Grid) {
  const { now } = usePlayer()
  const [b, setB] = useState(0)
  useEffect(() => {
    let raf = 0
    const step = () => {
      const t = now() + 0.05
      let i = 0
      while (i + 1 < g.beats.length && g.beats[i + 1]! <= t) i++
      setB(i)
      raf = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(raf)
  }, [g, now])
  return b
}
const at = (g: Grid, b: number) => { const m = (g.beats[b]! + (g.beats[b + 1] ?? g.beats[b]! + 1)) / 2; return g.chords.findIndex((c) => c.from <= m && m < c.to) }

/** Bande au-dessus des paroles : l'accord joué et les suivants. */
export function ChordStrip() {
  const [g] = useState(load)
  return g && <Strip g={g} />
}
function Strip({ g }: { g: Grid }) {
  const p = usePlayer()
  const i = at(g, useAt(g))
  return (
    <div className="flex items-center gap-1.5 border-b border-ink/10 px-2.5 py-2">
      {g.chords.slice(i, i + 5).map((c, k) => <span key={c.from} className={`flex h-9 min-w-12 items-center justify-center rounded-md px-2 text-lg font-semibold ${k ? 'text-ink/40' : 'bg-ink text-paper'}`}>{chordName(c.c, p.semitones)}</span>)}
    </div>
  )
}

export default function Chords({ className }: { className: string }) {
  const [g] = useState(load)
  return g && <View g={g} className={className} />
}
function View({ g, className }: { g: Grid; className: string }) {
  const p = usePlayer()
  const big = localStorage.getItem('maquette-vue') === 'grand'
  const [edit, setEdit] = useState<number | null>(null)
  const [fixing, setFixing] = useState(false)
  const b = useAt(g)
  const bars: number[] = []
  for (let i = g.first; i < g.beats.length - 1; i += 4) bars.push(i)
  const bar = Math.floor((b - g.first) / 4)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current, row = el?.querySelector<HTMLElement>(`[data-bar="${bar}"]`)
    if (el && row && !fixing) el.scrollTo({ top: row.offsetTop - el.clientHeight * 0.33, behavior: 'smooth' })
  }, [bar, fixing])
  const i = at(g, b), cur = g.chords[i]
  const of = (k: number) => { const l: { c: Chord; n: number; held: boolean }[] = []; for (let j = k; j < Math.min(k + 4, g.beats.length - 1); j++) { const c = g.chords[at(g, j)]; if (!c) continue; const last = l[l.length - 1]; if (last?.c === c) last.n++; else l.push({ c, n: 1, held: j === k && k > 0 && g.chords[at(g, k - 1)] === c }) } return l }
  const sel = edit != null ? of(bars[edit]!)[0]?.c : null
  return (
    <section aria-label="Accords" className={`reveal flex flex-col overflow-hidden rounded-xl bg-card ${className}`}>
      {big ? (
        <div className="flex flex-1 flex-col justify-between p-4">
          <div className="flex items-end justify-between gap-3">
            <span className="text-[7rem] leading-[0.8] font-semibold tracking-[-0.06em]">{cur && chordName(cur.c, p.semitones)}</span>
            <span className="flex gap-1.5 pb-1">{cur && Array.from({ length: 4 }, (_, k) => <span key={k} className={`h-2.5 w-2.5 rounded-full ${k <= (b - g.first) % 4 ? 'bg-ink' : 'bg-ink/15'}`} />)}</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">{g.chords.slice(i + 1, i + 5).map((c, k) => <span key={c.from} className={`flex h-14 items-center rounded-md bg-ink/[0.06] px-3 text-2xl font-semibold ${k ? 'text-ink/45' : ''}`}>{chordName(c.c, p.semitones)}</span>)}</div>
        </div>
      ) : (
        <div ref={box} className="relative min-h-0 flex-1 overflow-y-auto p-2.5">
          <div className="grid grid-cols-4 gap-1.5">
            {bars.map((k, n) => {
              const on = fixing ? edit === n : bar === n
              return (
                <button key={k} data-bar={n} onClick={() => (fixing ? setEdit(n) : p.seek(g.beats[k]!))} className={`relative flex h-14 items-center overflow-hidden rounded-md text-xl font-semibold tracking-[-0.03em] ${on ? 'bg-ink text-paper' : 'bg-ink/[0.06]'}`}>
                  {of(k).map((x, m, all) => <span key={m} style={{ flex: x.n }} className={`text-left whitespace-nowrap ${all.length > 1 ? 'pl-2 text-base' : 'pl-3'} ${x.held ? 'opacity-35' : ''}`}>{chordName(x.c.c, p.semitones)}{!x.c.sure && <sup className="ml-px text-[11px] opacity-55">?</sup>}</span>)}
                  {on && !fixing && <span className="absolute inset-x-2 bottom-1.5 flex gap-1">{[0, 1, 2, 3].map((q) => <span key={q} className={`h-[3px] flex-1 rounded-full ${q <= (b - g.first) % 4 ? 'bg-paper' : 'bg-paper/25'}`} />)}</span>}
                </button>
              )
            })}
          </div>
        </div>
      )}
      {fixing && sel ? (
        <div className="flex flex-col gap-1.5 border-t border-ink/10 p-2.5">
          <div className="grid grid-cols-6 gap-1.5">{NAMES.map((n, k) => <button key={n} className={chip(((sel.c % 12) + p.semitones + 12) % 12 === k)}>{n}</button>)}</div>
          <div className="flex gap-1.5"><button className={`${chip(sel.c < 12)} flex-1`}>Majeur</button><button className={`${chip(sel.c > 11)} flex-1`}>Mineur</button><button onClick={() => { setFixing(false); setEdit(null) }} className={`${chip(false)} px-4`}>Terminé</button></div>
        </div>
      ) : (
        <div className="flex min-h-12 items-center justify-end border-t border-ink/10 px-2.5 py-2"><button onClick={() => { setFixing(true); setEdit(Math.max(0, bar)) }} aria-label="Corriger les accords" className="ov flex h-8 w-9 items-center justify-center rounded-md bg-ink/[0.07]"><Pencil className="h-4 w-4" strokeWidth={1.9} aria-hidden /></button></div>
      )}
    </section>
  )
}
