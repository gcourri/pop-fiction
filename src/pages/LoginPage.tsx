import { useEffect, useState, type FormEvent, useMemo } from 'react'
import { lookFor } from '../lib/memberLook'
import InstrumentPicker from '../components/InstrumentPicker'
import { instrument, type Instrument } from '../lib/instruments'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { callFunction, supabase } from '../lib/supabase'
import { OffbitLogo } from '../components/Offbit'
import { Avatar, Button, Field, Logo, Notice, Spinner } from '../components/ui'

interface Member {
  id: string
  display_name: string
  instruments: string
  avatar_url: string | null
}

type Step = 'loading' | 'setup' | 'password' | 'members'

export default function LoginPage() {
  const { setJustPicked } = useAuth()
  const [step, setStep] = useState<Step>('loading')
  const [password, setPassword] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const look = useMemo(() => lookFor(members.map((m) => ({ ...m, active: true }))), [members])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    callFunction<{ setup_needed: boolean }>('member-login', { action: 'status' }).then(({ data, error }) => {
      if (error) setError(error)
      setStep(data?.setup_needed ? 'setup' : 'password')
    })
  }, [])

  async function signInWith(tokenHash: string) {
    setJustPicked(true)
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' })
    if (error) setError('La connexion a échoué. Réessaie.')
  }

  async function checkPassword(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error } = await callFunction<{ members: Member[] }>('member-login', { action: 'members', password })
    setBusy(false)
    if (error || !data) return setError(error ?? 'Erreur inconnue')
    setMembers(data.members)
    setStep('members')
  }

  async function pick(m: Member) {
    setBusy(true)
    setError(null)
    const { data, error } = await callFunction<{ token_hash: string }>('member-login', {
      action: 'login',
      password,
      member_id: m.id,
    })
    if (error || !data) {
      setBusy(false)
      return setError(error ?? 'Erreur inconnue')
    }
    await signInWith(data.token_hash)
    setBusy(false)
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <Link to="/videos" className="mb-8 self-center">
        <Logo className="h-28" />
      </Link>

      {step === 'loading' && <Spinner />}

      {step === 'setup' && <SetupForm onToken={signInWith} />}

      {step === 'password' && (
        <form onSubmit={checkPassword} className="flex flex-col gap-4">
          <h1 className="text-center font-display text-xl font-semibold">Espace membres</h1>
          <Field
            label="Mot de passe du groupe"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <Notice kind="error">{error}</Notice>}
          <Button type="submit" disabled={busy || !password}>
            {busy ? 'Vérification…' : 'Entrer'}
          </Button>
          <p className="text-center text-muted">Tu n’as pas le mot de passe ? Demande-le à un membre du groupe.</p>
        </form>
      )}

      {step === 'members' && (
        <div className="flex flex-col gap-4">
          <h1 className="text-center font-display text-xl font-semibold">Qui es-tu ?</h1>
          {members.length === 0 ? (
            <Notice>Aucun membre pour l’instant.</Notice>
          ) : (
            <ul className="flex flex-col gap-2">
              {members.map((m) => (
                <li key={m.id}>
                  <button
                    onClick={() => pick(m)}
                    disabled={busy}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line bg-card px-4 py-2 text-left hover:border-outline disabled:opacity-60"
                  >
                    <Avatar name={m.display_name} color={look.color(m.id)} label={look.label(m.id)} size={44} />
                    <span>
                      <span className="block text-base font-semibold">{m.display_name}</span>
                      {m.instruments && <span className="text-muted">{m.instruments}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error && <Notice kind="error">{error}</Notice>}
          <p className="text-center text-muted">Ton nom n’est pas dans la liste ? Demande à un admin de t’ajouter.</p>
        </div>
      )}

      <Link to="/videos" className="mt-10 flex min-h-9 items-center justify-center text-muted hl">
        ← Voir les vidéos du groupe
      </Link>
      <OffbitLogo className="mt-10 h-5 self-center" />
    </div>
  )
}

/** Tout premier passage : on crée le premier membre (admin) et le mot de passe du groupe. */
function SetupForm({ onToken }: { onToken: (tokenHash: string) => Promise<void> }) {
  const [name, setName] = useState('')
  const [main, setMain] = useState<Instrument | null>(null)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (password !== confirm) return setError('Les deux mots de passe ne sont pas identiques.')
    setBusy(true)
    setError(null)
    const { data, error } = await callFunction<{ token_hash: string }>('member-login', {
      action: 'setup',
      password,
      display_name: name,
      instruments: main ? instrument(main).label : '',
    })
    if (error || !data) {
      setBusy(false)
      return setError(error ?? 'Erreur inconnue')
    }
    await onToken(data.token_hash)
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <h1 className="text-center font-display text-xl font-semibold">Bienvenue !</h1>
      <p className="text-center text-muted">
        Personne n’est encore inscrit. Tu seras le premier membre, et l’admin du site.
      </p>
      <Field label="Ton nom" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <InstrumentPicker value={main} onChange={setMain} />
      <Field
        label="Choisis le mot de passe du groupe"
        hint="Le même pour tout le monde, 6 caractères minimum. Tu pourras le changer dans Admin → Membres."
        type="password"
        autoComplete="new-password"
        required
        minLength={6}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <Field
        label="Retape le mot de passe"
        type="password"
        autoComplete="new-password"
        required
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
      />
      {error && <Notice kind="error">{error}</Notice>}
      <Button type="submit" disabled={busy}>
        {busy ? 'Création…' : 'Créer le groupe'}
      </Button>
    </form>
  )
}
