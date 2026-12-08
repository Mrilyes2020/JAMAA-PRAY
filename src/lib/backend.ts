import { createClient } from '@supabase/supabase-js'
import type { DailyPrayer, Prayer } from './prayers'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const supabase = url && key ? createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
}) : null

export type Role = 'student' | 'moderator' | 'admin'
export type Membership = { residence_id: string; name: string; room: string; slug: string; role: Role; suspended: boolean }
export type Profile = { id: string; full_name: string; username: string; memberships: Membership[] }
export type ResidenceConfig = { name: string; room: string; timezone: string; registration: boolean; invitation_required: boolean; display_enabled: boolean;
  way_before: number; arrival_before: number; way_timeout: number; presence_timeout: number; grace: number; retention: number; gathering_threshold: number
  latitude: number | null; longitude: number | null
  iqama_offsets: Record<DailyPrayer, number>; adhan_adjust: Record<DailyPrayer, number>
}
export type Duty = { session_id: string; duty: 'imam' | 'muezzin'; user_id: string; full_name: string }
export type Announcement = {
  id: string; title: string; content: string; category: string; status: string; pinned: boolean; urgent: boolean;
  notify: boolean; starts_at: string; ends_at: string | null;
}
export type Lesson = {
  id: string; title: string; teacher: string | null; description: string | null; after_prayer: Prayer | null;
  starts_at: string; cancelled: boolean; count: number; mine: boolean;
}
export type Notice = { id: string; session_id: string | null; kind: string; title: string; message: string; created_at: string; read_at: string | null }
export type Inbox = { unread: number; items: Notice[] }
export const roles: Record<Role, string> = { student: 'طالب', moderator: 'مشرف', admin: 'مدير' }

export const errorMessages: Record<string, string> = {
  NOT_CONFIGURED: 'يلزم إعداد الاتصال بخادم المنصة.',
  ACCESS_DENIED: 'ليس لديك صلاحية الوصول إلى هذه الصفحة.',
  RATE_LIMIT: 'تكررت المحاولات. يرجى المحاولة لاحقًا.',
  INVALID_LOGIN: 'اسم المستخدم أو كلمة المرور غير صحيحة.',
  INVALID_REGISTRATION: 'تعذر إنشاء الحساب. تحقق من رمز الانضمام وجرّب اسم مستخدم آخر.',
  INVALID_RECOVERY: 'رمز الاسترجاع غير صالح أو انتهت مدته.',
  RESET_FAILED: 'تعذر تغيير كلمة المرور. اطلب رمزًا جديدًا من الإدارة.',
  SUSPENDED: 'هذا الحساب موقوف. يرجى التواصل مع الإدارة.',
  SESSION_CLOSED: 'انتهت فترة التنسيق لهذه الصلاة.',
  STALE_SESSION: 'تغيرت حالة الجماعة. راجع الحالة الحالية وحاول مجددًا.',
  STALE_SCHEDULE: 'تغيّرت المسودة منذ فتحها. حمّل آخر نسخة قبل متابعة التعديل.',
  INVALID_TRANSITION: 'هذا الإجراء غير متاح في حالة الجماعة الحالية.',
  ATTENDANCE_UNAVAILABLE: 'هذا الخيار غير متاح في الوقت الحالي.',
  INVALID_RANGE: 'راجع نطاق التواريخ وأعد المحاولة.',
  OVERLAPPING_WEEK: 'يتداخل هذا الأسبوع مع برنامج محفوظ.',
  ALREADY_PUBLISHED: 'هذا البرنامج منشور. عدّل الصلاة من صفحة إدارة الصلوات.',
  INVALID_SCHEDULE: 'راجع أيام البرنامج والمواعيد.',
  INVALID_INPUT: 'تحقق من القيم وأعد المحاولة.',
  DUTY_UNAVAILABLE: 'لا يمكن تعديل التكليف لهذه الصلاة.',
  LESSON_CLOSED: 'لم يعد التسجيل في هذه الحلقة متاحًا.',
  NO_LOCATION: 'أدخل إحداثيات المصلى في إعدادات الإقامة أولًا.',
  OFFLINE: 'أنت غير متصل بالإنترنت، قد لا تكون الأعداد محدثة.',
  CONSTRAINT: 'راجع البيانات المدخلة. قد تكون البيانات مكررة أو غير صالحة.',
  same_password: 'اختر كلمة مرور مختلفة عن الحالية.',
  reauthentication_needed: 'يلزم تسجيل الدخول مجددًا قبل تغيير كلمة المرور.',
  email_exists: 'تعذر استخدام هذا البريد الإلكتروني.',
  PUSH_UNAVAILABLE: 'يلزم إعادة تحميل التطبيق عبر اتصال آمن لتفعيل إشعارات الهاتف.',
  PUSH_PERMISSION: 'يمكنك السماح بالإشعارات من إعدادات المتصفح.',
}
export function errorText(error: unknown) {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
  const message = typeof error === 'object' && error !== null && 'message' in error ? String(error.message) : ''
  return errorMessages[message] ?? errorMessages[code] ??
    (['23505', '23514', '23502', '22P02', '22007'].includes(code) ? errorMessages.CONSTRAINT : null) ??
    'تعذر إتمام العملية. تحقق من الاتصال وحاول مجددًا.'
}
export async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('NOT_CONFIGURED')
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw error
  return data as T
}
export async function invokeAuth(input: object) {
  if (!url || !key || !supabase) throw new Error('NOT_CONFIGURED')
  const response = await fetch(new URL('/functions/v1/username-auth', url), {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key },
    body: JSON.stringify(input), cache: 'no-store', signal: AbortSignal.timeout(20_000),
  })
  const data = await response.json() as { error?: string; access_token?: string; refresh_token?: string; created?: boolean }
  if (!response.ok) throw new Error(data.error || 'UNAVAILABLE')
  if (data.access_token && data.refresh_token) {
    const { error } = await supabase.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token })
    if (error) throw error
  }
  return data
}
