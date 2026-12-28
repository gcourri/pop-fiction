import { supabase } from './supabase'
import { RATE, type AutoSync } from './autoSync'
import type { QueueItem } from './player'
import type { TabFile } from './tab'

/** Lit le MP3 et cale la tablature dessus. Null : rien à comparer. Lève une erreur si le MP3 est illisible. */
export async function runAutoSync(item: QueueItem, file: TabFile, signal: AbortSignal): Promise<AutoSync | null> {
  let url = item.source.url
  if (item.source.path) {
    const { data, error } = await supabase.storage.from('audio').createSignedUrl(item.source.path, 3600)
    if (error || !data?.signedUrl) throw new Error('introuvable')
    url = data.signedUrl
  }
  const bytes = await (await fetch(url!, { signal })).arrayBuffer()
  // Décodé directement à basse fréquence : bien assez pour reconnaître les notes, et léger en mémoire.
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes)
  const pcm = new Float32Array(audio.length)
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const x = audio.getChannelData(c)
    for (let i = 0; i < pcm.length; i++) pcm[i]! += x[i]! / audio.numberOfChannels
  }
  signal.throwIfAborted()
  const worker = new Worker(new URL('./autoSync.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<AutoSync | null>) => resolve(e.data)
      worker.onerror = () => reject(new Error('calcul'))
      signal.addEventListener('abort', () => reject(signal.reason))
      worker.postMessage({ pcm, notes: file.notes, starts: file.bars.map((b) => b.start), end: file.end }, [pcm.buffer])
    })
  } finally {
    worker.terminate()
  }
}

/** Assez ressemblant pour s'y fier. Mesuré sur de vrais enregistrements : bon morceau ≥ 0,34, mauvais ≤ 0,33. */
export function verdict(r: AutoSync): 'ok' | 'verifier' | 'rate' {
  const share = r.doubtful.length / (r.times.length - 1)
  if (r.score < 0.27 || share > 0.3) return 'rate'
  return r.score < 0.36 || r.doubtful.some((b) => b > 0 && b < r.times.length - 2) ? 'verifier' : 'ok'
}
