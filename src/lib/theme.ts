import { supabase } from './supabase'

/**
 * Couleurs du site réglables par l'admin (Admin → Couleurs) :
 * - dark : fonds des boutons, onglets, éléments sélectionnés ;
 * - light : textes et liens colorés ;
 * - outline : contours, icônes, barre de progression, voiles au survol et animations.
 */
export interface SiteColors {
  dark: string
  light: string
  outline: string
}

export const DEFAULT_COLORS: SiteColors = { dark: '#3d1619', light: '#ff5a62', outline: '#e3202b' }
const KEY = 'popfiction.colors'
const HEX = /^#[0-9a-fA-F]{6}$/

export function applyColors(c: SiteColors) {
  const root = document.documentElement.style
  const dark = HEX.test(c.dark) ? c.dark : DEFAULT_COLORS.dark
  const light = HEX.test(c.light) ? c.light : DEFAULT_COLORS.light
  const outline = HEX.test(c.outline ?? '') ? c.outline : DEFAULT_COLORS.outline
  root.setProperty('--color-accent-soft', dark)
  root.setProperty('--color-accent-dark', light)
  // Contours et icônes : la même couleur, qui sert aussi aux voiles et animations.
  root.setProperty('--color-accent', outline)
  root.setProperty('--color-outline', outline)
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
    const row = (Array.isArray(data) ? data[0] : data) as { color_dark?: string; color_light?: string; color_outline?: string } | null
    if (!row?.color_dark || !row.color_light) return
    rememberColors({ dark: row.color_dark, light: row.color_light, outline: row.color_outline ?? DEFAULT_COLORS.outline })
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
