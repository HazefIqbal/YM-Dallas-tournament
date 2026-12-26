import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { getMyRole, messageOf } from './api'
import { supabase } from './supabase'
import type { Role } from './types'

interface Auth {
  /** undefined while loading */
  userId: string | null | undefined
  email: string
  role: Role | null | undefined
  error: string | null
  retry: () => void
}
const Context = createContext<Auth | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<{ id: string; email: string } | null | undefined>()
  const [role, setRole] = useState<Role | null | undefined>()
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const { data } = supabase().auth.onAuthStateChange((_event, session) => {
      const next = session?.user
      setUser((prev) => (next ? (prev?.id === next.id ? prev : { id: next.id, email: next.email ?? '' }) : null))
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = user?.id
  useEffect(() => {
    setRole(undefined)
    setError(null)
    if (!userId) return
    let active = true
    getMyRole().then((r) => active && setRole(r), (e) => active && setError(messageOf(e)))
    return () => { active = false }
  }, [userId, attempt])

  return (
    <Context value={{ userId: user === undefined ? undefined : (user?.id ?? null), email: user?.email ?? '', role, error, retry: () => setAttempt((n) => n + 1) }}>
      {children}
    </Context>
  )
}
export function useAuth(): Auth {
  const auth = useContext(Context)
  if (!auth) throw new Error('useAuth must be used inside AuthProvider')
  return auth
}
