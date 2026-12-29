import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from './supabase'
import { useMe } from './auth'
import { formatDate } from './format'
import { useThreads } from './chat'

export interface TodoItem {
  key: string
  kind: 'messages' | 'vote' | 'repetition'
  label: string
  to: string
}

function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

interface RRow { id: string; date: string; status: 'a_fixer' | 'confirmee'; rehearsal_options: { option_answers: { member_id: string }[] }[] }

/**
 * Tout ce qui m'attend : discussions avec du nouveau, morceaux à noter,
 * répétitions où je n'ai pas encore répondu. Se recharge à chaque changement de page.
 */
export function useTodo() {
  const me = useMe()
  const location = useLocation()
  const threads = useThreads()
  const [votes, setVotes] = useState<{ id: string; title: string }[]>([])
  const [reps, setReps] = useState<{ id: string; date: string; fix: boolean }[]>([])

  useEffect(() => {
    let alive = true
    Promise.all([
      supabase.from('songs').select('id, title').eq('status', 'en_vote').order('proposed_at'),
      supabase.from('votes').select('song_id').eq('member_id', me.id),
      supabase.from('rehearsals').select('id, date, status, rehearsal_options(option_answers(member_id))').or(`status.eq.a_fixer,date.gte.${today()}`).order('date'),
      supabase.from('rehearsal_attendance').select('rehearsal_id').eq('member_id', me.id),
    ]).then(([s, v, r, a]) => {
      if (!alive) return
      const done = new Set(((v.data ?? []) as { song_id: string }[]).map((x) => x.song_id))
      setVotes(((s.data ?? []) as { id: string; title: string }[]).filter((x) => !done.has(x.id)))
      const answered = new Set(((a.data ?? []) as { rehearsal_id: string }[]).map((x) => x.rehearsal_id))
      setReps(
        ((r.data ?? []) as RRow[])
          .filter((x) => (x.status === 'a_fixer' ? !x.rehearsal_options.every((o) => o.option_answers.some((y) => y.member_id === me.id)) : !answered.has(x.id)))
          .map((x) => ({ id: x.id, date: x.date, fix: x.status === 'a_fixer' })),
      )
    })
    return () => {
      alive = false
    }
  }, [me.id, location.pathname, location.key])

  const unread = (threads ?? []).filter((t) => t.unread > 0)
  const items: TodoItem[] = []
  for (const r of reps.filter((x) => x.fix)) items.push({ key: `f${r.id}`, kind: 'repetition', label: 'Dates de répète à choisir', to: `/?r=${r.id}` })
  for (const r of reps.filter((x) => !x.fix).slice(0, 2)) items.push({ key: `r${r.id}`, kind: 'repetition', label: `Tu viens ${formatDate(r.date, { weekday: 'short', day: 'numeric', month: 'short' })} ?`, to: `/?r=${r.id}` })
  if (unread.length) items.push({ key: 'msg', kind: 'messages', label: unread.length === 1 ? '1 discussion à lire' : `${unread.length} discussions à lire`, to: unread.length === 1 ? `/discussions/${unread[0]!.thread_key}` : '/discussions' })
  if (votes.length === 1) items.push({ key: 'v', kind: 'vote', label: `Noter ${votes[0]!.title}`, to: '/votes' })
  else if (votes.length > 1) items.push({ key: 'v', kind: 'vote', label: `${votes.length} morceaux à noter`, to: '/votes' })

  return { items, unreadThreads: unread.length, votesToDo: votes.length, ready: threads !== null }
}
