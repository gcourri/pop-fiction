import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'

/**
 * Un travail d'écoute rattaché à un audio (paroles calées, grille d'accords) : demandé d'ici, fait sur
 * GitHub en quelques minutes, partagé par le groupe, et corrigeable à la main.
 */
export interface AudioJob<T> { status: 'en_attente' | 'en_cours' | 'pret' | 'echec'; value: T | null; updated_at: string }
interface Kind { table: string; column: string; ask: string; save: string; param: string; askFailed: string; saveFailed: string }

const LIMIT = 45 * 60 * 1000

export function useAudioJob<T>(kind: Kind, versionId: string | null) {
  const [got, setGot] = useState<{ id: string; job: AudioJob<T> } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const waiting = useRef<{ id: string; value: T; timer: number } | null>(null)

  const load = useCallback(async (id: string) => {
    const { data, error } = await supabase.from(kind.table).select(`status, ${kind.column}, updated_at`).eq('version_id', id).maybeSingle()
    if (error || waiting.current?.id === id) return
    const row = data as unknown as Record<string, unknown> | null
    setGot({ id, job: row ? { status: row.status as AudioJob<T>['status'], value: row[kind.column] as T, updated_at: row.updated_at as string } : { status: 'pret', value: null, updated_at: '' } })
  }, [kind])
  const flush = useCallback(async () => {
    const w = waiting.current
    if (!w) return
    window.clearTimeout(w.timer)
    waiting.current = null
    const { error } = await supabase.rpc(kind.save, { p_version: w.id, [kind.param]: w.value })
    if (error) setError(kind.saveFailed)
  }, [kind])

  useEffect(() => {
    setError(null)
    if (versionId) void load(versionId)
    return () => void flush()
  }, [versionId, load, flush])

  const job = got && got.id === versionId ? got.job : null
  const pending = job?.status === 'en_attente' || job?.status === 'en_cours'
  useEffect(() => {
    if (!pending || !versionId) return
    const t = window.setInterval(() => void load(versionId), 10000)
    return () => window.clearInterval(t)
  }, [pending, versionId, load])

  async function request(args: Record<string, unknown> = {}) {
    if (!versionId) return
    setBusy(true)
    setError(null)
    await flush()
    const { data, error } = await supabase.rpc(kind.ask, { p_version: versionId, ...args })
    setBusy(false)
    if (error) return setError(kind.askFailed)
    if (data === 'sans_lancement') setError('En attente : le lancement automatique n’est pas encore réglé.')
    void load(versionId)
  }
  /** Correction à la main, envoyée après un court instant : on en fait souvent plusieurs à la suite. */
  function save(value: T) {
    if (!versionId) return
    setError(null)
    if (waiting.current) window.clearTimeout(waiting.current.timer)
    waiting.current = { id: versionId, value, timer: window.setTimeout(() => void flush(), 900) }
    setGot({ id: versionId, job: { status: 'pret', value, updated_at: new Date().toISOString() } })
  }
  const lost = pending && Date.now() - new Date(job!.updated_at).getTime() > LIMIT
  return { job, pending, lost, busy, error, request, save }
}
