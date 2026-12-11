export type Role = 'admin' | 'member'
export type SongStatus = 'en_vote' | 'refuse' | 'veto' | 'valide' | 'au_travail' | 'archive'
export type Progress = 'a_apprendre' | 'en_cours' | 'pret'

export interface Profile {
  id: string
  display_name: string
  dot_color?: string | null
  dot_label?: string | null
  instruments: string
  avatar_url: string | null
  role: Role
  active: boolean
  joined_at: string
  left_at: string | null
}

export interface Concert {
  id: string
  title: string
  date: string | null
  place: string | null
  status: 'en_preparation' | 'passe'
  is_public: boolean
}

export interface ConcertVideo {
  id: string
  concert_id: string | null
  recorded_on?: string | null
  url: string
  title: string | null
  position: number
  is_public: boolean
}

export const STATUS_LABEL: Record<SongStatus, string> = {
  en_vote: 'En vote',
  refuse: 'Refusé',
  veto: 'Bloqué (veto)',
  valide: 'Validé',
  au_travail: 'À travailler',
  archive: 'Archivé',
}

export const PROGRESS_LABEL: Record<Progress, string> = {
  a_apprendre: 'À apprendre',
  en_cours: 'En cours',
  pret: 'Prêt',
}

export type VoteChoice = 'oui' | 'non' | 'sans_avis'

export const VOTE_LABEL: Record<VoteChoice, string> = {
  oui: 'Oui',
  non: 'Non',
  sans_avis: 'Sans avis',
}

export interface Settings {
  majority_ratio: number
  vetoes_per_member: number
  veto_period_days: number
  repropose_delay_days: number
  veto_window_days: number
}

/** Nombre minimal de « oui » pour valider : strictement plus que majorité × (oui + non). « Sans avis » ne compte pas. */
export function yesNeeded(ratio: number, voters: number) {
  return Math.floor(ratio * voters + 1e-9) + 1
}

export type VersionKind = 'originale' | 'live' | 'reprise' | 'tuto' | 'repetition' | 'autre'

export const KIND_LABEL: Record<VersionKind, string> = {
  originale: 'Version originale',
  live: 'Live',
  reprise: 'Reprise',
  tuto: 'Tuto',
  repetition: 'Répétition',
  autre: 'Autre',
}

export interface SongVersion {
  id: string
  song_id: string
  kind: VersionKind
  label: string | null
  url: string | null
  audio_path: string | null
  recorded_on: string | null
  comment: string | null
  added_by: string | null
  created_at: string
  private: boolean
}
