import { transposeKey } from './tone'

/** Un accord posé au-dessus d'un caractère de la phrase. */
export interface Chord { pos: number; name: string }
export type LyricLine =
  | { kind: 'section'; text: string }
  /** « sung » : rang parmi les phrases chantées. Une ligne d'accords seuls n'en a pas. */
  | { kind: 'line'; text: string; chords: Chord[]; sung: number | null }
  | { kind: 'gap' }

const CHORD = /^\(?[A-G][#b♯♭]?(?:(?:maj|min|dim|aug|sus|add|m|M|°|ø|\+|-)?\d{0,2}(?:(?:maj|min|dim|aug|sus|add|omit|no|M|[#b♯♭+-])\d{0,2})*)(?:\([^()\s]{1,6}\))?(?:\/[A-G][#b♯♭]?)?\)?$/
/** Ce qu'on trouve entre deux accords sans que ce soit des paroles. */
const FILLER = /^(?:[|:/\\%*.·~–—-]+|\(?[x×]\s?\d+\)?|\d+[x×]|N\.?C\.?)$/i
const SECTION = /^(?:\[[^\]]+\]|\(?(?:intro|outro|verse|chorus|pre-?chorus|post-?chorus|bridge|solo|interlude|instrumental|break|hook|coda|ending|couplet|refrain|pr[ée]-?refrain|pont|final|fin)\b[\s\d.xX×()-]*:?\)?)\s*(?:[x×]\s?\d+)?$/i
const HEADER = /^(?:capo|tuning|accordage|key|tonalit[ée]|tempo|bpm|difficulty|difficult[ée])\s*(?:[:=]|\d|[A-G][#b]?m?$)/i
/** Ligne de tablature : « e|--3--2-- ». */
const TAB = /^\s*[eEBGDA]?[#b]?\s*(?=.*[-–]{3})[-–\d|hpbrsxX~^()/\\ ]+$/

const isChord = (w: string) => CHORD.test(w)
export function isChordLine(line: string): boolean {
  const words = line.replace(/\|/g, ' | ').trim().split(/\s+/)
  return words.some(isChord) && words.every((w) => isChord(w) || FILLER.test(w))
}

function chordsOf(line: string): Chord[] {
  return [...line.matchAll(/[^\s|]+/g)].filter((m) => isChord(m[0])).map((m) => ({ pos: m.index, name: m[0].replace(/^\(|\)$/g, (c, i: number) => (i === 0 ? '' : m[0].includes('(', 1) ? c : '')) }))
}

/** « [Am]Bonjour [F]toi » → le texte et ses accords. Null si la ligne n'est pas écrite ainsi. */
function inline(line: string): { text: string; chords: Chord[] } | null {
  const chords: Chord[] = []
  let text = ''
  let last = 0
  for (const m of line.matchAll(/\[([^\]\s]+)\]/g)) {
    if (!isChord(m[1]!)) continue
    text += line.slice(last, m.index)
    chords.push({ pos: text.length, name: m[1]! })
    last = m.index + m[0].length
  }
  return chords.length ? { text: text + line.slice(last), chords } : null
}

/** Lit un texte « paroles + accords » copié tel quel d'un site. */
export function parseLyrics(source: string): LyricLine[] {
  const rows = source.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/\t/g, '        ').split('\n').map((r) => r.trimEnd())
  const out: LyricLine[] = []
  let sung = 0
  let over: Chord[] | null = null
  const alone = () => {
    if (over) out.push({ kind: 'line', text: '', chords: over, sung: null })
    over = null
  }
  for (const row of rows) {
    const line = row.trim()
    if (!line) {
      alone()
      if (out.length && out.at(-1)!.kind !== 'gap') out.push({ kind: 'gap' })
      continue
    }
    if (TAB.test(row) || HEADER.test(line)) { alone(); continue }
    const marked = inline(row)
    if (!marked && SECTION.test(line)) {
      alone()
      out.push({ kind: 'section', text: line.replace(/[[\]]/g, '').replace(/:$/, '').trim() })
      continue
    }
    // « [Intro] Am F C » ou « Intro : Am F C » : le titre, puis les accords.
    const titled = marked ? null : /^(\[[^\]]+\]|[^\s:]+(?: \d+)?\s*:)\s*(.+)$/.exec(line)
    if (titled && SECTION.test(titled[1]!) && isChordLine(titled[2]!)) {
      alone()
      out.push({ kind: 'section', text: titled[1]!.replace(/[[\]:]/g, '').trim() })
      over = chordsOf(titled[2]!)
      alone()
      continue
    }
    if (!marked && isChordLine(row)) {
      alone()
      over = chordsOf(row)
      continue
    }
    const lead = row.length - row.trimStart().length
    const chords = marked ? marked.chords : (over ?? []).map((c) => ({ ...c, pos: Math.max(0, c.pos - lead) }))
    const text = marked ? marked.text : line
    over = null
    out.push({ kind: 'line', text, chords, sung: /[\p{L}\p{N}]/u.test(text) ? sung++ : null })
  }
  alone()
  while (out.at(-1)?.kind === 'gap') out.pop()
  return out
}

/** Les phrases à caler, sans espaces en trop. */
export const sungLines = (lines: LyricLine[]) => lines.flatMap((l) => (l.kind === 'line' && l.sung !== null ? [l.text.trim().replace(/\s+/g, ' ')] : []))

/** « Am7/G » monté de 2 demi-tons → « Bm7/A ». */
export function transposeChord(name: string, n: number): string {
  if (!n) return name
  const [root, bass] = name.split('/') as [string, string?]
  return (transposeKey(root, n) ?? root) + (bass ? `/${transposeKey(bass, n) ?? bass}` : '')
}

export interface Piece { text: string; chord: string | null }
/** Coupe la phrase en mots, et chaque mot là où tombe un accord. */
export function pieces(text: string, chords: Chord[], n: number): Piece[][] {
  const words = [...text.matchAll(/\S+\s*/g)].map((m) => ({ from: m.index, to: m.index + m[0].length, text: m[0] }))
  const rest = [...chords].sort((a, b) => a.pos - b.pos)
  const out: Piece[][] = words.map((w, i) => {
    const mine: Chord[] = []
    while (rest.length && (rest[0]!.pos < w.to || (i === words.length - 1 && rest[0]!.pos <= w.to))) mine.push(rest.shift()!)
    const parts: Piece[] = []
    let at = 0
    for (const c of mine) {
      // Un accord posé sur l'espace d'après appartient au mot, à la fin.
      const cut = Math.min(Math.max(0, c.pos - w.from), w.text.trimEnd().length)
      if (cut > at || parts.length) parts.push({ text: w.text.slice(at, cut), chord: null })
      at = cut
      parts.push({ text: '', chord: transposeChord(c.name, n) })
    }
    parts.push({ text: w.text.slice(at), chord: null })
    // L'accord se pose sur le bout de mot qui le suit.
    const merged: Piece[] = []
    for (const x of parts) {
      const prev = merged.at(-1)
      if (prev?.chord && !prev.text && !x.chord) prev.text = x.text
      else if (x.text || x.chord) merged.push({ ...x })
    }
    return merged
  })
  for (const c of rest) out.push([{ text: '', chord: transposeChord(c.name, n) }])
  return out
}

/** Une phrase calée, telle que rangée en base. */
export interface TimedLine { text: string; at?: number; end?: number; words?: number[]; ok?: boolean }

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/**
 * Rend à chaque phrase d'aujourd'hui son calage, même si le texte a été corrigé depuis :
 * les phrases qui n'ont pas changé gardent le leur.
 */
export function matchLines(now: string[], timed: TimedLine[]): TimedLine[] {
  const a = now.map(plain)
  const b = timed.map((t) => plain(t.text))
  const best = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) best[i]![j] = a[i] === b[j] ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!)
  }
  const out: TimedLine[] = []
  for (let i = 0, j = 0; i < a.length; i++) {
    while (j < b.length && a[i] !== b[j] && best[i]![j + 1]! >= best[i + 1]![j]! && best[i]![j + 1]! === best[i]![j]!) j++
    if (j < b.length && a[i] === b[j]) {
      const t = timed[j++]!
      out.push({ ...t, text: now[i]!, words: t.words?.length === now[i]!.split(/\s+/).length ? t.words : undefined })
    } else out.push({ text: now[i]! })
  }
  return out
}

/** Rang de la phrase chantée à l'instant t ; −1 avant la première. */
export function lineAt(lines: TimedLine[], t: number): number {
  let k = -1
  let last = -Infinity
  lines.forEach((l, i) => {
    if (l.at != null && l.at <= t && l.at >= last) { k = i; last = l.at }
  })
  return k
}

/** Place le début d'une phrase ; ses mots suivent. */
export function placeLine(lines: TimedLine[], i: number, at: number): TimedLine[] {
  const t = Math.max(0, Math.round(at * 100) / 100)
  return lines.map((l, k) => {
    if (k !== i) return l
    const d = l.at == null ? null : t - l.at
    const move = (x: number) => Math.max(0, Math.round((x + d!) * 100) / 100)
    return { text: l.text, at: t, ok: true, ...(d !== null && l.words ? { words: l.words.map(move) } : {}), ...(d !== null && l.end != null ? { end: move(l.end) } : {}) }
  })
}
