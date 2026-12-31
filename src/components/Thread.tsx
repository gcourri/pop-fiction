import { MoreHorizontal, Send } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth, useMe } from '../lib/auth'
import { useMemberLook } from '../lib/memberLook'
import { threadKey, threadsChanged, when, type ChatMessage, type ThreadKind } from '../lib/chat'
import type { SongStatus } from '../lib/types'
import MemberDot from './MemberDot'
import { Notice, Spinner } from './ui'

interface Candidate { id: string; title: string; artist: string; status: SongStatus }

/**
 * Une discussion : les messages d'un fil (général, une répétition ou un morceau),
 * en direct, avec le champ pour écrire. Dans une répétition, on peut aussi proposer
 * un morceau pour le programme.
 */
export default function Thread({ kind, target, programme, onProgramChange, compact = false, draft = '' }: {
  kind: ThreadKind
  target: string | null
  /** Morceaux déjà au programme de la répétition (pour les propositions). */
  programme?: Set<string>
  onProgramChange?: () => void
  compact?: boolean
  /** Début de message déjà écrit. */
  draft?: string
}) {
  const key = threadKey(kind, target)
  const { isAdmin, can } = useAuth()
  const canProgram = can('repetitions')
  const me = useMe()
  const look = useMemberLook()
  const [messages, setMessages] = useState<ChatMessage[] | null>(null)
  const [body, setBody] = useState(draft)
  const [suggest, setSuggest] = useState(false)
  const [song, setSong] = useState('')
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [menu, setMenu] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('messages')
      .select('id, thread_key, author_id, body, suggest_song_id, suggestion, system, edited_at, created_at, songs!suggest_song_id(id, title, artist)')
      .eq('thread_key', key)
      .order('created_at')
    setMessages((data ?? []) as unknown as ChatMessage[])
    await supabase.rpc('mark_thread_read', { p_key: key })
    threadsChanged()
  }, [key])

  useEffect(() => {
    load()
    const channel = supabase
      .channel(`fil-${key}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `thread_key=eq.${key}` }, () => load())
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [key, load])

  useEffect(() => {
    if (!compact) end.current?.scrollIntoView({ block: 'end' })
  }, [messages?.length, compact])

  useEffect(() => {
    if (!suggest || candidates.length) return
    supabase.from('songs').select('id, title, artist, status').in('status', ['au_travail', 'valide', 'archive']).order('title').then(({ data }) => setCandidates((data ?? []) as Candidate[]))
  }, [suggest, candidates.length])

  async function rpc(fn: string, args: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) {
      setError(error.message)
      return false
    }
    return true
  }

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!body.trim() && !song) return
    if (await rpc('post_message', { p_kind: kind, p_target: target, p_body: body, p_suggest: song || null })) {
      setBody('')
      setSong('')
      setSuggest(false)
      load()
    }
  }
  async function saveEdit(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    if (await rpc('edit_message', { p_message: editing.id, p_body: editing.body })) {
      setEditing(null)
      load()
    }
  }
  async function remove(m: ChatMessage) {
    setMenu(null)
    if (!confirm('Supprimer ce message ?')) return
    setError(null)
    const { error } = await supabase.from('messages').delete().eq('id', m.id)
    if (error) return setError('Suppression impossible.')
    load()
  }
  async function answer(m: ChatMessage, accept: boolean) {
    if (await rpc('answer_message_suggestion', { p_message: m.id, p_accept: accept })) {
      load()
      onProgramChange?.()
    }
  }

  if (!messages) return <Spinner />
  const open = candidates.filter((c) => !programme?.has(c.id))

  return (
    <div className="flex flex-col">
      {messages.length === 0 ? (
        <p className="px-0.5 py-2 text-sm text-muted">Pas encore de message.</p>
      ) : (
        <ul className="flex flex-col gap-2 py-1">
          {messages.map((m) => {
            if (m.system) {
              return (
                <li key={m.id} className="my-0.5 border-y border-dashed border-line py-1 text-center text-xs text-muted">
                  {m.body} · {when(m.created_at)}
                </li>
              )
            }
            const mine = m.author_id === me.id
            const canDelete = mine || isAdmin
            return (
              <li key={m.id} className={`flex max-w-[92%] items-end gap-2 ${mine ? 'self-end' : ''}`}>
                {!mine && (
                  <span className="pb-0.5">
                    {m.author_id ? <MemberDot name={look.name(m.author_id) ?? 'Ancien membre'} label={look.label(m.author_id) ?? '?'} color={look.color(m.author_id)} size={24} /> : <span className="inline-block w-6" />}
                  </span>
                )}
                <div className={`relative min-w-0 rounded-md border px-2.5 py-1.5 ${mine ? 'border-outline/20 bg-outline/[0.08]' : 'border-line bg-ink/[0.03]'}`}>
                  {m.suggest_song_id && m.songs && (
                    <p className="border-l-2 border-muted/60 pl-2 text-sm">
                      Propose <b className="font-medium">{m.songs.title}</b>
                      {m.suggestion === 'acceptee' && <span className="ml-1.5 text-xs text-outline">· au programme</span>}
                      {m.suggestion === 'refusee' && <span className="ml-1.5 text-xs text-muted">· pas cette fois</span>}
                    </p>
                  )}
                  {editing?.id === m.id ? (
                    <form onSubmit={saveEdit} className="flex flex-col gap-1.5">
                      <textarea value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} maxLength={2000} rows={2} autoFocus aria-label="Modifier le message" className="w-64 max-w-full rounded-sm border border-line bg-field px-2 py-1.5 text-base" />
                      <span className="flex gap-2">
                        <button type="submit" disabled={busy} className="min-h-8 rounded-sm bg-outline px-3 text-xs font-medium text-paper">Enregistrer</button>
                        <button type="button" onClick={() => setEditing(null)} className="min-h-8 px-2 text-xs text-muted">Annuler</button>
                      </span>
                    </form>
                  ) : (
                    m.body && <p className="whitespace-pre-line text-sm text-ink/90">{m.body}</p>
                  )}
                  <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted">
                    {when(m.created_at)}
                    {m.edited_at && ' · modifié'}
                    {canDelete && editing?.id !== m.id && (
                      <button onClick={() => setMenu(menu === m.id ? null : m.id)} className="-my-1 ml-1 flex h-6 w-7 items-center justify-center rounded-sm hover:bg-ink/10" aria-label="Options du message" aria-expanded={menu === m.id}>
                        <MoreHorizontal className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    )}
                  </p>
                  {menu === m.id && (
                    <span className="reveal mt-1 flex gap-1">
                      {mine && <button onClick={() => { setMenu(null); setEditing({ id: m.id, body: m.body }) }} className="min-h-8 rounded-sm bg-ink/[0.06] px-2.5 text-xs">Modifier</button>}
                      <button onClick={() => remove(m)} className="min-h-8 rounded-sm bg-ink/[0.06] px-2.5 text-xs text-red-300">Supprimer</button>
                    </span>
                  )}
                  {canProgram && m.suggestion === 'en_attente' && (
                    <span className="mt-1.5 flex gap-1.5">
                      <button disabled={busy} onClick={() => answer(m, true)} className="min-h-8 rounded-sm bg-outline px-2.5 text-xs font-medium text-paper disabled:opacity-60">Ajouter au programme</button>
                      <button disabled={busy} onClick={() => answer(m, false)} className="min-h-8 rounded-sm bg-ink/[0.06] px-2.5 text-xs disabled:opacity-60">Pas cette fois</button>
                    </span>
                  )}
                  {!canProgram && m.suggestion === 'en_attente' && <p className="mt-1 text-xs text-muted">En attente de la réponse de l’admin</p>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <div ref={end} />
      {error && <div className="mt-2"><Notice kind="error">{error}</Notice></div>}
      <form onSubmit={send} className="mt-2 flex flex-col gap-2">
        {suggest && (
          <select value={song} onChange={(e) => setSong(e.target.value)} aria-label="Morceau à proposer" className="min-h-10 w-full rounded-sm border border-line bg-field px-2 text-base">
            <option value="">Choisir un morceau à proposer…</option>
            {open.map((c) => (
              <option key={c.id} value={c.id}>{c.title}{c.artist ? ` · ${c.artist}` : ''}{c.status === 'archive' ? ' (archivé)' : c.status === 'valide' ? ' (classement)' : ''}</option>
            ))}
          </select>
        )}
        <div className="flex items-end gap-2">
          <textarea
            rows={1}
            autoFocus={Boolean(draft)}
            onFocus={(e) => draft && e.target.value === draft && e.target.setSelectionRange(draft.length, draft.length)}
            maxLength={2000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={suggest ? 'Pourquoi ce morceau ? (facultatif)' : 'Écrire…'}
            aria-label="Message"
            className="min-h-10 flex-1 resize-y rounded-sm border border-line bg-field px-3 py-2 text-base focus:border-outline"
          />
          <button type="submit" disabled={busy || (!body.trim() && !song)} className="ov flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-outline text-paper disabled:opacity-40" aria-label="Envoyer">
            <Send className="h-4 w-4" strokeWidth={2} aria-hidden />
          </button>
        </div>
        {kind === 'repetition' && (
          <button type="button" onClick={() => { setSuggest(!suggest); setSong('') }} className="min-h-8 self-start text-sm font-medium text-accent-dark hl">
            {suggest ? 'Annuler la proposition' : '+ Proposer un morceau pour cette répétition'}
          </button>
        )}
      </form>
    </div>
  )
}
