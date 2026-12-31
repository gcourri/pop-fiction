export type Role = 'admin' | 'member'
export type SongStatus = 'en_vote' | 'refuse' | 'veto' | 'valide' | 'au_travail' | 'archive'
export type Progress = 'a_apprendre' | 'en_cours' | 'pret'

/** Ce que l'admin peut confier à un membre. */
export type Right = 'repertoire' | 'repetitions' | 'concerts'

export interface Profile {
  id: string
  display_name: string
  dot_label?: string | null
  instruments: string
  avatar_url: string | null
  role: Role
  rights?: Right[]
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

/** Enregistrement audio d'un concert passé. */
export interface ConcertAudio {
  id: string
  concert_id: string
  title: string
  path: string
  is_public: boolean
  added_by: string | null
  created_at: string
}

export const STATUS_LABEL: Record<SongStatus, string> = {
  en_vote: 'En vote',
  refuse: 'Refusé',
  veto: 'Bloqué',
  valide: 'Classé',
  au_travail: 'En cours',
  archive: 'Archivé',
}

/** Résultat d'un vote clos, gardé sur le morceau. */
export interface VoteResult { result_avg?: number; result_count?: number; result_members?: number }

export interface Rehearsal {
  id: string
  date: string
  start_time: string | null
  end_time: string | null
  place: string | null
  note: string | null
  /** « a_fixer » : plusieurs dates proposées, chacun dit s'il est dispo. */
  status: 'a_fixer' | 'confirmee'
  /** Pour une répétition à fixer : répondre avant cette date. */
  deadline: string | null
  /** Ancienne date d'une répétition confirmée qu'on a déplacée. */
  previous_date: string | null
  date_changed_at: string | null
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
  /** Séparation des instruments (fichiers déposés sur le site). */
  stems_status?: 'en_attente' | 'en_cours' | 'pret' | 'echec' | null
  stems?: Partial<Record<'vocals' | 'drums' | 'bass' | 'guitar' | 'piano' | 'other', string>> | null
  stems_error?: string | null
  stems_updated_at?: string | null
}
