import { supabase } from './supabase'

const MO = 1024 * 1024
/** audio : fichiers des morceaux ; recordings : enregistrements des concerts. */
const MAX_MB = { audio: 20, recordings: 50 }
export type AudioBucket = keyof typeof MAX_MB

const BY_EXT: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  webm: 'audio/webm',
  wav: 'audio/wav',
  flac: 'audio/flac',
}

/** Type du fichier : celui du navigateur s'il est fiable, sinon déduit de l'extension. */
function audioType(file: File): { ext: string; mime: string } | null {
  const ext = (file.name.split('.').pop() ?? '').toLowerCase()
  const mime = file.type.startsWith('audio/') ? file.type : BY_EXT[ext]
  if (!mime) return null
  return { ext: BY_EXT[ext] ? ext : mime.split('/')[1]!.replace('x-', '').replace('mpeg', 'mp3'), mime }
}

/** folder : l'identifiant du morceau (audio) ou du concert (recordings). */
export async function uploadAudio(folder: string, file: File, bucket: AudioBucket = 'audio'): Promise<{ path?: string; error?: string }> {
  if (file.size > MAX_MB[bucket] * MO) return { error: `Fichier trop lourd : ${MAX_MB[bucket]} Mo maximum.` }
  const t = audioType(file)
  if (!t) return { error: 'Ce fichier n’est pas un enregistrement audio reconnu (mp3, m4a, wav, ogg…).' }
  const path = `${folder}/${crypto.randomUUID()}.${t.ext}`
  const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: t.mime, upsert: false })
  if (error) return { error: 'L’envoi a échoué. Vérifie ta connexion et réessaie.' }
  return { path }
}

export async function removeAudio(paths: string[], bucket: AudioBucket = 'audio') {
  if (paths.length) await supabase.storage.from(bucket).remove(paths)
}
