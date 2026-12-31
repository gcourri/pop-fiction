import { Check, Music2, Pencil } from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { lineAt, matchLines, parseLyrics, pieces, placeLine, sungLines, type LyricLine, type TimedLine } from '../lib/lyrics'
import { useLyricSync } from '../lib/lyricSync'
import { usePlayer } from '../lib/player'
import { type QueueItem } from '../lib/queue'
import { ChordStrip } from './Chords'
import type { ChordGrid } from '../lib/chords'

const CHORDS = 'paroles-accords'
const chip = (on: boolean) => `ov min-h-8 rounded-md px-2.5 text-sm font-semibold disabled:opacity-40 ${on ? 'bg-ink text-paper' : 'bg-ink/[0.07]'}`

/** Les paroles dans le lecteur : elles défilent avec la musique une fois calées. */
export default function Lyrics({ text, item, className, strip = null }: { text: string; item: QueueItem; className: string; strip?: ChordGrid | null }) {
  const p = usePlayer()
  const { sync, pending, lost, busy, error, request, save } = useLyricSync(item.key.split(':')[1] ?? null)
  const lines = useMemo(() => parseLyrics(text), [text])
  const sung = useMemo(() => sungLines(lines), [lines])
  const timed = useMemo(() => matchLines(sung, sync && !pending ? sync.lines : []), [sung, sync, pending])
  const placed = timed.some((l) => l.at != null)
  const doubts = placed ? timed.filter((l) => l.at == null || l.ok === false).length : 0

  const hasChords = lines.some((l) => l.kind === 'line' && l.chords.length > 0)
  const [chordsOn, setChordsOn] = useState(() => localStorage.getItem(CHORDS) !== 'non')
  const flipChords = () => {
    localStorage.setItem(CHORDS, chordsOn ? 'non' : 'oui')
    setChordsOn(!chordsOn)
  }

  /** Calage à la main : rang de la prochaine phrase à marquer ; null : lecture normale. */
  const [next, setNext] = useState<number | null>(null)
  const [again, setAgain] = useState(false)
  const marking = next !== null
  const [at, setAt] = useState({ line: -1, words: 0 })
  const now = p.now
  useEffect(() => {
    if (!placed) return setAt({ line: -1, words: 0 })
    let raf = 0
    const step = () => {
      const t = now() + 0.1
      const line = lineAt(timed, t)
      const words = timed[line]?.words?.filter((w) => w <= t).length ?? Infinity
      setAt((o) => (o.line === line && o.words === words ? o : { line, words }))
      raf = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(raf)
  }, [timed, placed, now])

  // La phrase en cours reste au tiers de la hauteur ; si on fait défiler soi-même, elle attend un peu.
  const box = useRef<HTMLDivElement>(null)
  const touched = useRef(0)
  const shown = marking ? next : at.line
  useEffect(() => {
    const el = box.current
    if (!el || shown < 0 || (Date.now() < touched.current && !marking)) return
    const row = el.querySelector<HTMLElement>(`[data-line="${shown}"]`)
    if (!row) return
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollTo({ top: row.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - el.clientHeight * 0.33, behavior: calm ? 'auto' : 'smooth' })
  }, [shown, marking])
  const hold = () => { touched.current = Date.now() + 4000 }

  function play(from: number) {
    p.seek(Math.max(0, from))
    if (!p.playing) p.toggle()
  }
  /** Se préparer à marquer une phrase : la musique repart un peu avant. */
  function goTo(i: number) {
    setNext(i)
    const before = timed.slice(0, i + 1).reverse().find((l) => l.at != null)?.at
    if (before != null) play(before - 3)
  }
  function start() {
    setAgain(false)
    p.clearAB()
    if (!placed) { setNext(0); return play(0) }
    const doubt = timed.findIndex((l) => l.at == null || l.ok === false)
    goTo(doubt >= 0 ? doubt : Math.max(0, at.line))
  }
  function mark() {
    if (next === null) return
    save(placeLine(timed, next, p.now() - 0.1))
    setNext(Math.min(next + 1, sung.length - 1))
  }
  function onLine(i: number) {
    if (marking) return goTo(i)
    const t = timed[i]?.at
    if (t == null) return
    touched.current = 0
    play(t - 0.3)
  }

  const auto = p.stemsAvailable && !pending
  return (
    <section aria-label="Paroles" className={`reveal flex flex-col overflow-hidden rounded-xl bg-card ${className}`}>
      {strip && <ChordStrip grid={strip} />}
      <div ref={box} onWheel={hold} onTouchMove={hold} tabIndex={0} role="group" aria-label="Texte des paroles" className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
        {lines.map((l, i) => (
          <Row
            key={i}
            line={l}
            tone={chordsOn ? p.semitones : null}
            timed={l.kind === 'line' && l.sung !== null ? timed[l.sung]! : null}
            state={!placed && !marking ? 'plain' : l.kind !== 'line' || l.sung === null ? 'rest' : marking ? (l.sung === next ? 'now' : 'rest') : l.sung === at.line ? 'now' : 'rest'}
            words={!marking && l.kind === 'line' && l.sung === at.line ? at.words : Infinity}
            marking={marking}
            hint={marking && doubts * 2 < sung.length}
            onLine={onLine}
          />
        ))}
        {(placed || marking) && <div className="h-[45%]" aria-hidden />}
      </div>

      <div className="flex min-h-12 flex-wrap items-center gap-1.5 border-t border-ink/10 px-2.5 py-2 text-sm">
        {marking ? (
          <>
            {p.playing
              ? <button onPointerDown={(e) => { e.preventDefault(); mark() }} onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); e.stopPropagation(); mark() } }} className="h-12 min-w-0 flex-1 touch-manipulation rounded-md bg-ink px-3 font-semibold text-paper select-none active:opacity-80">Touche au début de la phrase</button>
              : <button onClick={p.toggle} className="h-12 flex-1 rounded-md bg-ink px-3 font-semibold text-paper">Lancer la musique</button>}
            <button onClick={() => { setNext(null); setAgain(false) }} className="ov flex h-12 w-12 items-center justify-center rounded-md bg-ink/[0.07]" aria-label="Terminer le calage" title="Terminer"><Check className="h-5 w-5" aria-hidden /></button>
            {placed && auto && (
              <span className="flex w-full items-center gap-2 px-1 text-xs text-muted">
                {again ? <><span className="flex-1">Les corrections du groupe seront perdues.</span><button onClick={() => setAgain(false)} className="ov min-h-8 rounded-sm px-2">Garder</button><button onClick={() => { setNext(null); setAgain(false); void request(sung) }} className="ov min-h-8 rounded-sm px-2 font-semibold text-ink">Tout refaire</button></>
                  : <button onClick={() => setAgain(true)} className="ov min-h-8 rounded-sm px-1">Refaire le calage automatique</button>}
              </span>
            )}
          </>
        ) : (
          <>
            {pending && !lost ? <span className="flex flex-1 items-center gap-2 px-1.5 text-muted" role="status"><span className="pulse-soft h-1.5 w-1.5 shrink-0 rounded-full bg-ink" aria-hidden />Calage en cours, quelques minutes</span>
              : !sync ? <span className="flex-1" />
              : placed ? <span className="flex-1">{doubts > 0 && <button onClick={start} className={chip(false)}>{doubts} phrase{doubts > 1 ? 's' : ''} à vérifier</button>}</span>
              : sung.length === 0 ? <span className="flex-1" />
              : (
                <span className="flex flex-1 flex-wrap items-center gap-1.5">
                  {(auto || lost) && <button onClick={() => void request(sung)} disabled={busy} className={chip(true)}>{busy ? 'Lancement…' : sync.status === 'echec' || lost ? 'Relancer le calage' : 'Caler sur la musique'}</button>}
                  <button onClick={start} className={chip(!auto && !lost)}>{auto || lost ? 'À la main' : 'Caler à la main'}</button>
                </span>
              )}
            {hasChords && <button onClick={flipChords} aria-pressed={chordsOn} aria-label="Accords dans le texte" title={chordsOn ? 'Cacher les accords' : 'Montrer les accords'} className={`ov flex h-8 w-9 items-center justify-center rounded-md ${chordsOn ? 'bg-ink text-paper' : 'bg-ink/[0.07]'}`}><Music2 className="h-4 w-4" strokeWidth={1.9} aria-hidden /></button>}
            {placed && <button onClick={start} aria-label="Corriger le calage" title="Corriger le calage" className="ov flex h-8 w-9 items-center justify-center rounded-md bg-ink/[0.07]"><Pencil className="h-4 w-4" strokeWidth={1.9} aria-hidden /></button>}
          </>
        )}
        {error && <p className="w-full px-1.5 text-xs text-red-400" role="alert">{error}</p>}
      </div>
    </section>
  )
}

