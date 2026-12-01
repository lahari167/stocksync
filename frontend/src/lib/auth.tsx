import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, refreshSession, setAccessToken, setSessionExpiredHandler } from './api'
import { setCurrency } from './format'
import type { Me, Organization, Role } from './types'

type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'anonymous'; user: null }
  | { status: 'authenticated'; user: Me }

type AuthContextValue = AuthState & {
  login: (email: string, password: string) => Promise<Me>
  register: (data: { organization_name: string; full_name: string; email: string; password: string }) => Promise<Me>
  logout: () => Promise<void>
  updateOrganization: (org: Organization) => void
  updateUser: (user: Partial<Me>) => void
  can: (minimum: Role) => boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

const RANK: Record<Role, number> = { staff: 1, manager: 2, owner: 3 }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading', user: null })
  const queryClient = useQueryClient()

  const accept = useCallback((access: string, user: Me) => {
    setAccessToken(access)
    setCurrency(user.organization.currency)
    setState({ status: 'authenticated', user })
    return user
  }, [])

  useEffect(() => {
    let cancelled = false
    refreshSession()
      .then((data) => {
        if (cancelled) return
        if (data) accept(data.access, data.user as Me)
        else setState({ status: 'anonymous', user: null })
      })
      .catch(() => !cancelled && setState({ status: 'anonymous', user: null }))
    setSessionExpiredHandler(() => {
      setAccessToken(null)
      queryClient.clear()
      setState({ status: 'anonymous', user: null })
    })
    return () => {
      cancelled = true
    }
  }, [accept, queryClient])

  const login = useCallback(
    async (email: string, password: string) => {
      const data = await api<{ access: string; user: Me }>('/auth/login', { body: { email, password } })
      queryClient.clear()
      return accept(data.access, data.user)
    },
    [accept, queryClient],
  )

  const register = useCallback(
    async (body: { organization_name: string; full_name: string; email: string; password: string }) => {
      const data = await api<{ access: string; user: Me }>('/auth/register', { body })
      queryClient.clear()
      return accept(data.access, data.user)
    },
    [accept, queryClient],
  )

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' })
    } finally {
      setAccessToken(null)
      queryClient.clear()
      setState({ status: 'anonymous', user: null })
    }
  }, [queryClient])

  const updateOrganization = useCallback((org: Organization) => {
    setCurrency(org.currency)
    setState((s) => (s.status === 'authenticated' ? { ...s, user: { ...s.user, organization: org } } : s))
  }, [])

  const updateUser = useCallback((patch: Partial<Me>) => {
    setState((s) => (s.status === 'authenticated' ? { ...s, user: { ...s.user, ...patch } } : s))
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      login,
      register,
      logout,
      updateOrganization,
      updateUser,
      can: (minimum: Role) => state.status === 'authenticated' && RANK[state.user.role] >= RANK[minimum],
    }),
    [state, login, register, logout, updateOrganization, updateUser],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

/** For screens rendered only inside the authenticated shell. */
export function useUser(): Me {
  const auth = useAuth()
  if (auth.status !== 'authenticated') throw new Error('useUser requires an authenticated session')
  return auth.user
}
