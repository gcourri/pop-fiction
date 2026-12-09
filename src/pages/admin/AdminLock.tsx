import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { Button, Card, Field, Notice, PageTitle } from '../../components/ui'

/** Saisie du code admin sur cet appareil. */
export function AdminUnlock() {
  const { refreshAdmin } = useAuth()
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.rpc('unlock_admin', { p_pin: pin })
    setBusy(false)
    if (error) return setError(error.message)
    if (!data) {
      setPin('')
      return setError('Code incorrect.')
    }
    await refreshAdmin()
  }

  return (
    <div className="mx-auto max-w-sm">
      <PageTitle>🔒 Code admin</PageTitle>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <p className="text-muted">Pour utiliser l’admin sur cet appareil, saisis ton code personnel. Il ne sera plus demandé ici ensuite.</p>
          <Field label="Code" type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{4,6}" maxLength={6} required autoFocus value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
          {error && <Notice kind="error">{error}</Notice>}
          <Button type="submit" disabled={busy || pin.length < 4}>{busy ? 'Vérification…' : 'Déverrouiller'}</Button>
        </form>
      </Card>
      <p className="mt-3 text-sm text-muted">Code oublié ? Un autre admin ne peut pas le voir : il faut l’effacer depuis Supabase (voir la notice du site), puis en recréer un.</p>
    </div>
  )
}

/** Création (ou changement) du code admin. */
export function AdminPinForm({ first, onDone }: { first: boolean; onDone?: () => void }) {
  const { refreshAdmin } = useAuth()
  const [pin, setPin] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pin !== again) return setMsg({ kind: 'error', text: 'Les deux codes ne correspondent pas.' })
    setBusy(true)
    setMsg(null)
    const { error } = await supabase.rpc('set_my_admin_pin', { p_pin: pin })
    setBusy(false)
    if (error) return setMsg({ kind: 'error', text: error.message })
    setPin('')
    setAgain('')
    setMsg({ kind: 'ok', text: first ? 'Code créé. Retiens-le bien !' : 'Code changé. Tes autres appareils te le redemanderont.' })
    await refreshAdmin()
    onDone?.()
  }

  const digits = (f: (v: string) => void) => (e: { target: { value: string } }) => f(e.target.value.replace(/\D/g, ''))
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label={first ? 'Choisis un code (4 à 6 chiffres)' : 'Nouveau code (4 à 6 chiffres)'} type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} required value={pin} onChange={digits(setPin)} />
      <Field label="Retape-le" type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} required value={again} onChange={digits(setAgain)} />
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div><Button type="submit" disabled={busy || pin.length < 4}>{first ? 'Créer mon code' : 'Changer mon code'}</Button></div>
    </form>
  )
}

export function AdminPinSetup() {
  return (
    <div className="mx-auto max-w-sm">
      <PageTitle>🔒 Ton code admin</PageTitle>
      <Card>
        <p className="mb-4 text-muted">
          Tout le groupe partage le même mot de passe : sans code, n’importe qui pourrait se connecter à ton nom et utiliser l’admin.
          Choisis un code personnel ; il te sera demandé une fois sur chaque appareil.
        </p>
        <AdminPinForm first />
      </Card>
    </div>
  )
}
