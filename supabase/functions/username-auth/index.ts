import { createClient } from 'npm:@supabase/supabase-js@2.91.1'
import { z } from 'npm:zod@4.3.6'

const url = Deno.env.get('SUPABASE_URL')!
const publicKey = Deno.env.get('JAMAA_PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY')!
const adminKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const appUrl = new URL(Deno.env.get('JAMAA_APP_URL')!)
const allowed = new Set([appUrl.origin, ...(Deno.env.get('JAMAA_EXTRA_ORIGINS') || '').split(',').map(s => s.trim()).filter(Boolean)])
const rateSecret = Deno.env.get('JAMAA_RATE_KEY')!
if (rateSecret.length < 32) throw new Error('Missing rate limit secret')

const encoder = new TextEncoder()
const state = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
const admin = createClient(url, adminKey, { auth: state })
const signingKey = await crypto.subtle.importKey('raw', encoder.encode(rateSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
const username = z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{2,23}$/)
const password = z.string().min(8).refine(s => encoder.encode(s).length <= 72)
const payload = z.discriminatedUnion('action', [
  z.object({ action: z.literal('login'), username, password }),
  z.object({ action: z.literal('register'), username, password, name: z.string().trim().min(2).max(100),
    accepted: z.literal(true), code: z.string().trim().toUpperCase().regex(/^([0-9A-F]{24})?$/),
    slug: z.string().regex(/^([a-z0-9][a-z0-9-]{1,62})?$/) }),
  z.object({ action: z.literal('request-reset'), username }),
  z.object({ action: z.literal('assisted-reset'), token: z.string().trim().toLowerCase().regex(/^[0-9a-f]{48}$/), password }),
])

function hex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), v => v.toString(16).padStart(2, '0')).join('')
}
async function gate(key: string, max: number, seconds: number) {
  const digest = hex(await crypto.subtle.sign('HMAC', signingKey, encoder.encode(key)))
  const { data, error } = await admin.rpc('jamaa_auth_gate', { k: digest, max_attempts: max, window_seconds: seconds })
  return !error && data === true
}

Deno.serve(async req => {
  const origin = req.headers.get('origin')
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
    vary: 'Origin',
  })
  if (origin && allowed.has(origin)) headers.set('access-control-allow-origin', origin)
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers })
  if (origin && !allowed.has(origin)) return reply({ error: 'INVALID_ORIGIN' }, 403)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (req.method !== 'POST') return reply({ error: 'INVALID_REQUEST' }, 405)
  try {
    if (!req.body) return reply({ error: 'INVALID_REQUEST' }, 400)
    const reader = req.body.getReader()
    let size = 0
    const decoder = new TextDecoder()
    let raw = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 4096) { await reader.cancel(); return reply({ error: 'INVALID_REQUEST' }, 413) }
      raw += decoder.decode(value, { stream: true })
    }
    raw += decoder.decode()
    let json: unknown
    try { json = JSON.parse(raw) } catch { return reply({ error: 'INVALID_REQUEST' }, 400) }
    const parsed = payload.safeParse(json)
    if (!parsed.success) return reply({ error: 'INVALID_REQUEST' }, 400)
    const input = parsed.data
    // Use the gateway-appended hop. Keep a second limit per username irrespective of address.
    const ip = req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown'
    if (!(await gate(input.action + ':network:' + ip, input.action === 'register' ? 12 : 50, 600))) {
      return reply({ error: 'RATE_LIMIT' }, 429)
    }
    if ('username' in input && !(await gate(input.action + ':user:' + input.username, input.action === 'login' ? 10 : 4, 900))) {
      return reply({ error: 'RATE_LIMIT' }, 429)
    }
    const auth = createClient(url, publicKey, { auth: state })
    if (input.action === 'register') {
      if (/^(admin|moderator|support|root|jamaa|supabase|system|staff)/.test(input.username)) return reply({ error: 'INVALID_REGISTRATION' }, 400)
      const email = crypto.randomUUID() + '@identity.invalid'
      const code_hash = input.code ? hex(await crypto.subtle.digest('SHA-256', encoder.encode(input.code))) : ''
      const { error } = await admin.auth.admin.createUser({
        email, email_confirm: true, password: input.password,
        app_metadata: { jamaa: { name: input.name, username: input.username, code_hash, slug: input.slug, accepted: true } },
      })
      if (error) return reply({ error: 'INVALID_REGISTRATION' }, 400)
      const signIn = await auth.auth.signInWithPassword({ email, password: input.password })
      const session = signIn.data.session
      if (!session) return reply({ created: true })
      return reply({ access_token: session.access_token, refresh_token: session.refresh_token })
    }
    if (input.action === 'assisted-reset') {
      const { data: user, error } = await admin.rpc('jamaa_consume_recovery', { token: input.token })
      if (!user || error) return reply({ error: 'INVALID_RECOVERY' }, 400)
      const changed = await admin.auth.admin.updateUserById(user, { password: input.password })
      if (changed.error) return reply({ error: 'RESET_FAILED' }, 503)
      const revoked = await admin.rpc('jamaa_revoke_sessions', { target: user })
      if (revoked.error) return reply({ error: 'RESET_FAILED' }, 503)
      return reply({ ok: true })
    }
    const { data, error } = await admin.rpc('jamaa_identity', { login_name: input.username }).maybeSingle<{
      id: string; email: string; email_verified: boolean; active: boolean
    }>()
    if (error) return reply({ error: 'UNAVAILABLE' }, 503)
    if (input.action === 'request-reset') {
      if (data?.active && data.email_verified) {
        await auth.auth.resetPasswordForEmail(data.email, { redirectTo: new URL('/reset-password', appUrl).href })
      }
      return reply({ ok: true })
    }
    const credentials = await auth.auth.signInWithPassword({
      email: data?.email || crypto.randomUUID() + '@identity.invalid', password: input.password,
    })
    const session = credentials.data.session
    if (!session || !data?.active) {
      if (session) await auth.auth.signOut({ scope: 'local' })
      return reply({ error: data && session ? 'SUSPENDED' : 'INVALID_LOGIN' }, 401)
    }
    return reply({ access_token: session.access_token, refresh_token: session.refresh_token })
  } catch {
    return reply({ error: 'UNAVAILABLE' }, 503)
  }
})
