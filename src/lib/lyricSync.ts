import { useMemo } from 'react'
import { useAudioJob } from './audioJob'
import type { TimedLine } from './lyrics'

const KIND = { table: 'lyric_syncs', column: 'lines', ask: 'request_lyrics', save: 'save_lyrics', param: 'p_lines', askFailed: 'Impossible de lancer le calage.', saveFailed: 'Le calage n’a pas été enregistré. Vérifie ta connexion.' }

/** Quand chaque phrase est chantée dans un audio. */
export function useLyricSync(versionId: string | null) {
  const { job, request, ...rest } = useAudioJob<TimedLine[]>(KIND, versionId)
  const sync = useMemo(() => job && { status: job.status, lines: job.value ?? [] }, [job])
  return { ...rest, sync, request: (lines: string[]) => request({ p_lines: lines }) }
}
