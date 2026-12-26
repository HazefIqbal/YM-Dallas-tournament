import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const isConfigured = Boolean(url && key)

let client: SupabaseClient | undefined
export function supabase(): SupabaseClient {
  if (!url || !key) throw new Error('Supabase is not configured.')
  // Auth links would clash with the hash-based routes, so sign-in is by password only.
  client ??= createClient(url, key, { auth: { detectSessionInUrl: false } })
  return client
}
