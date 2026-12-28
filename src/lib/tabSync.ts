/*
 * Calage d'une tablature sur un MP3. On tape au début de quelques mesures à la suite,
 * à un ou plusieurs endroits du morceau ; le début de toutes les autres mesures en est déduit.
 */

export interface Tap {
  /** Mesure jouée (à partir de 0). */
  bar: number
  /** Position dans le MP3, en secondes. */
  time: number
}

interface Group { x0: number; x1: number; slope: number; at: (x: number) => number; n: number }

/** Mesures tapées à la suite : une droite, qui gomme l'imprécision de chaque appui. */
function fitGroup(taps: Tap[], starts: number[]): Group {
  const xs = taps.map((t) => starts[t.bar]!)
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length
  const my = taps.reduce((a, t) => a + t.time, 0) / taps.length
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0)
  let slope = sxx > 0 ? xs.reduce((a, x, i) => a + (x - mx) * (taps[i]!.time - my), 0) / sxx : 1
  // Écart de tempo plus petit que l'imprécision des appuis (≈ 40 ms) : on croit le fichier.
  if (sxx === 0 || Math.abs(slope - 1) < (2.5 * 0.04) / Math.sqrt(sxx)) slope = 1
  return { x0: xs[0]!, x1: xs.at(-1)!, slope, at: (x) => my + slope * (x - mx), n: taps.length }
}

export function groupTaps(taps: Tap[]): Tap[][] {
  const sorted = [...new Map(taps.map((t) => [t.bar, t])).values()].sort((a, b) => a.bar - b.bar)
  const out: Tap[][] = []
  for (const t of sorted) {
    const last = out.at(-1)
    if (last && t.bar - last.at(-1)!.bar <= 1) last.push(t)
    else out.push([t])
  }
  return out
}

/** Début de chaque mesure dans le MP3 (une valeur de plus que de mesures : la fin), ou null sans appui. */
export function barTimes(starts: number[], end: number, taps: Tap[]): number[] | null {
  const groups = groupTaps(taps).map((g) => fitGroup(g, starts))
  if (!groups.length) return null
  const first = groups[0]!
  const last = groups.at(-1)!
  const c = (g: Group) => (g.x0 + g.x1) / 2
  const overall = groups.length > 1 ? (last.at(c(last)) - first.at(c(first))) / (c(last) - c(first)) : first.slope
  const map = (x: number) => {
    if (x < first.x0) return first.at(first.x0) + overall * (x - first.x0)
    if (x > last.x1) return last.at(last.x1) + overall * (x - last.x1)
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]!
      if (x <= g.x1) {
        if (x >= g.x0) return g.at(x)
        const p = groups[i - 1]!
        const a = p.at(p.x1)
        return a + ((g.at(g.x0) - a) * (x - p.x1)) / (g.x0 - p.x1)
      }
    }
    return last.at(x)
  }
  const out = [...starts, end].map(map)
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i]!, out[i - 1]! + 0.02)
  return out
}

/** Corrige à la main les mesures tapées d'un calage déjà fait ; les autres ne bougent pas. */
export function correct(base: number[], taps: Tap[]): number[] {
  const out = [...base]
  for (const g of groupTaps(taps)) {
    const gaps = g.map((t) => t.time - base[t.bar]!)
    // Un appui raté entre deux bons ne compte pas : on garde la valeur du milieu.
    g.forEach((t, k) => (out[t.bar] = base[t.bar]! + (k > 0 && k < g.length - 1 ? [gaps[k - 1]!, gaps[k]!, gaps[k + 1]!].sort((x, y) => x - y)[1]! : gaps[k]!)))
  }
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i]!, out[i - 1]! + 0.02)
  return out
}

/** Mesure en cours à l'instant t, ou -1 avant la première. */
export function barAt(times: number[], t: number): number {
  let lo = 0
  let hi = times.length - 1
  if (t < times[0]!) return -1
  while (lo < hi - 1) {
    const m = (lo + hi) >> 1
    if (times[m]! <= t) lo = m
    else hi = m
  }
  return lo
}
