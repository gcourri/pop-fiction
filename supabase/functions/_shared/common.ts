import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
}

/** Clé serveur : ancienne clé service_role ou nouvelle clé secrète, selon le projet. */
function serverKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (keys) {
    const parsed = JSON.parse(keys) as Record<string, string>
    return parsed.default ?? Object.values(parsed)[0]
  }
  throw new Error('Clé serveur introuvable')
}

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, serverKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

/** Adresse interne d'un membre : jamais utilisée pour envoyer un email. */
export function internalEmail() {
  return `membre-${crypto.randomUUID()}@membres.popfiction.app`
}

export async function createMember(
  admin: SupabaseClient,
  displayName: string,
  instruments: string,
): Promise<{ id?: string; error?: string }> {
  const { data, error } = await admin.auth.admin.createUser({
    email: internalEmail(),
    email_confirm: true,
    user_metadata: { display_name: displayName.slice(0, 60), instruments: instruments.slice(0, 120) },
  })
  if (error || !data.user) return { error: error?.message ?? 'Création impossible' }
  return { id: data.user.id }
}

/** Jeton à usage unique que le site échange contre une session (aucun email envoyé). */
export async function loginToken(admin: SupabaseClient, userId: string): Promise<string | null> {
  const { data: user } = await admin.auth.admin.getUserById(userId)
  const email = user.user?.email
  if (!email) return null
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (error) return null
  return data.properties?.hashed_token ?? null
}

/** Identifiant du membre connecté, d'après son jeton de session (clés de signature récentes ou anciennes). */
export async function userIdFromJwt(admin: SupabaseClient, jwt: string): Promise<string | null> {
  if (!jwt || jwt.split('.').length !== 3) return null
  try {
    const { data } = await admin.auth.getClaims(jwt)
    const sub = data?.claims?.sub
    if (typeof sub === 'string' && data?.claims?.role === 'authenticated') return sub
  } catch {
    /* on essaie autrement */
  }
  const { data } = await admin.auth.getUser(jwt)
  return data?.user?.id ?? null
}
