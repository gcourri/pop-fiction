import { Link } from 'react-router-dom'
import { PageTitle } from '../../components/ui'

const LINKS = [
  { to: '/admin/membres', title: 'Membres', text: 'Ajouter, nommer admin, ancien membre, mot de passe du groupe' },
  { to: '/admin/regles', title: 'Règles', text: 'Majorité, vetos, délai avant de reproposer' },
  { to: '/admin/concerts', title: 'Concerts et vidéos', text: 'Créer un concert, programme, qui joue quoi, vidéos, page publique' },
  { to: '/admin/corrections', title: 'Corrections', text: 'Changer le statut, archiver, corriger ou supprimer un morceau' },
]

export default function AdminHome() {
  return (
    <div>
      <PageTitle>Admin</PageTitle>
      <ul className="flex flex-col gap-2">
        {LINKS.map((l) => (
          <li key={l.to}>
            <Link to={l.to} className="block rounded-xl border border-line bg-card px-4 py-3 hover:border-accent">
              <span className="block font-semibold">{l.title}</span>
              <span className="text-muted">{l.text}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
