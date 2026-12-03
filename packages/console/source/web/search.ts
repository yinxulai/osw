/**
 * 控制台的 search schema 汇总。
 *
 * common-web 的 search **不继承父级**：每个页面节点只解析自己声明的字段。
 * 语言与主题是「跟着用户走」的视图参数，因此必须出现在**每一个**可导航节点的
 * schema 里，否则任何一次 `updateSearch` / 跨页导航都会把它们从地址栏里抹掉。
 */

import { defineSearch, searchField, type WebSearchField } from '@taicode/common-web/core'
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

/** 语言与主题：沿用地址栏原样字符串，规范化由 `useUrlOverrides` 负责。 */
export const appearanceFields = {
  lang: searchField.string({ optional: true }),
  theme: lenientEnum(['light', 'dark', 'system'] as const, { optional: true }),
}

/** 只带语言与主题的页面（大多数节点用它）。 */
export const appearanceSearch = defineSearch({ ...appearanceFields })

/** 统计分析：范围与外观参数。 */
export const overviewSearch = defineSearch({
  ...appearanceFields,
  range: lenientEnum(['today', '7d', '30d'] as const, { default: '7d' }),
})

/** 运行日志：深链搜索词与外观参数。 */
export const logsSearch = defineSearch({
  ...appearanceFields,
  q: searchField.string({ optional: true }),
})

export type AppearanceSearch = {
  lang?: string
  theme?: 'light' | 'dark' | 'system'
}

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
