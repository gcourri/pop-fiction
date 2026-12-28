/*
 * Calage automatique : on compare les notes de la tablature à celles entendues dans le MP3.
 * Les deux sont résumées en « quelles notes, à quel instant » (12 notes, sans l'octave), puis on
 * cherche le chemin qui fait le mieux coïncider les deux (déformation temporelle, en deux passes).
 * Tout se passe dans le navigateur : rien n'est envoyé.
 */

export interface ScoreNote {
  /** Début et durée en secondes, au tempo du fichier. */
  t: number
  d: number
  /** Hauteur MIDI. */
  p: number
}
export interface AutoSync {
  /** Début de chaque mesure dans le MP3, puis la fin. */
  times: number[]
  /** Ressemblance, 0 = rien à voir, 1 = identique. */
  score: number
  /** Demi-tons entre la tablature et le MP3 (tablature écrite dans un autre ton). */
  shift: number
  /** Mesures où le calage est douteux (structure différente, passage sans notes…). */
  doubtful: number[]
}

export const RATE = 11025
const HOP = 512
const FPS = RATE / HOP

/** Transformée de Fourier rapide, sur place. */
function makeFft(n: number) {
  const cos = new Float32Array(n / 2)
  const sin = new Float32Array(n / 2)
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n)
    sin[i] = Math.sin((2 * Math.PI * i) / n)
  }
  const rev = new Uint32Array(n)
  const bits = Math.log2(n)
  for (let i = 0; i < n; i++) {
    let r = 0
    for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b)
    rev[i] = r
  }
  return (re: Float32Array, im: Float32Array) => {
    for (let i = 0; i < n; i++) {
      const j = rev[i]!
      if (j > i) {
        const a = re[i]!; re[i] = re[j]!; re[j] = a
        const b = im[i]!; im[i] = im[j]!; im[j] = b
      }
    }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2
      const step = n / size
      for (let i = 0; i < n; i += size)
        for (let k = 0; k < half; k++) {
          const c = cos[k * step]!
          const s = sin[k * step]!
          const x = i + k
          const y = x + half
          const tr = re[y]! * c + im[y]! * s
          const ti = im[y]! * c - re[y]! * s
          re[y] = re[x]! - tr; im[y] = im[x]! - ti
          re[x] = re[x]! + tr; im[x] = im[x]! + ti
        }
    }
  }
}

/** Par instant : 12 valeurs « notes qui sonnent » puis 12 valeurs « notes qui viennent d'être jouées ». */
interface Features { n: number; tone: Float32Array; hit: Float32Array }

function normalise(a: Float32Array, n: number, floor: number) {
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let k = 0; k < 12; k++) s += a[i * 12 + k]! ** 2
    s = Math.max(Math.sqrt(s), floor)
    for (let k = 0; k < 12; k++) a[i * 12 + k]! /= s
  }
}
/** Une attaque compte un court instant après, de moins en moins : tolère quelques centièmes d'écart. */
function decay(hit: Float32Array, n: number) {
  for (let i = 1; i < n; i++) for (let k = 0; k < 12; k++) hit[i * 12 + k] = Math.max(hit[i * 12 + k]!, hit[(i - 1) * 12 + k]! * 0.7)
}

function bands(pcm: Float32Array, size: number, lo: number, hi: number, n: number): Float32Array {
  const fft = makeFft(size)
  const win = new Float32Array(size)
  for (let i = 0; i < size; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)
  const re = new Float32Array(size)
  const im = new Float32Array(size)
  const count = hi - lo + 1
  const out = new Float32Array(n * count)
  const from: number[] = []
  const to: number[] = []
  for (let p = lo; p <= hi; p++) {
    const f = 440 * 2 ** ((p - 69) / 12)
    from.push(Math.max(1, Math.round((f * 2 ** (-0.4 / 12) * size) / RATE)))
    to.push(Math.max(1, Math.round((f * 2 ** (0.4 / 12) * size) / RATE)))
  }
  for (let i = 0; i < n; i++) {
    const c = i * HOP - size / 2
    for (let k = 0; k < size; k++) {
      re[k] = (pcm[c + k] ?? 0) * win[k]!
      im[k] = 0
    }
    fft(re, im)
    for (let b = 0; b < count; b++) {
      let m = 0
      for (let k = from[b]!; k <= to[b]!; k++) m = Math.max(m, re[k]! ** 2 + im[k]! ** 2)
      out[i * count + b] = Math.sqrt(m) / size
    }
  }
  return out
}

