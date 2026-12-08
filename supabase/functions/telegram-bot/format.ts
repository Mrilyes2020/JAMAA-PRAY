import { CalculationMethod, Coordinates, Madhab, PrayerTimes } from 'npm:adhan@4.4.3'

export const timezone = 'Africa/Algiers'
const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
const hours = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const days = new Intl.DateTimeFormat('ar-DZ', { timeZone: timezone, weekday: 'long', day: 'numeric', month: 'long' })

export function dateKey(date: Date | number = Date.now()) {
  const parts = Object.fromEntries(calendar.formatToParts(date).map(p => [p.type, p.value]))
  return [parts.year, parts.month, parts.day].join('-')
}
export const clock = (date: string | number | Date) => hours.format(new Date(date))
export const dayLabel = (day: string) => days.format(new Date(day.length === 10 ? day + 'T12:00:00Z' : day))
export const moveDay = (day: string, difference: number) =>
  new Date(Date.parse(day + 'T12:00:00Z') + 86_400_000 * difference).toISOString().slice(0, 10)
/** نفس بداية الأسبوع في التطبيق: السبت. */
export const firstOfWeek = (day: string) => moveDay(day, -((new Date(day + 'T12:00:00Z').getUTCDay() + 1) % 7))

export const dailyPrayers = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const
export type DailyPrayer = typeof dailyPrayers[number]
const prayerNames: Record<string, string> = {
  fajr: 'الفجر', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء', taraweeh: 'التراويح', qiyam: 'القيام',
}
export const prayerLabel = (prayer: string, day: string) =>
  prayer === 'dhuhr' && new Date(day + 'T12:00:00Z').getUTCDay() === 5 ? 'الجمعة' : prayerNames[prayer] ?? prayer
export const stateNames: Record<string, string> = {
  DRAFT: 'مسودة', SCHEDULED: 'مبرمجة', GATHERING: 'جاري التجمع', STARTED: 'بدأت الصلاة', COMPLETED: 'انتهت الصلاة',
  CANCELLED: 'ملغاة', EXPIRED: 'لم يتم تأكيد إقامتها', UNCLOSED: 'لم يتم تأكيد انتهائها',
}
export const roleNames: Record<string, string> = { student: 'طالب', moderator: 'مشرف', admin: 'مدير' }

export const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const latinDigits = (text: string) => text.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
export const shorten = (text: string, size: number) => text.length > size ? text.slice(0, size - 1) + '…' : text

const errors: Record<string, string> = {
  NOT_LINKED: 'انتهى ربط هذا الحساب أو لم تعد لديك صلاحية الإشراف. أنشئ رمز ربط جديدًا من إعدادات التطبيق.',
  ACCESS_DENIED: 'ليس لديك صلاحية لهذا الإجراء.',
  STALE_SESSION: 'تغيرت حالة الجماعة. حدّث الصفحة وحاول مجددًا.',
  STALE_SCHEDULE: 'تغيّرت المسودة منذ فتحها. افتح البرنامج الأسبوعي من جديد.',
  INVALID_TRANSITION: 'هذا الإجراء غير متاح في حالة الجماعة الحالية.',
  SESSION_CLOSED: 'انتهت فترة التنسيق لهذه الصلاة.',
  INVALID_RANGE: 'راجع نطاق التواريخ.',
  OVERLAPPING_WEEK: 'يتداخل هذا الأسبوع مع برنامج محفوظ يبدأ بيوم آخر. عدّله من التطبيق.',
  ALREADY_PUBLISHED: 'هذا البرنامج منشور. عدّل الصلوات من «صلوات اليوم».',
  INVALID_SCHEDULE: 'راجع أيام البرنامج والمواعيد.',
  INVALID_INPUT: 'تحقق من القيم وأعد المحاولة.',
  RATE_LIMIT: 'تكررت المحاولات. حاول لاحقًا.',
  CONSTRAINT: 'راجع البيانات المدخلة. قد تكون قصيرة أو طويلة جدًا.',
}
export function errorText(error: unknown) {
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : ''
  const message = typeof error === 'object' && error && 'message' in error ? String(error.message) : ''
  return errors[message] ?? (code === '42501' ? errors.ACCESS_DENIED : null) ??
    (['23505', '23514', '23502', '22P02', '22007'].includes(code) ? errors.CONSTRAINT : null) ??
    'تعذر إتمام العملية. حاول مجددًا.'
}

export type WeekEntry = { day: string; prayer: string; time: string; adhan: string }
/** Fajr 18° / Isha 17° والعصر بالمثل: نفس حساب المحرر الأسبوعي في التطبيق (src/lib/adhan.ts). */
export function calculatedWeek(first: string, latitude: number, longitude: number,
  adjust: Record<DailyPrayer, number>, offsets: Record<DailyPrayer, number>): WeekEntry[] {
  const params = CalculationMethod.MuslimWorldLeague()
  params.madhab = Madhab.Shafi
  params.adjustments = { ...params.adjustments, ...adjust }
  const entries: WeekEntry[] = []
  for (let i = 0; i < 7; i++) {
    const day = moveDay(first, i)
    const [y, m, d] = day.split('-').map(Number)
    const times = new PrayerTimes(new Coordinates(latitude, longitude), new Date(y, m - 1, d), params)
    for (const prayer of dailyPrayers) {
      const adhan = times[prayer]
      const iqama = new Date(adhan.getTime() + (offsets[prayer] ?? 0) * 60_000)
      if (dateKey(adhan) === day && dateKey(iqama) === day) entries.push({ day, prayer, time: clock(iqama), adhan: clock(adhan) })
    }
  }
  return entries
}
