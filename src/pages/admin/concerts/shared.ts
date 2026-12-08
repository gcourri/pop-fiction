export interface ConcertRow {
  id: string
  title: string
  date: string | null
  place: string | null
  status: 'en_preparation' | 'passe'
  is_public: boolean
}
export interface MemberLite { id: string; display_name: string; instruments: string; active: boolean }
export type Msg = { kind: 'ok' | 'error'; text: string } | null
