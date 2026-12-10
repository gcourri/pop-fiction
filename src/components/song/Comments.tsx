import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth, useMe } from '../../lib/auth'
import { formatDate } from '../../lib/format'
import { Avatar, Button, Notice } from '../ui'

interface Row { id: string; author_id: string | null; body: string; created_at: string }

export default function Comments({ songId, names, onCount }: { songId: string; names: Map<string, string>; onCount?: (n: number) => void }) {
  const me = useMe()
  const { isAdmin } = useAuth()
  const [rows, setRows] = useState<Row[]>([])
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('comments').select('id, author_id, body, created_at').eq('song_id', songId).order('created_at')
    setRows((data as Row[]) ?? [])
    onCount?.((data ?? []).length)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songId])
  useEffect(() => {
    load()
  }, [load])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!body.trim()) return
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('comments').insert({ song_id: songId, author_id: me.id, body: body.trim() })
    setBusy(false)
    if (error) return setError('Envoi impossible.')
    setBody('')
    load()
  }

  async function remove(r: Row) {
    if (!confirm('Supprimer ce commentaire ?')) return
    await supabase.from('comments').delete().eq('id', r.id)
    load()
  }

  return (
    <section>
      {rows.length > 0 && (
        <ul className="mb-3 flex flex-col gap-2">
          {rows.map((r) => {
            const name = (r.author_id && names.get(r.author_id)) || 'Ancien membre'
            return (
              <li key={r.id} className="flex gap-3 rounded-xl border border-line bg-card px-3 py-2">
                <Avatar id={r.author_id ?? undefined} name={name} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-muted">
                    <span className="font-semibold text-ink">{name}</span> · {formatDate(r.created_at, { day: 'numeric', month: 'short' })}
                  </p>
                  <p className="whitespace-pre-line break-words">{r.body}</p>
                  {(r.author_id === me.id || isAdmin) && (
                    <button onClick={() => remove(r)} className="min-h-11 text-sm text-red-400 hover:underline">Supprimer</button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <form onSubmit={submit} className="flex flex-col gap-2">
        <textarea
          rows={2}
          maxLength={4000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Une remarque, une idée d’arrangement…"
          aria-label="Nouveau commentaire"
          className="w-full rounded-xl border border-line bg-field px-3 py-2 text-base"
        />
        {error && <Notice kind="error">{error}</Notice>}
        <div><Button type="submit" variant="secondary" disabled={busy || !body.trim()}>Commenter</Button></div>
      </form>
    </section>
  )
}
