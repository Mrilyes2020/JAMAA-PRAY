import { describe, expect, it } from 'vitest'
import { dailyPrayers, fillWeek } from './adhan'
import { makeWeek } from './prayers'

const day = '2026-12-08'
const adjust = { fajr: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 }
const offsets = { fajr: 20, dhuhr: 15, asr: 15, maghrib: 15, isha: 15 }
function minutes(time: string) {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

describe('المواقيت المحسوبة', () => {
  it('fills daily prayers with ordered Algiers times and iqama offsets', () => {
    const week = fillWeek(makeWeek(day), 36.7538, 3.0588, adjust, offsets)
    expect(week).toHaveLength(35)
    for (const entry of week) {
      expect(entry.adhan).toMatch(/^\d{2}:\d{2}$/)
      expect(entry.time).toMatch(/^\d{2}:\d{2}$/)
      const prayer = dailyPrayers.find(p => p === entry.prayer)!
      expect(minutes(entry.time) - minutes(entry.adhan)).toBe(offsets[prayer])
    }
    const times = week.filter(entry => entry.day === day).map(entry => entry.adhan)
    expect(times).toEqual([...new Set(times)].sort())
    expect(times[1] >= '12:30' && times[1] <= '12:50').toBe(true)
  })

  it('preserves manually entered extra prayers', () => {
    const extras = [{ day, prayer: 'qiyam', time: '23:00', adhan: '' }] as const
    expect(fillWeek([...extras], 36.7538, 3.0588, adjust, offsets)).toEqual(extras)
  })
})
