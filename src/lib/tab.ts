import { importer, midi, type model, Settings } from '@coderline/alphatab'

/*
 * Tablatures : alphaTab lit le fichier (Guitar Pro, MusicXML), le dessin est à nous.
 * Les mesures sont mises dans l'ordre joué (reprises dépliées) : le curseur ne revient jamais en arrière.
 */

export interface TabNote {
  /** Corde, 0 = la plus aiguë (ligne du haut). */
  line: number
  text: string
  mark: string
}
export interface TabBeat {
  /** Position dans la mesure, de 0 à 1. */
  at: number
  notes: TabNote[]
  chord: string | null
}
export interface TabTrack {
  name: string
  /** Noms des cordes, de la plus aiguë à la plus grave ; vide si on ne sait pas la dessiner. */
  strings: string[]
  capo: number
  /** Une liste de temps par mesure jouée. */
  bars: TabBeat[][]
}
export interface TabFile {
  title: string
  artist: string
  tracks: TabTrack[]
  bars: { number: number; section: string | null; /** Début théorique, en secondes, au tempo du fichier. */ start: number }[]
  /** Fin théorique de la dernière mesure. */
  end: number
}

const NOTE = ['do', 'do♯', 'ré', 'mi♭', 'mi', 'fa', 'fa♯', 'sol', 'la♭', 'la', 'si♭', 'si']

export function readTab(data: Uint8Array): TabFile {
  const settings = new Settings()
  return toTab(importer.ScoreLoader.loadScoreFromBytes(data, settings), settings)
}

function mark(n: model.Note): string {
  if (n.hasBend) return '↑'
  if (n.isHammerPullOrigin) return '⌒'
  if (n.slideOutType) return '/'
  return ''
}

function toTab(score: model.Score, settings: Settings): TabFile {
  const gen = new midi.MidiFileGenerator(score, settings, new midi.AlphaSynthMidiFileHandler(new midi.MidiFile()))
  gen.generate()
  const played = gen.tickLookup.masterBars
  const tracks = score.tracks.map((t): TabTrack => {
    const staff = t.staves.find((s) => s.isStringed && !s.isPercussion)
    if (!staff) return { name: t.name, strings: [], capo: 0, bars: [] }
    const count = staff.tuning.length
    return {
      name: t.name.trim() || 'Piste',
      strings: staff.tuning.map((v) => NOTE[v % 12]!),
      capo: staff.capo,
      bars: played.map((p) => {
        const mb = p.masterBar
        const length = mb.calculateDuration() || 1
        const beats = new Map<number, TabBeat>()
        for (const voice of staff.bars[mb.index]?.voices ?? []) {
          for (const b of voice.beats) {
            if (b.isEmpty) continue
            const at = Math.min(0.999, b.playbackStart / length)
            const notes = b.notes
              .filter((n) => n.isStringed)
              .map((n) => ({ line: count - n.string, text: n.isDead ? '×' : n.isTieDestination ? `(${n.fret})` : String(n.fret), mark: mark(n) }))
            const cur = beats.get(at) ?? { at, notes: [], chord: null }
            cur.notes.push(...notes)
            cur.chord ??= b.chord?.name ?? null
            beats.set(at, cur)
          }
        }
        return [...beats.values()].sort((a, b) => a.at - b.at)
      }),
    }
  })
  return {
    title: score.title,
    artist: score.artist,
    tracks,
    bars: played.map((p) => ({ number: p.masterBar.index + 1, section: p.masterBar.section?.text || p.masterBar.section?.marker || null, start: p.startTime / 1000 })),
    end: (played.at(-1)?.endTime ?? 0) / 1000,
  }
}
