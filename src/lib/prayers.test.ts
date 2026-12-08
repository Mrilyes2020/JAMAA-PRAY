import { describe, expect, it } from 'vitest'
import { availableActions, dateKey, firstOfWeek, makeWeek, moveDay, nextPrayer, opensAt, prayerLabel, timeInput, type PrayerSession } from './prayers'

const at = '2026-12-02T11:45:00Z'
const prayer: PrayerSession = {
  id: 'fixture', at, adhan: null, state: 'SCHEDULED', prayer_date: '2026-12-02', prayer: 'dhuhr',
  booking_open: true, mine: 'NONE', reason: null, revision: 0, counts: { intending: 0, way: 0, present: 0 },
}
const rules = { way_before: 15, arrival_before: 30, grace: 30 }
describe('مواقيت الجزائر', () => {
  it('crosses midnight in the residence timezone', () => {
    expect(dateKey(new Date('2026-11-30T23:15:00Z'))).toBe('2026-12-01')
    expect(timeInput('2026-11-30T23:15:00Z')).toBe('00:15')
  })
  it('includes the extra prayers when requested', () => {
    expect(makeWeek('2026-11-28', true)).toHaveLength(49)
  })
  it('labels dhuhr as Friday prayer on Fridays', () => {
    expect(prayerLabel('dhuhr', '2026-12-04')).toBe('الجمعة')
    expect(prayerLabel('dhuhr', '2026-12-03')).toBe('الظهر')
  })
  it('generates 35 unique slots across an arbitrary seven days', () => {
    const entries = makeWeek('2026-11-28')
    expect(entries).toHaveLength(35)
    expect(new Set(entries.map(e => e.day + e.prayer)).size).toBe(35)
    expect(entries.at(-1)?.day).toBe('2026-12-04')
    expect(firstOfWeek('2026-12-04')).toBe('2026-11-28')
    expect(moveDay('2026-12-31', 1)).toBe('2027-01-01')
  })
})
describe('نافذة التنسيق', () => {
  it('opens at exactly 48 hours', () => {
    expect(new Date(opensAt(prayer)).toISOString()).toBe('2026-11-30T11:45:00.000Z')
    expect(availableActions(prayer, rules, opensAt(prayer) - 1)).toEqual([])
    expect(availableActions(prayer, rules, opensAt(prayer))).toEqual(['INTENDING'])
  })
  it('allows walk-ins and later leaving', () => {
    const start = Date.parse(at)
    expect(availableActions(prayer, rules, start - 30 * 60_000)).toEqual(['INTENDING', 'PRESENT'])
    expect(availableActions({ ...prayer, mine: 'PRESENT' }, rules, start)).toEqual(['LEFT'])
  })
  it('permits withdrawal without duplicating the intending state', () => {
    expect(availableActions({ ...prayer, mine: 'ON_THE_WAY' }, rules, Date.parse(at))).toEqual(['PRESENT', 'WITHDRAWN'])
  })
  it.each(['DRAFT', 'CANCELLED', 'STARTED', 'COMPLETED', 'EXPIRED'] as const)('closes attendance for %s', state => {
    expect(availableActions({ ...prayer, state }, rules, Date.parse(at))).toEqual([])
  })
  it('drops sessions at the grace boundary without marking them started', () => {
    expect(nextPrayer([prayer], Date.parse(at) + 30 * 60_000, rules)).toBeUndefined()
  })
})
