import { Link } from 'react-router-dom'
import { EmptyState, PageTitle } from '../../components/ui'

export default function AdminSoon({ title, phase }: { title: string; phase: number }) {
  return (
    <div>
      <Link to="/admin" className="mb-2 inline-flex min-h-11 items-center text-muted hover:underline">← Admin</Link>
      <PageTitle>{title}</PageTitle>
      <EmptyState title="Bientôt disponible" text={`Cette partie arrive avec l’étape ${phase} du site.`} />
    </div>
  )
}
