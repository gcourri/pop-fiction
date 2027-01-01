import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export interface Band {
  id: string
  name: string
}

/** Affiché en attendant la réponse, et si elle n'arrive pas. */
const DEFAULT: Band = { id: '', name: 'Pop Fiction' }
const KEY = 'offbit:groupe'

/** Les groupes de la personne, et celui qu'elle regarde.
 *  ATTENTION : les données (morceaux, votes, concerts…) ne sont pas encore séparées par groupe dans la base.
 *  Ne pas ajouter un deuxième groupe dans « bands » avant que ce soit fait. */
export function useBands() {
  const [bands, setBands] = useState<Band[]>([DEFAULT])
  const [chosen, setChosen] = useState(() => {
    try {
      return localStorage.getItem(KEY)
    } catch {
      return null
    }
  })

  useEffect(() => {
    let here = true
    supabase.from('bands').select('id, name').order('created_at').then(({ data }) => {
      if (here && data?.length) setBands(data)
    })
    return () => {
      here = false
    }
  }, [])

  const choose = (id: string) => {
    setChosen(id)
    try {
      localStorage.setItem(KEY, id)
    } catch {
      /* navigation privée */
    }
  }
  return { bands, band: bands.find((b) => b.id === chosen) ?? bands[0], choose }
}
