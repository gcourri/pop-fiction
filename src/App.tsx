import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { lazy, Suspense, type ReactNode } from 'react'
import { useAuth } from './lib/auth'
import { isConfigured } from './lib/supabase'
import Layout from './components/Layout'
import { Spinner } from './components/ui'
const PublicPage = lazy(() => import('./pages/PublicPage'))
const LoginPage = lazy(() => import('./pages/LoginPage'))
const VotesPage = lazy(() => import('./pages/VotesPage'))
const ProposePage = lazy(() => import('./pages/ProposePage'))
const SongPage = lazy(() => import('./pages/SongPage'))
import RehearsalsPage from './pages/RehearsalsPage'
const LibraryPage = lazy(() => import('./pages/LibraryPage'))
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
import InactivePage from './pages/InactivePage'
import NotConfiguredPage from './pages/NotConfiguredPage'
const AdminHome = lazy(() => import('./pages/admin/AdminHome'))
const AdminMembers = lazy(() => import('./pages/admin/AdminMembers'))
const AdminColors = lazy(() => import('./pages/admin/AdminColors'))
const AdminDiscussions = lazy(() => import('./pages/admin/AdminDiscussions'))
const ConcertsPage = lazy(() => import('./pages/ConcertsPage'))
const DiscussionsPage = lazy(() => import('./pages/DiscussionsPage'))
const TodoPage = lazy(() => import('./pages/TodoPage'))
const TabTrialPage = lazy(() => import('./pages/TabTrialPage'))
const AdminPinSetup = lazy(() => import('./pages/admin/AdminLock').then((m) => ({ default: m.AdminPinSetup })))
const AdminUnlock = lazy(() => import('./pages/admin/AdminLock').then((m) => ({ default: m.AdminUnlock })))

function Members({ children }: { children: ReactNode }) {
  const { session, profile, inactive } = useAuth()
  if (!session) return <Navigate to="/connexion" replace />
  if (inactive || !profile) return <InactivePage />
  return <>{children}</>
}

function AdminOnly({ children }: { children: ReactNode }) {
  const { isAdminRole, adminState } = useAuth()
  if (!isAdminRole) return <Navigate to="/" replace />
  if (adminState === 'locked') return <AdminUnlock />
  if (adminState === 'no_pin') return <AdminPinSetup />
  return <>{children}</>
}

export default function App() {
  const { loading, session } = useAuth()

  if (!isConfigured) return <NotConfiguredPage />
  // On attend la session avant de monter le routeur (évite un flash de la page publique).
  if (loading) return <Spinner />

  return (
    <HashRouter>
      {/* Pages chargées à la demande : on ne télécharge que ce qu'on ouvre. */}
      <Suspense fallback={<Spinner />}>
      <Routes>
        <Route path="/videos" element={<PublicPage />} />
        <Route path="/connexion" element={session ? <Navigate to="/" replace /> : <LoginPage />} />

        {!session && <Route path="/" element={<PublicPage />} />}

        <Route
          element={
            <Members>
              <Layout />
            </Members>
          }
        >
          <Route path="/" element={<RehearsalsPage />} />
          <Route path="/votes" element={<VotesPage />} />
          <Route path="/votes/proposer" element={<ProposePage />} />
          <Route path="/morceaux" element={<LibraryPage />} />
          <Route path="/concerts" element={<ConcertsPage />} />
          <Route path="/a-faire" element={<TodoPage />} />
          <Route path="/essai-tablature" element={<TabTrialPage />} />
          <Route path="/discussions" element={<DiscussionsPage />} />
          <Route path="/discussions/:key" element={<DiscussionsPage />} />
          <Route path="/bibliotheque" element={<Navigate to="/morceaux" replace />} />
          <Route path="/concert" element={<Navigate to="/concerts" replace />} />
          <Route path="/morceau/:id" element={<SongPage />} />
          <Route path="/profil" element={<ProfilePage />} />
          <Route path="/admin" element={<AdminOnly><AdminHome /></AdminOnly>} />
          <Route path="/admin/membres" element={<AdminOnly><AdminMembers /></AdminOnly>} />
          <Route path="/admin/couleurs" element={<AdminOnly><AdminColors /></AdminOnly>} />
          <Route path="/admin/discussions" element={<AdminOnly><AdminDiscussions /></AdminOnly>} />
          <Route path="/historique" element={<Navigate to="/concerts" replace />} />
          <Route path="/video" element={<Navigate to="/concerts" replace />} />
          <Route path="/admin/concerts" element={<Navigate to="/concerts" replace />} />
          <Route path="/admin/regles" element={<Navigate to="/admin" replace />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </HashRouter>
  )
}
