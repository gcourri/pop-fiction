import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { initials } from '../../lib/format'
import { colorMap, memberLabels } from '../../lib/members'

interface Member { id: string; display_name: string; active: boolean }

/** Qui joue : une pastille de couleur par membre, le nom apparaît au survol ou au toucher. L'admin touche pour ajouter/retirer. */
export default function Players({ songId, members }: { songId: string; members: Member[] }) {
  const { isAdmin } = useAuth()
  const [ids, setIds] = useState<Set<string> | null>(null)

  useEffect(() => {
    supabase
      .from('song_members')
      .select('member_id')
      .eq('song_id', songId)
      .then(({ data }) => setIds(new Set(((data ?? []) as { member_id: string }[]).map((r) => r.member_id))))
  }, [songId])

  const active = members.filter((m) => m.active)
  const colors = colorMap(active)
  const labels = memberLabels(active)
  if (!ids) return null
  const shown = isAdmin ? active : active.filter((m) => ids.has(m.id))
  if (shown.length === 0) return null

  async function toggle(m: Member) {
    const on = !ids!.has(m.id)
    const next = new Set(ids)
    if (on) next.add(m.id)
    else next.delete(m.id)
    setIds(next)
    const { error } = on
      ? await supabase.from('song_members').insert({ song_id: songId, member_id: m.id })
      : await supabase.from('song_members').delete().eq('song_id', songId).eq('member_id', m.id)
    if (error) setIds(ids)
  }

  return (
    <section className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <h2 className="text-sm font-semibold text-muted">Qui joue</h2>
      <ul className="flex flex-wrap gap-1.5">
        {shown.map((m) => {
          const on = ids.has(m.id)
          const color = colors.get(m.id)
          const dot = (
            <>
              <span
                className="flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-bold"
                style={on ? { background: color, borderColor: color, color: 'white' } : { borderColor: color, color, opacity: 0.45 }}
              >
                {labels.get(m.id) ?? initials(m.display_name)}
              </span>
              <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink px-2.5 py-1 text-xs font-semibold text-paper opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100">
                {m.display_name}
              </span>
            </>
          )
          return (
            <li key={m.id}>
              {isAdmin ? (
                <button onClick={() => toggle(m)} className="group relative block" aria-pressed={on} aria-label={`${m.display_name} : ${on ? 'joue' : 'ne joue pas'}. Toucher pour changer.`}>
                  {dot}
                </button>
              ) : (
                <span tabIndex={0} className="group relative block outline-none" aria-label={m.display_name}>
                  {dot}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
