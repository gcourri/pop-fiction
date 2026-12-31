import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

/** Qui chante sur ces morceaux ; toggle ajoute ou retire quelqu'un (tout membre peut le faire). */
export function useSingers(songIds: string[]) {
  const [map, setMap] = useState<Map<string, string[]> | null>(null)
  const [failed, setFailed] = useState(false)
  const key = songIds.join(',')
  const load = useCallback(async () => {
    const ids = key ? key.split(',') : []
    const { data } = ids.length ? await supabase.from('song_singers').select('song_id, member_id').in('song_id', ids).order('created_at') : { data: [] }
    const m = new Map<string, string[]>()
    for (const r of (data ?? []) as { song_id: string; member_id: string }[]) m.set(r.song_id, [...(m.get(r.song_id) ?? []), r.member_id])
    setMap(m)
  }, [key])
  useEffect(() => {
    load()
  }, [load])

  async function toggle(songId: string, memberId: string) {
    const cur = map?.get(songId) ?? []
    const on = cur.includes(memberId)
    setMap(new Map(map).set(songId, on ? cur.filter((x) => x !== memberId) : [...cur, memberId]))
    const { error } = on
      ? await supabase.from('song_singers').delete().eq('song_id', songId).eq('member_id', memberId)
      : await supabase.from('song_singers').insert({ song_id: songId, member_id: memberId })
    setFailed(Boolean(error))
    if (error) load()
  }
  return { singers: map, toggle, failed }
}
