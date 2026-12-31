export const MAX_SEMITONES = 6

/** « +2 », « −1 » ou « 0 ». */
export const toneLabel = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')

/** « +2 demi-tons », « −1 demi-ton », ou « Tonalité d'origine ». */
export const toneWords = (n: number) => (n === 0 ? 'Tonalité d’origine' : `${toneLabel(n)} demi-ton${Math.abs(n) > 1 ? 's' : ''}`)

const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B']
const BASE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** « Am » monté de 2 demi-tons → « Bm ». null si la tonalité n'est pas écrite de cette façon. */
export function transposeKey(key: string | null, n: number): string | null {
  const m = /^\s*([A-G])([#♯b♭]?)(.*)$/.exec(key ?? '')
  if (!m) return null
  const flat = m[2] === 'b' || m[2] === '♭'
  const from = BASE[m[1]!]! + (flat ? -1 : m[2] ? 1 : 0)
  return (flat ? FLAT : SHARP)[(((from + n) % 12) + 12) % 12]! + m[3]
}
