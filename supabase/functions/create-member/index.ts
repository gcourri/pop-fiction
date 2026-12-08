// Edge Function « create-member » : un admin ajoute un membre (nom + instruments, sans email).
import { adminClient, cors, createMember, reply } from '../_shared/common.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'Méthode non autorisée' })

  const admin = adminClient()

  // Qui appelle ? (jeton de session du site)
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: userData } = await admin.auth.getUser(jwt)
  if (!userData?.user) return reply(401, { error: 'Connexion requise' })

  const { data: caller } = await admin.from('profiles').select('role, active').eq('id', userData.user.id).maybeSingle()
  if (!caller?.active || caller.role !== 'admin') return reply(403, { error: 'Réservé aux admins' })

  let body: { display_name?: string; instruments?: string }
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'Requête invalide' })
  }
  const name = (body.display_name ?? '').trim()
  if (!name) return reply(400, { error: 'Le nom est obligatoire.' })

  const { data: same } = await admin.from('profiles').select('id').ilike('display_name', name).limit(1)
  if (same && same.length) return reply(409, { error: `Il y a déjà un membre nommé « ${name} ». Ajoute une initiale pour les distinguer.` })

  const created = await createMember(admin, name, (body.instruments ?? '').trim())
  return created.id ? reply(200, { ok: true, id: created.id }) : reply(500, { error: created.error ?? 'Création impossible' })
})
