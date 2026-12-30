import { useSyncExternalStore } from 'react'
import { supabase } from './supabase'

/**
 * L'ambiance du site, réglable par l'admin (Admin → Couleurs) : quatre couleurs et trois dosages.
 * Toutes les autres teintes (cases, traits, texte discret…) en sont déduites.
 */
export interface SiteTheme {
  paper: string
  glow: string
  accent: string
  ink: string
  /** Force de la lumière du fond, 0 à 60 %. */
  light: number
  /** Présence des cases, 0 à 20 %. */
  glass: number
  /** Arrondi des cases, 0 à 24 px. */
  round: number
}

export const DEFAULT_THEME: SiteTheme = { paper: '#1c1a18', glow: '#cbaa7a', accent: '#ece0c8', ink: '#f5f1ea', light: 20, glass: 6, round: 10 }
export const PRESETS: { name: string; theme: SiteTheme }[] = [
  { name: 'Verre fumé', theme: DEFAULT_THEME },
  { name: 'Lumière de scène', theme: { paper: '#1b1310', glow: '#d6763e', accent: '#ffcf9a', ink: '#fbf3ea', light: 34, glass: 7, round: 16 } },
  { name: 'Anthracite', theme: { paper: '#141417', glow: '#fff5e6', accent: '#ece4d4', ink: '#f1f0ee', light: 5, glass: 3, round: 4 } },
  { name: 'Matin clair', theme: { paper: '#f8efe4', glow: '#ffb070', accent: '#a8562a', ink: '#2b221b', light: 45, glass: 7, round: 16 } },
]
export const LIMITS = { light: [0, 60], glass: [0, 20], round: [0, 24] } as const

const KEY = 'popfiction.theme'
const TRIAL = 'popfiction.essai'
const HEX = /^#[0-9a-fA-F]{6}$/

/* ------------------------------------------------------------- calculs */

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
/** `t` de `b` dans `a`. */
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [rgb(a), rgb(b)]
  return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, '0')).join('')}`
}
const alpha = (h: string, a: number) => `rgba(${rgb(h).join(', ')}, ${Math.round(Math.min(1, a) * 1000) / 1000})`
const luminance = (h: string) => {
  const [r, g, b] = rgb(h).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
/** Contraste entre deux couleurs : 4,5 au moins pour lire un texte, 3 pour une icône. */
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Ne garde que des valeurs sûres ; ce qui manque ou déborde reprend la valeur d'origine. */
function clean(v: unknown): SiteTheme | null {
  if (!v || typeof v !== 'object') return null
  const t = { ...DEFAULT_THEME }
  const o = v as Record<string, unknown>
  for (const k of ['paper', 'glow', 'accent', 'ink'] as const) if (typeof o[k] === 'string' && HEX.test(o[k])) t[k] = o[k].toLowerCase()
  for (const k of ['light', 'glass', 'round'] as const) if (typeof o[k] === 'number' && Number.isFinite(o[k])) t[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], o[k]))
  return t
}
export const sameTheme = (a: SiteTheme, b: SiteTheme) => (Object.keys(DEFAULT_THEME) as (keyof SiteTheme)[]).every((k) => a[k] === b[k])

function paint(t: SiteTheme) {
  const root = document.documentElement
  const day = luminance(t.paper) > 0.3
  const g = t.glass / 100
  const vars: Record<string, string> = {
    '--color-paper': t.paper,
    '--color-ink': t.ink,
    '--color-white': day ? t.ink : '#ffffff',
    '--color-card': day ? mix(t.paper, '#ffffff', 0.7) : mix(t.paper, t.ink, 0.065),
    '--color-field': day ? mix(t.paper, '#ffffff', 0.5) : mix(t.paper, t.ink, 0.033),
    '--color-line': mix(t.paper, t.ink, 0.143),
    '--color-muted': mix(t.paper, t.ink, 0.7),
    '--color-accent': t.accent,
    '--color-outline': t.accent,
    '--color-accent-dark': mix(t.accent, t.ink, 0.45),
    '--color-accent-soft': mix(t.paper, t.accent, 0.175),
    '--color-yes': day ? '#4e8a45' : '#a5cf96',
    '--glow-a': alpha(t.glow, t.light / 100),
    '--glow-b': alpha(t.glow, (t.light / 100) * 0.6),
    // De nuit, le verre éclaircit le fond ; de jour, il blanchit la case.
    '--glass': day ? alpha('#ffffff', g * 9) : alpha(t.ink, g),
    '--glass-on': day ? alpha('#ffffff', g * 9 + 0.25) : alpha(t.ink, g * 1.67),
    '--glass-line': alpha(t.ink, day ? 0.13 : 0.08 + g),
    '--glass-shine': day ? alpha('#ffffff', 0.9) : alpha(t.ink, 0.13),
    '--glass-shade': day ? alpha(t.ink, 0.35) : 'rgba(0, 0, 0, 0.8)',
    '--bar': day ? mix(t.paper, '#ffffff', 0.55) : mix(t.paper, t.ink, 0.075),
    '--round': `${t.round}px`,
  }
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  root.style.colorScheme = day ? 'light' : 'dark'
  root.toggleAttribute('data-day', day)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.paper)
}

/* --------------------------------------------- réglage du groupe et essai */

let saved = DEFAULT_THEME
let trial: SiteTheme | null = null
const listeners = new Set<() => void>()
let version = 0
function refresh() {
  paint(trial ?? saved)
  version++
  listeners.forEach((f) => f())
}
const read = (k: string) => {
  try { return clean(JSON.parse(localStorage.getItem(k) ?? 'null')) } catch { return null }
}
const write = (k: string, t: SiteTheme | null) => {
  try { if (t) localStorage.setItem(k, JSON.stringify(t)); else localStorage.removeItem(k) } catch { /* rien */ }
}

/** Le réglage du groupe, et l'essai en cours sur cet appareil (il reste en changeant de page). */
export const savedTheme = () => saved
export function useTrial() {
  // Le numéro change aussi quand le réglage du groupe arrive ou s'enregistre.
  useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, () => version)
  return trial
}
export function tryTheme(t: SiteTheme | null) {
  trial = t && sameTheme(t, saved) ? null : t
  write(TRIAL, trial)
  refresh()
}

/** Tout de suite ce qui est gardé sur l'appareil, puis le réglage du groupe. */
export function loadTheme() {
  saved = read(KEY) ?? DEFAULT_THEME
  trial = read(TRIAL)
  refresh()
  supabase.rpc('site_theme').then(({ data, error }) => {
    if (error) return
    saved = clean(data) ?? DEFAULT_THEME
    write(KEY, saved)
    if (trial && sameTheme(trial, saved)) { trial = null; write(TRIAL, null) }
    refresh()
  })
}

/** Enregistre pour tout le groupe. Rend un message en cas de refus. */
export async function saveTheme(t: SiteTheme): Promise<string | null> {
  const { data, error } = await supabase.from('settings').update({ theme: t }).eq('id', 1).select('id')
  if (error && /theme/.test(error.message)) return 'Pas encore possible : la mise à jour de la base n’a pas été faite. Ton essai reste sur cet appareil.'
  if (error || !data?.length) return 'Refusé. Seul un admin peut changer les couleurs du groupe.'
  saved = t
  write(KEY, t)
  tryTheme(null)
  return null
}
