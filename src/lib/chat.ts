import { useEffect, useState, useSyncExternalStore } from 'react'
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

// Une seule copie de la liste pour tout le site : le menu et les pages l'affichent ensemble.
let threads: ThreadSummary[] | null = null
const watchers = new Set<() => void>()
let stop: (() => void) | null = null

/** Relit la liste : un message est arrivé, ou un fil vient d'être lu. */
export function threadsChanged() {
  if (!stop) return
  const mine = stop
  supabase.rpc('my_threads').then(({ data, error }) => {
    // Un échec garde la liste affichée ; une réponse tardive après la déconnexion est ignorée.
    if (stop !== mine) return
    if (error) threads ??= []
    else threads = (data ?? []) as ThreadSummary[]
    watchers.forEach((f) => f())
  })
}

function watch(onChange: () => void) {
  watchers.add(onChange)
  if (!stop) {
    const channel = supabase
      .channel('fils')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, threadsChanged)
      .subscribe()
    stop = () => void supabase.removeChannel(channel)
    threadsChanged()
  }
  return () => {
    watchers.delete(onChange)
    if (watchers.size) return
    stop?.()
    stop = null
    threads = null
  }
}

/** Les fils où quelqu'un a écrit, avec les non-lus ; se met à jour en direct. */
export function useThreads() {
  return useSyncExternalStore(watch, () => threads)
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
