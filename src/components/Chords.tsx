import { Check, Pencil, Volume2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { barRuns, barStarts, beatAt, chordName, nextChords, noteNames, setChord, type ChordGrid, type ChordsJob } from '../lib/chords'
import { useChordSound } from '../lib/chordSound'
import { usePlayer } from '../lib/player'

const chip = (on: boolean) => `ov min-h-8 rounded-md px-2.5 text-sm font-semibold disabled:opacity-40 ${on ? 'bg-ink text-paper' : 'bg-ink/[0.07]'}`
const key = (on: boolean) => `ov flex h-9 items-center justify-center rounded-md text-sm font-semibold ${on ? 'bg-ink text-paper' : 'bg-ink/[0.07]'}`

/** Temps en cours, suivi image par image. */
function useBeat(g: ChordGrid) {
  const { now } = usePlayer()
  const [beat, setBeat] = useState(() => beatAt(g.beats, now()))
  useEffect(() => {
    let raf = 0
    const step = () => {
      setBeat(beatAt(g.beats, now() + 0.05))
      raf = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(raf)
  }, [g, now])
  return beat
}

/** Au-dessus des paroles : l'accord joué, puis les suivants. */
export function ChordStrip({ grid }: { grid: ChordGrid }) {
  const { semitones } = usePlayer()
  const names = useMemo(() => noteNames(grid.chords, semitones), [grid.chords, semitones])
  const beat = useBeat(grid)
  return (
    <div aria-label="Accords" role="group" className="flex shrink-0 items-center gap-1.5 overflow-hidden border-b border-ink/10 px-2.5 py-2">
      {nextChords(grid, beat, 5).map((c, i) => <span key={i} aria-current={i === 0 || undefined} className={`flex h-9 min-w-12 shrink-0 items-center justify-center rounded-md px-2 text-lg font-semibold tracking-[-0.02em] ${i ? 'text-ink/45' : 'bg-ink text-paper'}`}>{chordName(c, semitones, names)}</span>)}
    </div>
  )
}

/** Les accords dans le lecteur : une case par mesure, qui avance avec la musique. */
export default function Chords({ job, songId, className }: { job: ChordsJob; songId: string; className: string }) {
  const p = usePlayer()
  const { job: got, pending, lost, busy, error, request } = job
  const grid = got?.value ?? null
  const waiting = pending && !lost
  return (
    <section aria-label="Grille d’accords" className={`reveal flex flex-col overflow-hidden rounded-xl bg-card has-[[data-corriger]]:h-[54vh]! ${className}`}>
      {grid ? <Grid job={job} grid={grid} /> : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-5 text-center">
          {!got ? null : waiting ? <Pending />
            : p.stemsAvailable ? (
              <>
                {got.status === 'echec' && <p className="text-muted">Aucun accord trouvé cette fois.</p>}
                <button onClick={() => void request()} disabled={busy} className="ov min-h-11 rounded-md bg-ink px-4 font-semibold text-paper disabled:opacity-40">{busy ? 'Lancement…' : got.status === 'echec' || lost ? 'Réessayer' : 'Trouver les accords'}</button>
              </>
            ) : <Link to={`/morceau/${songId}?voir=audio`} className="ov flex min-h-11 items-center rounded-md bg-ink/[0.07] px-4 font-semibold">Séparer d’abord les pistes</Link>}
          {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
        </div>
      )}
    </section>
  )
}

const Pending = () => <span className="flex items-center gap-2 text-sm text-muted" role="status"><span className="pulse-soft h-1.5 w-1.5 shrink-0 rounded-full bg-ink" aria-hidden />Recherche en cours, quelques minutes</span>

type Part = 'tout' | 'debut' | 'fin'
const PARTS: { key: Part; label: string; from: number; to: number }[] = [
  { key: 'tout', label: 'Mesure', from: 0, to: 4 },
  { key: 'debut', label: 'Début', from: 0, to: 2 },
  { key: 'fin', label: 'Fin', from: 2, to: 4 },
]

function Grid({ job, grid }: { job: ChordsJob; grid: ChordGrid }) {
  const p = usePlayer()
  const { pending, lost, error, request, save } = job
  const tone = p.semitones
  const names = useMemo(() => noteNames(grid.chords, tone), [grid.chords, tone])
  const starts = useMemo(() => barStarts(grid), [grid])
  const bars = useMemo(() => starts.map((s) => barRuns(grid, s)), [grid, starts])
  const beat = useBeat(grid)
  const [heard, setHeard] = useState(false)
  const sound = useChordSound(grid, heard)
  const bar = beat < 0 ? -1 : Math.floor((beat - starts[0]!) / 4)
  const inBar = beat < 0 ? -1 : (beat - starts[0]!) % 4

  /** Mesure qu'on corrige ; null : lecture normale. */
  const [edit, setEdit] = useState<{ bar: number; part: Part } | null>(null)
  const [again, setAgain] = useState(false)
  const fixing = edit !== null

  // La mesure en cours reste au tiers de la hauteur ; si on fait défiler soi-même, elle attend un peu.
  const box = useRef<HTMLDivElement>(null)
  const touched = useRef(0)
  const row = Math.floor((edit?.bar ?? bar) / 4)
  useEffect(() => {
    const el = box.current
    if (!el || row < 0 || Date.now() < touched.current) return
    const cell = el.querySelector<HTMLElement>(`[data-bar="${row * 4}"]`)
    if (!cell) return
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollTo({ top: cell.offsetTop - el.clientHeight * 0.3, behavior: calm ? 'auto' : 'smooth' })
  }, [row, fixing])
  const hold = () => { touched.current = Date.now() + 4000 }

  function open(i: number, runs = bars[i]!) {
    const s = starts[i]!
    setEdit({ bar: i, part: runs.length > 1 && runs.some((r) => r.from === s + 2) ? 'debut' : 'tout' })
  }
  function onBar(i: number, half: Part) {
    if (fixing) return setEdit({ bar: i, part: bars[i]!.length > 1 ? half : 'tout' })
    touched.current = 0
    p.seek(grid.beats[Math.max(0, starts[i]!)]!)
    if (!p.playing) p.toggle()
  }
  const part = edit && PARTS.find((x) => x.key === edit.part)!
  const span = edit && part ? { from: Math.max(0, starts[edit.bar]! + part.from), to: Math.min(grid.chords.length, starts[edit.bar]! + part.to) } : null
  const chosen = span ? (grid.chords[span.from] ?? -1) : -1
  const put = (c: number) => {
    if (!span) return
    save(setChord(grid, span.from, span.to, c))
    sound.preview(c)
  }
  /** « note » est celle qu'on lit à l'écran, donc déjà transposée. */
  const putNote = (note: number) => put((((note - tone) % 12) + 12) % 12 + (chosen > 11 ? 12 : 0))

  return (
    <>
      <div ref={box} onWheel={hold} onTouchMove={hold} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-2.5">
        <div className="grid grid-cols-4 gap-1.5">
          {bars.map((runs, i) => {
            const on = fixing ? edit.bar === i : bar === i
            const s = starts[i]!
            return (
              <button
                key={s}
                data-bar={i}
                onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onBar(i, e.clientX - r.left > r.width / 2 ? 'fin' : 'debut') }}
                aria-current={on || undefined}
                aria-label={`Mesure ${i + 1} : ${runs.map((r) => chordName(r.chord, tone, names) + (r.doubt ? ', à vérifier' : '')).join(', ')}`}
                className={`relative flex h-14 items-center overflow-hidden rounded-md font-semibold tracking-[-0.03em] ${on ? 'bg-ink text-paper' : 'bg-ink/[0.06]'}`}
              >
                {s < 0 && <span style={{ flex: -s }} />}
                {runs.map((r) => (
                  <span key={r.from} style={{ flex: r.to - r.from }} className={`min-w-0 text-left whitespace-nowrap ${runs.length > 1 ? 'pl-2 text-base max-[359px]:pl-1.5 max-[359px]:text-sm' : 'pl-3 text-xl'} ${r.held || r.chord < 0 ? 'opacity-40' : ''}`}>
                    {chordName(r.chord, tone, names)}{r.doubt && r.chord >= 0 && <sup className="ml-px text-[11px] opacity-55">?</sup>}
                  </span>
                ))}
                {on && (
                  <span className="absolute inset-x-2 bottom-1.5 flex gap-1" aria-hidden>
                    {[0, 1, 2, 3].map((k) => <span key={k} className={`h-[3px] flex-1 rounded-full ${(fixing ? part && k >= part.from && k < part.to : k <= inBar) ? 'bg-paper' : 'bg-paper/25'}`} />)}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {fixing ? (
        <div data-corriger className="flex shrink-0 flex-col gap-1.5 border-t border-ink/10 p-2.5" role="group" aria-label="Corriger l’accord">
          <div className="flex gap-1.5">
            {PARTS.map((x) => <button key={x.key} onClick={() => setEdit({ ...edit, part: x.key })} aria-pressed={edit.part === x.key} className={`${key(edit.part === x.key)} flex-1`}>{x.label}</button>)}
            <button onClick={() => { setEdit(null); setAgain(false) }} className={`${key(false)} w-11`} aria-label="Terminer les corrections" title="Terminer"><Check className="h-5 w-5" aria-hidden /></button>
          </div>
          <div className="grid grid-cols-6 gap-1.5">{names.map((n, k) => <button key={n} onClick={() => putNote(k)} aria-pressed={chosen >= 0 && (((chosen + tone) % 12) + 12) % 12 === k} className={key(chosen >= 0 && (((chosen + tone) % 12) + 12) % 12 === k)}>{n}</button>)}</div>
          <div className="flex gap-1.5">
            <button disabled={chosen < 0} onClick={() => put(chosen % 12)} aria-pressed={chosen >= 0 && chosen < 12} className={`${key(chosen >= 0 && chosen < 12)} flex-1 disabled:opacity-40`}>Majeur</button>
            <button disabled={chosen < 0} onClick={() => put((chosen % 12) + 12)} aria-pressed={chosen > 11} className={`${key(chosen > 11)} flex-1 disabled:opacity-40`}>Mineur</button>
            <button onClick={() => put(-1)} aria-pressed={chosen < 0} className={`${key(chosen < 0)} flex-1`}>Aucun</button>
          </div>
          <div className="flex min-h-8 items-center gap-2 text-xs text-muted">
            {again ? (
              <><span className="flex-1">Les corrections du groupe seront perdues.</span><button onClick={() => setAgain(false)} className="ov min-h-8 rounded-sm px-2">Garder</button><button onClick={() => { setEdit(null); setAgain(false); void request() }} className="ov min-h-8 rounded-sm px-2 font-semibold text-ink">Refaire</button></>
            ) : (
              <><button onClick={() => { save({ ...grid, first: (grid.first + 1) % 4 }); setEdit({ bar: Math.min(edit.bar, starts.length - 2), part: 'tout' }) }} className="ov min-h-8 rounded-sm px-1">Décaler les mesures d’un temps</button><span className="flex-1" />{p.stemsAvailable && <button onClick={() => setAgain(true)} className="ov min-h-8 rounded-sm px-1">Tout refaire</button>}</>
            )}
          </div>
        </div>
      ) : (
        <div className="flex min-h-12 shrink-0 items-center gap-1.5 border-t border-ink/10 px-2.5 py-2 text-sm">
          <button onClick={() => { sound.start(); setHeard(!heard) }} aria-pressed={heard} title="Jouer les accords par-dessus la musique" className={`${chip(heard)} flex shrink-0 items-center gap-1.5`}><Volume2 className="h-4 w-4" strokeWidth={1.9} aria-hidden />Entendre</button>
          <span className="min-w-0 flex-1 px-1.5">{pending && !lost ? <Pending /> : error ? <span className="text-xs text-red-400" role="alert">{error}</span> : lost ? <button onClick={() => void request()} className={chip(false)}>Relancer la recherche</button> : null}</span>
          <button onClick={() => open(Math.max(0, bar))} aria-label="Corriger les accords" title="Corriger les accords" className="ov flex h-8 w-9 items-center justify-center rounded-md bg-ink/[0.07]"><Pencil className="h-4 w-4" strokeWidth={1.9} aria-hidden /></button>
        </div>
      )}
    </>
  )
}
