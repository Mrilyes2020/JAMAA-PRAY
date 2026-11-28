import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { rpc, supabase, type Membership, type Profile } from '../lib/backend'
import { Empty, Failure, Loading } from '../components/ui'

const SessionContext = createContext<Session | null>(null)
const MembershipContext = createContext<Membership | null>(null)
export const useSession = () => useContext(SessionContext)
export function useMembership() {
  const member = useContext(MembershipContext)
  if (!member) throw new Error('ACCESS_DENIED')
  return member
}
export function useProfile() {
  const session = useSession()
  return useQuery({ queryKey: ['profile', session?.user.id], queryFn: () => rpc<Profile | null>('jamaa_me'),
    enabled: !!session, refetchInterval: 25_000 })
}
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null)
  const client = useQueryClient()
  useEffect(() => {
    const subscription = supabase?.auth.onAuthStateChange((_event, next) => {
      setSession(previous => {
        if (previous?.user.id !== next?.user.id) queueMicrotask(() => client.clear())
        return next
      })
    })
    return () => subscription?.data.subscription.unsubscribe()
  }, [client])
  if (session === undefined) return <main className="wrap section"><Loading /></main>
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>
}
export function Protected() {
  const session = useSession()
  const profile = useProfile()
  const loc = useLocation()
  if (!session) return <Navigate to="/login" state={{ next: loc.pathname + loc.search }} replace />
  if (profile.isPending) return <main className="wrap section"><Loading /></main>
  if (profile.isError && !profile.data) return <main className="wrap section"><Failure error={profile.error} retry={() => void profile.refetch()} /></main>
  const member = profile.data?.memberships.find(m => !m.suspended)
  if (!member) return <main className="wrap section"><Empty>{profile.data ?
    'هذا الحساب موقوف. يرجى التواصل مع الإدارة.' : 'الحساب غير مرتبط بإقامة جامعية.'}</Empty>
    <button className="btn btn-outline" onClick={() => void supabase?.auth.signOut({ scope: 'local' })}>تسجيل الخروج</button></main>
  return <MembershipContext.Provider value={member}><Outlet /></MembershipContext.Provider>
}
export function RequireStaff({ admin = false }: { admin?: boolean }) {
  const { role } = useMembership()
  return role === 'student' || (admin && role !== 'admin') ?
    <Empty>ليس لديك صلاحية الوصول إلى هذه الصفحة.</Empty> : <Outlet />
}
