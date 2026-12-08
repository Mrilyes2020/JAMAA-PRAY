import { describe, expect, it } from 'vitest'
import { toIcs } from './calendar'
import type { PrayerSession } from './prayers'

const at = '2026-12-02T11:45:00Z'
const prayer: PrayerSession = {
  id: 'fixture', at, adhan: null, state: 'SCHEDULED', prayer_date: '2026-12-02', prayer: 'dhuhr',
  booking_open: true, mine: 'NONE', reason: null, revision: 0, counts: { intending: 0, way: 0, present: 0 },
}

describe('تصدير التقويم', () => {
  it('exports only live sessions with UTC times and folds long Arabic lines', () => {
    const cancelled = { ...prayer, id: 'cancelled-fixture', state: 'CANCELLED' } as const
    const ics = toIcs([prayer, cancelled], 'م'.repeat(120), at)
    expect(ics).toContain('DTSTART:20261202T114500Z')
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1)
    expect(ics).not.toContain(cancelled.id)
    const encoder = new TextEncoder()
    expect(ics.split('\r\n').every(line => encoder.encode(line).length <= 75)).toBe(true)
  })

  it('labels Friday prayers and uses longer durations for seasonal prayers', () => {
    const ics = toIcs([
      { ...prayer, prayer_date: '2026-12-04', at: '2026-12-04T11:45:00Z' },
      { ...prayer, id: 'taraweeh', prayer: 'taraweeh' },
    ], 'المصلى', at)
    expect(ics).toContain('SUMMARY:صلاة الجمعة')
    expect(ics).toContain('DURATION:PT90M')
    expect(ics).toContain('TRIGGER:-PT15M')
  })
})
