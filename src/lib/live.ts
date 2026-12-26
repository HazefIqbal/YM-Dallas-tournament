import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { messageOf } from './api'
import { supabase } from './supabase'

/*
 * One shared Realtime channel tells every open view to refetch. Polling runs alongside it:
 * slowly while connected, quickly while not, so a dropped socket never leaves stale scores.
 */
const POLL_CONNECTED = 60_000
const POLL_DISCONNECTED = 10_000

const refreshers = new Set<() => void>()
const statusListeners = new Set<() => void>()
let connected = false
let started = false

function setConnected(value: boolean) {
  if (connected === value) return
  connected = value
  statusListeners.forEach((l) => l())
}
const refreshAll = () => refreshers.forEach((r) => r())

function start() {
  if (started) return
  started = true
  supabase()
    .channel('tournament-updates')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tournaments' }, refreshAll)
    .subscribe((status) => {
      const now = status === 'SUBSCRIBED'
      if (now && !connected) refreshAll() // catch up on anything missed while offline
      setConnected(now)
    })
  window.addEventListener('online', refreshAll)
  window.addEventListener('offline', () => setConnected(false))
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refreshAll())
}

export const useConnected = () =>
  useSyncExternalStore((l) => (statusListeners.add(l), () => statusListeners.delete(l)), () => connected)

export interface Live<T> {
  data: T | undefined
  error: string | null
  /** When the data was last confirmed with the server. */
  checkedAt: number | null
  reload: () => Promise<void>
}

/** Load data and keep it current. `key` identifies what is being loaded. */
export function useLive<T>(key: string, load: () => Promise<T>): Live<T> {
  const [state, setState] = useState<{ key: string; data?: T; error: string | null; checkedAt: number | null }>({ key, error: null, checkedAt: null })
  const loader = useRef(load)
  loader.current = load
  const sequence = useRef(0)
  const isConnected = useConnected()

  const reload = useCallback(async () => {
    const mine = ++sequence.current
    try {
      const data = await loader.current()
      if (mine === sequence.current) setState({ key, data, error: null, checkedAt: Date.now() })
    } catch (e) {
      if (mine === sequence.current) {
        setState((s) => (s.key === key ? { ...s, error: messageOf(e) } : { key, error: messageOf(e), checkedAt: null }))
      }
    }
  }, [key])

  useEffect(() => {
    start()
    let timer: ReturnType<typeof setTimeout> | undefined
    // Group bursts of changes into one request.
    const refresh = () => {
      clearTimeout(timer)
      timer = setTimeout(reload, 120)
    }
    refreshers.add(refresh)
    void reload()
    return () => {
      refreshers.delete(refresh)
      clearTimeout(timer)
      sequence.current++
    }
  }, [reload])

  useEffect(() => {
    const id = setInterval(
      () => document.visibilityState === 'visible' && void reload(),
      isConnected ? POLL_CONNECTED : POLL_DISCONNECTED,
    )
    return () => clearInterval(id)
  }, [reload, isConnected])

  const current = state.key === key ? state : { data: undefined, error: null, checkedAt: null }
  return { data: current.data, error: current.error, checkedAt: current.checkedAt, reload }
}
