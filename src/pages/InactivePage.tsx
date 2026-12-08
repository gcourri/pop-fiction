import { useAuth } from '../lib/auth'
import { Button, Logo } from '../components/ui'

export default function InactivePage() {
  const { profile, signOut } = useAuth()
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <Logo className="text-3xl" />
      <h1 className="font-display text-2xl font-bold">Accès fermé</h1>
      <p className="text-muted">
        {profile
          ? 'Ton compte est marqué « ancien membre ». Merci pour tout ce que tu as joué avec le groupe ! Si c’est une erreur, contacte un admin.'
          : 'Ton compte n’est pas encore prêt. Contacte un admin du groupe.'}
      </p>
      <Button variant="secondary" onClick={signOut}>Se déconnecter</Button>
    </div>
  )
}
