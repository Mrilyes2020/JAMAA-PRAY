import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMembership, useSession } from './session'
import { rpc, supabase } from '../lib/backend'
import { dateKey, moveDay, type Schedule } from '../lib/prayers'

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}
export function useClock(server?: string, syncedAt = 0) {
  const [local, setLocal] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setLocal(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return server && syncedAt ? Date.parse(server) + Math.max(0, local - syncedAt) : local
}
export function useRealtime() {
  const { residence_id } = useMembership()
  const session = useSession()
  const client = useQueryClient()
  const [connected, setConnected] = useState(false)
  const accessToken = session?.access_token
  useEffect(() => {
    if (!supabase) return
    const api = supabase
    const refresh = () => {
      void client.invalidateQueries({ queryKey: ['residence', residence_id] })
      void client.invalidateQueries({ queryKey: ['profile'] })
    }
    if (accessToken) void api.realtime.setAuth(accessToken)
    const channel = api.channel('residence:' + residence_id, { config: { private: true } })
      .on('broadcast', { event: 'coordination' }, refresh)
      .subscribe(status => {
        setConnected(status === 'SUBSCRIBED')
        if (status === 'SUBSCRIBED') refresh()
      })
    window.addEventListener('online', refresh)
    return () => {
      window.removeEventListener('online', refresh)
      void api.removeChannel(channel)
    }
  }, [client, residence_id, accessToken])
  return connected
}
export function useResidenceQuery<T>(name: string, args: Record<string, unknown> = {}, interval = 20_000) {
  const { residence_id } = useMembership()
  return useQuery({ queryKey: ['residence', residence_id, name, args],
    queryFn: () => rpc<T>(name, { r: residence_id, ...args }), refetchInterval: interval })
}
export function useSchedule(from: string = dateKey(), to = moveDay(from, 6), drafts = false) {
  return useResidenceQuery<Schedule>('jamaa_schedule', { from_day: from, to_day: to, drafts }, 15_000)
}
export function useAction<T = void>(name: string) {
  const { residence_id } = useMembership()
  const client = useQueryClient()
  return useMutation({
    networkMode: 'always', retry: false,
    mutationFn: (values: Record<string, unknown> = {}) => {
      if (!navigator.onLine) throw new Error('OFFLINE')
      return rpc<T>(name, { r: residence_id, ...values })
    },
    onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: ['residence', residence_id] }),
        client.invalidateQueries({ queryKey: ['profile'] })])
    },
  })
}
