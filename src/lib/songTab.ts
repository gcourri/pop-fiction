import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './supabase'
import type { QueueItem } from './player'
import { runAutoSync, verdict } from './runAutoSync'
import type { TabFile, TabTrack } from './tab'
import { barTimes, correct, groupTaps, type Tap } from './tabSync'
import { transposeTrack } from './transposeTab'

/** La tablature d'un morceau : le fichier est partagé, son calage aussi ; l'instrument choisi reste propre à chacun. */
export interface SongTab { id: string; song_id: string; path: string; file_name: string; added_by: string | null }

/** « auto » : calage trouvé par l'ordinateur ; « taps » : repères à la main, qui le corrigent ou le remplacent. */
export interface Sync { auto: number[] | null; tone: number; taps: Tap[]; shift: number; quality: 'ok' | 'verifier' | 'rate' }
const EMPTY: Sync = { auto: null, tone: 0, taps: [], shift: 0, quality: 'ok' }

const EXTENSIONS = ['gp', 'gp3', 'gp4', 'gp5', 'gpx', 'xml', 'musicxml', 'mxl']
export const TAB_ACCEPT = EXTENSIONS.map((e) => `.${e}`).join(',')
const MAX_BYTES = 5 * 1024 * 1024

// La fiche et le lecteur montrent la même tablature : chacun est prévenu quand elle change.
const changes = new EventTarget()
const changed = (what: 'tab' | 'sync') => changes.dispatchEvent(new Event(what))
function useChange(what: 'tab' | 'sync') {
  const [n, setN] = useState(0)
  useEffect(() => {
    const f = () => setN((x) => x + 1)
    changes.addEventListener(what, f)
    return () => changes.removeEventListener(what, f)
  }, [what])
  return n
}

/** Ouvre le lecteur directement sur la tablature. */
export const openPlayerTab = () => changes.dispatchEvent(new Event('open'))
export function onOpenPlayerTab(f: () => void) {
  changes.addEventListener('open', f)
  return () => changes.removeEventListener('open', f)
}

/** undefined : on ne sait pas encore ; null : pas de tablature. */
export function useSongTab(songId: string | undefined): SongTab | null | undefined {
  const [found, setFound] = useState<{ songId: string; tab: SongTab | null } | null>(null)
  const n = useChange('tab')
  useEffect(() => {
    if (!songId) return
    let on = true
    supabase.from('song_tabs').select('id, song_id, path, file_name, added_by').eq('song_id', songId).maybeSingle().then(({ data }) => {
      if (on) setFound({ songId, tab: (data as SongTab | null) ?? null })
    })
    return () => { on = false }
  }, [songId, n])
  return found && found.songId === songId ? found.tab : undefined
}

const files = new Map<string, Promise<TabFile>>()
function loadFile(path: string): Promise<TabFile> {
  let p = files.get(path)
  if (!p) {
    p = Promise.all([import('./tab'), supabase.storage.from('tabs').download(path)]).then(async ([{ readTab }, { data, error }]) => {
      if (error || !data) throw new Error('introuvable')
      return readTab(new Uint8Array(await data.arrayBuffer()))
    })
    files.set(path, p)
    p.catch(() => files.delete(path))
  }
  return p
}
export function useTabFile(tab: SongTab | null | undefined) {
  const [got, setGot] = useState<{ path: string; file: TabFile | null } | null>(null)
  const path = tab?.path
  useEffect(() => {
    if (!path) return
    let on = true
    loadFile(path).then((file) => on && setGot({ path, file }), () => on && setGot({ path, file: null }))
    return () => { on = false }
  }, [path])
  const mine = got && got.path === path ? got : null
  return { file: mine?.file ?? null, failed: mine !== null && !mine.file }
}

