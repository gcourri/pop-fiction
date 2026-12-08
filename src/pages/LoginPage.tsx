import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { siteUrl, supabase } from '../lib/supabase'
import { Button, Field, Logo, Notice } from '../components/ui'

// Le code à 6 chiffres n'apparaît dans l'email que si le modèle Supabase contient {{ .Token }}
// (modifiable seulement avec un SMTP personnalisé). Mettre VITE_EMAIL_CODE=1 une fois fait.
const SHOW_CODE = import.meta.env.VITE_EMAIL_CODE === '1'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function sendLink(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false, emailRedirectTo: siteUrl() },
    })
    setBusy(false)
    if (error) {
      setError(
        /not allowed|signups|not found/i.test(error.message)
          ? 'Cette adresse n’est pas encore inscrite. Demande à un admin du groupe de t’inviter.'
          : /rate|seconds/i.test(error.message)
            ? 'Trop de demandes d’affilée. Attends une minute et réessaie.'
            : 'Impossible d’envoyer le lien. Vérifie l’adresse et réessaie.',
      )
      return
    }
    setSent(true)
  }

  async function verifyCode(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' })
    setBusy(false)
    if (error) setError('Code incorrect ou expiré. Demande un nouveau lien.')
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <Link to="/videos" className="mb-8 self-center"><Logo className="text-3xl" /></Link>
      <h1 className="mb-2 text-center font-display text-2xl font-bold">Espace membres</h1>

      {!sent ? (
        <form onSubmit={sendLink} className="flex flex-col gap-4">
          <p className="text-center text-muted">Pas de mot de passe : on t’envoie un lien de connexion par email.</p>
          <Field
            label="Ton adresse email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="prenom@exemple.fr"
          />
          {error && <Notice kind="error">{error}</Notice>}
          <Button type="submit" disabled={busy || !email}>
            {busy ? 'Envoi…' : 'Recevoir le lien de connexion'}
          </Button>
        </form>
      ) : (
        <div className="flex flex-col gap-4">
          <Notice kind="ok">
            C’est envoyé ! Ouvre l’email reçu sur <strong>{email}</strong> et touche le lien.
          </Notice>
          {SHOW_CODE && <form onSubmit={verifyCode} className="flex flex-col gap-3">
            <Field
              label="Ou saisis le code reçu dans l’email"
              hint="Pratique si tu utilises l’app installée sur l’écran d’accueil."
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={10}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
            {error && <Notice kind="error">{error}</Notice>}
            <Button type="submit" variant="secondary" disabled={busy || code.length < 6}>
              {busy ? 'Vérification…' : 'Me connecter avec le code'}
            </Button>
          </form>}
          <Button variant="ghost" onClick={() => { setSent(false); setCode(''); setError(null) }}>
            Changer d’adresse ou renvoyer
          </Button>
        </div>
      )}

      <Link to="/videos" className="mt-10 flex min-h-11 items-center justify-center text-muted underline-offset-4 hover:underline">
        ← Voir les vidéos du groupe
      </Link>
    </div>
  )
}
