import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { TabBeat, TabFile, TabTrack } from '../lib/tab'
import { barAt } from '../lib/tabSync'

const GAP = 13
const FONT = 'var(--font-display)'

/** Largeur souhaitée d'une mesure : assez de place pour que deux chiffres voisins ne se touchent pas. */
function wanted(beats: TabBeat[]) {
  let closest = 1
  for (let i = 1; i < beats.length; i++) closest = Math.min(closest, beats[i]!.at - beats[i - 1]!.at)
  return Math.max(120, Math.min(640, 17 / closest + 26))
}

interface Row { from: number; widths: number[] }
function layout(track: TabTrack, sections: (string | null)[], width: number): Row[] {
  const rows: Row[] = []
  let cur: Row | null = null
  let used = 0
  track.bars.forEach((b, i) => {
    const w = Math.min(width, wanted(b))
    if (!cur || used + w > width || cur.widths.length >= 4 || sections[i]) {
      cur = { from: i, widths: [] }
      rows.push(cur)
      used = 0
    }
    cur.widths.push(w)
    used += w
  })
  // Chaque ligne remplit la largeur, sauf une fin de partie très courte.
  return rows.map((r) => {
    const total = r.widths.reduce((a, b) => a + b, 0)
    const k = Math.min(width / total, 2.2)
    return { ...r, widths: r.widths.map((w) => w * k) }
  })
}

const Line = memo(function Line({ row, track, file, width, bar, beat, mark, loop, onBar }: {
  row: Row
  track: TabTrack
  file: TabFile
  width: number
  /** Mesure en cours si elle est sur cette ligne ; Infinity si la ligne est passée, -1 si elle est à venir. */
  bar: number
  beat: number
  mark: number | null
  loop: [number, number] | null
  onBar: (i: number) => void
}) {
  const h = (track.strings.length - 1) * GAP
  const top = 38
  let x = 0
  const cells = row.widths.map((w, k) => {
    const cell = { i: row.from + k, x, w }
    x += w
    return cell
  })
  return (
    <svg width={width} height={top + h + 22} className="block" role="presentation">
      {cells.map(({ i, x, w }) => (
        <g key={i} onClick={() => onBar(i)} className="cursor-pointer">
          <rect x={x} y={0} width={w} height={top + h + 22} fill="transparent" />
          {(i === bar || i === mark) && <rect x={x} y={top - 11} width={w} height={h + 22} rx={3} fill="var(--color-outline)" opacity={i === mark ? 0.16 : 0.07} />}
          {loop && i >= loop[0] && i <= loop[1] && <rect x={x} y={top - 13} width={w} height={2} fill="var(--color-ink)" />}
          {i === row.from && <text x={x + 2} y={8} fontSize={9} fill="var(--color-muted)" opacity={0.7} fontFamily={FONT}>{file.bars[i]!.number}</text>}
        </g>
      ))}
      {track.strings.map((_, s) => {
        // La corde s'interrompt autour de chaque chiffre.
        let d = `M0 ${top + s * GAP}`
        for (const { i, x, w } of cells)
          for (const b of track.bars[i]!) {
            const n = b.notes.find((k) => k.line === s)
            if (!n) continue
            const bx = x + 15 + b.at * (w - 20)
            const r = 4 + n.text.length * 3
            d += `H${bx - r}M${bx + r} ${top + s * GAP}`
          }
        return <path key={s} d={`${d}H${x}`} stroke="var(--color-ink)" strokeOpacity={0.13} fill="none" pointerEvents="none" />
      })}
      {cells.map(({ i, x, w }) => (
        <g key={i} pointerEvents="none">
          <path d={`M${x + w - 0.5} ${top}v${h}`} stroke="var(--color-ink)" strokeOpacity={0.2} />
          {track.bars[i]!.map((b, j) => {
            const past = i < bar || (i === bar && j < beat)
            const on = i === bar && j === beat
            const bx = x + 15 + b.at * (w - 20)
            return (
              <g key={j}>
                {b.chord && <text x={bx - 5} y={21} fontSize={12} fontWeight={500} fill={on ? 'var(--color-outline)' : 'var(--color-muted)'} fontFamily={FONT}>{b.chord}</text>}
                {b.notes.map((n, k) => {
                  const y = top + n.line * GAP
                  const wide = n.text.length > 1
                  return (
                    <g key={k}>
                      {on && <rect x={bx - (wide ? 11 : 9)} y={y - 9} width={wide ? 22 : 18} height={18} rx={9} fill="var(--color-outline)" />}
                      <text x={bx} y={y + 4.4} textAnchor="middle" fontSize={12.5} fontWeight={on ? 600 : 500} fill={on ? 'var(--color-paper)' : 'var(--color-ink)'} opacity={past ? 0.42 : 1} fontFamily={FONT}>{n.text}</text>
                      {n.mark && <text x={bx + (wide ? 9 : 6.5)} y={y - 3} fontSize={8.5} fill="var(--color-muted)" fontFamily={FONT}>{n.mark}</text>}
                    </g>
                  )
                })}
              </g>
            )
          })}
        </g>
      ))}
    </svg>
  )
})

