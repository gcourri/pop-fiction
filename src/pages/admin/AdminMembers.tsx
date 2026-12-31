import { AudioLines, Check, ChevronDown, Music, Ticket, type LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { resetMemberLook } from '../../lib/memberLook'
import { callFunction, supabase } from '../../lib/supabase'
import { useMe } from '../../lib/auth'
import { formatDate } from '../../lib/format'
import type { Profile, Right } from '../../lib/types'
import InstrumentPicker from '../../components/InstrumentPicker'
import { instrument, mainInstrument, withMain, type Instrument } from '../../lib/instruments'
import { baseInitials } from '../../lib/members'
import { Avatar, Button, Card, Field, Notice, PageTitle, Spinner } from '../../components/ui'

const RIGHTS: { key: Right; label: string; text: string; icon: LucideIcon }[] = [
  { key: 'repertoire', label: 'Répertoire', text: 'Choisir dans le classement, clore un vote, archiver', icon: Music },
  { key: 'repetitions', label: 'Répétitions', text: 'Proposer et valider les dates, faire le programme', icon: AudioLines },
  { key: 'concerts', label: 'Concerts', text: 'Créer un concert, faire son programme, le clôturer', icon: Ticket },
]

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

  /** Le bouton change tout de suite ; en cas d'échec il revient. */
  async function toggleRight(p: Profile, r: Right) {
    const old = p.rights ?? []
    const next = old.includes(r) ? old.filter((x) => x !== r) : [...old, r]
    const put = (rights: Right[]) => setMembers((list) => list?.map((m) => (m.id === p.id ? { ...m, rights } : m)) ?? null)
    setMsg(null)
    put(next)
    const { error } = await supabase.rpc('set_member_rights', { p_member: p.id, p_rights: next })
    if (!error) return
    put(old)
    setMsg({ kind: 'error', text: `Droits de ${p.display_name} non enregistrés.` })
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
        <PageTitle action={!showInvite && <Button onClick={() => setShowInvite(true)}>Ajouter</Button>}>Membres</PageTitle>
      </div>

      {showInvite && <AddMemberForm onDone={(text) => { setShowInvite(false); if (text) { setMsg({ kind: 'ok', text }); load() } }} />}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <ul className="flex flex-col divide-y divide-line rounded-xl bg-card px-3.5">
        {active.map((p) => {
          const open = tuning === p.id
          const mine = p.rights ?? []
          return (
            <li key={p.id} className="py-2.5">
              <button onClick={() => setTuning(open ? null : p.id)} aria-expanded={open} className="flex min-h-11 w-full items-center gap-3 text-left">
                <Avatar id={p.id} name={p.display_name} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{p.display_name}</span>
                  <span className="block truncate text-sm text-muted">{p.instruments ? instrument(mainInstrument(p.instruments)).label : 'Instrument à choisir'}</span>
                </span>
                <span className="text-right text-sm">{p.role === 'admin' ? <span className="font-semibold">Admin</span> : mine.length === RIGHTS.length ? 'Les trois droits' : RIGHTS.filter((r) => mine.includes(r.key)).map((r) => r.label).join(', ')}</span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform duration-500 ${open ? 'rotate-180' : ''}`} aria-hidden />
              </button>
              {open && (
                <div className="reveal flex flex-col gap-4 pt-3 pb-1.5">
                  {p.role !== 'admin' && (
                    <div>
                      <p className="mb-1.5 text-sm text-muted">Peut gérer</p>
                      <ul className="flex flex-col gap-1.5">
                        {RIGHTS.map((r) => {
                          const on = mine.includes(r.key)
                          return (
                            <li key={r.key}>
                              <button role="switch" aria-checked={on} onClick={() => void toggleRight(p, r.key)} className={`ov flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left ${on ? 'bg-ink text-paper' : 'bg-ink/[0.05]'}`}>
                                <r.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} aria-hidden />
                                <span className="min-w-0 flex-1"><span className="block font-semibold">{r.label}</span><span className={`block text-[13px] leading-snug ${on ? 'text-paper/65' : 'text-muted'}`}>{r.text}</span></span>
                                {on && <Check className="h-4 w-4 shrink-0" aria-hidden />}
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )}
                  <div>
                    <InstrumentPicker value={p.instruments ? mainInstrument(p.instruments) : null} onChange={(k) => setMain(p, k)} />
                  </div>
                  {p.id !== me.id && (
                    <div className="flex justify-between text-sm">
                      <button onClick={() => toggleRole(p)} className="min-h-9 font-semibold">{p.role === 'admin' ? 'Retirer admin' : 'Nommer admin'}</button>
                      <button onClick={() => setActive(p, false)} className="min-h-9 text-red-400">Ancien membre</button>
                    </div>
                  )}
                </div>
              )}
            </li>
          )
        })}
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
