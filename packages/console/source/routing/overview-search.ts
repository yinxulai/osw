import { resolveAnalyticsRangeWindow } from '@common/analytics-buckets'
import type { AnalyticsRange, AnalyticsWindow } from '@common/schemas'
import {
  formatLocalDateValue,
  localDateRangeToAnalyticsWindow,
  parseLocalDateValue,
} from '@/lib/calendar-day'

export interface OverviewSearch {
  range?: AnalyticsRange
  from?: string
  to?: string
}

const DEFAULT_SEARCH: OverviewSearch = { range: '7d' }
const LEGACY_RANGES: readonly AnalyticsRange[] = ['today', '7d', '30d']

function isAnalyticsRange(value: unknown): value is AnalyticsRange {
  return value === 'today' || value === '7d' || value === '30d'
}

/** 地址栏解析：新旧两种写法二选一；任何非法组合都统一回退到 7 天。 */
export function parseOverviewSearch(search: Record<string, unknown>): OverviewSearch {
  const hasCustomRange = search.from !== undefined || search.to !== undefined
  if (hasCustomRange) {
    // 新参数与旧的 range 混用时语义不唯一，宁可退回默认值也不猜测谁优先。
    if (search.range !== undefined) return { ...DEFAULT_SEARCH }
    const fromMs = parseLocalDateValue(search.from)
    const toMs = parseLocalDateValue(search.to)
    if (fromMs === null || toMs === null || !localDateRangeToAnalyticsWindow(fromMs, toMs)) {
      return { ...DEFAULT_SEARCH }
    }
    return { from: formatLocalDateValue(fromMs), to: formatLocalDateValue(toMs) }
  }

  if (isAnalyticsRange(search.range)) return { range: search.range }
  return { ...DEFAULT_SEARCH }
}

/** 已校验的 search → 查询/接口共用的半开本地自然日窗口。 */
export function overviewSearchToAnalyticsWindow(search: OverviewSearch, nowMs = Date.now()): AnalyticsWindow {
  if (search.range) return resolveAnalyticsRangeWindow(search.range, nowMs)
  const fromMs = parseLocalDateValue(search.from)
  const toMs = parseLocalDateValue(search.to)
  if (fromMs !== null && toMs !== null) {
    const window = localDateRangeToAnalyticsWindow(fromMs, toMs)
    if (window) return window
  }
  return resolveAnalyticsRangeWindow('7d', nowMs)
}

/**
 * 查询窗口 → 地址栏。与三个预设的当前本地自然日窗口完全一致时继续写旧 `range`，
 * 这样历史链接与书签保持原样；只有真正的自定义范围才写出 `from` / `to`。
 */
export function analyticsWindowToOverviewSearch(window: AnalyticsWindow, nowMs = Date.now()): OverviewSearch {
  for (const range of LEGACY_RANGES) {
    const preset = resolveAnalyticsRangeWindow(range, nowMs)
    if (preset.sinceMs === window.sinceMs && preset.untilMs === window.untilMs) return { range }
  }
  return {
    from: formatLocalDateValue(window.sinceMs),
    to: formatLocalDateValue(window.untilMs - 1),
  }
}
