// Edge Function « create-member » : un admin ajoute un membre (nom + instruments, sans email).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { adminClient, cors, createMember, reply } from '../_shared/common.ts'

/** Admin, et code admin saisi sur cet appareil : la base répond à la place de celui qui appelle. */
async function callerIsAdmin(req: Request): Promise<boolean> {
  const authorization = req.headers.get('Authorization')
  const apikey = req.headers.get('apikey') ?? Deno.env.get('SUPABASE_ANON_KEY')
  if (!authorization || !apikey) return false
  const caller = createClient(Deno.env.get('SUPABASE_URL')!, apikey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data } = await caller.rpc('is_admin')
  return data === true
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'Méthode non autorisée' })
  if (!(await callerIsAdmin(req))) return reply(403, { error: 'Réservé aux admins' })

  let body: { display_name?: string; instruments?: string }
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'Requête invalide' })
  }
  const name = (body.display_name ?? '').trim()
  if (!name) return reply(400, { error: 'Le nom est obligatoire.' })

  const admin = adminClient()
  const { data: same } = await admin.from('profiles').select('id').ilike('display_name', name).limit(1)
  if (same && same.length) return reply(409, { error: `Il y a déjà un membre nommé « ${name} ». Ajoute une initiale pour les distinguer.` })

  const created = await createMember(admin, name, (body.instruments ?? '').trim())
  if (!created.id) return reply(500, { error: created.error ?? 'Création impossible' })
  // Un compte naît fermé : seul ce passage, réservé à l'admin, l'ouvre.
  const { error } = await admin.from('profiles').update({ active: true }).eq('id', created.id)
  if (error) return reply(500, { error: 'Membre créé, mais pas encore actif : ouvre « Anciens membres » et touche Réactiver.' })
  return reply(200, { ok: true, id: created.id })
})
