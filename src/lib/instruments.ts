import type { Stem } from './stems'

/** Une couleur = un instrument, partout : pastilles, pistes séparées, tablature. */
export const INSTRUMENTS = [
  { key: 'voix', label: 'Voix', color: '#86d493', stem: 'vocals', words: /chant|voix|vocal|voice|sing/i },
  { key: 'guitare', label: 'Guitare', color: '#ff8062', stem: 'guitar', words: /guit/i },
  { key: 'basse', label: 'Basse', color: '#b7a2fa', stem: 'bass', words: /bass/i },
  { key: 'batterie', label: 'Batterie', color: '#ffca45', stem: 'drums', words: /batt|drum|percu|cajon/i },
  { key: 'clavier', label: 'Clavier', color: '#7cc3f7', stem: 'piano', words: /clav|piano|synth|orgue|key/i },
  { key: 'autres', label: 'Autres', color: '#c3c3bb', stem: 'other', words: /./ },
] as const satisfies readonly { key: string; label: string; color: string; stem: Stem; words: RegExp }[]
export type Instrument = (typeof INSTRUMENTS)[number]['key']

const BY = Object.fromEntries(INSTRUMENTS.map((x) => [x.key, x])) as Record<Instrument, (typeof INSTRUMENTS)[number]>
export const instrument = (k: Instrument) => BY[k]
export const stemInstrument = (s: Stem) => INSTRUMENTS.find((x) => x.stem === s)!

/** L'instrument principal : le premier nommé dans le texte (« chant, guitare » → voix). Vide → autres. */
export function mainInstrument(text: string | null | undefined): Instrument {
  let best: { key: Instrument; at: number } | null = null
  for (const x of INSTRUMENTS) {
    if (x.key === 'autres') continue
    // « guitare basse » et « basse » : la basse l'emporte.
    const at = (text ?? '').replace(/guitare?\s+basse/gi, 'basse').search(x.words)
    if (at >= 0 && (!best || at < best.at)) best = { key: x.key, at }
  }
  return best?.key ?? 'autres'
}
/** Ce que fait aussi la personne : le texte sans l'instrument principal. */
export const alsoPlays = (text: string) => {
  const main = mainInstrument(text)
  return text.split(',').map((x) => x.trim()).filter((x) => x && (main === 'autres' ? x !== BY.autres.label : mainInstrument(x) !== main)).join(', ')
}
/** Le texte enregistré quand on choisit l'instrument principal : lui d'abord, puis ce qui était déjà écrit. */
export function withMain(k: Instrument, text: string) {
  const rest = text.split(',').map((x) => x.trim()).filter((x) => x && mainInstrument(x) !== k && x !== BY[k].label)
  return [BY[k].label, ...rest].join(', ').slice(0, 120)
}
