import { isValidAnalyticsWindow, MAX_ANALYTICS_RANGE_DAYS } from '@common/analytics-buckets'
import type { AnalyticsWindow } from '@common/schemas'

export interface LocalDateRange {
  from: number | null
  to: number | null
}

/**
 * 按本地日历日移动时间戳，结果落在目标日的本地零点。
 *
 * 夏令时切换日不是 24 小时：`timestamp ± days * 86_400_000` 在回拨日会停在当天 23:00，
 * 在春令时日会落到次日 01:00，连着往前减 6 天还会整段多出一天。用年月日构造，
 * `setHours(0, 0, 0, 0)` 在切换当天同样会偏一小时。
 */
export function shiftLocalCalendarDays(timestamp: number, days: number): number {
  const date = new Date(timestamp)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime()
}

export function startOfLocalDay(timestamp: number): number {
  return shiftLocalCalendarDays(timestamp, 0)
}

export function formatDisplayDay(timestamp: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(timestamp)
}

export function formatDateRangeValue(value: LocalDateRange, locale: string): string | null {
  const { from, to } = value
  if (from === null && to === null) return null
  if (from !== null && to !== null) return `${formatDisplayDay(from, locale)} – ${formatDisplayDay(to, locale)}`
  if (from !== null) return `${formatDisplayDay(from, locale)} –`
  return `– ${formatDisplayDay(to!, locale)}`
}

export function toCalendarDateRange(value: LocalDateRange): { from: Date | undefined; to: Date | undefined } | undefined {
  if (value.from === null && value.to === null) return undefined
  return {
    from: value.from === null ? undefined : new Date(value.from),
    to: value.to === null ? undefined : new Date(value.to),
  }
}

const LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/** 把本地时间戳格式化成 URL 与输入框共用的严格 `YYYY-MM-DD`。 */
export function formatLocalDateValue(timestamp: number): string {
  if (!Number.isFinite(timestamp)) throw new RangeError('Invalid timestamp')
  const date = new Date(timestamp)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/**
 * 解析严格的本地 `YYYY-MM-DD`。
 *
 * `new Date('2026-02-30')` 或 `Date.UTC` 会把不存在的日期滚到三月，地址栏里的错误日期
 * 就会悄悄变成另一天。这里先按本地日历构造，再逐项核对年月日，任何自动进位都视为非法。
 */
export function parseLocalDateValue(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const matched = LOCAL_DATE_PATTERN.exec(value)
  if (!matched) return null
  const year = Number(matched[1])
  const month = Number(matched[2])
  const day = Number(matched[3])
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null

  const probe = new Date(2000, month - 1, day, 12)
  probe.setFullYear(year)
  if (probe.getFullYear() !== year || probe.getMonth() !== month - 1 || probe.getDate() !== day) return null
  return new Date(year, month - 1, day).getTime()
}

/**
 * 两个「含首含尾」的本地日期 → 分析查询使用的半开窗口 `[sinceMs, untilMs)`。
 * 超过分析上限、顺序颠倒或日期非法时返回 `null`，调用方统一回退到默认范围。
 */
export function localDateRangeToAnalyticsWindow(fromMs: number, toMs: number): AnalyticsWindow | null {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return null
  const sinceMs = shiftLocalCalendarDays(fromMs, 0)
  const endDayMs = shiftLocalCalendarDays(toMs, 0)
  if (endDayMs < sinceMs) return null
  const window = { sinceMs, untilMs: shiftLocalCalendarDays(endDayMs, 1) }
  if (!isValidAnalyticsWindow(window)) return null
  return window
}

/** 分析窗口 → 选择器使用的本地日期（结束日仍取含当天零点，而不是半开上界）。 */
export function analyticsWindowToDateRange(window: AnalyticsWindow): { from: number; to: number } {
  return {
    from: shiftLocalCalendarDays(window.sinceMs, 0),
    to: shiftLocalCalendarDays(window.untilMs, -1),
  }
}

/** 窗口是否包含当前时刻：包含才需要轮询，纯历史窗口固定不动。 */
export function isLiveAnalyticsWindow(window: AnalyticsWindow, nowMs = Date.now()): boolean {
  return window.sinceMs <= nowMs && nowMs < window.untilMs
}

/** 账单 PNG 的安全、可读文件名片段：`2026-01-01_2026-01-15`。 */
export function formatAnalyticsWindowFileRange(window: AnalyticsWindow): string {
  return `${formatLocalDateValue(window.sinceMs)}_${formatLocalDateValue(shiftLocalCalendarDays(window.untilMs, -1))}`
}

/** 日历与 URL 的共用上限；集中导出，避免界面与路由各自写一个 366。 */
export const ANALYTICS_MAX_RANGE_DAYS = MAX_ANALYTICS_RANGE_DAYS
