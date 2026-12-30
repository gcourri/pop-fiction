/** Forme du son d'un fichier : `n` hauteurs de 0 à 1. Décodé à basse fréquence, pour rester léger sur téléphone. */
export async function peaksOf(blob: Blob, n = 72): Promise<number[]> {
  const bytes = await blob.arrayBuffer()
  let audio: AudioBuffer | null = null
  for (const hz of [8000, 22050, 44100]) {
    try {
      audio = await new OfflineAudioContext(1, 1, hz).decodeAudioData(bytes.slice(0))
      break
    } catch { /* fréquence refusée par ce navigateur : on essaie la suivante */ }
  }
  if (!audio) throw new Error('Son illisible')
  const data = audio.getChannelData(0)
  const step = data.length / n
  const out = Array.from({ length: n }, (_, i) => {
    let sum = 0
    let k = 0
    for (let j = Math.floor(i * step); j < Math.floor((i + 1) * step); j += 4, k++) sum += data[j]! * data[j]!
    return Math.sqrt(sum / Math.max(1, k))
  })
  const top = Math.max(...out)
  return top < 0.002 ? out.map(() => 0) : out.map((x) => x / top)
}
