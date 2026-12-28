import { importer, midi, type model, Settings } from '@coderline/alphatab'
import type { ScoreNote } from './autoSync'

/*
 * Tablatures : alphaTab lit le fichier (Guitar Pro, MusicXML), le dessin est à nous.
 * Les mesures sont mises dans l'ordre joué (reprises dépliées) : le curseur ne revient jamais en arrière.
 */

export interface TabNote {
  /** Corde, 0 = la plus aiguë (ligne du haut). */
  line: number
  text: string
  mark: string
  fret: number
  /** Hauteur MIDI entendue. */
  pitch: number
  dead: boolean
  tied: boolean
  /** Glissée ou martelée vers la suivante : les deux restent sur la même corde. */
  linked: boolean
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
  /** Hauteur MIDI de chaque corde à vide, capo compris. */
  open: number[]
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
  /** Toutes les notes de tous les instruments sauf la batterie, pour le calage automatique. */
  notes: ScoreNote[]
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
    if (!staff) return { name: t.name, strings: [], open: [], capo: 0, bars: [] }
    const count = staff.tuning.length
    return {
      name: t.name.trim() || 'Piste',
      strings: staff.tuning.map((v) => NOTE[v % 12]!),
      open: staff.tuning.map((v) => v + staff.capo),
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
              .map((n) => ({ line: count - n.string, text: n.isDead ? '×' : n.isTieDestination ? `(${n.fret})` : String(n.fret), mark: mark(n), fret: n.fret, pitch: staff.tuning[count - n.string]! + staff.capo + n.fret, dead: n.isDead, tied: n.isTieDestination, linked: n.isHammerPullOrigin || n.slideOutType === 1 || n.slideOutType === 2 }))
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
  const notes: ScoreNote[] = []
  for (const p of played) {
    const mb = p.masterBar
    const from = p.startTime / 1000
    const k = (p.endTime / 1000 - from) / (mb.calculateDuration() || 1)
    for (const t of score.tracks)
      for (const staff of t.staves) {
        if (staff.isPercussion) continue
        for (const voice of staff.bars[mb.index]?.voices ?? [])
          for (const b of voice.beats)
            for (const n of b.notes) if (!n.isDead && !n.isTieDestination) notes.push({ t: from + b.playbackStart * k, d: b.playbackDuration * k, p: n.realValue })
      }
  }
  return {
    title: score.title,
    artist: score.artist,
    tracks,
    bars: played.map((p) => ({ number: p.masterBar.index + 1, section: p.masterBar.section?.text || p.masterBar.section?.marker || null, start: p.startTime / 1000 })),
    end: (played.at(-1)?.endTime ?? 0) / 1000,
    notes,
  }
}
