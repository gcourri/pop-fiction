export type Role = 'admin' | 'member'
export type SongStatus = 'en_vote' | 'refuse' | 'veto' | 'valide' | 'au_travail' | 'archive'
export type Progress = 'a_apprendre' | 'en_cours' | 'pret'

export interface Profile {
  id: string
  display_name: string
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
  concert_id: string
  url: string
  title: string | null
  position: number
}

export const STATUS_LABEL: Record<SongStatus, string> = {
  en_vote: 'En vote',
  refuse: 'Refusé',
  veto: 'Bloqué (veto)',
  valide: 'Dans la réserve',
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
}

/** Nombre minimal de « oui » pour valider : strictement plus que majorité × membres actifs. */
export function yesNeeded(ratio: number, members: number) {
  return Math.floor(ratio * members + 1e-9) + 1
}
