import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import { useAuth } from './lib/auth'
import { isConfigured } from './lib/supabase'
import Layout from './components/Layout'
import { Spinner } from './components/ui'
import PublicPage from './pages/PublicPage'
import LoginPage from './pages/LoginPage'
import HomePage from './pages/HomePage'
import VotesPage from './pages/VotesPage'
import ProposePage from './pages/ProposePage'
import SongPage from './pages/SongPage'
import ScenePage from './pages/ScenePage'
import ConcertPage from './pages/ConcertPage'
import LibraryPage from './pages/LibraryPage'
import ProfilePage from './pages/ProfilePage'
import InactivePage from './pages/InactivePage'
import NotConfiguredPage from './pages/NotConfiguredPage'
import AdminHome from './pages/admin/AdminHome'
import AdminMembers from './pages/admin/AdminMembers'
import AdminRules from './pages/admin/AdminRules'
import AdminCorrections from './pages/admin/AdminCorrections'
import AdminConcerts from './pages/admin/AdminConcerts'
import { AdminPinSetup, AdminUnlock } from './pages/admin/AdminLock'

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
      <Routes>
        <Route path="/videos" element={<PublicPage />} />
        <Route path="/connexion" element={session ? <Navigate to="/" replace /> : <LoginPage />} />

        {!session && <Route path="/" element={<PublicPage />} />}

        <Route path="/scene/:id" element={<Members><ScenePage /></Members>} />

        <Route
          element={
            <Members>
              <Layout />
            </Members>
          }
        >
          <Route path="/" element={<HomePage />} />
          <Route path="/votes" element={<VotesPage />} />
          <Route path="/votes/proposer" element={<ProposePage />} />
          <Route path="/concert" element={<ConcertPage />} />
          <Route path="/bibliotheque" element={<LibraryPage />} />
          <Route path="/morceau/:id" element={<SongPage />} />
          <Route path="/profil" element={<ProfilePage />} />
          <Route path="/admin" element={<AdminOnly><AdminHome /></AdminOnly>} />
          <Route path="/admin/membres" element={<AdminOnly><AdminMembers /></AdminOnly>} />
          <Route path="/admin/regles" element={<AdminOnly><AdminRules /></AdminOnly>} />
          <Route path="/admin/concerts" element={<AdminOnly><AdminConcerts /></AdminOnly>} />
          <Route path="/admin/corrections" element={<AdminOnly><AdminCorrections /></AdminOnly>} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  )
}
