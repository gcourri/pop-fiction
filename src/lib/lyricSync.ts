import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import type { TimedLine } from './lyrics'

/** Quand chaque phrase est chantée dans un audio. Partagé : le calage de l'un sert à tous. */
export interface LyricSync { status: 'en_attente' | 'en_cours' | 'pret' | 'echec'; lines: TimedLine[]; updated_at: string }
const NONE: LyricSync = { status: 'pret', lines: [], updated_at: '' }

export function useLyricSync(versionId: string | null) {
  const [got, setGot] = useState<{ id: string; sync: LyricSync } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const waiting = useRef<{ id: string; lines: TimedLine[]; timer: number } | null>(null)

  const load = useCallback(async (id: string) => {
    const { data, error } = await supabase.from('lyric_syncs').select('status, lines, updated_at').eq('version_id', id).maybeSingle()
    if (error || waiting.current?.id === id) return
    setGot({ id, sync: (data as LyricSync | null) ?? NONE })
  }, [])
  const flush = useCallback(async () => {
    const w = waiting.current
    if (!w) return
    window.clearTimeout(w.timer)
    waiting.current = null
    const { error } = await supabase.rpc('save_lyrics', { p_version: w.id, p_lines: w.lines })
    if (error) setError('Le calage n’a pas été enregistré. Vérifie ta connexion.')
  }, [])

  useEffect(() => {
    setError(null)
    if (versionId) void load(versionId)
    return () => void flush()
  }, [versionId, load, flush])

  const sync = got && got.id === versionId ? got.sync : null
  const pending = sync?.status === 'en_attente' || sync?.status === 'en_cours'
  useEffect(() => {
    if (!pending || !versionId) return
    const t = window.setInterval(() => void load(versionId), 10000)
    return () => window.clearInterval(t)
  }, [pending, versionId, load])

  /** Calage automatique : le travail se fait sur GitHub, en quelques minutes. */
  async function request(lines: string[]) {
    if (!versionId) return
    setBusy(true)
    setError(null)
    await flush()
    const { data, error } = await supabase.rpc('request_lyrics', { p_version: versionId, p_lines: lines })
    setBusy(false)
    if (error) return setError('Impossible de lancer le calage.')
    if (data === 'sans_lancement') setError('En attente : le lancement automatique n’est pas encore réglé.')
    void load(versionId)
  }
  /** Calage à la main, envoyé après un court instant : on marque plusieurs phrases à la suite. */
  function save(lines: TimedLine[]) {
    if (!versionId) return
    setError(null)
    if (waiting.current) window.clearTimeout(waiting.current.timer)
    waiting.current = { id: versionId, lines, timer: window.setTimeout(() => void flush(), 900) }
    setGot({ id: versionId, sync: { status: 'pret', lines, updated_at: new Date().toISOString() } })
  }
  const lost = pending && Date.now() - new Date(sync!.updated_at).getTime() > 45 * 60 * 1000
  return { sync, pending, lost, busy, error, request, save }
}
