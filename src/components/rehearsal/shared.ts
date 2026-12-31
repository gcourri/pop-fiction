import { formatDate } from '../../lib/format'
import { today } from '../../lib/pending'
import type { Rehearsal, SongStatus } from '../../lib/types'
import type { Answer } from '../Answers'

export interface Song { id: string; title: string; artist: string }
export interface Candidate extends Song { status: SongStatus }
export type RehearsalRow = Rehearsal & { rehearsal_songs: { song_id: string; position: number; songs: Song | null }[] }
export interface Member { id: string; display_name: string; active: boolean }
export type Presence = 'present' | 'absent' | 'peut_etre'
export interface Option { id: string; rehearsal_id: string; date: string; place: string | null; start_time: string | null; end_time: string | null; option_answers: { member_id: string; answer: Answer }[] }

export const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase())
export const longDay = (d: string) => cap(formatDate(d, { weekday: 'long', day: 'numeric', month: 'long' }))
export const daysTo = (d: string) => Math.round((Date.parse(d) - Date.parse(today())) / 86400000)
/** « Samedi 2 », et le mois quand la date est loin. */
export const dayTitle = (d: string) => cap(formatDate(d, { weekday: 'long', day: 'numeric', ...((daysTo(d) > 20 || daysTo(d) < 0) && { month: 'short' }) }))
/** « aujourd'hui », « demain », « dans 3 jours ». */
export function inDays(d: string) {
  const n = daysTo(d)
  return n <= 0 ? 'aujourd’hui' : n === 1 ? 'demain' : `dans ${n} jours`
}
export const shortDay = (d: string) => formatDate(d, { day: 'numeric', month: 'long' })
export function hour(t: string | null) {
  if (!t) return null
  const [h, m] = t.split(':')
  return `${Number(h)} h${m && m !== '00' ? ` ${m}` : ''}`
}
export function hours(r: { start_time: string | null; end_time: string | null }) {
  const a = hour(r.start_time)
  const b = hour(r.end_time)
  return a && b ? `${a} à ${b}` : a ? `à partir de ${a}` : null
}
/** Le lieu où le groupe répète le plus souvent. */
export function usualPlace(list: Rehearsal[]) {
  const count = new Map<string, number>()
  for (const { place } of list) if (place) count.set(place, (count.get(place) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
}
export const isPast = (r: Rehearsal) => r.status === 'confirmee' && r.date < today()
/** Une date déplacée est signalée pendant deux semaines. */
export const recentlyMoved = (r: Rehearsal) => Boolean(r.previous_date && r.date_changed_at && Date.now() - new Date(r.date_changed_at).getTime() < 14 * 86400000)
export const TO_ANSWER: Record<Presence, Answer> = { present: 'oui', peut_etre: 'peut_etre', absent: 'non' }
export const TO_PRESENCE: Record<Answer, Presence> = { oui: 'present', peut_etre: 'peut_etre', non: 'absent' }

export const MINE = 'inline-flex min-h-9 items-center justify-center rounded-md bg-ink px-3.5 text-sm font-semibold text-paper'
export const GREY = 'inline-flex min-h-9 items-center justify-center rounded-md bg-box px-3.5 text-sm font-semibold text-ink'
