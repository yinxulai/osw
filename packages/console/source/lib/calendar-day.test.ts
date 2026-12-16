import { describe, expect, it } from 'vitest'
import { analyticsWindowDayCount } from '@common/analytics-buckets'
import {
  analyticsWindowToDateRange,
  formatAnalyticsWindowFileRange,
  formatDateRangeValue,
  formatDisplayDay,
  formatLocalDateValue,
  isLiveAnalyticsWindow,
  localDateRangeToAnalyticsWindow,
  parseLocalDateValue,
  shiftLocalCalendarDays,
  startOfLocalDay,
  toCalendarDateRange,
} from './calendar-day'

describe('local calendar date values', () => {
  it('strictly parses and formats YYYY-MM-DD', () => {
    const leapDay = parseLocalDateValue('2024-02-29')
    expect(leapDay).toBe(new Date(2024, 1, 29).getTime())
    expect(formatLocalDateValue(leapDay!)).toBe('2024-02-29')

    for (const invalid of ['2025-02-29', '2026-02-30', '2026-13-01', '2026-1-1', '2026-01-01T00:00:00', 20260101]) {
      expect(parseLocalDateValue(invalid), String(invalid)).toBeNull()
    }
  })

  it('converts an inclusive local date range to a half-open analytics window', () => {
    const from = parseLocalDateValue('2026-01-01')!
    const to = parseLocalDateValue('2026-01-15')!
    const window = localDateRangeToAnalyticsWindow(from, to)

    expect(window).toEqual({
      sinceMs: new Date(2026, 0, 1).getTime(),
      untilMs: new Date(2026, 0, 16).getTime(),
    })
    expect(analyticsWindowDayCount(window!)).toBe(15)
    expect(analyticsWindowToDateRange(window!)).toEqual({ from, to })
    expect(formatAnalyticsWindowFileRange(window!)).toBe('2026-01-01_2026-01-15')
  })

  it('supports a single day and rejects reversed or overlong ranges', () => {
    const day = parseLocalDateValue('2026-01-15')!
    expect(analyticsWindowDayCount(localDateRangeToAnalyticsWindow(day, day)!)).toBe(1)
    expect(localDateRangeToAnalyticsWindow(day, day - 1)).toBeNull()
    expect(localDateRangeToAnalyticsWindow(
      parseLocalDateValue('2024-01-01')!,
      parseLocalDateValue('2024-12-31')!,
    )).not.toBeNull()
    expect(localDateRangeToAnalyticsWindow(
      parseLocalDateValue('2024-01-01')!,
      parseLocalDateValue('2025-01-01')!,
    )).toBeNull()
  })

  it('moves by local calendar day rather than fixed 24-hour spans', () => {
    const previousTz = process.env.TZ
    process.env.TZ = 'America/New_York'
    try {
      const start = new Date(2026, 2, 8, 12).getTime()
      const end = shiftLocalCalendarDays(start, 1)
      expect(new Date(end).getHours()).toBe(0)
      expect(end - shiftLocalCalendarDays(start, 0)).toBe(23 * 60 * 60 * 1000)
    } finally {
      if (previousTz === undefined) delete process.env.TZ
      else process.env.TZ = previousTz
    }
  })

  it('formats and converts date range picker values', () => {
    const from = new Date(2026, 0, 1, 15, 30).getTime()
    const to = new Date(2026, 0, 15, 8, 45).getTime()
    const range = { from: startOfLocalDay(from), to: startOfLocalDay(to) }

    expect(formatDisplayDay(range.from, 'en-US')).toContain('2026')
    expect(formatDateRangeValue(range, 'en-US')).toContain('–')
    expect(formatDateRangeValue({ from: null, to: null }, 'en-US')).toBeNull()
    expect(toCalendarDateRange(range)).toEqual({ from: new Date(range.from), to: new Date(range.to) })
    expect(toCalendarDateRange({ from: null, to: null })).toBeUndefined()
  })

  it('only marks windows containing now as live', () => {
    const window = { sinceMs: new Date(2026, 0, 1).getTime(), untilMs: new Date(2026, 0, 2).getTime() }
    expect(isLiveAnalyticsWindow(window, new Date(2026, 0, 1, 12).getTime())).toBe(true)
    expect(isLiveAnalyticsWindow(window, new Date(2026, 0, 2, 0).getTime())).toBe(false)
    expect(isLiveAnalyticsWindow(window, new Date(2025, 11, 31, 23, 59).getTime())).toBe(false)
  })
})
