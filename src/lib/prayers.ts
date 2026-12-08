export const timezone = 'Africa/Algiers'
export const prayers = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const
export type DailyPrayer = typeof prayers[number]
export const extraPrayers = ['taraweeh', 'qiyam'] as const
export const allPrayers = [...prayers, ...extraPrayers] as const
export type Prayer = typeof allPrayers[number]
export const prayerNames: Record<Prayer, string> = {
  fajr: 'الفجر', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء',
  taraweeh: 'التراويح', qiyam: 'القيام',
}
export const isFriday = (day: string) => new Date(day + 'T12:00:00Z').getUTCDay() === 5
export const prayerLabel = (prayer: Prayer, day: string) => prayer === 'dhuhr' && isFriday(day) ? 'الجمعة' : prayerNames[prayer]
export const stateNames = {
  DRAFT: 'مسودة', SCHEDULED: 'مبرمجة', GATHERING: 'جاري التجمع', STARTED: 'بدأت صلاة الجماعة',
  COMPLETED: 'انتهت صلاة الجماعة', CANCELLED: 'الجماعة المبرمجة ملغاة', EXPIRED: 'لم يتم تأكيد إقامة الجماعة',
  UNCLOSED: 'لم يتم تأكيد انتهاء الجماعة',
}
export const attendanceNames = {
  INTENDING: 'سأحضر إن شاء الله', ON_THE_WAY: 'انتظروني، أنا في الطريق',
  PRESENT: 'أنا في المصلى', LEFT: 'غادرت المصلى', WITHDRAWN: 'إلغاء تأكيد الحضور',
}
export type Attendance = keyof typeof attendanceNames
export type PrayerSession = {
  id: string; prayer: Prayer; prayer_date: string; at: string; adhan: string | null;
  state: keyof typeof stateNames; booking_open: boolean; reason: string | null; revision: number;
  marked_state?: keyof typeof stateNames;
  mine: Attendance | 'NONE'; counts: { intending: number; way: number; present: number };
}
export type Rules = { way_before: number; arrival_before: number; grace: number }
export type Schedule = { now: string; sessions: PrayerSession[]; rules: Rules; published: boolean; week_revision: number | null }
export type WeekEntry = { day: string; prayer: Prayer; time: string; adhan: string }

const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
const clockFormat = new Intl.DateTimeFormat('ar-DZ', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const inputFormat = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const dayFormat = new Intl.DateTimeFormat('ar-DZ', { timeZone: timezone, weekday: 'long', day: 'numeric', month: 'long' })
export function dateKey(date: Date | number = Date.now()) {
  const parts = Object.fromEntries(calendar.formatToParts(date).map(p => [p.type, p.value]))
  return [parts.year, parts.month, parts.day].join('-')
}
export const timeLabel = (date: string | number) => clockFormat.format(new Date(date))
export const timeInput = (date: string) => inputFormat.format(new Date(date))
export const dateLabel = (day: string) => dayFormat.format(new Date(day.length === 10 ? day + 'T12:00:00Z' : day))
export const moveDay = (day: string, difference: number) => new Date(Date.parse(day + 'T12:00:00Z') + 86400000 * difference).toISOString().slice(0, 10)
export const firstOfWeek = (day: string) => moveDay(day, -((new Date(day + 'T12:00:00Z').getUTCDay() + 1) % 7))
export const localDateTime = (value: string) => value ? new Date(value + '+01:00').toISOString() : null
export const dateTimeInput = (date: string) => dateKey(new Date(date)) + 'T' + timeInput(date)
export const opensAt = (s: PrayerSession) => Date.parse(s.at) - 48 * 3600000
export const isLive = (s: PrayerSession) => ['SCHEDULED', 'GATHERING', 'STARTED'].includes(s.state)
export function nextPrayer(rows: PrayerSession[], now: number, rules: Rules) {
  const choices = rows.filter(s => isLive(s) && (s.state === 'STARTED' || now < Date.parse(s.at) + rules.grace * 60_000))
  return choices.find(s => s.state === 'STARTED') ?? choices[0]
}
export function availableActions(s: PrayerSession, rules: Rules, now: number): Attendance[] {
  const at = Date.parse(s.at)
  if (!['SCHEDULED', 'GATHERING'].includes(s.state) || now >= at + rules.grace * 60_000) return []
  if (s.mine === 'PRESENT') return ['LEFT']
  const actions: Attendance[] = []
  if (s.booking_open && now >= opensAt(s) && !['INTENDING', 'ON_THE_WAY'].includes(s.mine)) actions.push('INTENDING')
  if (s.mine !== 'ON_THE_WAY' && now >= at - rules.way_before * 60_000) actions.push('ON_THE_WAY')
  if (now >= at - rules.arrival_before * 60_000) actions.push('PRESENT')
  if (s.mine === 'INTENDING' || s.mine === 'ON_THE_WAY') actions.push('WITHDRAWN')
  return actions
}
export function countdown(at: string, now: number) {
  const minutes = Math.ceil((Date.parse(at) - now) / 60_000)
  if (minutes <= 0) return 'حان الموعد المبرمج'
  if (minutes >= 1440) return 'بقي ' + Math.ceil(minutes / 1440) + ' يوم'
  if (minutes >= 60) return 'بقي ' + Math.floor(minutes / 60) + ' س و' + minutes % 60 + ' د'
  return 'بقي ' + minutes + ' دقيقة'
}
export function makeWeek(day: string, extras = false): WeekEntry[] {
  return Array.from({ length: 7 }, (_, index) => (extras ? allPrayers : prayers).map(prayer => ({ day: moveDay(day, index), prayer, time: '', adhan: '' }))).flat()
}
export function weekFromSessions(day: string, rows: PrayerSession[], offset = 0, extras = false): WeekEntry[] {
  const byDay = new Map(rows.map(s => [moveDay(s.prayer_date, offset) + s.prayer, s]))
  return makeWeek(day, extras).map(entry => {
    const session = byDay.get(entry.day + entry.prayer)
    return session && session.state !== 'CANCELLED' ?
      { ...entry, time: timeInput(session.at), adhan: session.adhan ? timeInput(session.adhan) : '' } : entry
  })
}