function audioFeatures(pcm: Float32Array): Features {
  const n = Math.floor(pcm.length / HOP)
  const tone = new Float32Array(n * 12)
  const hit = new Float32Array(n * 12)
  const LO = 40
  const HI = 96
  const count = HI - LO + 1
  const slow = bands(pcm, 4096, LO, HI, n)
  const fast = bands(pcm, 2048, LO, HI, n)
  // Niveau de référence : le calage ne doit pas dépendre du volume du MP3.
  const sorted = Float32Array.from(slow).sort()
  const ref = sorted[Math.floor(sorted.length * 0.95)] || 1e-6
  for (let i = 0; i < n; i++)
    for (let b = 0; b < count; b++) {
      const k = (LO + b) % 12
      tone[i * 12 + k]! += Math.log1p((20 * slow[i * count + b]!) / ref)
      if (i > 1) hit[i * 12 + k]! += Math.max(0, Math.log1p((20 * fast[i * count + b]!) / ref) - Math.log1p((20 * fast[(i - 2) * count + b]!) / ref))
    }
  // Retire ce qui touche toutes les notes à la fois : batterie, souffle.
  for (const a of [tone, hit])
    for (let i = 0; i < n; i++) {
      const row = a.subarray(i * 12, i * 12 + 12)
      const mid = Float32Array.from(row).sort()[5]!
      for (let k = 0; k < 12; k++) row[k] = Math.max(0, row[k]! - mid)
    }
  let peak = 0
  for (let i = 0; i < n * 12; i++) peak += hit[i]!
  normalise(tone, n, 0.5)
  normalise(hit, n, Math.max(1e-6, (peak / n) * 1.2))
  decay(hit, n)
  return { n, tone, hit }
}

function scoreFeatures(notes: ScoreNote[], length: number, stretch: number): Features {
  const n = Math.max(2, Math.ceil(length * stretch * FPS))
  const tone = new Float32Array(n * 12)
  const hit = new Float32Array(n * 12)
  const partials: [number, number][] = [[0, 1], [7, 0.25], [4, 0.12]]
  for (const x of notes) {
    const a = Math.round(x.t * stretch * FPS)
    const b = Math.max(a + 2, Math.round((x.t + x.d) * stretch * FPS))
    for (let i = a; i < b && i < n; i++) {
      const v = Math.exp(-(i - a) / (FPS * 1.5))
      for (const [s, w] of partials) tone[i * 12 + ((x.p + s) % 12)]! += v * w
    }
    if (a < n) hit[a * 12 + (x.p % 12)]! += 1
  }
  normalise(tone, n, 0.05)
  normalise(hit, n, 1)
  decay(hit, n)
  return { n, tone, hit }
}

/** Version allégée : une valeur pour « by » instants. */
function shrink(f: Features, by: number): Features {
  const n = Math.ceil(f.n / by)
  const tone = new Float32Array(n * 12)
  const hit = new Float32Array(n * 12)
  for (let i = 0; i < f.n; i++) {
    const j = Math.floor(i / by) * 12
    for (let k = 0; k < 12; k++) {
      tone[j + k]! += f.tone[i * 12 + k]!
      hit[j + k] = Math.max(hit[j + k]!, f.hit[i * 12 + k]!)
    }
  }
  normalise(tone, n, 0.05)
  return { n, tone, hit }
}