/** « plain » : texte simple, pas calé ; « now » : la phrase en cours ; « rest » : les autres, en retrait. */
const Row = memo(function Row({ line, tone, timed, state, words, marking, hint, onLine }: {
  line: LyricLine
  /** Demi-tons pour les accords ; null : accords cachés. */
  tone: number | null
  timed: TimedLine | null
  state: 'plain' | 'now' | 'rest'
  /** Mots déjà chantés dans la phrase en cours. */
  words: number
  marking: boolean
  /** Montrer les phrases à vérifier. */
  hint: boolean
  onLine: (i: number) => void
}) {
  if (line.kind === 'gap') return <div className="h-4" aria-hidden />
  if (line.kind === 'section') return <p className="pt-1 pb-0.5 text-xs font-semibold text-muted">{line.text}</p>
  const chords = tone === null ? [] : line.chords
  if (!line.text && !chords.length) return null
  const parts = pieces(line.text, chords, tone ?? 0)
  const body = parts.map((w, i) => (
    <span key={i} className={`${chords.length ? 'inline-flex items-end align-bottom whitespace-pre' : ''} transition-colors duration-300 ${state === 'now' && i >= words ? 'text-ink/40' : ''}`}>
      {!chords.length ? w.map((x) => x.text).join('') : w.map((x, k) => (
        <span key={k} className="inline-flex flex-col">
          <span className="h-[1.15rem] pr-1.5 text-[13px] leading-[1.15rem] font-semibold" data-chord={x.chord ? '' : undefined}>{x.chord ?? ''}</span>
          <span>{x.text || (x.chord ? '\u200b' : '')}</span>
        </span>
      ))}
    </span>
  ))
  const look = `block w-full py-1 text-left text-[1.2rem] leading-snug font-semibold tracking-[-0.02em] transition-colors duration-300 ${state === 'rest' ? 'text-ink/40' : 'text-ink'}`
  if (line.sung === null) return <p className={look}>{body}</p>
  const i = line.sung
  const doubt = hint && (timed?.at == null || timed.ok === false)
  const can = marking || timed?.at != null
  return can
    ? <button data-line={i} onClick={() => onLine(i)} aria-current={state === 'now' || undefined} className={look}>{body}{doubt && <span className="mb-[0.6rem] ml-1.5 inline-block h-[7px] w-[7px] rounded-full bg-ink align-bottom" title="À vérifier" role="img" aria-label="À vérifier" />}</button>
    : <p data-line={i} className={look}>{body}</p>
})
