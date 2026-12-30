import { ChevronLeft } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { resetMemberLook } from '../../lib/memberLook'
import { Link } from 'react-router-dom'
import { callFunction, supabase } from '../../lib/supabase'
import { useMe } from '../../lib/auth'
import { formatDate } from '../../lib/format'
import type { Profile } from '../../lib/types'
import InstrumentPicker from '../../components/InstrumentPicker'
import { alsoPlays, instrument, mainInstrument, withMain, type Instrument } from '../../lib/instruments'
import { baseInitials } from '../../lib/members'
import { Avatar, Button, Card, Field, Notice, PageTitle, Spinner } from '../../components/ui'

export default function AdminMembers() {
  const me = useMe()
  const [members, setMembers] = useState<Profile[] | null>(null)
  const [showInvite, setShowInvite] = useState(false)
  /** Membre dont on choisit l'instrument. */
  const [tuning, setTuning] = useState<string | null>(null)
  const [showFormer, setShowFormer] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const load = useCallback(async () => {
    resetMemberLook()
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
    if (!active && !confirm(`Passer ${p.display_name} en ancien membre ?\n\nIl ou elle n’apparaîtra plus dans la liste de connexion. Son historique reste visible, et ses morceaux en cours lui sont retirés.`)) return
    run(() => supabase.rpc('set_member_active', { p_member: p.id, p_active: active }),
      active ? `${p.display_name} est de nouveau membre actif.` : `${p.display_name} est maintenant ancien membre.`)
  }

  function setMain(p: Profile, k: Instrument) {
    setTuning(null)
    run(() => supabase.from('profiles').update({ instruments: withMain(k, p.instruments) }).eq('id', p.id), `${p.display_name} : ${instrument(k).label.toLowerCase()}. Sa pastille a changé partout.`)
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
        <Link to="/admin" className="inline-flex min-h-9 items-center gap-1 text-muted hl"><ChevronLeft className="h-4 w-4" aria-hidden /> Admin</Link>
        <PageTitle action={!showInvite && <Button onClick={() => setShowInvite(true)}>Ajouter</Button>}>Membres</PageTitle>
      </div>

      {showInvite && <AddMemberForm onDone={(text) => { setShowInvite(false); if (text) { setMsg({ kind: 'ok', text }); load() } }} />}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <ul className="flex flex-col gap-2">
        {active.map((p) => (
          <li key={p.id}>
            <Card className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="flex flex-1 items-center gap-3">
                <Avatar id={p.id} name={p.display_name} />
                <div className="min-w-0">
                  <p className="font-semibold">
                    {p.display_name}
                    {p.role === 'admin' && <span className="ml-2 rounded-md bg-accent-soft px-2 py-0.5 text-sm text-accent-dark">admin</span>}
                  </p>
                  <button onClick={() => setTuning(tuning === p.id ? null : p.id)} aria-expanded={tuning === p.id} className="text-left text-muted hover:text-ink">{p.instruments ? [instrument(mainInstrument(p.instruments)).label, alsoPlays(p.instruments)].filter(Boolean).join(', ') : 'Choisir l’instrument'} <span className="text-ink">{p.instruments ? 'Changer' : ''}</span></button>
                </div>
              </div>
              {p.id !== me.id && (
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => toggleRole(p)}>{p.role === 'admin' ? 'Retirer admin' : 'Nommer admin'}</Button>
                  <Button variant="danger" onClick={() => setActive(p, false)}>Ancien membre</Button>
                </div>
              )}
              {tuning === p.id && <div className="reveal sm:basis-full"><InstrumentPicker value={p.instruments ? mainInstrument(p.instruments) : null} onChange={(k) => setMain(p, k)} /></div>}
            </Card>
          </li>
        ))}
      </ul>

      {former.length > 0 && (
        <section>
          <button onClick={() => setShowFormer((s) => !s)} className="min-h-9 font-semibold text-muted" aria-expanded={showFormer}>
            {showFormer ? '▾' : '▸'} Anciens membres ({former.length})
          </button>
          {showFormer && (
            <ul className="mt-2 flex flex-col gap-2">
              {former.map((p) => (
                <li key={p.id}>
                  <Card className="flex items-center gap-3">
                    <Avatar id={p.id} name={p.display_name} />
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

      <BandPasswordCard />
    </div>
  )
}

function AddMemberForm({ onDone }: { onDone: (msg?: string) => void }) {
  const [name, setName] = useState('')
  const [main, setMain] = useState<Instrument | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!main) return setError('Choisis son instrument principal : il donne sa couleur à la pastille.')
    setBusy(true)
    setError(null)
    const { error } = await callFunction<{ ok: boolean }>('create-member', { display_name: name, instruments: instrument(main).label })
    setBusy(false)
    if (error) return setError(error)
    onDone(`${name.trim()} est ajouté(e). Donne-lui le mot de passe du groupe pour se connecter.`)
  }

  return (
    <Card>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="title">Nouveau<br />membre</h2>
          <Avatar name={name} label={baseInitials(name).slice(0, 2) || '?'} color={main ? instrument(main).color : undefined} size={60} />
        </div>
        <Field label="Prénom" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <InstrumentPicker value={main} onChange={setMain} />
        {error && <Notice kind="error">{error}</Notice>}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>{busy ? 'Ajout…' : `Ajouter ${name.trim() || ''}`}</Button>
          <Button type="button" variant="ghost" onClick={() => onDone()}>Annuler</Button>
        </div>
      </form>
    </Card>
  )
}

function BandPasswordCard() {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.rpc('set_band_password', { p_password: password })
    setBusy(false)
    if (error) return setMsg({ kind: 'error', text: error.message })
    setMsg({ kind: 'ok', text: 'Mot de passe changé. Pense à prévenir le groupe.' })
    setPassword('')
    setOpen(false)
  }

  return (
    <Card>
      <h2 className="text-base font-semibold">Mot de passe du groupe</h2>
      <p className="text-muted">Le même pour tout le monde. Ceux qui sont déjà connectés le restent.</p>
      {msg && <div className="mt-3"><Notice kind={msg.kind}>{msg.text}</Notice></div>}
      {open ? (
        <form onSubmit={submit} className="mt-3 flex flex-col gap-3">
          <Field label="Nouveau mot de passe" type="text" autoComplete="off" minLength={6} required value={password} onChange={(e) => setPassword(e.target.value)} hint="6 caractères minimum." />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>Enregistrer</Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Annuler</Button>
          </div>
        </form>
      ) : (
        <Button variant="secondary" className="mt-3" onClick={() => { setOpen(true); setMsg(null) }}>Changer le mot de passe</Button>
      )}
    </Card>
  )
}
