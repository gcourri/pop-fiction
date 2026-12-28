import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Notice, PageTitle, Spinner } from '../../components/ui'

type Key = 'chat_general' | 'chat_songs'
const ITEMS: { key: Key; title: string; text: string }[] = [
  { key: 'chat_general', title: 'Discussion générale', text: 'Un fil pour tout le groupe, en haut de l’onglet Discussions.' },
  { key: 'chat_songs', title: 'Discussion par morceau', text: 'Un fil dans la fiche de chaque morceau.' },
]

/** Activer ou couper les discussions (celle des répétitions reste toujours là). */
export default function AdminDiscussions() {
  const [s, setS] = useState<Record<Key, boolean> | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase.from('settings').select('chat_general, chat_songs').eq('id', 1).single().then(({ data }) => setS((data as Record<Key, boolean> | null) ?? { chat_general: true, chat_songs: true }))
  }, [])

  async function toggle(k: Key) {
    if (!s) return
    const next = { ...s, [k]: !s[k] }
    setS(next)
    setError(null)
    const { data, error } = await supabase.from('settings').update({ [k]: next[k] }).eq('id', 1).select('id')
    if (error || !data?.length) {
      setS(s)
      setError('Enregistrement impossible.')
    }
  }

  if (!s) return <Spinner />
  return (
    <div>
      <PageTitle>Discussions</PageTitle>
      <ul className="flex flex-col">
        <li className="flex min-h-16 items-center gap-3 border-b border-line py-2.5">
          <span className="min-w-0 flex-1">
            <span className="block font-medium">Discussion des répétitions</span>
            <span className="text-sm text-muted">Toujours active : c’est là qu’on propose des morceaux pour le programme.</span>
          </span>
          <span className="text-xs text-muted">Toujours</span>
        </li>
        {ITEMS.map((i) => (
          <li key={i.key} className="flex min-h-16 items-center gap-3 border-b border-line py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{i.title}</span>
              <span className="text-sm text-muted">{i.text}</span>
            </span>
            <button role="switch" aria-checked={s[i.key]} aria-label={i.title} onClick={() => toggle(i.key)} className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-500 ${s[i.key] ? 'bg-outline' : 'bg-white/15'}`}>
              <span className={`absolute top-1 h-5 w-5 rounded-full bg-paper transition-all duration-500 ${s[i.key] ? 'left-6' : 'left-1'}`} />
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">Couper une discussion la cache sans effacer les messages.</p>
      {error && <div className="mt-3"><Notice kind="error">{error}</Notice></div>}
    </div>
  )
}
