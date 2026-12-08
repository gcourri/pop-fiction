import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { isConfigured, supabase } from './supabase'
import type { Profile } from './types'

interface AuthState {
  /** true tant que la session n'est pas connue (évite un flash de la page publique). */
  loading: boolean
  session: Session | null
  profile: Profile | null
  /** Le compte existe mais la personne est « ancien membre ». */
  inactive: boolean
  isAdmin: boolean
  refreshProfile: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(isConfigured)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileFor, setProfileFor] = useState<string | null>(null)

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null)
      setProfileFor(null)
      return
    }
    const { data } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle()
    setProfile((data as Profile | null) ?? null)
    setProfileFor(s.user.id)
  }, [])

  useEffect(() => {
    if (!isConfigured) return
    let cancelled = false

    supabase.auth.getSession().then(async ({ data }) => {
      if (cancelled) return
      setSession(data.session)
      await loadProfile(data.session)
      // Après un clic sur le lien magique, nettoyer les jetons restés dans l'URL.
      if (/access_token=|error_description=|error=/.test(window.location.hash)) {
        history.replaceState(null, '', window.location.pathname + '#/')
      }
      if (!cancelled) setLoading(false)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      // Ne pas appeler Supabase directement dans ce rappel (risque de blocage).
      setTimeout(() => loadProfile(s), 0)
    })

    return () => {
      cancelled = true
      sub.subscription.unsubscribe()
    }
  }, [loadProfile])

  const value: AuthState = {
    // Session connue mais profil pas encore chargé pour cet utilisateur : on attend aussi.
    loading: loading || Boolean(session && profileFor !== session.user.id),
    session,
    profile,
    inactive: Boolean(session && profile && !profile.active),
    isAdmin: Boolean(profile?.active && profile.role === 'admin'),
    refreshProfile: () => loadProfile(session),
    signOut: async () => {
      await supabase.auth.signOut()
      setProfile(null)
    },
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth doit être utilisé dans <AuthProvider>')
  return ctx
}

/** Profil garanti (à utiliser uniquement sous une route protégée). */
export function useMe(): Profile {
  const { profile } = useAuth()
  if (!profile) throw new Error('Profil non chargé')
  return profile
}
