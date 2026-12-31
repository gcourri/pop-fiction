import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from './supabase'
import { useMe } from './auth'

/** Date du jour au format AAAA-MM-JJ, en heure locale ; `back` : il y a tant de jours. */
export function today(back = 0) {
  const d = new Date()
  d.setDate(d.getDate() - back)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Dates proposées, toutes passées sans qu'aucune ait été validée. */
export const neverFixed = (options: { date: string }[]) => options.length > 0 && options.every((o) => o.date < today())

interface RRow { id: string; status: 'a_fixer' | 'confirmee'; rehearsal_options: { date: string; option_answers: { member_id: string }[] }[] }

const listeners = new Set<() => void>()
/** À appeler après une réponse ou une note : les pastilles du menu se mettent à jour. */
export const refreshPending = () => listeners.forEach((f) => f())

/** Ce qui attend ma réponse, pour les pastilles du menu : morceaux à noter, répétitions sans réponse. */
export function usePending() {
  const me = useMe()
  const location = useLocation()
  const [n, setN] = useState({ votes: 0, rehearsals: 0 })

  useEffect(() => {
    let alive = true
    let last = 0
    const load = async () => {
      const run = ++last
      const [s, v, r, a] = await Promise.all([
        supabase.from('songs').select('id').eq('status', 'en_vote'),
        supabase.from('votes').select('song_id').eq('member_id', me.id),
        supabase.from('rehearsals').select('id, status, rehearsal_options(date, option_answers(member_id))').or(`status.eq.a_fixer,date.gte.${today()}`),
        supabase.from('rehearsal_attendance').select('rehearsal_id').eq('member_id', me.id),
      ])
      if (!alive || run !== last || s.error || v.error || r.error || a.error) return
      const voted = new Set(((v.data ?? []) as { song_id: string }[]).map((x) => x.song_id))
      const answered = new Set(((a.data ?? []) as { rehearsal_id: string }[]).map((x) => x.rehearsal_id))
      setN({
        votes: ((s.data ?? []) as { id: string }[]).filter((x) => !voted.has(x.id)).length,
        rehearsals: ((r.data ?? []) as RRow[]).filter((x) =>
          x.status === 'a_fixer' ? !neverFixed(x.rehearsal_options) && !x.rehearsal_options.every((o) => o.option_answers.some((y) => y.member_id === me.id)) : !answered.has(x.id),
        ).length,
      })
    }
    load()
    listeners.add(load)
    return () => {
      alive = false
      listeners.delete(load)
    }
  }, [me.id, location.pathname])

  return n
}
