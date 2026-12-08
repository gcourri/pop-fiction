import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { PROGRESS_LABEL, type Progress } from '../../lib/types'
import { Avatar } from '../ui'

interface Row { member_id: string; part: string | null; progress: Progress; profiles: { display_name: string; avatar_url: string | null; instruments: string; active: boolean } }

const NEXT: Record<Progress, Progress> = { a_apprendre: 'en_cours', en_cours: 'pret', pret: 'a_apprendre' }
const DOT: Record<Progress, string> = { a_apprendre: 'bg-gray-300', en_cours: 'bg-amber-500', pret: 'bg-green-600' }

/** Qui joue le morceau et où en est chacun. Chacun change sa progression tant que le morceau est « à travailler ». */
export default function Players({ songId, meId, editable }: { songId: string; meId: string; editable: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null)

  useEffect(() => {
    supabase
      .from('song_members')
      .select('member_id, part, progress, profiles(display_name, avatar_url, instruments, active)')
      .eq('song_id', songId)
      .then(({ data }) => setRows(((data ?? []) as unknown as Row[]).filter((r) => r.profiles.active).sort((a, b) => a.profiles.display_name.localeCompare(b.profiles.display_name))))
  }, [songId])

  async function bump(r: Row) {
    const progress = NEXT[r.progress]
    setRows((list) => list?.map((x) => (x.member_id === r.member_id ? { ...x, progress } : x)) ?? null)
    await supabase.from('song_members').update({ progress }).eq('song_id', songId).eq('member_id', meId)
  }

  if (!rows || rows.length === 0) return null
  return (
    <section>
      <h2 className="mb-2 text-lg font-semibold">Qui joue</h2>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => {
          const mine = r.member_id === meId && editable
          return (
            <li key={r.member_id} className="flex min-h-14 items-center gap-3 rounded-xl border border-line bg-card px-3 py-2">
              <Avatar name={r.profiles.display_name} url={r.profiles.avatar_url} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{r.profiles.display_name}</span>
                <span className="text-sm text-muted">{r.part || r.profiles.instruments}</span>
              </span>
              {mine ? (
                <button onClick={() => bump(r)} className="flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-line px-3 hover:bg-accent-soft" aria-label={`Ma progression : ${PROGRESS_LABEL[r.progress]}. Toucher pour changer.`}>
                  <span className={`h-3 w-3 rounded-full ${DOT[r.progress]}`} />
                  {PROGRESS_LABEL[r.progress]}
                </button>
              ) : (
                <span className="flex shrink-0 items-center gap-2 text-muted">
                  <span className={`h-3 w-3 rounded-full ${DOT[r.progress]}`} />
                  {PROGRESS_LABEL[r.progress]}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
