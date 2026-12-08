// Edge Function « member-login » (publique, sans JWT)
// Connexion par le mot de passe du groupe, puis choix de son nom.
//   { action: 'status' }                                   → { setup_needed }
//   { action: 'setup', password, display_name, instruments } → crée le 1er membre (admin) + mot de passe
//   { action: 'members', password }                        → liste des membres actifs
//   { action: 'login', password, member_id }               → { token_hash }
import { adminClient, cors, createMember, loginToken, reply } from '../_shared/common.ts'

const MAX_FAILURES = 10 // par appareil/réseau
const MAX_GLOBAL_FAILURES = 100 // tous appareils confondus (si l'adresse est falsifiée)
const WINDOW_MINUTES = 15

/** Adresse du visiteur : on préfère les en-têtes posés par l'infrastructure, plus durs à falsifier. */
function clientAddress(req: Request): string {
  return (
    req.headers.get('cf-connecting-ip') ??
    req.headers.get('x-real-ip') ??
    (req.headers.get('x-forwarded-for') ?? 'inconnu').split(',')[0]
  ).trim()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'Méthode non autorisée' })

  let body: Record<string, string>
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'Requête invalide' })
  }

  const admin = adminClient()
  const client = clientAddress(req)
  const password = String(body.password ?? '')

  const { count: profileCount } = await admin.from('profiles').select('id', { count: 'exact', head: true })
  const setupNeeded = (profileCount ?? 0) === 0

  if (body.action === 'status') return reply(200, { setup_needed: setupNeeded })

  // Premier passage : on crée le premier membre (admin) et le mot de passe du groupe.
  if (body.action === 'setup') {
    if (!setupNeeded) return reply(409, { error: 'Le groupe est déjà configuré.' })
    const name = String(body.display_name ?? '').trim()
    if (!name) return reply(400, { error: 'Le nom est obligatoire.' })
    if (password.length < 6) return reply(400, { error: 'Le mot de passe doit faire au moins 6 caractères.' })
    const { data: initOk, error: pwError } = await admin.rpc('init_band_password', { p_password: password })
    if (pwError) return reply(400, { error: pwError.message })
    if (!initOk) return reply(409, { error: 'Le groupe est déjà configuré.' })
    const created = await createMember(admin, name, String(body.instruments ?? '').trim())
    if (!created.id) return reply(500, { error: created.error ?? 'Création impossible' })
    const token = await loginToken(admin, created.id)
    return token ? reply(200, { token_hash: token }) : reply(500, { error: 'Connexion impossible' })
  }

  if (body.action !== 'members' && body.action !== 'login') return reply(400, { error: 'Action inconnue' })

  // Limiter les essais au hasard.
  const since = new Date(Date.now() - WINDOW_MINUTES * 60_000).toISOString()
  const [{ count: failures }, { count: globalFailures }] = await Promise.all([
    admin.from('login_failures').select('id', { count: 'exact', head: true }).eq('client', client).gte('created_at', since),
    admin.from('login_failures').select('id', { count: 'exact', head: true }).gte('created_at', since),
  ])
  if ((failures ?? 0) >= MAX_FAILURES || (globalFailures ?? 0) >= MAX_GLOBAL_FAILURES) {
    return reply(429, { error: `Trop d’essais. Réessaie dans ${WINDOW_MINUTES} minutes.` })
  }

  const { data: ok } = await admin.rpc('check_band_password', { p_password: password })
  if (!ok) {
    await admin.from('login_failures').insert({ client })
    // Ménage : les tentatives de plus d'un jour ne servent plus à rien.
    await admin.from('login_failures').delete().lt('created_at', new Date(Date.now() - 86_400_000).toISOString())
    return reply(401, { error: 'Mot de passe incorrect.' })
  }

  if (body.action === 'members') {
    const { data } = await admin
      .from('profiles')
      .select('id, display_name, instruments, avatar_url')
      .eq('active', true)
      .order('display_name')
    return reply(200, { members: data ?? [] })
  }

  // action === 'login'
  const { data: profile } = await admin.from('profiles').select('id, active').eq('id', body.member_id ?? '').maybeSingle()
  if (!profile) return reply(404, { error: 'Membre introuvable.' })
  if (!profile.active) return reply(403, { error: 'Ce compte est marqué « ancien membre ».' })
  const token = await loginToken(admin, profile.id)
  return token ? reply(200, { token_hash: token }) : reply(500, { error: 'Connexion impossible' })
})
