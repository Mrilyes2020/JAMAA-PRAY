import { CalculationMethod, Coordinates, Madhab, PrayerTimes } from 'adhan'
import { dateKey, timeInput, prayers, type DailyPrayer, type WeekEntry } from './prayers'

export const dailyPrayers = prayers
export type Minutes = Record<DailyPrayer, number>

/** الفجر بزاوية 18° والعشاء بزاوية 17°، والعصر بمثل طول ظل الشيء. */
export function adhanTimes(day: string, latitude: number, longitude: number, adjust: Minutes) {
  const [y, m, d] = day.split('-').map(Number)
  const params = CalculationMethod.MuslimWorldLeague()
  params.madhab = Madhab.Shafi
  params.adjustments = { ...params.adjustments, ...adjust }
  // adhan يقرأ مكوّنات التاريخ المحلية، لذلك نبني التاريخ من الأرقام مباشرة
  const t = new PrayerTimes(new Coordinates(latitude, longitude), new Date(y, m - 1, d), params)
  return { fajr: t.fajr, dhuhr: t.dhuhr, asr: t.asr, maghrib: t.maghrib, isha: t.isha }
}

/** يملأ الأذان والإقامة للصلوات الخمس فقط، ويترك التراويح والقيام كما هي. */
export function fillWeek(entries: WeekEntry[], latitude: number, longitude: number, adjust: Minutes, offsets: Minutes): WeekEntry[] {
  const cache = new Map<string, ReturnType<typeof adhanTimes>>()
  return entries.map(entry => {
    if (!(dailyPrayers as readonly string[]).includes(entry.prayer)) return entry
    const prayer = entry.prayer as DailyPrayer
    if (!cache.has(entry.day)) cache.set(entry.day, adhanTimes(entry.day, latitude, longitude, adjust))
    const adhan = cache.get(entry.day)![prayer]
    const iqama = new Date(adhan.getTime() + offsets[prayer] * 60_000)
    if (!Number.isFinite(adhan.getTime()) || dateKey(adhan) !== entry.day || dateKey(iqama) !== entry.day) return { ...entry, adhan: '', time: '' }
    return { ...entry, adhan: timeInput(adhan.toISOString()), time: timeInput(iqama.toISOString()) }
  })
}
