import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { siteUrl, supabase } from '../../lib/supabase'
import { useMe } from '../../lib/auth'
import { formatDate } from '../../lib/format'
import type { Profile } from '../../lib/types'
import { Avatar, Button, Card, Field, Notice, PageTitle, Spinner } from '../../components/ui'

export default function AdminMembers() {
  const me = useMe()
  const [members, setMembers] = useState<Profile[] | null>(null)
  const [showInvite, setShowInvite] = useState(false)
  const [showFormer, setShowFormer] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('profiles').select('*').order('display_name')
    setMembers((data as Profile[]) ?? [])
  }, [])
  useEffect(() => {
    load()
  }, [load])

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) {
    setMsg(null)
    const { error } = await fn()
    setMsg(error ? { kind: 'error', text: error.message } : { kind: 'ok', text: ok })
    load()
  }

  function setActive(p: Profile, active: boolean) {
    if (!active && !confirm(`Passer ${p.display_name} en ancien membre ?\n\nIl ou elle ne pourra plus se connecter. Son historique reste visible, et ses morceaux en cours lui sont retirés.`)) return
    run(() => supabase.rpc('set_member_active', { p_member: p.id, p_active: active }),
      active ? `${p.display_name} est de nouveau membre actif.` : `${p.display_name} est maintenant ancien membre.`)
  }

  function toggleRole(p: Profile) {
    const role = p.role === 'admin' ? 'member' : 'admin'
    run(() => supabase.rpc('set_member_role', { p_member: p.id, p_role: role }),
      role === 'admin' ? `${p.display_name} est maintenant admin.` : `${p.display_name} n’est plus admin.`)
  }

  if (!members) return <Spinner />
  const active = members.filter((m) => m.active)
  const former = members.filter((m) => !m.active)

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link to="/admin" className="inline-flex min-h-11 items-center text-muted hover:underline">← Admin</Link>
        <PageTitle action={!showInvite && <Button onClick={() => setShowInvite(true)}>Inviter</Button>}>Membres</PageTitle>
      </div>

      {showInvite && <InviteForm onDone={(text) => { setShowInvite(false); if (text) { setMsg({ kind: 'ok', text }); load() } }} />}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <ul className="flex flex-col gap-2">
        {active.map((p) => (
          <li key={p.id}>
            <Card className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex flex-1 items-center gap-3">
                <Avatar name={p.display_name} url={p.avatar_url} />
                <div className="min-w-0">
                  <p className="font-semibold">
                    {p.display_name}
                    {p.role === 'admin' && <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-sm text-accent-dark">admin</span>}
                  </p>
                  <p className="text-muted">{p.instruments || '—'}</p>
                </div>
              </div>
              {p.id !== me.id && (
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => toggleRole(p)}>{p.role === 'admin' ? 'Retirer admin' : 'Nommer admin'}</Button>
                  <Button variant="danger" onClick={() => setActive(p, false)}>Ancien membre</Button>
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>

      {former.length > 0 && (
        <section>
          <button onClick={() => setShowFormer((s) => !s)} className="min-h-11 font-semibold text-muted" aria-expanded={showFormer}>
            {showFormer ? '▾' : '▸'} Anciens membres ({former.length})
          </button>
          {showFormer && (
            <ul className="mt-2 flex flex-col gap-2">
              {former.map((p) => (
                <li key={p.id}>
                  <Card className="flex items-center gap-3">
                    <Avatar name={p.display_name} url={p.avatar_url} />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{p.display_name}</p>
                      <p className="text-muted">
                        {formatDate(p.joined_at, { month: 'short', year: 'numeric' })} → {formatDate(p.left_at, { month: 'short', year: 'numeric' })}
                      </p>
                    </div>
                    <Button variant="secondary" onClick={() => setActive(p, true)}>Réactiver</Button>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

function InviteForm({ onDone }: { onDone: (msg?: string) => void }) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [instruments, setInstruments] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.functions.invoke('invite-member', {
      body: { email, display_name: name, instruments, redirect_to: siteUrl() },
    })
    setBusy(false)
    if (error) {
      let text = 'L’invitation n’a pas pu être envoyée.'
      try {
        const body = await (error as { context?: Response }).context?.json()
        if (body?.error) text = body.error
      } catch {
        /* réponse illisible */
      }
      return setError(text)
    }
    if (data?.ok) onDone(`Invitation envoyée à ${email}.`)
  }

  return (
    <Card>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Inviter un membre</h2>
        <Field label="Email" type="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field label="Nom affiché" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="Instrument(s) ou rôle" placeholder="chant, guitare" value={instruments} onChange={(e) => setInstruments(e.target.value)} />
        {error && <Notice kind="error">{error}</Notice>}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>{busy ? 'Envoi…' : 'Envoyer l’invitation'}</Button>
          <Button type="button" variant="ghost" onClick={() => onDone()}>Annuler</Button>
        </div>
      </form>
    </Card>
  )
}
