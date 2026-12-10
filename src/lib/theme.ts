import { supabase } from './supabase'

/** Couleurs du site réglables par l'admin (Admin → Couleurs). */
export interface SiteColors {
  dark: string
  light: string
}

export const DEFAULT_COLORS: SiteColors = { dark: '#3d1619', light: '#ff5a62' }
const KEY = 'popfiction.colors'
const HEX = /^#[0-9a-fA-F]{6}$/

export function applyColors(c: SiteColors) {
  const root = document.documentElement.style
  root.setProperty('--color-accent-soft', HEX.test(c.dark) ? c.dark : DEFAULT_COLORS.dark)
  root.setProperty('--color-accent-dark', HEX.test(c.light) ? c.light : DEFAULT_COLORS.light)
}

/** Applique tout de suite les couleurs gardées sur l'appareil, puis celles du serveur. */
export function loadColors() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SiteColors | null
    if (saved) applyColors(saved)
  } catch {
    /* rien */
  }
  supabase.rpc('site_colors').then(({ data }) => {
    const row = (Array.isArray(data) ? data[0] : data) as { color_dark?: string; color_light?: string } | null
    if (!row?.color_dark || !row.color_light) return
    rememberColors({ dark: row.color_dark, light: row.color_light })
  })
}

export function rememberColors(c: SiteColors) {
  applyColors(c)
  try {
    localStorage.setItem(KEY, JSON.stringify(c))
  } catch {
    /* rien */
  }
}
