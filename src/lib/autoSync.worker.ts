import { autoSync, type ScoreNote } from './autoSync'

// Le calcul dure quelques secondes : à part, pour que la page et la musique ne se figent pas.
self.onmessage = (e: MessageEvent<{ pcm: Float32Array; notes: ScoreNote[]; starts: number[]; end: number }>) => {
  const { pcm, notes, starts, end } = e.data
  self.postMessage(autoSync(pcm, notes, starts, end))
}
