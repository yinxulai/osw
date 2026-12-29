import * as React from 'react'
import { enUS, zhCN } from 'react-day-picker/locale'
import type { DateRange } from 'react-day-picker'
import { CalendarRange } from 'lucide-react'
import { analyticsWindowDayCount } from '@common/analytics-buckets'
import {
  formatDateRangeValue,
  localDateRangeToAnalyticsWindow,
  shiftLocalCalendarDays,
  startOfLocalDay,
  toCalendarDateRange,
  type LocalDateRange,
} from '@/lib/calendar-day'
import { cn } from '@/lib/utils'
import { Calendar } from '@/components/ui/calendar'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useLocale, useTranslation } from '@/i18n/provider'

/**
 * 日期区间选择器。
 *
 * 一个触发按钮开一个 Popover：左边一列预设（今天 / 近 7 天 / 近 30 天），右边两联日历，
 * 底部是当前选择与清除。取代原来并排的两个原生 `type="date"` 输入框 —— 那两个框各管一头，
 * 用户看不出「这是一个区间」，也没法一眼看出跨度。
 *
 * 取值口径刻意保持「日粒度、含首含尾」：`from` / `to` 都是**当天本地零点**的时间戳。
 * 不在这里掺时刻（比如「结束日要不要 +1 天」），那是各调用方自己的查询口径，
 * 让它们在外层换算，组件只保证「选了哪两天」是明确的。
 */
/** 起始日与结束日都是含当天的本地零点时间戳；null 表示未选。 */
export type DateRangeValue = LocalDateRange

interface DateRangePickerProps {
  value: DateRangeValue
  onChange: (next: DateRangeValue) => void
  /** 触发按钮的无障碍标签与悬停提示（区间本身没有可见标题）。 */
  label: string
  className?: string
  /** 最多覆盖多少个本地自然日（含首含尾）。不传则不限制。 */
  maxDays?: number
  /** 是否允许清空。概览页必须始终有查询范围，因此会关闭清空按钮。 */
  allowClear?: boolean
}

/** 语言 → 日历标签（月份、星期、翻页按钮的 aria 文案）。 */
const CALENDAR_LOCALES = { en: enUS, 'zh-CN': zhCN } as const

const PRESETS = [
  { key: 'common.dateRange.today', days: 0 },
  { key: 'common.dateRange.last7Days', days: 6 },
  { key: 'common.dateRange.last30Days', days: 29 },
] as const

export function DateRangePicker(props: DateRangePickerProps) {
  const t = useTranslation()
  const locale = useLocale()
  const [open, setOpen] = React.useState(false)
  const [draft, setDraft] = React.useState<DateRangeValue>(props.value)

  const display = formatDateRangeValue(props.value, locale)
  const empty = display === null
  const draftDisplay = formatDateRangeValue(draft, locale)
  const draftWindow = draft.from === null || draft.to === null
    ? null
    : localDateRangeToAnalyticsWindow(draft.from, draft.to)
  const canApply = draftWindow !== null
    && (props.maxDays === undefined || analyticsWindowDayCount(draftWindow) <= props.maxDays)

  function handleSelect(range: DateRange | undefined) {
    setDraft({
      from: range?.from ? startOfLocalDay(range.from.getTime()) : null,
      to: range?.to ? startOfLocalDay(range.to.getTime()) : null,
    })
  }

  function applyPreset(days: number) {
    const end = startOfLocalDay(Date.now())
    // `days` 是再往前几个日历日。减 `days * 24h` 在春令时会落到再前一天。
    props.onChange({ from: shiftLocalCalendarDays(end, -days), to: end })
    setOpen(false)
  }

  function applyDraft() {
    if (!canApply) return
    props.onChange(draft)
    setOpen(false)
  }

  function clear() {
    props.onChange({ from: null, to: null })
    setOpen(false)
  }

  return (
    <Popover
      open={open}
      onOpenChange={next => {
        if (next) setDraft(props.value)
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={props.label}
          title={props.label}
          className={cn(
            // 与同一排的其他筛选项（可搜索下拉 / 协议 / 状态选择器）统一底色。
            'justify-start gap-2 bg-components-input-bg-normal px-3 font-normal hover:bg-components-input-bg-hover aria-expanded:bg-components-input-bg-hover',
            props.className,
            empty ? 'text-components-input-text-placeholder' : 'text-components-input-text-filled',
          )}
        >
          <CalendarRange className="size-3.5 shrink-0 text-text-tertiary" aria-hidden />
          <span className="truncate">{display ?? t('common.dateRange.placeholder')}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <div className="flex">
          <div className="flex w-28 flex-col gap-0.5 border-r border-border/50 p-2">
            {PRESETS.map(preset => (
              <Button
                key={preset.key}
                type="button"
                variant="ghost"
                size="sm"
                className="justify-start font-normal"
                onClick={() => applyPreset(preset.days)}
              >
                {t(preset.key)}
              </Button>
            ))}
          </div>
          <Calendar
            mode="range"
            // `min={0}` 允许单击即得到一个首尾同日的区间；多日范围仍可继续点第二端。
            // react-day-picker 的 `max` 比较的是日历日差，所以 366 个自然日对应 365。
            min={0}
            max={props.maxDays === undefined ? undefined : props.maxDays - 1}
            selected={toCalendarDateRange(draft)}
            onSelect={handleSelect}
            numberOfMonths={2}
            locale={CALENDAR_LOCALES[locale]}
            defaultMonth={draft.from === null ? undefined : new Date(draft.from)}
            autoFocus
          />
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border/50 px-3 py-2">
          <span className={cn('system-xs-regular', draftDisplay === null ? 'text-text-tertiary' : 'text-text-secondary')}>
            {draftDisplay ?? t('common.dateRange.placeholder')}
          </span>
          <div className="flex items-center gap-1">
            {props.allowClear !== false && (
              <Button type="button" variant="ghost" size="xs" onClick={clear} disabled={draft.from === null && draft.to === null}>
                {t('common.action.clear')}
              </Button>
            )}
            <Button type="button" size="xs" onClick={applyDraft} disabled={!canApply}>
              {t('common.action.apply')}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
