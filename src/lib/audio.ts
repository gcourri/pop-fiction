import { supabase } from './supabase'

export const MAX_AUDIO_BYTES = 20 * 1024 * 1024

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
export function audioType(file: File): { ext: string; mime: string } | null {
  const ext = (file.name.split('.').pop() ?? '').toLowerCase()
  const mime = file.type.startsWith('audio/') ? file.type : BY_EXT[ext]
  if (!mime) return null
  return { ext: BY_EXT[ext] ? ext : mime.split('/')[1]!.replace('x-', '').replace('mpeg', 'mp3'), mime }
}

export async function uploadAudio(songId: string, file: File): Promise<{ path?: string; error?: string }> {
  if (file.size > MAX_AUDIO_BYTES) return { error: 'Fichier trop lourd : 20 Mo maximum.' }
  const t = audioType(file)
  if (!t) return { error: 'Ce fichier n’est pas un enregistrement audio reconnu (mp3, m4a, wav, ogg…).' }
  const path = `${songId}/${crypto.randomUUID()}.${t.ext}`
  const { error } = await supabase.storage.from('audio').upload(path, file, { contentType: t.mime, upsert: false })
  if (error) return { error: 'L’envoi a échoué. Vérifie ta connexion et réessaie.' }
  return { path }
}

export async function removeAudio(paths: string[]) {
  if (paths.length) await supabase.storage.from('audio').remove(paths)
}

/** Liens d'écoute temporaires (1 h) pour les fichiers privés. */
export async function signedAudioUrls(paths: string[]): Promise<Map<string, string>> {
  if (!paths.length) return new Map()
  const { data } = await supabase.storage.from('audio').createSignedUrls(paths, 3600)
  const map = new Map<string, string>()
  for (const d of data ?? []) if (d.path && d.signedUrl) map.set(d.path, d.signedUrl)
  return map
}
