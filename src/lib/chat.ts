import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export type ThreadKind = 'general' | 'repetition' | 'morceau'

export interface ThreadSummary {
  thread_key: string
  kind: ThreadKind
  rehearsal_id: string | null
  song_id: string | null
  last_body: string
  last_author: string | null
  last_system: boolean
  last_at: string
  total: number
  unread: number
}

export interface ChatMessage {
  id: string
  thread_key: string
  author_id: string | null
  body: string
  suggest_song_id: string | null
  suggestion: 'en_attente' | 'acceptee' | 'refusee' | null
  system: boolean
  edited_at: string | null
  created_at: string
  songs?: { id: string; title: string; artist: string } | null
}

/** Clé d'un fil : « general », « r:<id de la répétition> » ou « s:<id du morceau> ». */
export function threadKey(kind: ThreadKind, target: string | null) {
  return kind === 'general' ? 'general' : `${kind === 'repetition' ? 'r' : 's'}:${target}`
}
export function parseKey(key: string): { kind: ThreadKind; target: string | null } | null {
  if (key === 'general') return { kind: 'general', target: null }
  const m = /^([rs]):([0-9a-f-]{36})$/.exec(key)
  return m ? { kind: m[1] === 'r' ? 'repetition' : 'morceau', target: m[2]! } : null
}

// Les écrans qui affichent des non-lus se rechargent quand un message arrive ou qu'un fil est lu.
const listeners = new Set<() => void>()
export function threadsChanged() {
  listeners.forEach((f) => f())
}

/** Les fils où quelqu'un a écrit, avec les non-lus ; se met à jour en direct. */
export function useThreads() {
  const [threads, setThreads] = useState<ThreadSummary[] | null>(null)
  useEffect(() => {
    let alive = true
    const load = () =>
      supabase.rpc('my_threads').then(({ data }) => {
        if (alive) setThreads((data ?? []) as ThreadSummary[])
      })
    load()
    listeners.add(load)
    const channel = supabase
      .channel(`fils-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => load())
      .subscribe()
    return () => {
      alive = false
      listeners.delete(load)
      supabase.removeChannel(channel)
    }
  }, [])
  return threads
}

export function useChatSettings() {
  const [s, setS] = useState<{ chat_general: boolean; chat_songs: boolean } | null>(null)
  useEffect(() => {
    supabase.from('settings').select('chat_general, chat_songs').eq('id', 1).single().then(({ data }) =>
      setS((data as { chat_general: boolean; chat_songs: boolean } | null) ?? { chat_general: true, chat_songs: true }),
    )
  }, [])
  return s
}

/** Nombre de discussions avec des messages non lus, pour la pastille du menu. */
export function useUnreadThreads() {
  const threads = useThreads()
  const s = useChatSettings()
  if (!threads || !s) return 0
  return threads.filter((t) => t.unread > 0 && (t.kind === 'general' ? s.chat_general : t.kind === 'morceau' ? s.chat_songs : true)).length
}

/** Heure si c'est aujourd'hui, « hier », sinon la date courte. */
export function when(iso: string) {
  const d = new Date(iso)
  const t = new Date()
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(t) - day(d)) / 86400000)
  if (diff === 0) return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  if (diff === 1) return 'hier'
  if (diff < 7) return d.toLocaleDateString('fr-FR', { weekday: 'short' })
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}