function cost(s: Features, a: Features, i: number, j: number, shift: number, hits: number) {
  let dot = 0
  let gap = 0
  let k2 = shift
  for (let k = 0; k < 12; k++) {
    dot += s.tone[i * 12 + k]! * a.tone[j * 12 + k2]!
    const g = s.hit[i * 12 + k]! - a.hit[j * 12 + k2]!
    gap += g * g
    if (++k2 === 12) k2 = 0
  }
  return 1 - dot + hits * Math.sqrt(gap)
}

/** Coût d'une seconde de MP3 sans tablature en face (silence, intro parlée, fin en fondu). */
const SKIP = 0.55
/** Coût d'un écart au tempo régulier : fort au premier passage (couplets semblables), faible ensuite. */
const STALL = 0.12
const STALL_COARSE = 0.35

/** Meilleur chemin. Pour chaque instant de la tablature, l'instant du MP3 ; et le coût moyen. */
function align(s: Features, a: Features, shift: number, hits: number, stall: number, guide?: { at: Float64Array; wide: number }) {
  const N = s.n
  const M = a.n
  const lo = new Int32Array(N)
  const hi = new Int32Array(N)
  const off = new Float64Array(N + 1)
  for (let i = 0; i < N; i++) {
    lo[i] = guide ? Math.max(0, Math.floor(guide.at[i]! - guide.wide)) : 0
    hi[i] = guide ? Math.min(M - 1, Math.ceil(guide.at[i]! + guide.wide)) : M - 1
    if (hi[i]! < lo[i]!) lo[i] = hi[i]!
    off[i + 1] = off[i]! + hi[i]! - lo[i]! + 1
  }
  const from = new Uint8Array(off[N]!)
  let prev = new Float32Array(M).fill(Infinity)
  let cur = new Float32Array(M).fill(Infinity)
  let endJ = 0
  let end = Infinity
  for (let i = 0; i < N; i++) {
    cur.fill(Infinity)
    const base = off[i]! - lo[i]!
    for (let j = lo[i]!; j <= hi[i]!; j++) {
      const c = cost(s, a, i, j, shift, hits)
      let best = i === 0 ? j * SKIP * 0.5 : Infinity
      let dir = 0
      if (i > 0) {
        if (j > 0) best = prev[j - 1]! + c
        dir = 1
        const up = prev[j]! + c + stall
        if (up < best) { best = up; dir = 2 }
      } else best += c
      if (j > lo[i]!) {
        // Le MP3 avance seul : au pire, le prix d'un passage sans tablature.
        const left = cur[j - 1]! + Math.min(c, SKIP) + stall
        if (left < best) { best = left; dir = 3 }
      }
      cur[j] = best
      from[base + j] = dir
      if (i === N - 1 && best + (M - 1 - j) * SKIP * 0.5 < end) {
        end = best + (M - 1 - j) * SKIP * 0.5
        endJ = j
      }
    }
    const t = prev; prev = cur; cur = t
  }
  const at = new Float64Array(N)
  const seen = new Uint16Array(N)
  let sum = 0
  let i = N - 1
  let j = endJ
  for (;;) {
    at[i]! += j
    seen[i]!++
    sum += cost(s, a, i, j, shift, hits)
    const d = from[off[i]! - lo[i]! + j]!
    if (d === 0) break
    if (d !== 3) i--
    if (d !== 2) j--
  }
  let steps = 0
  for (let k = 0; k < N; k++) {
    steps += seen[k]!
    at[k]! /= Math.max(1, seen[k]!)
  }
  return { at, total: end, mean: sum / steps }
}

