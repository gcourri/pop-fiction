import { Link } from 'react-router-dom'
import { PageTitle } from '../../components/ui'

const LINKS = [
  { to: '/admin/membres', title: 'Membres', text: 'Ajouter, nommer admin, ancien membre, mot de passe du groupe' },
  { to: '/admin/couleurs', title: 'Couleurs', text: 'Fond, lumière, accent, cases : essaie et trouve ta combinaison' },
  { to: '/admin/discussions', title: 'Discussions', text: 'Activer la discussion générale et celle des morceaux' },
]

export default function AdminHome() {
  return (
    <div>
      <PageTitle>Admin</PageTitle>
      <p className="-mt-3 mb-3 text-muted">Le reste (concerts, vidéos, archiver un morceau, valider un vote) se fait directement dans les pages, avec les boutons que toi seul vois.</p>
      <ul className="flex flex-col gap-2">
        {LINKS.map((l) => (
          <li key={l.to}>
            <Link to={l.to} className="block rounded-xl border border-line bg-card px-4 py-3 hover:border-outline">
              <span className="block font-semibold">{l.title}</span>
              <span className="text-muted">{l.text}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
