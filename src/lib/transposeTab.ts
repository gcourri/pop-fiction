import type { TabBeat, TabNote, TabTrack } from './tab'

/*
 * Réécrit une tablature dans un autre ton, sans changer l'accordage.
 * Monter est simple (tout glisse vers l'aigu du manche). En descendant, une corde à vide n'a plus
 * de case plus basse : la note passe sur une autre corde, comme le ferait un guitariste.
 */

export interface Transposed {
  track: TabTrack
  /** Notes trop graves pour l'instrument, écrites une octave plus haut. */
  raised: number
  /** Notes laissées de côté parce que l'accord n'était plus jouable (hors notes en double). */
  dropped: number
}

const EN = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const FR = ['Do', 'Réb', 'Ré', 'Mib', 'Mi', 'Fa', 'Fa#', 'Sol', 'Lab', 'La', 'Sib', 'Si']
/** Écriture habituelle en mineur : C#m plutôt que Dbm. */
const MINOR: Record<string, string> = { Db: 'C#', Ab: 'G#', Réb: 'Do#', Lab: 'Sol#' }
const EN_ROOT: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const FR_ROOT: Record<string, number> = { do: 0, ré: 2, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11 }

/** « Am7/G » → « Bm7/A ». Un nom qu'on ne comprend pas reste tel quel. */
export function transposeChord(name: string, by: number): string {
  const move = (part: string) => {
    const fr = /^(Do|Ré|Re|Mi|Fa|Sol|La|Si)([#♯b♭]?)/.exec(part)
    const m = fr ?? /^([A-G])([#♯b♭]?)/.exec(part)
    if (!m) return part
    const root = (fr ? FR_ROOT[m[1]!.toLowerCase()]! : EN_ROOT[m[1]!]!) + (/[#♯]/.test(m[2]!) ? 1 : m[2] ? -1 : 0)
    const name = (fr ? FR : EN)[(((root + by) % 12) + 12) % 12]!
    const rest = part.slice(m[0].length)
    return (/^(m(?!aj)|-)/.test(rest) ? (MINOR[name] ?? name) : name) + rest
  }
  return name.split('/').map(move).join('/')
}

interface Place { line: number; fret: number; raised: boolean }

/** Meilleure façon de jouer ensemble les notes d'un temps, une par corde. */
function finger(notes: TabNote[], open: number[], by: number, keep: (n: TabNote) => number | null, hand: number): (Place | null)[] {
  const classes = notes.map((n) => (n.pitch + by) % 12)
  const options = notes.map((n) => {
    const want = n.pitch + by
    const list: { place: Place; cost: number }[] = []
    for (const up of [0, 12])
      open.forEach((o, line) => {
        const fret = want + up - o
        if (fret < 0 || fret > 22) return
        const kept = keep(n)
        list.push({ place: { line, fret, raised: up > 0 }, cost: up * 2.5 + Math.abs(line - n.line) * 1.5 + (kept !== null && kept !== line ? 12 : 0) + (fret ? Math.abs(fret - hand) * 0.35 : 0) + Math.max(0, fret - 15) })
      })
    return list.sort((a, b) => a.cost - b.cost).slice(0, 8)
  })
  let best = Infinity
  let out: (Place | null)[] = notes.map(() => null)
  const cur: (Place | null)[] = []
  const walk = (i: number, used: number, sum: number, lo: number, hi: number) => {
    if (sum >= best) return
    if (i === notes.length) {
      best = sum
      out = [...cur]
      return
    }
    for (const { place, cost } of options[i]!) {
      if (used & (1 << place.line)) continue
      const l = place.fret ? Math.min(lo, place.fret) : lo
      const h = place.fret ? Math.max(hi, place.fret) : hi
      // Écart de la main : au-delà de 4 cases, ce n'est plus jouable.
      const stretch = Math.max(0, h - l - 3) * 8 - Math.max(0, hi - lo - 3) * 8
      cur[i] = place
      walk(i + 1, used | (1 << place.line), sum + cost + stretch, l, h)
    }
    // Dans un accord, on peut laisser tomber une note jouée en double.
    cur[i] = null
    const doubled = classes.some((c, k) => k !== i && c === classes[i] && (k > i || cur[k]))
    walk(i + 1, used, sum + (doubled ? 9 : 45), lo, hi)
  }
  walk(0, 0, 0, 99, 0)
  return out
}

export function transposeTrack(track: TabTrack, by: number): Transposed {
  if (!by) return { track, raised: 0, dropped: 0 }
  let raised = 0
  let dropped = 0
  /** Par corde d'origine : où sa dernière note a été placée (pour les notes liées, glissées, martelées). */
  let last: { line: number; pitch: number; linked: boolean }[] = []
  let hand = 0
  const bars = track.bars.map((bar) =>
    bar.map((b): TabBeat => {
      const live = b.notes.filter((n) => !n.dead)
      const frets = live.filter((n) => n.fret > 0).map((n) => n.fret + by)
      hand = frets.length ? Math.max(1, Math.min(...frets)) : Math.max(1, hand)
      const keep = (n: TabNote) => {
        const p = last[n.line]
        return p && ((n.tied && p.pitch === n.pitch) || p.linked) ? p.line : null
      }
      const places = finger(live, track.open, by, keep, hand)
      const next = [...last]
      const notes: TabNote[] = []
      live.forEach((n, i) => {
        const p = places[i]
        if (!p) {
          if (!live.some((x, k) => places[k] && (x.pitch - n.pitch) % 12 === 0)) dropped++
          return
        }
        if (p.raised && !n.tied) raised++
        next[n.line] = { line: p.line, pitch: n.pitch, linked: n.linked }
        notes.push({ ...n, line: p.line, fret: p.fret, pitch: n.pitch + by + (p.raised ? 12 : 0), text: n.tied ? `(${p.fret})` : String(p.fret) })
      })
      const taken = new Set(notes.map((n) => n.line))
      for (const n of b.notes) if (n.dead && !taken.has(n.line)) notes.push(n)
      last = next
      return { ...b, notes, chord: b.chord && transposeChord(b.chord, by) }
    }),
  )
  return { track: { ...track, bars }, raised, dropped }
}
