import { resetMemberLook } from './memberLook'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { isConfigured, supabase } from './supabase'
import type { Profile, Right } from './types'

export type AdminState = 'not_admin' | 'no_pin' | 'locked' | 'unlocked' | 'unknown'

interface AuthState {
  /** true tant que la session n'est pas connue (évite un flash de la page publique). */
  loading: boolean
  /** Connecté, mais le profil n'a pas pu se charger (pas de réseau). */
  offline: boolean
  session: Session | null
  profile: Profile | null
  /** Le compte existe mais la personne est « ancien membre ». */
  inactive: boolean
  /** Droits admin utilisables maintenant (rôle admin, et code saisi sur cet appareil s'il en a un). */
  isAdmin: boolean
  /** Rôle admin, même si le code n'a pas encore été saisi sur cet appareil. */
  isAdminRole: boolean
  /** Peut gérer cette partie du site : l'admin, ou un membre à qui il l'a confiée. */
  can: (r: Right) => boolean
  adminState: AdminState
  /** On vient de choisir son nom à la connexion : si c'est un admin, son code est demandé avant d'entrer. */
  justPicked: boolean
  setJustPicked: (on: boolean) => void
  refreshAdmin: () => Promise<void>
  refreshProfile: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(isConfigured)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileFor, setProfileFor] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [adminState, setAdminState] = useState<AdminState>('unknown')
  const [justPicked, setJustPicked] = useState(false)

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null)
      setProfileFor(null)
      return
    }
    setFailed(false)
    const { data, error } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle()
    // Pas de réseau : on garde ce qu'on sait déjà. Rien n'est encore connu : l'écran propose de réessayer.
    if (error) return setFailed(true)
    const p = (data as Profile | null) ?? null
    if (p?.active && p.role === 'admin') {
      const { data: st } = await supabase.rpc('my_admin_state')
      if (typeof st === 'string') setAdminState(st as AdminState)
    } else setAdminState('not_admin')
    setProfile(p)
    setProfileFor(s.user.id)
  }, [])

  useEffect(() => {
    if (!isConfigured) return
    let cancelled = false

    supabase.auth.getSession().then(async ({ data }) => {
      if (cancelled) return
      setSession(data.session)
      await loadProfile(data.session)
      if (!cancelled) setLoading(false)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      resetMemberLook()
      // Ne pas appeler Supabase directement dans ce rappel (risque de blocage).
      setTimeout(() => loadProfile(s), 0)
    })

    return () => {
      cancelled = true
      sub.subscription.unsubscribe()
    }
  }, [loadProfile])

  const isAdmin = Boolean(profile?.active && profile.role === 'admin' && (adminState === 'no_pin' || adminState === 'unlocked'))
  const unknown = Boolean(session && profileFor !== session.user.id)
  const value: AuthState = {
    // Session connue mais profil pas encore chargé pour cet utilisateur : on attend aussi.
    loading: loading || (unknown && !failed),
    offline: unknown && failed,
    session,
    profile,
    inactive: Boolean(session && profile && !profile.active),
    isAdminRole: Boolean(profile?.active && profile.role === 'admin'),
    isAdmin,
    can: (r) => isAdmin || Boolean(profile?.active && profile.role === 'member' && profile.rights?.includes(r)),
    adminState,
    justPicked,
    setJustPicked,
    refreshAdmin: async () => {
      const { data: st } = await supabase.rpc('my_admin_state')
      if (typeof st === 'string') setAdminState(st as AdminState)
    },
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
