import { isLive, prayerLabel, type PrayerSession } from './prayers'

const utc = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
const escape = (text: string) => text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n')
/** RFC 5545: كل سطر ≤ 75 بايت، والتكملة تبدأ بمسافة. لا نقسم حرفًا عربيًا. */
function fold(line: string) {
  const encoder = new TextEncoder()
  const out: string[] = []
  let current = '', size = 0
  for (const char of line) {
    const bytes = encoder.encode(char).length
    if (size + bytes > (out.length ? 74 : 75)) {
      out.push(current)
      current = ''
      size = 0
    }
    current += char
    size += bytes
  }
  out.push(current)
  return out.join('\r\n ')
}
export function toIcs(rows: PrayerSession[], room: string, stamp = new Date().toISOString()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//JAMAA//PRAY//AR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH']
  for (const s of rows.filter(isLive)) {
    const long = s.prayer === 'taraweeh' || s.prayer === 'qiyam'
    lines.push('BEGIN:VEVENT', 'UID:' + s.id + '@jamaa-pray', 'DTSTAMP:' + utc(stamp), 'DTSTART:' + utc(s.at),
      'DURATION:' + (long ? 'PT90M' : 'PT20M'), 'SUMMARY:' + escape('صلاة ' + prayerLabel(s.prayer, s.prayer_date)),
      'LOCATION:' + escape(room), 'DESCRIPTION:' + escape('موعد إقامة الصلاة في المصلى'),
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15M', 'DESCRIPTION:' + escape('اقترب موعد الإقامة'), 'END:VALARM', 'END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
export function downloadIcs(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
