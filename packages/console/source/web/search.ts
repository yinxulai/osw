/**
 * 控制台的 search schema 汇总。
 *
 * common-web 的 search **不继承父级**：每个页面节点只解析自己声明的字段。
 * 语言与主题是「跟着用户走」的视图参数，因此必须出现在**每一个**可导航节点的
 * schema 里，否则任何一次 `updateSearch` / 跨页导航都会把它们从地址栏里抹掉。
 */

import { normalizeLocale } from '@common/i18n'
import {
  defineSearch,
  searchField,
  type WebSearchField,
  type WebSearchInput,
  type WebSearchSchema,
} from '@taicode/common-web/core'
import { parseOverviewSearch, type OverviewSearch } from '@/routing/overview-search'
import { useUrlOverrides, type UrlOverrides } from '@/routing/url-overrides'

interface LenientEnumOptions {
  default?: string
  optional?: true
}

type LenientEnumDefaultOptions<Values extends readonly string[]> = {
  default: Values[number]
}

type LenientEnumOptionalOptions = {
  optional?: true
}

/**
 * 宽松枚举：地址栏里出现不认识的值时按「没写」处理，而不是让整条路由解析失败。
 *
 * common-web 自带的 `searchField.enum` 遇到非法值会抛错。语言 / 主题 / 时间范围都是
 * 可以被用户手改的视图参数，一个拼错的 `?theme=blue` 不该把页面挡在错误边界外面。
 * 合法值仍按原样返回；有默认值的字段在缺省或非法时落到默认值。
 */
function lenientEnum<const Values extends readonly string[]>(values: Values, options: LenientEnumDefaultOptions<Values>): WebSearchField<Values[number]>
function lenientEnum<const Values extends readonly string[]>(values: Values, options?: LenientEnumOptionalOptions): WebSearchField<Values[number] | undefined>
function lenientEnum(values: readonly string[], options: LenientEnumOptions = {}): WebSearchField<string | undefined> {
  return {
    parse: (input: readonly string[]) => {
      const raw = input[0]
      return raw !== undefined && values.includes(raw) ? raw : options.default
    },
    serialize: (value: string | undefined) => (value === undefined ? [] : [value]),
    optional: options.optional === true,
    defaultValue: options.default,
  }
}

/**
 * 语言字段：地址栏里写错的语种按「没写」处理，中文变体归一成 zh-CN。
 * 与主线路由的 `normalizeLocale` 保持同一口径，避免页面 props 与地址栏读到的语言分叉。
 */
const localeField: WebSearchField<string | undefined> = {
  parse: input => normalizeLocale(input[0] ?? null) ?? undefined,
  serialize: value => (value === undefined ? [] : [value]),
  optional: true,
}

/** 日志关键词：去掉首尾空白，空串直接丢弃。 */
const trimmedStringField: WebSearchField<string | undefined> = {
  parse: input => {
    const value = input[0]?.trim()
    return value ? value : undefined
  },
  serialize: value => (value === undefined ? [] : [value]),
  optional: true,
}

export type AppearanceSearch = {
  lang?: string
  theme?: 'light' | 'dark' | 'system'
}

/** 语言与主题：沿用地址栏原样字符串并做宽松校验。 */
export const appearanceFields = {
  lang: localeField,
  theme: lenientEnum(['light', 'dark', 'system'] as const, { optional: true }),
}

/** 只带语言与主题的页面（大多数节点用它）。 */
export const appearanceSearch = defineSearch({ ...appearanceFields })

/** 统计分析：预设范围 / 严格自定义日期范围，外加外观参数。 */
const overviewFields = {
  ...appearanceFields,
  range: lenientEnum(['today', '7d', '30d'] as const, { optional: true }),
  from: searchField.string({ optional: true }),
  to: searchField.string({ optional: true }),
}

export type OverviewPageSearch = OverviewSearch & AppearanceSearch

interface OverviewSearchSchema extends WebSearchSchema<OverviewPageSearch> {
  readonly fields: typeof overviewFields
  serialize(search: OverviewPageSearch): WebSearchInput
}

/**
 * `range` 与 `from`/`to` 二选一：交叉校验（混合参数、非法日期、超过 366 天统一回退 7d）
 * 复用主线 `parseOverviewSearch`，这里只补上外观参数与 common-web 的序列化约定。
 */
export const overviewSearch: OverviewSearchSchema = {
  fields: overviewFields,
  parse(input) {
    return {
      ...parseOverviewSearch(Object.fromEntries(input)),
      ...appearanceSearch.parse(input),
    }
  },
  serialize(search): WebSearchInput {
    const parsed = parseOverviewSearch({ range: search.range, from: search.from, to: search.to })
    // 7d 是默认值，不写进地址栏；其余预设与自定义范围按原样序列化。
    return {
      ...(search.lang === undefined ? {} : { lang: search.lang }),
      ...(search.theme === undefined ? {} : { theme: search.theme }),
      ...(parsed.range && parsed.range !== '7d' ? { range: parsed.range } : {}),
      ...(parsed.from ? { from: parsed.from } : {}),
      ...(parsed.to ? { to: parsed.to } : {}),
    }
  },
}

/** 运行日志：深链搜索词与外观参数。 */
export const logsSearch = defineSearch({
  ...appearanceFields,
  q: trimmedStringField,
})

/** 把解析出的地址覆盖折成可写进 search 的普通对象。 */
export function appearanceOf(overrides: UrlOverrides): AppearanceSearch {
  return {
    lang: overrides.lang ?? undefined,
    theme: overrides.theme ?? undefined,
  }
}

/** 当前地址栏里的语言与主题，供 `Link` / `navigate` 带着走（省略缺项）。 */
export function useAppearanceSearch(): Record<string, string> {
  const overrides = useUrlOverrides()
  const search: Record<string, string> = {}
  if (overrides.lang) search.lang = overrides.lang
  if (overrides.theme) search.theme = overrides.theme
  return search
}