/** Vérifie que le fichier se lit, puis le range pour tout le groupe. Renvoie un message en cas de problème. */
export async function addTab(songId: string, me: string, f: File): Promise<string | null> {
  const ext = (f.name.split('.').pop() ?? '').toLowerCase()
  const unreadable = 'Fichier illisible. Il faut un fichier Guitar Pro (.gp, .gp3, .gp4, .gp5, .gpx) ou MusicXML.'
  if (!EXTENSIONS.includes(ext)) return unreadable
  if (f.size > MAX_BYTES) return 'Fichier trop lourd : 5 Mo maximum.'
  const bytes = await f.arrayBuffer()
  try {
    const { readTab } = await import('./tab')
    if (!readTab(new Uint8Array(bytes)).tracks.some((t) => t.strings.length)) return 'Ce fichier ne contient pas de guitare ni de basse. La batterie et le clavier ne sont pas encore dessinés.'
  } catch {
    return unreadable
  }
  const path = `${songId}/${crypto.randomUUID()}.${ext}`
  const type = 'application/octet-stream'
  const up = await supabase.storage.from('tabs').upload(path, new Blob([bytes], { type }), { contentType: type })
  if (up.error) return 'L’envoi a échoué. Vérifie ta connexion et réessaie.'
  const { error } = await supabase.from('song_tabs').insert({ song_id: songId, path, file_name: f.name.slice(-200), added_by: me })
  if (error) await supabase.storage.from('tabs').remove([path])
  changed('tab')
  return error ? (error.code === '23505' ? 'Quelqu’un vient d’ajouter une tablature à ce morceau.' : 'Ajout impossible. Réessaie.') : null
}

export async function removeTab(tab: SongTab): Promise<string | null> {
  const { data, error } = await supabase.from('song_tabs').delete().eq('id', tab.id).select('id')
  if (error || !data?.length) return 'Suppression impossible.'
  await supabase.storage.from('tabs').remove([tab.path])
  changed('tab')
  return null
}

export async function downloadTab(tab: SongTab): Promise<string | null> {
  const { data, error } = await supabase.storage.from('tabs').download(tab.path)
  if (error || !data) return 'Téléchargement impossible.'
  const url = URL.createObjectURL(data)
  Object.assign(document.createElement('a'), { href: url, download: tab.file_name }).click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10000)
  return null
}

const FIELDS = 'auto, tone, taps, shift, quality'
const versionOf = (item: QueueItem) => item.key.split(':')[1]!
const round = (t: number) => Math.round(t * 1000) / 1000
/** Calages en cours : la fiche et le lecteur n'en lancent qu'un. */
const running = new Map<string, Promise<void>>()

/** Cherche le calage et l'enregistre pour tous. « keep » : ne remplace pas un calage enregistré entre-temps. */
function align(tab: SongTab, file: TabFile, item: QueueItem, keep: boolean): Promise<void> {
  const key = `${tab.id}:${versionOf(item)}`
  let p = running.get(key)
  if (!p) {
    p = (async () => {
      const r = await runAutoSync(item, file, new AbortController().signal)
      const quality = r ? verdict(r) : 'rate'
      const good = r && quality !== 'rate'
      const { error } = await supabase.from('tab_syncs').upsert(
        { tab_id: tab.id, version_id: versionOf(item), auto: good ? r.times.map(round) : null, tone: good ? r.shift : 0, taps: [], shift: 0, quality },
        { onConflict: 'tab_id,version_id', ignoreDuplicates: keep },
      )
      if (error) throw new Error('enregistrement')
    })().finally(() => running.delete(key))
    running.set(key, p)
  }
  return p
}

