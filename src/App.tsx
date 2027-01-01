import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { lazy, Suspense, type ReactNode } from 'react'
import { useAuth } from './lib/auth'
import { isConfigured } from './lib/supabase'
import Layout from './components/Layout'
import { LoadError, Spinner } from './components/ui'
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
const AdminMembers = lazy(() => import('./pages/admin/AdminMembers'))
const ConcertsPage = lazy(() => import('./pages/ConcertsPage'))
const DiscussionsPage = lazy(() => import('./pages/DiscussionsPage'))
const AdminPinSetup = lazy(() => import('./pages/admin/AdminLock').then((m) => ({ default: m.AdminPinSetup })))
const AdminLogin = lazy(() => import('./pages/admin/AdminLock').then((m) => ({ default: m.AdminLogin })))
const AdminUnlock = lazy(() => import('./pages/admin/AdminLock').then((m) => ({ default: m.AdminUnlock })))

function Members({ children }: { children: ReactNode }) {
  const { session, profile, inactive, isAdminRole, adminState, justPicked } = useAuth()
  if (!session) return <Navigate to="/connexion" replace />
  if (inactive || !profile) return <InactivePage />
  if (justPicked && isAdminRole && adminState === 'locked') return <AdminLogin />
  return <>{children}</>
}

function AdminOnly({ children }: { children: ReactNode }) {
  const { isAdminRole, adminState, refreshAdmin } = useAuth()
  if (!isAdminRole) return <Navigate to="/" replace />
  if (adminState === 'locked') return <AdminUnlock />
  if (adminState === 'no_pin') return <AdminPinSetup />
  if (adminState === 'unknown') return <LoadError onRetry={() => void refreshAdmin()} />
  return <>{children}</>
}

export default function App() {
  const { loading, offline, session, refreshProfile } = useAuth()

  if (!isConfigured) return <NotConfiguredPage />
  // On attend la session avant de monter le routeur (évite un flash de la page publique).
  if (loading) return <Spinner />
  if (offline) return <div className="mx-auto max-w-md px-4 pt-24"><LoadError onRetry={() => void refreshProfile()} /></div>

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
          <Route path="/discussions" element={<DiscussionsPage />} />
          <Route path="/discussions/:key" element={<DiscussionsPage />} />
          <Route path="/bibliotheque" element={<Navigate to="/morceaux" replace />} />
          <Route path="/concert" element={<Navigate to="/concerts" replace />} />
          <Route path="/morceau/:id" element={<SongPage />} />
          <Route path="/profil" element={<ProfilePage />} />
          <Route path="/admin" element={<AdminOnly><AdminMembers /></AdminOnly>} />
          <Route path="/admin/membres" element={<Navigate to="/admin" replace />} />
          <Route path="/admin/discussions" element={<Navigate to="/admin" replace />} />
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
