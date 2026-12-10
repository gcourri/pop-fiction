import { useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { colorMap, memberLabels, type MemberColor } from './members'

type M = MemberColor & { active: boolean }

let cache: Promise<M[]> | null = null

/** Couleur et initiales de chaque membre, identiques sur tout le site. */
export function lookFor(list: M[]) {
  const colors = colorMap(list.filter((m) => m.active))
  const labels = memberLabels(list)
  return { color: (id: string) => colors.get(id), label: (id: string) => labels.get(id) }
}

export function useMemberLook() {
  const [list, setList] = useState<M[]>([])
  useEffect(() => {
    cache ??= Promise.resolve(supabase.from('profiles').select('id, display_name, active')).then((r) => (r.data as M[] | null) ?? [])
    cache.then(setList)
  }, [])
  return useMemo(() => lookFor(list), [list])
}

/** À appeler quand la liste des membres change (ajout, renommage…). */
export function resetMemberLook() {
  cache = null
}