const STILL = () => 0

/** Tablature en page, qui suit la musique si elle est calée. */
export default function TabView({ file, track, times = null, now = STILL, mark = null, loop = null, onBar = STILL, scroller }: {
  file: TabFile
  track: TabTrack
  /** Début de chaque mesure dans le MP3 ; null : pas calée, pas de curseur. */
  times?: number[] | null
  now?: () => number
  mark?: number | null
  loop?: [number, number] | null
  onBar?: (i: number) => unknown
  /** La zone à faire défiler pour garder la ligne jouée en vue. */
  scroller?: RefObject<HTMLElement | null>
}) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [pos, setPos] = useState({ bar: -1, beat: -1 })
  const touched = useRef(0)
  const click = useRef(onBar)
  click.current = onBar
  const range = useRef(loop)
  range.current = loop
  const stable = useMemo(() => (i: number) => click.current(i), [])

  useLayoutEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => setWidth(Math.floor(el.clientWidth)))
    ro.observe(el)
    setWidth(Math.floor(el.clientWidth))
    return () => ro.disconnect()
  }, [])

  const rows = useMemo(() => (width ? layout(track, file.bars.map((b) => b.section), width) : []), [track, file, width])

  useEffect(() => {
    if (!times) return setPos((p) => (p.bar < 0 ? p : { bar: -1, beat: -1 }))
    let raf = 0
    const tick = () => {
      const t = now()
      let bar = t >= times.at(-1)! ? times.length - 1 : barAt(times, t)
      // Le retour au début d'une boucle prend un instant : ne pas montrer la mesure d'après.
      const l = range.current
      if (l && l[0] !== l[1] && bar === l[1] + 1) bar = l[1]
      let beat = -1
      const beats = track.bars[bar]
      if (beats) {
        const at = (t - times[bar]!) / (times[bar + 1]! - times[bar]!)
        while (beat + 1 < beats.length && beats[beat + 1]!.at <= at + 0.001) beat++
      }
      setPos((p) => (p.bar === bar && p.beat === beat ? p : { bar, beat }))
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [times, now, track])

  // La zone suit la ligne jouée, sauf si on vient de la faire défiler soi-même.
  useEffect(() => {
    const stop = () => (touched.current = Date.now())
    const el = scroller?.current
    el?.addEventListener('wheel', stop, { passive: true })
    el?.addEventListener('touchmove', stop, { passive: true })
    return () => {
      el?.removeEventListener('wheel', stop)
      el?.removeEventListener('touchmove', stop)
    }
  }, [scroller])
  const target = mark ?? pos.bar
  const active = rows.findIndex((r) => target >= r.from && target < r.from + r.widths.length)
  useEffect(() => {
    const zone = scroller?.current
    if (!zone || active < 0 || Date.now() - touched.current < 4000) return
    const el = box.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)
    if (!el) return
    const y = el.getBoundingClientRect().top - zone.getBoundingClientRect().top + zone.scrollTop - zone.clientHeight * 0.25
    zone.scrollTo({ top: Math.max(0, y), behavior: 'smooth' })
  }, [active, scroller])

  return (
    <div ref={box} className="w-full" data-bar={pos.bar} data-beat={pos.beat}>
      {rows.map((r, k) => {
        const end = r.from + r.widths.length
        const here = pos.bar >= r.from && pos.bar < end
        const section = file.bars[r.from]!.section
        return (
          <div key={r.from} data-row={k} className="pb-2">
            {section && <p className="kicker-label pt-3 pb-2">{section}</p>}
            <Line
              row={r}
              track={track}
              file={file}
              width={width}
              bar={here ? pos.bar : pos.bar >= end ? Infinity : -1}
              beat={here ? pos.beat : -1}
              mark={mark != null && mark >= r.from && mark < end ? mark : null}
              loop={loop && loop[0] < end && loop[1] >= r.from ? loop : null}
              onBar={stable}
            />
          </div>
        )
      })}
    </div>
  )
}
