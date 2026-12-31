import { useCallback, useState } from 'react'
import { supabase } from './supabase'

/** Appel d'une fonction de la base : occupé pendant l'appel, erreur à afficher, et vrai si tout s'est bien passé. */
export function useRpc() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const rpc = useCallback(async (fn: string, args: Record<string, unknown>): Promise<boolean> => {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) setError(error.message)
    return !error
  }, [])
  return { busy, error, setError, rpc }
}
