import { createClient } from 'npm:@supabase/supabase-js@2.91.1'
import webpush from 'npm:web-push@3.6.7'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } })
const workerKey = Deno.env.get('JAMAA_PUSH_WORKER_KEY')
const vapidPublic = Deno.env.get('JAMAA_VAPID_PUBLIC')
const vapidPrivate = Deno.env.get('JAMAA_VAPID_PRIVATE')
const subject = Deno.env.get('JAMAA_VAPID_SUBJECT')

type Job = { id: string; claim: string; endpoint: string; p256dh: string; secret: string; tag: string }
function allowedEndpoint(value: string) {
  const endpoint = new URL(value)
  if (endpoint.protocol !== 'https:' || endpoint.port || endpoint.username || endpoint.password) return false
  return /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(endpoint.hostname)
}
Deno.serve(async req => {
  if (req.method !== 'POST') return new Response(null, { status: 405 })
  if (!workerKey || workerKey.length < 32 || req.headers.get('x-jamaa-worker') !== workerKey) return new Response(null, { status: 401 })
  if (!vapidPublic || !vapidPrivate || !subject) return new Response(null, { status: 503 })
  const { data, error } = await admin.rpc('jamaa_push_batch').returns<Job[]>()
  if (error || !data) return new Response(null, { status: 503 })

  for (let i = 0; i < data.length; i += 6) {
    await Promise.all(data.slice(i, i + 6).map(async job => {
      let result = 'sent'
      try {
        if (!allowedEndpoint(job.endpoint)) result = 'gone'
        else await webpush.sendNotification({ endpoint: job.endpoint, keys: { p256dh: job.p256dh, auth: job.secret } },
          JSON.stringify({ title: 'جماعة', body: 'لديك إشعار جديد. افتح جماعة للاطلاع عليه.', tag: job.tag }),
          { TTL: 300, timeout: 5000, topic: job.tag.replaceAll('-', ''), vapidDetails: { subject, publicKey: vapidPublic, privateKey: vapidPrivate } })
      } catch (error) {
        const status = typeof error === 'object' && error !== null && 'statusCode' in error ? Number(error.statusCode) : 0
        result = status === 404 || status === 410 ? 'gone' : status === 0 || status === 429 || status >= 500 ? 'retry' : 'failed'
      }
      await admin.rpc('jamaa_push_result', { job: job.id, lease: job.claim, result })
    }))
  }
  return new Response(null, { status: 204 })
})
