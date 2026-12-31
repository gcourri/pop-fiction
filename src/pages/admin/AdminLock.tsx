import { useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import CodeBoxes from '../../components/CodeBoxes'
import { Card, Logo, Notice, PageTitle } from '../../components/ui'

const CODE = 4

/** Saisie du code admin sur cet appareil : il part tout seul au dernier chiffre. */
export function AdminUnlock() {
  const { refreshAdmin } = useAuth()
  const [pin, setPin] = useState('')
  /** Les codes créés avant la règle des 4 chiffres peuvent en avoir 5 ou 6. */
  const [old, setOld] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  async function check(p: string) {
    setBusy(true)
    const { data, error } = await supabase.rpc('unlock_admin', { p_pin: p })
    if (!error && data) return refreshAdmin()
    setBusy(false)
    setPin('')
    setError(error ? error.message : 'Code incorrect.')
    window.setTimeout(() => input.current?.focus(), 0)
  }
  function type(v: string) {
    setError(null)
    setPin(v)
    if (!old && v.length === CODE) void check(v)
  }

  return (
    <div className="mx-auto max-w-sm">
      <PageTitle>Code admin</PageTitle>
      <Card>
        <form onSubmit={(e) => { e.preventDefault(); if (pin.length >= CODE) void check(pin) }} className="flex flex-col gap-4 py-2 text-center">
          <CodeBoxes key={String(old)} label="Code admin" length={old ? 6 : CODE} value={pin} onChange={type} bad={error !== null} disabled={busy} autoFocus input={input} />
          <p className={`text-sm ${error ? 'text-red-400' : 'text-muted'}`} role={error ? 'alert' : undefined}>{busy ? 'Vérification…' : error ?? 'Demandé seulement à la connexion.'}</p>
          {old && <button type="submit" disabled={busy || pin.length < CODE} className="ov min-h-11 rounded-md bg-ink font-semibold text-paper disabled:opacity-40">Valider</button>}
        </form>
      </Card>
      <div className="mt-2 flex flex-col items-center text-sm text-muted">
        <button onClick={() => { setOld(!old); setPin(''); setError(null) }} className="min-h-9 hover:text-ink">{old ? 'Mon code a 4 chiffres' : 'Mon code a 5 ou 6 chiffres'}</button>
      </div>
    </div>
  )
}

/** Juste après avoir touché son nom à la connexion, quand c'est celui d'un admin. */
export function AdminLogin() {
  const { setJustPicked, signOut } = useAuth()
  const link = 'min-h-9 hover:text-ink'
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <Logo className="mb-8 h-28 self-center" />
      <AdminUnlock />
      <div className="mt-6 flex flex-col items-center gap-1 text-muted">
        <button onClick={() => setJustPicked(false)} className={`${link} font-semibold`}>Entrer sans les droits admin</button>
        <button onClick={() => void signOut()} className={link}>Ce n’est pas moi</button>
      </div>
    </div>
  )
}

/** Création (ou changement) du code admin : on le tape deux fois, il s'enregistre tout seul. */
export function AdminPinForm({ first }: { first: boolean }) {
  const { refreshAdmin } = useAuth()
  const [pin, setPin] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const firstInput = useRef<HTMLInputElement>(null)
  const second = useRef<HTMLInputElement>(null)
  const confirming = pin.length === CODE

  function restart(text: string) {
    setPin('')
    setAgain('')
    setMsg({ kind: 'error', text })
    window.setTimeout(() => firstInput.current?.focus(), 0)
  }
  async function save(v: string) {
    if (v !== pin) return restart('Les deux codes sont différents. Recommence.')
    setBusy(true)
    const { error } = await supabase.rpc('set_my_admin_pin', { p_pin: v })
    setBusy(false)
    if (error) return restart(error.message)
    setPin('')
    setAgain('')
    setMsg({ kind: 'ok', text: first ? 'Code créé. Retiens-le bien !' : 'Code changé. Tes autres appareils te le redemanderont.' })
    await refreshAdmin()
  }

  return (
    <div className="flex flex-col gap-3 text-center">
      <p className="font-semibold">{confirming ? 'Retape-le' : first ? 'Choisis 4 chiffres' : 'Nouveau code'}</p>
      {confirming
        ? <CodeBoxes key="b" label="Retape le code" value={again} disabled={busy} autoFocus input={second} onChange={(v) => { setAgain(v); if (v.length === CODE) void save(v) }} />
        : <CodeBoxes key="a" label={first ? 'Nouveau code admin' : 'Nouveau code'} value={pin} autoFocus={first} input={firstInput} onChange={(v) => { setMsg(null); setPin(v) }} />}
      {confirming && !busy && <button onClick={() => { setPin(''); setAgain(''); window.setTimeout(() => firstInput.current?.focus(), 0) }} className="min-h-8 text-sm text-muted hover:text-ink">Recommencer</button>}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
    </div>
  )
}

export function AdminPinSetup() {
  return (
    <div className="mx-auto max-w-sm">
      <PageTitle>Ton code admin</PageTitle>
      <Card>
        <AdminPinForm first />
        <p className="mt-4 text-center text-sm text-muted">Le mot de passe du groupe est commun : ce code empêche quelqu’un d’autre d’utiliser l’admin à ton nom.</p>
      </Card>
    </div>
  )
}
