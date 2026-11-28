import { useEffect, useState } from 'react'
import { useAction } from '../../app/coordination'
import { Button, Feedback } from '../../components/ui'

const publicKey: string | undefined = import.meta.env.VITE_JAMAA_VAPID_PUBLIC
function supported() {
  return !!publicKey && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}
function keyBytes(value: string) {
  const encoded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)
  const raw = atob(encoded)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}
async function registration() {
  const current = await navigator.serviceWorker.getRegistration()
  if (!current?.active) throw new Error('PUSH_UNAVAILABLE')
  return current
}
export async function stopDevicePush() {
  const worker = await navigator.serviceWorker?.getRegistration()
  const subscription = await worker?.pushManager.getSubscription()
  if (subscription) await subscription.unsubscribe()
}
export function PushPreferences() {
  const [enabled, setEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ error?: unknown; success?: string }>({})
  const save = useAction('jamaa_push_subscription')

  useEffect(() => {
    if (supported()) void navigator.serviceWorker.getRegistration()
      .then(reg => reg?.pushManager.getSubscription()).then(sub => setEnabled(!!sub)).catch(() => undefined)
  }, [])
  if (!publicKey) return null
  return <div className="surface form-card"><h2>إشعارات الهاتف</h2>
    <p>تصلك تنبيهات عند إغلاق التطبيق على الأجهزة المدعومة. تظهر التفاصيل بعد فتح جماعة.</p>
    {!supported() ? <p>هذه الميزة غير متوفرة في هذا المتصفح. على iPhone جرّب فتح جماعة من الشاشة الرئيسية بعد تثبيته.</p> :
      <Button variant="outline" disabled={busy} onClick={async () => {
        setFeedback({}); setBusy(true)
        try {
          if (!enabled && await Notification.requestPermission() !== 'granted') throw new Error('PUSH_PERMISSION')
          const worker = await registration()
          let sub = await worker.pushManager.getSubscription()
          if (enabled && sub) {
            await save.mutateAsync({ endpoint_url: sub.endpoint })
            await sub.unsubscribe()
            setEnabled(false); setFeedback({ success: 'تم إيقاف الإشعارات على هذا الجهاز.' })
          } else {
            sub ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
            try {
              const keys = sub.toJSON().keys
              await save.mutateAsync({ endpoint_url: sub.endpoint, public_key: keys?.p256dh, auth_key: keys?.auth })
              setEnabled(true); setFeedback({ success: 'تم تفعيل الإشعارات على هذا الجهاز.' })
            } catch (error) { await sub.unsubscribe().catch(() => undefined); throw error }
          }
        } catch (error) { setFeedback({ error }) } finally { setBusy(false) }
      }}>{enabled ? 'إيقاف الإشعارات على هذا الجهاز' : 'تفعيل الإشعارات على هذا الجهاز'}</Button>}
    <Feedback {...feedback} />
  </div>
}
