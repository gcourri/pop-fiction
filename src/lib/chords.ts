import { useAudioJob } from './audioJob'

/** Accord joué à chaque temps d'un audio, tel que rangé en base. */
export interface ChordGrid {
  /** Début de chaque temps, plus la fin du dernier. */
  beats: number[]
  /** Temps où commence une mesure, de 0 à 3. */
  first: number
  /** 0 à 11 : do à si majeur ; 12 à 23 : mineur ; -1 : pas d'accord. */
  chords: number[]
  /** Temps où le programme hésite. */
  doubt: number[]
}

const KIND = { table: 'chord_grids', column: 'grid', ask: 'request_chords', save: 'save_chords', param: 'p_grid', askFailed: 'Impossible de lancer la recherche.', saveFailed: 'La correction n’a pas été enregistrée. Vérifie ta connexion.' }
export const useChords = (versionId: string | null) => useAudioJob<ChordGrid>(KIND, versionId)
export type ChordsJob = ReturnType<typeof useChords>

const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B']
const mod = (n: number) => ((n % 12) + 12) % 12

/** Les 12 notes, avec des dièses ou des bémols selon la gamme du morceau une fois transposé. */
export function noteNames(chords: number[], tone: number): string[] {
  let best = 0
  let key = 0
  for (let k = 0; k < 12; k++) {
    const n = chords.filter((c) => c >= 0 && (c < 12 ? [0, 5, 7] : [2, 4, 9]).includes(mod(c + tone - k))).length
    if (n > best) [best, key] = [n, k]
  }
  return [5, 10, 3, 8, 1].includes(key) ? FLAT : SHARP
}
export const chordName = (c: number, tone: number, names: string[]) => (c < 0 ? '–' : names[mod(c + tone)]! + (c > 11 ? 'm' : ''))

/** Temps en cours ; -1 avant le premier. */
export function beatAt(beats: number[], t: number): number {
  let a = 0
  let b = beats.length
  while (a < b) {
    const m = (a + b) >> 1
    if (beats[m]! <= t) a = m + 1
    else b = m
  }
  return Math.min(a - 1, beats.length - 2)
}

export interface Run { from: number; to: number; chord: number; held: boolean; doubt: boolean }
/** Les accords d'une mesure ; « held » : il continue depuis la mesure d'avant. */
export function barRuns(g: ChordGrid, start: number): Run[] {
  const out: Run[] = []
  for (let i = Math.max(0, start); i < Math.min(start + 4, g.chords.length); i++) {
    const c = g.chords[i]!
    const last = out.at(-1)
    if (last?.chord === c) last.to = i + 1
    else out.push({ from: i, to: i + 1, chord: c, held: i === Math.max(0, start) && i > 0 && g.chords[i - 1] === c, doubt: g.doubt.includes(i) })
  }
  return out
}
/** Premier temps de chaque mesure ; la première peut commencer avant le morceau. */
export function barStarts(g: ChordGrid): number[] {
  const out: number[] = []
  for (let i = g.first ? g.first - 4 : 0; i < g.chords.length; i += 4) out.push(i)
  return out
}
/** Accord joué au temps b, puis les suivants. */
export function nextChords(g: ChordGrid, b: number, count: number): number[] {
  const out: number[] = []
  for (let i = Math.max(0, b); i < g.chords.length && out.length < count; i++) if (!out.length || g.chords[i] !== g.chords[i - 1]) out.push(g.chords[i]!)
  return out
}
/** Remplace l'accord de plusieurs temps ; il n'est plus à vérifier. */
export function setChord(g: ChordGrid, from: number, to: number, chord: number): ChordGrid {
  return { ...g, chords: g.chords.map((c, i) => (i >= from && i < to ? chord : c)), doubt: g.doubt.filter((i) => i < from || i >= to) }
}
