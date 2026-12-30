import { useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { mainInstrument } from './instruments'
import { colorMap, memberLabels, type MemberColor } from './members'

type M = MemberColor & { active: boolean }

let cache: Promise<M[]> | null = null
const listeners = new Set<() => void>()

/** Couleur et initiales de chaque membre, identiques sur tout le site. */
export function lookFor(list: M[]) {
  const colors = colorMap(list)
  const labels = memberLabels(list)
  const mains = new Map(list.map((m) => [m.id, mainInstrument(m.instruments)]))
  const names = new Map(list.map((m) => [m.id, m.display_name]))
  return { color: (id: string) => colors.get(id), label: (id: string) => labels.get(id), name: (id: string) => names.get(id), main: (id: string) => mains.get(id) }
}

/** Tous les membres, anciens compris. */
export function useMembers() {
  const [list, setList] = useState<M[]>([])
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1)
    listeners.add(bump)
    return () => { listeners.delete(bump) }
  }, [])
  useEffect(() => {
    cache ??= Promise.resolve(supabase.from('profiles').select('id, display_name, active, instruments, dot_label')).then((r) => {
      const list = (r.data as M[] | null) ?? []
      // Liste vide (pas encore connecté) : on ne la garde pas, on redemandera.
      if (!list.length) cache = null
      return list
    })
    cache.then(setList)
  }, [version])
  return list
}

export function useMemberLook() {
  const list = useMembers()
  return useMemo(() => lookFor(list), [list])
}

/** À appeler quand la liste des membres change (ajout, renommage…). */
export function resetMemberLook() {
  cache = null
  listeners.forEach((f) => f())
}
