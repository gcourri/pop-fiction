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
import ConcertPage from './pages/ConcertPage'
import LibraryPage from './pages/LibraryPage'
import ProfilePage from './pages/ProfilePage'
import InactivePage from './pages/InactivePage'
import NotConfiguredPage from './pages/NotConfiguredPage'
import AdminHome from './pages/admin/AdminHome'
import AdminMembers from './pages/admin/AdminMembers'
import AdminSoon from './pages/admin/AdminSoon'

function Members({ children }: { children: ReactNode }) {
  const { session, profile, inactive } = useAuth()
  if (!session) return <Navigate to="/connexion" replace />
  if (inactive || !profile) return <InactivePage />
  return <>{children}</>
}

function AdminOnly({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth()
  return isAdmin ? <>{children}</> : <Navigate to="/" replace />
}

export default function App() {
  const { loading, session } = useAuth()

  if (!isConfigured) return <NotConfiguredPage />
  // On attend la session avant de monter le routeur : les jetons du lien magique
  // sont dans le hash de l'URL et ne doivent pas être pris pour une route.
  if (loading) return <Spinner />

  return (
    <HashRouter>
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
          <Route path="/" element={<HomePage />} />
          <Route path="/votes" element={<VotesPage />} />
          <Route path="/concert" element={<ConcertPage />} />
          <Route path="/bibliotheque" element={<LibraryPage />} />
          <Route path="/profil" element={<ProfilePage />} />
          <Route path="/admin" element={<AdminOnly><AdminHome /></AdminOnly>} />
          <Route path="/admin/membres" element={<AdminOnly><AdminMembers /></AdminOnly>} />
          <Route path="/admin/regles" element={<AdminOnly><AdminSoon title="Règles" phase={2} /></AdminOnly>} />
          <Route path="/admin/concerts" element={<AdminOnly><AdminSoon title="Concerts et vidéos" phase={5} /></AdminOnly>} />
          <Route path="/admin/corrections" element={<AdminOnly><AdminSoon title="Corrections" phase={3} /></AdminOnly>} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  )
}
