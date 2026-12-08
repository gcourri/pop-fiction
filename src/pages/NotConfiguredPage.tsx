import { Logo } from '../components/ui'

export default function NotConfiguredPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <Logo className="text-3xl" />
      <p className="text-muted">
        Le site n’est pas encore relié à sa base de données. Il manque <code>VITE_SUPABASE_URL</code> et{' '}
        <code>VITE_SUPABASE_ANON_KEY</code> (voir le README).
      </p>
    </div>
  )
}
