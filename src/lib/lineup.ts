import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { instrument, mainInstrument, type Instrument } from './instruments'

interface Member { id: string; display_name: string; active: boolean; instruments?: string | null }
export type Lineup = Map<Instrument, string[]>

/**
 * Qui joue quoi sur un morceau, hors chant (voir lib/singers.ts). Sans rien d'enregistré, chacun est
 * à son instrument principal ; « part » ne garde que les exceptions.
 */
export function useLineup(songId: string | undefined, members: Member[]) {
  const [rows, setRows] = useState<Map<string, string | null> | null>(null)
  const load = useCallback(async () => {
    if (!songId) return
    const { data } = await supabase.from('song_members').select('member_id, part').eq('song_id', songId)
    setRows(new Map(((data ?? []) as { member_id: string; part: string | null }[]).map((r) => [r.member_id, r.part])))
  }, [songId])
  useEffect(() => {
    setRows(null)
    load()
  }, [load])

  const active = members.filter((m) => m.active)
  const own = (m: Member) => mainInstrument(m.instruments)
  const plays = (m: Member): Instrument | null => {
    if (rows?.size && !rows.has(m.id)) return null
    const part = rows?.get(m.id)
    const k = part ? mainInstrument(part) : own(m)
    return k === 'voix' ? null : k
  }
  const lineup: Lineup | null = rows && new Map()
  if (lineup) for (const m of active) {
    const k = plays(m)
    if (k) lineup.set(k, [...(lineup.get(k) ?? []), m.id])
  }

  /** Met ce membre à cet instrument, ou l'enlève s'il y était déjà (admin). Rend faux si c'est refusé. */
  async function toggle(id: string, k: Instrument) {
    const m = active.find((x) => x.id === id)
    if (!m || !songId || !rows) return true
    const before = rows
    // Première modification : on enregistre d'abord la formation proposée.
    const next = new Map(rows.size ? rows : active.map((x) => [x.id, null] as [string, string | null]))
    if (plays(m) !== k) next.set(id, own(m) === k ? null : instrument(k).label)
    else if (own(m) === 'voix') next.set(id, null)
    else next.delete(id)
    setRows(next)
    const put = [...next].filter(([x, p]) => !before.has(x) || before.get(x) !== p).map(([member_id, part]) => ({ song_id: songId, member_id, part }))
    const up = put.length ? await supabase.from('song_members').upsert(put, { onConflict: 'song_id,member_id' }) : { error: null }
    const del = !up.error && before.has(id) && !next.has(id) ? await supabase.from('song_members').delete().eq('song_id', songId).eq('member_id', id) : { error: null }
    if (!up.error && !del.error) return true
    load()
    return false
  }
  return { lineup, toggle }
}
