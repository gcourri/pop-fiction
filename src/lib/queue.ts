import type { AudioBucket } from './audio'
import { STEMS, type Stem } from './stems'
import { supabase } from './supabase'
import type { SongVersion } from './types'

/**
 * Fichier déposé sur le site (path) ou lien direct vers un fichier audio (url).
 * stems : pistes séparées (voix, batterie…) quand le découpage est terminé.
 */
export type Source =
  | { path: string; bucket?: AudioBucket; url?: undefined; stems?: Partial<Record<Stem, string>> }
  | { url: string; path?: undefined; stems?: undefined; bucket?: undefined }

export interface QueueItem {
  key: string
  /** Vide pour un enregistrement de concert, qui n'est pas un morceau. */
  songId: string
  title: string
  artist: string
  label: string
  source: Source
  /** Tonalité du groupe, en demi-tons ; null : sans objet (audio perso, enregistrement de concert). */
  tone: number | null
}

/**
 * Lien d'écoute → adresse lisible directement par le navigateur, ou null.
 * Fichiers .mp3/.m4a/… directs, Dropbox (converti en lien brut) et Google Drive (lien de téléchargement).
 */
function audioUrl(raw: string): string | null {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (/(^|\.)dropbox\.com$/.test(u.hostname)) {
    u.searchParams.delete('dl')
    u.searchParams.set('raw', '1')
    return u.toString()
  }
  if (u.hostname === 'drive.google.com') {
    const id = u.pathname.match(/\/file\/d\/([^/]+)/)?.[1] ?? u.searchParams.get('id')
    return id ? `https://drive.google.com/uc?export=download&id=${id}` : null
  }
  return /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm)$/i.test(u.pathname) ? u.toString() : null
}

/** Source jouable d'une version : fichier déposé ou lien audio. YouTube n'est jamais dans le lecteur. */
export function versionSource(v: Pick<SongVersion, 'audio_path' | 'url' | 'stems_status' | 'stems'>): Source | null {
  if (v.audio_path) return v.stems_status === 'pret' && v.stems && STEMS.every((x) => v.stems![x]) ? { path: v.audio_path, stems: v.stems } : { path: v.audio_path }
  const url = v.url ? audioUrl(v.url) : null
  return url ? { url } : null
}

/**
 * Construit une liste de lecture : pour chaque morceau, l'audio de référence s'il y en a un,
 * sinon le dernier audio ajouté. Les morceaux sans audio sont ignorés (leur nombre est renvoyé).
 */
export async function buildQueue(songs: { id: string; title: string; artist: string }[]): Promise<{ items: QueueItem[]; skipped: number }> {
  if (!songs.length) return { items: [], skipped: 0 }
  const ids = songs.map((s) => s.id)
  const [vRes, sRes] = await Promise.all([
    supabase.from('song_versions').select('id, song_id, kind, label, url, audio_path, created_at, stems_status, stems').in('song_id', ids).order('created_at', { ascending: false }),
    supabase.from('songs').select('id, reference_version_id, play_semitones').in('id', ids),
  ])
  const versions = (vRes.data ?? []) as (Pick<SongVersion, 'id' | 'song_id' | 'kind' | 'label' | 'url' | 'audio_path' | 'stems_status' | 'stems'>)[]
  const infos = new Map(((sRes.data ?? []) as { id: string; reference_version_id: string | null; play_semitones: number | null }[]).map((s) => [s.id, s]))
  const items: QueueItem[] = []
  for (const s of songs) {
    const mine = versions.filter((v) => v.song_id === s.id)
    const ref = mine.find((v) => v.id === infos.get(s.id)?.reference_version_id)
    const pick = [ref, ...mine].find((v) => v && versionSource(v))
    if (!pick) continue
    items.push({ key: `${s.id}:${pick.id}`, songId: s.id, title: s.title, artist: s.artist, label: pick.label || '', source: versionSource(pick)!, tone: infos.get(s.id)?.play_semitones ?? 0 })
  }
  return { items, skipped: songs.length - items.length }
}

const LAST_KEY = 'popfiction-lecteur'
/** Au retour sur le site : la dernière liste écoutée sur cet appareil, sinon le répertoire en cours. */
export async function lastQueue(): Promise<{ items: QueueItem[]; start: number }> {
  type Song = { id: string; title: string; artist: string }
  const cols = 'id, title, artist'
  let saved: { ids: string[]; id: string } | null = null
  try {
    saved = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null')
  } catch { /* stockage indisponible */ }
  if (Array.isArray(saved?.ids) && saved.ids.length) {
    const { ids, id } = saved
    const { data } = await supabase.from('songs').select(cols).in('id', ids)
    const found = new Map(((data ?? []) as Song[]).map((s) => [s.id, s]))
    const { items } = await buildQueue(ids.flatMap((x) => found.get(x) ?? []))
    if (items.length) return { items, start: Math.max(0, items.findIndex((it) => it.songId === id)) }
  }
  const { data } = await supabase.from('songs').select(cols).eq('status', 'au_travail').order('title')
  return { items: (await buildQueue((data ?? []) as Song[])).items, start: 0 }
}

/** Garde la liste écoutée ; un enregistrement de concert n'est pas un morceau et n'en fait pas partie. */
export function rememberQueue(queue: QueueItem[], index: number) {
  const ids = [...new Set(queue.map((q) => q.songId).filter(Boolean))]
  if (!ids.length) return
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify({ ids, id: queue[index]?.songId }))
  } catch { /* stockage indisponible */ }
}
