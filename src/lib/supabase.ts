import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && anonKey)

// La session est ouverte par verifyOtp() avec le jeton renvoyé par la fonction member-login :
// aucun jeton ne transite par l'URL, donc pas de détection dans le hash.
export const supabase = createClient(url ?? 'http://localhost', anonKey ?? 'missing', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
})

/** Appelle une Edge Function et renvoie un message d'erreur lisible en français. */
export async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<{ data?: T; error?: string }> {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (!error) return { data: data as T }
  try {
    const payload = await (error as { context?: Response }).context?.json()
    if (payload?.error) return { error: String(payload.error) }
  } catch {
    /* réponse illisible */
  }
  return { error: 'Le serveur ne répond pas. Vérifie ta connexion et réessaie.' }
}