/** Le calage de la tablature sur un audio. S'il n'existe pas encore, il est cherché tout de suite. */
export function useTabSync(tab: SongTab | null | undefined, file: TabFile | null, item: QueueItem | null) {
  const key = tab && file && item ? `${tab.id}:${versionOf(item)}` : null
  const [got, setGot] = useState<{ key: string; sync: Sync | null; error: string | null; busy: boolean } | null>(null)
  const n = useChange('sync')
  const args = useRef({ tab, file, item })
  args.current = { tab, file, item }
  const pending = useRef<{ key: string; sync: Sync; timer: number } | null>(null)

  const search = useCallback(async (k: string, keep: boolean) => {
    const { tab, file, item } = args.current
    if (!tab || !file || !item) return
    setGot((g) => ({ key: k, sync: g?.key === k ? g.sync : null, error: null, busy: true }))
    try {
      await align(tab, file, item, keep)
      changed('sync')
    } catch {
      setGot((g) => (g && g.key !== k ? g : { key: k, sync: g?.sync ?? null, error: 'Le calage automatique n’a pas abouti. Vérifie ta connexion et réessaie.', busy: false }))
    }
  }, [])

  useEffect(() => {
    if (!key) return
    let on = true
    const [tab_id, version_id] = key.split(':') as [string, string]
    supabase.from('tab_syncs').select(FIELDS).eq('tab_id', tab_id).eq('version_id', version_id).maybeSingle().then(({ data, error }) => {
      if (!on || pending.current?.key === key) return
      if (error) return setGot({ key, sync: null, error: 'Le calage n’a pas pu être lu.', busy: false })
      if (data) setGot({ key, sync: { ...EMPTY, ...(data as Sync) }, error: null, busy: false })
      else void search(key, true)
    })
    return () => { on = false }
  }, [key, n, search])

  const flush = useCallback(async () => {
    const w = pending.current
    if (!w) return
    window.clearTimeout(w.timer)
    pending.current = null
    const [tab_id, version_id] = w.key.split(':') as [string, string]
    const { error } = await supabase.from('tab_syncs').upsert({ tab_id, version_id, ...w.sync }, { onConflict: 'tab_id,version_id' })
    if (error) setGot((g) => (g?.key === w.key ? { ...g, error: 'Le calage n’a pas été enregistré.' } : g))
    else changed('sync')
  }, [])
  useEffect(() => () => void flush(), [key, flush])

  const mine = got && got.key === key ? got : null
  /** Change le calage pour tout le groupe (envoyé après un court instant : on tape plusieurs mesures à la suite). */
  function save(change: Partial<Sync>) {
    if (!key) return
    const sync = { ...EMPTY, ...(pending.current?.key === key ? pending.current.sync : mine?.sync), ...change }
    if (pending.current) window.clearTimeout(pending.current.timer)
    pending.current = { key, sync, timer: window.setTimeout(() => void flush(), 900) }
    setGot({ key, sync, error: null, busy: false })
  }
  return {
    sync: mine?.sync ?? null,
    busy: mine?.busy ?? false,
    error: mine?.error ?? null,
    save,
    retry: () => { if (key) void search(key, !mine?.sync) },
  }
}

/** Début des mesures dans l'audio, sans le décalage général. Null : pas calée. */
export function place(file: TabFile, s: Sync): number[] | null {
  const starts = file.bars.map((b) => b.start)
  return s.auto && s.auto.length === starts.length + 1 ? correct(s.auto, s.taps) : barTimes(starts, file.end, s.taps)
}
/** Assez de repères pour s'y fier. */
export const isPlaced = (s: Sync) => Boolean(s.auto) || groupTaps(s.taps).some((g) => g.length >= 3)

// Réglages propres à chacun, gardés sur l'appareil.
interface Prefs { track?: number; keep?: boolean }
const isBass = (t: TabTrack) => t.strings.length > 0 && t.strings.length <= 5 && t.open.at(-1)! < 36
function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

/** L'instrument choisi, et la tablature réécrite si le son n'est pas à la hauteur du fichier. */
export function useTrack(tab: SongTab | null | undefined, file: TabFile | null, gap: number) {
  const key = `tab:${tab?.id}`
  const n = useChange('tab')
  const prefs = useMemo(() => read<Prefs>(key) ?? {}, [key, n])
  const index = useMemo(() => {
    if (!file) return -1
    if (prefs.track != null && file.tracks[prefs.track]?.strings.length) return prefs.track
    const bass = read<boolean>('tab-basse') ?? false
    const same = file.tracks.findIndex((t) => t.strings.length && isBass(t) === bass)
    return same >= 0 ? same : file.tracks.findIndex((t) => t.strings.length)
  }, [file, prefs])
  const original = file?.tracks[index] ?? null
  const keep = prefs.keep ?? false
  const moved = useMemo(() => (original && gap && !keep ? transposeTrack(original, gap) : null), [original, gap, keep])
  function set(change: Prefs) {
    localStorage.setItem(key, JSON.stringify({ ...prefs, ...change }))
    if (change.track != null && file) localStorage.setItem('tab-basse', JSON.stringify(isBass(file.tracks[change.track]!)))
    changed('tab')
  }
  return { index, original, track: moved?.track ?? original, moved, keep, set }
}