/** Droite passant au mieux par les points proches de x, en écartant ceux qui s'en éloignent. */
function localFit(at: Float64Array, x: number, half: number) {
  let slope = 1
  let mid = at[Math.max(0, Math.min(at.length - 1, Math.round(x)))]!
  for (let pass = 0; pass < 3; pass++) {
    let w = 0, mx = 0, my = 0, sxx = 0, sxy = 0
    const from = Math.max(0, Math.ceil(x - half))
    const to = Math.min(at.length - 1, Math.floor(x + half))
    const weight = (i: number) => {
      const tri = 1 - Math.abs(i - x) / (half + 1)
      const err = pass ? Math.abs(at[i]! - (mid + slope * (i - x))) : 0
      return tri / (1 + (err / 2) ** 2)
    }
    for (let i = from; i <= to; i++) { const k = weight(i); w += k; mx += k * i; my += k * at[i]! }
    if (!w) break
    mx /= w; my /= w
    for (let i = from; i <= to; i++) { const k = weight(i); sxx += k * (i - mx) ** 2; sxy += k * (i - mx) * (at[i]! - my) }
    slope = sxx > 0 ? sxy / sxx : 1
    mid = my + slope * (x - mx)
  }
  return { at: mid, slope }
}

export function autoSync(pcm: Float32Array, notes: ScoreNote[], starts: number[], end: number): AutoSync | null {
  if (notes.length < 16 || pcm.length < RATE * 5) return null
  const audio = audioFeatures(pcm)
  const by = 6
  const small = shrink(audio, by)

  // Passe rapide : quel ton, quel tempo d'ensemble. On part du tempo du fichier et de la durée du MP3.
  const whole = audio.n / FPS / end
  const tries = [1, whole, whole * 0.93].filter((x, i, l) => x > 0.4 && x < 2.6 && l.findIndex((y) => Math.abs(x / y - 1) < 0.02) === i)
  let stretch = 1
  let shift = 0
  let coarse: ReturnType<typeof align> | null = null
  let best = Infinity
  for (const t of tries) {
    const f = shrink(scoreFeatures(notes, end, t), by)
    for (let s = 0; s < 12; s++) {
      const r = align(f, small, s, 0.3, STALL_COARSE)
      const v = r.total / (f.n + small.n)
      if (v < best) { best = v; coarse = r; shift = s; stretch = t }
    }
  }
  if (!coarse) return null
  for (let k = 0; k < 2; k++) {
    const n = coarse.at.length
    const a = Math.floor(n * 0.05)
    const b = Math.floor(n * 0.95)
    stretch *= Math.max(0.5, Math.min(2, (coarse.at[b]! - coarse.at[a]!) / (b - a)))
    coarse = align(shrink(scoreFeatures(notes, end, stretch), by), small, shift, 0.3, k ? STALL : STALL_COARSE)
  }

  // Passe fine, autour du premier résultat.
  const score = scoreFeatures(notes, end, stretch)
  const guide = new Float64Array(score.n)
  for (let i = 0; i < score.n; i++) guide[i] = coarse.at[Math.min(coarse.at.length - 1, Math.floor(i / by))]! * by + (i % by)
  const fine = align(score, audio, shift, 0.6, STALL, { at: guide, wide: 4 * FPS })

  const all = [...starts, end]
  const times: number[] = []
  const doubtful: number[] = []
  for (let b = 0; b < all.length; b++) {
    const x = all[b]! * stretch * FPS
    const bar = ((all[b + 1] ?? all[b]!) - (all[b - 1] ?? all[b]!)) * stretch * FPS * (b === 0 || b === all.length - 1 ? 1 : 0.5)
    const f = localFit(fine.at, x, Math.max(6, bar))
    times.push(f.at / FPS)
    if (b < starts.length && (f.slope < 0.6 || f.slope > 1.7)) doubtful.push(b)
  }
  for (let i = 1; i < times.length; i++) times[i] = Math.max(times[i]!, times[i - 1]! + 0.02)

  // Ressemblance : le chemin trouvé comparé à des instants pris au hasard.
  let rand = 0
  const R = 4000
  for (let k = 0; k < R; k++) rand += cost(score, audio, (k * 7919) % score.n, (k * 104729) % audio.n, shift, 0.6)
  return { times, score: Math.max(0, 1 - fine.mean / (rand / R)), shift: shift > 6 ? shift - 12 : shift, doubtful }
}
