import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && anonKey)

// Flux « implicit » : le lien magique fonctionne même s'il est ouvert dans un autre
// navigateur que celui de la demande (fréquent sur téléphone). Les jetons arrivent
// dans le hash de l'URL et sont lus avant le démarrage du routeur.
export const supabase = createClient(url ?? 'http://localhost', anonKey ?? 'missing', {
  auth: {
    flowType: 'implicit',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})

/** Adresse de retour après un clic sur le lien magique (racine du site, sans hash). */
export function siteUrl() {
  return window.location.origin + import.meta.env.BASE_URL
}
