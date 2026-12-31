import { Pause, Play, Plus, Share2, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { removeAudio, uploadAudio } from '../lib/audio'
import { useAuth, useMe } from '../lib/auth'
import { usePlayer } from '../lib/player'
import { type QueueItem } from '../lib/queue'
import { supabase } from '../lib/supabase'
import type { ConcertAudio } from '../lib/types'
import PublicSwitch from './PublicSwitch'
import { Notice } from './ui'

/** Enregistrements audio d'un concert passé : écouter, ajouter (tout membre), partager (admin). */
export default function Recordings({ concert, list, onChange }: { concert: { id: string; title: string }; list: ConcertAudio[]; onChange: () => void }) {
  const { isAdmin } = useAuth()
  const me = useMe()
  const p = usePlayer()
  const [adding, setAdding] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const items = list.map((a): QueueItem => ({ key: `concert:${a.id}`, songId: '', title: a.title, artist: concert.title, label: '', source: { path: a.path, bucket: 'recordings' }, tone: null }))
  function play(i: number) {
    if (p.current?.key === items[i]!.key) p.toggle()
    else p.playQueue(items, i)
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!file) return setError('Choisis un fichier.')
    setBusy(true)
    setError(null)
    const up = await uploadAudio(concert.id, file, 'recordings')
    if (up.error) {
      setBusy(false)
      return setError(up.error)
    }
    const { error } = await supabase.from('concert_audio').insert({ concert_id: concert.id, title: title.trim() || file.name.replace(/\.[^.]+$/, '').slice(0, 200), path: up.path, added_by: me.id })
    setBusy(false)
    if (error) {
      await removeAudio([up.path!], 'recordings')
      return setError('Ajout impossible. Réessaie.')
    }
    setFile(null)
    setTitle('')
    setAdding(false)
    onChange()
  }
  async function togglePublic(a: ConcertAudio) {
    setBusy(true)
    const { error } = await supabase.from('concert_audio').update({ is_public: !a.is_public }).eq('id', a.id)
    setBusy(false)
    setError(error ? 'Modification impossible.' : null)
    onChange()
  }
  async function remove(a: ConcertAudio) {
    if (!confirm(`Supprimer « ${a.title} » ?`)) return
    const { error } = await supabase.from('concert_audio').delete().eq('id', a.id)
    if (error) return setError('Suppression impossible.')
    await removeAudio([a.path], 'recordings')
    onChange()
  }
  async function share(a: ConcertAudio) {
    const url = `${window.location.origin}${window.location.pathname}#/videos?son=${a.id}`
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) return void navigator.share({ title: `${a.title} · Pop Fiction`, url }).catch(() => {})
    try {
      await navigator.clipboard.writeText(url)
      setCopied(a.id)
      window.setTimeout(() => setCopied(null), 2500)
    } catch {
      window.prompt('Lien à copier', url)
    }
  }

  const icon = 'ov flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted hover:text-ink'
  return (
    <section aria-label="Enregistrements">
      {list.length > 0 && (
        <ul className="flex flex-col divide-y divide-line">
          {list.map((a, i) => {
            const on = p.current?.key === items[i]!.key
            return (
              <li key={a.id} className="flex min-h-11 items-center gap-2 py-1">
                <button onClick={() => play(i)} className={`ov flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${on ? 'bg-ink text-paper' : 'bg-box text-ink'}`} aria-label={`${on && p.playing ? 'Pause' : 'Écouter'} ${a.title}`}>
                  {on && p.playing ? <Pause className="h-3 w-3 fill-current" strokeWidth={0} aria-hidden /> : <Play className="ml-0.5 h-3 w-3 fill-current" strokeWidth={0} aria-hidden />}
                </button>
                <span className="min-w-0 flex-1 truncate text-sm">{copied === a.id ? 'Lien copié' : a.title}</span>
                {isAdmin ? <PublicSwitch on={a.is_public} busy={busy} onToggle={() => togglePublic(a)} /> : a.is_public && <span className="text-xs text-green-300">Public</span>}
                {a.is_public && <button onClick={() => share(a)} className={icon} aria-label={`Partager ${a.title}`} title="Partager le lien"><Share2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden /></button>}
                {(isAdmin || a.added_by === me.id) && <button onClick={() => remove(a)} className={icon} aria-label={`Supprimer ${a.title}`} title="Supprimer"><Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden /></button>}
              </li>
            )
          })}
        </ul>
      )}
      {error && <div className="my-2"><Notice kind="error">{error}</Notice></div>}
      {adding ? (
        <form onSubmit={add} className="reveal mt-2 flex flex-col gap-2 rounded-xl border border-line p-3">
          <input type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac" required aria-label="Fichier audio" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm file:mr-3 file:min-h-8 file:rounded-sm file:border file:border-line file:bg-ink/[0.06] file:px-3 file:text-ink" />
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Titre (sinon le nom du fichier)" aria-label="Titre" className="min-h-9 rounded-sm border border-line bg-field px-3 text-base" />
          <p className="text-xs text-muted">50 Mo au plus. Réservé au groupe tant que l’admin ne le passe pas en « Public ».</p>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="min-h-9 rounded-sm bg-outline px-3.5 text-sm font-medium text-paper disabled:opacity-60">{busy ? 'Envoi…' : 'Ajouter'}</button>
            <button type="button" onClick={() => { setAdding(false); setError(null) }} className="min-h-9 px-2 text-sm text-muted hl">Annuler</button>
          </div>
        </form>
      ) : (
        <button onClick={() => setAdding(true)} className="mt-1 inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-accent-dark hl"><Plus className="h-4 w-4" strokeWidth={2} aria-hidden /> Enregistrement audio</button>
      )}
    </section>
  )
}
