// Edge Function « invite-member »
// Invite un nouveau membre par email. Réservée aux admins actifs.
// La clé service_role n'existe que côté serveur (variable fournie par Supabase).
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'Méthode non autorisée' })

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

  // 1. Qui appelle ?
  const authHeader = req.headers.get('Authorization') ?? ''
  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } })
  const { data: userData, error: userError } = await caller.auth.getUser()
  if (userError || !userData.user) return reply(401, { error: 'Connexion requise' })

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

  // 2. Est-ce un admin actif ?
  const { data: profile } = await admin
    .from('profiles')
    .select('role, active')
    .eq('id', userData.user.id)
    .single()
  if (!profile || !profile.active || profile.role !== 'admin') {
    return reply(403, { error: 'Réservé aux admins' })
  }

  // 3. Données
  let body: { email?: string; display_name?: string; instruments?: string; redirect_to?: string }
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'Requête invalide' })
  }
  const email = (body.email ?? '').trim().toLowerCase()
  const displayName = (body.display_name ?? '').trim()
  const instruments = (body.instruments ?? '').trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: 'Adresse email invalide' })
  if (!displayName) return reply(400, { error: 'Le nom est obligatoire' })

  // 4. Invitation (le trigger SQL crée le profil avec ces métadonnées)
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { display_name: displayName.slice(0, 60), instruments: instruments.slice(0, 120) },
    redirectTo: body.redirect_to || undefined,
  })
  if (error) {
    const already = /already|registered|exists/i.test(error.message)
    return reply(already ? 409 : 400, {
      error: already
        ? 'Cette adresse a déjà un compte. Si c’est un ancien membre, réactive-le dans la liste.'
        : 'L’invitation n’a pas pu être envoyée : ' + error.message,
    })
  }

  return reply(200, { ok: true, user_id: data.user?.id })
})
