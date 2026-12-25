import { supabase } from './supabase'

export const STEMS = ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'] as const
export type Stem = (typeof STEMS)[number]
export const STEM_LABEL: Record<Stem, string> = { vocals: 'Voix', drums: 'Batterie', bass: 'Basse', guitar: 'Guitare', piano: 'Piano', other: 'Autres' }
export type StemsStatus = 'en_attente' | 'en_cours' | 'pret' | 'echec' | null

/** Réglage des pistes : volume (0 à 1), coupées, seules. */
export interface Mix { vol: Record<Stem, number>; mute: Stem[]; solo: Stem[] }
export const DEFAULT_MIX: Mix = { vol: { vocals: 1, drums: 1, bass: 1, guitar: 1, piano: 1, other: 1 }, mute: [], solo: [] }
export const mixActive = (m: Mix) => m.mute.length > 0 || m.solo.length > 0 || STEMS.some((s) => m.vol[s] !== 1)
export function stemGain(m: Mix, s: Stem) {
  if (m.solo.length) return m.solo.includes(s) ? m.vol[s] : 0
  return m.mute.includes(s) ? 0 : m.vol[s]
}

let workerUrl: Promise<string | null> | null = null
/**
 * Le serveur de découpage (gratuit) s'endort quand personne ne s'en sert :
 * une simple visite le réveille, et il regarde aussitôt la file d'attente.
 */
export function wakeStemsWorker() {
  workerUrl ??= Promise.resolve(supabase.from('settings').select('stems_worker_url').eq('id', 1).maybeSingle()).then(
    (r) => (r.data as { stems_worker_url?: string | null } | null)?.stems_worker_url ?? null,
  )
  void workerUrl.then((url) => {
    if (url) fetch(url, { mode: 'no-cors', cache: 'no-store' }).catch(() => {})
  })
}
