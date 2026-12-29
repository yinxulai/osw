// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { planRoutes } from '@taicode/common-web/core'
import { routes } from '@/web/routes'
import { appearanceSearch, logsSearch, overviewSearch } from '@/web/search'
import { appNavigationItems } from '@/routing/navigation'
import { routePaths } from '@/routing/routes'
import { parseOverrides } from '@/routing/url-overrides'

/*
 * 这些用例钉住「路径契约」：路径字符串集中在 `./routes.ts`，路由树声明在 `./web/routes.tsx`，
 * 这里负责证明它们真的能被 `planRoutes` 折成期望的页面。它们不渲染页面，只验证路由计划本身。
 */

interface PlanPage {
  fullPath: string
  kind: string
  ownParamKeys: readonly string[]
  meta: Readonly<Record<string, unknown>>
  /** 该节点自己声明的 meta（plan 的 `meta` 会继承父级，二者用途不同）。 */
  routeMeta: Readonly<Record<string, unknown>>
}

function flatten(nodes: ReturnType<typeof planRoutes>): PlanPage[] {
  return nodes.flatMap(node => [
    {
      fullPath: node.fullPath,
      kind: node.kind,
      ownParamKeys: node.ownParamKeys,
      meta: node.meta,
      routeMeta: (node.route.meta ?? {}) as Readonly<Record<string, unknown>>,
    },
    ...flatten(node.children),
  ])
}

const pages = flatten(planRoutes(routes))

/** 页面的 fullPath；索引子路由与父分组同 path，用 kind 区分。 */
function page(path: string): PlanPage | undefined {
  return pages.find(node => node.fullPath === path && node.kind === 'page')
}

describe('路由路径契约', () => {
  it('每个声明过的路径都落成页面', () => {
    for (const path of [
      routePaths.onboarding,
      routePaths.router,
      routePaths.logicalModels,
      routePaths.modelManagement,
      routePaths.requestRewriteRules,
      routePaths.requestLogs,
      routePaths.runtimeSettings,
      routePaths.logs,
      routePaths.overview,
      routePaths.overviewProvider,
      routePaths.clientConfig,
      routePaths.clientConfigDetail,
    ]) {
      expect(page(path), path).toBeDefined()
    }
  })

  it('路径里不含语言段：语言与主题是查询参数，不参与匹配', () => {
    for (const item of appNavigationItems) {
      expect(item.to.startsWith('/')).toBe(true)
      expect(item.to.includes(':locale')).toBe(false)
      expect(page(item.to), item.to).toBeDefined()
    }
  })

  it('动态页只声明自己的路径参数', () => {
    expect(page(routePaths.overviewProvider)?.ownParamKeys).toEqual(['providerId'])
    expect(page(routePaths.clientConfigDetail)?.ownParamKeys).toEqual(['clientKey'])
    expect(page(routePaths.overview)?.ownParamKeys).toEqual([])
  })

  it('侧栏页面通过自己的路由注册面包屑，详情页只注册父级', () => {
    // 父级分组（overview / client-config）把 breadcrumb 挂在分组节点上，索引页继承它。
    const breadcrumbAt = (path: string) =>
      pages
        .filter(node => node.fullPath === path)
        .map(node => node.meta.breadcrumb)
        .find(Boolean)

    for (const item of appNavigationItems) {
      expect(breadcrumbAt(item.to), item.to).toEqual({ labelKey: item.labelKey, to: item.to })
    }

    // 下钻页没有自己的侧栏入口，因此不写 breadcrumb：父级的 breadcrumb 会沿 plan 的 meta
    // 继承下来，叶子页再补自己的末级，所以这里检查的是「它自己没声明」。
    expect(page(routePaths.overviewProvider)?.routeMeta.breadcrumb).toBeUndefined()
    expect(page(routePaths.clientConfigDetail)?.routeMeta.breadcrumb).toBeUndefined()
    expect(page(routePaths.overviewProvider)?.meta.breadcrumb).toEqual({
      labelKey: 'nav.page.overview',
      to: '/overview',
    })
  })
})

describe('search schema', () => {
  it('统计分析的时间范围会被校验并兜底到 7d', () => {
    expect(overviewSearch.parse(new URLSearchParams('range=today')).range).toBe('today')
    expect(overviewSearch.parse(new URLSearchParams('range=30d')).range).toBe('30d')
    expect(overviewSearch.parse(new URLSearchParams('range=nope')).range).toBe('7d')
    expect(overviewSearch.parse(new URLSearchParams('')).range).toBe('7d')
  })

  it('概览页支持严格的自定义日期范围，非法组合统一回退到 7d', () => {
    expect(overviewSearch.parse(new URLSearchParams('from=2026-01-01&to=2026-01-15'))).toMatchObject({
      from: '2026-01-01',
      to: '2026-01-15',
      lang: undefined,
      theme: undefined,
    })
    for (const search of [
      'from=2026-02-30&to=2026-03-01',
      'from=2026-01-15&to=2026-01-01',
      'from=2024-01-01&to=2025-01-01',
      'from=2026-01-01',
      'range=7d&from=2026-01-01&to=2026-01-02',
    ]) {
      const parsed = overviewSearch.parse(new URLSearchParams(search))
      expect(parsed.range, search).toBe('7d')
      expect(parsed.from, search).toBeUndefined()
      expect(parsed.to, search).toBeUndefined()
    }
    expect(overviewSearch.parse(new URLSearchParams('from=2024-01-01&to=2024-12-31'))).toMatchObject({
      from: '2024-01-01',
      to: '2024-12-31',
    })
  })

  it('运行日志的关键词会被裁剪，空值直接丢弃', () => {
    expect(logsSearch.parse(new URLSearchParams('q=%20%20abc%20%20')).q).toBe('abc')
    expect(logsSearch.parse(new URLSearchParams('')).q).toBeUndefined()
    expect(logsSearch.parse(new URLSearchParams('q=%20%20%20')).q).toBeUndefined()
  })

  it('认不出的语言会被丢掉，中文变体会被归一成 zh-CN', () => {
    expect(appearanceSearch.parse(new URLSearchParams('lang=fr'))).toEqual({ lang: undefined, theme: undefined })
    expect(appearanceSearch.parse(new URLSearchParams('lang=zh-TW')).lang).toBe('zh-CN')
    expect(appearanceSearch.parse(new URLSearchParams('lang=zh-CN&theme=dark'))).toEqual({
      lang: 'zh-CN',
      theme: 'dark',
    })
  })

  it('主题只认三个合法值，非法值被丢掉', () => {
    expect(appearanceSearch.parse(new URLSearchParams('theme=dark')).theme).toBe('dark')
    expect(appearanceSearch.parse(new URLSearchParams('theme=light')).theme).toBe('light')
    expect(appearanceSearch.parse(new URLSearchParams('theme=system')).theme).toBe('system')
    expect(appearanceSearch.parse(new URLSearchParams('theme=blue')).theme).toBeUndefined()
  })

  it('search 序列化只写非默认字段', () => {
    expect(overviewSearch.serialize({ range: 'today', lang: 'zh-CN', theme: 'dark' })).toEqual({
      range: 'today',
      lang: 'zh-CN',
      theme: 'dark',
    })
    // 默认的 7d 不写进 URL，空的可选字段也不写。
    expect(overviewSearch.serialize({ range: '7d', lang: undefined, theme: undefined })).toEqual({})
    // 自定义日期范围与外观参数一起写进地址栏。
    expect(overviewSearch.serialize({
      from: '2026-01-01',
      to: '2026-01-15',
      lang: 'en',
      theme: 'light',
    })).toEqual({
      from: '2026-01-01',
      to: '2026-01-15',
      lang: 'en',
      theme: 'light',
    })
    expect(appearanceSearch.serialize({ lang: 'zh-CN', theme: 'dark' })).toEqual({
      lang: 'zh-CN',
      theme: 'dark',
    })
  })
})

describe('地址栏覆盖值解析', () => {
  it('从 href 里读出语言与主题', () => {
    expect(parseOverrides('#/router?lang=zh-CN&theme=dark')).toEqual({ lang: 'zh-CN', theme: 'dark' })
  })

  it('没有覆盖时两项都是 null', () => {
    expect(parseOverrides('#/router')).toEqual({ lang: null, theme: null })
  })

  it('不受支持的语言与非法主题都算作没有覆盖', () => {
    expect(parseOverrides('#/router?lang=fr&theme=blue')).toEqual({ lang: null, theme: null })
  })

  it('语言在查询串里，路径参数不会被误认成语言', () => {
    expect(parseOverrides('#/overview/zh-CN')).toEqual({ lang: null, theme: null })
  })

  it('中文变体会被归一到 zh-CN', () => {
    expect(parseOverrides('#/zh/router?lang=zh').lang).toBe('zh-CN')
  })

  it('「跟随系统」是合法的主题值，不是「没有值」', () => {
    expect(parseOverrides('#/router?theme=system').theme).toBe('system')
  })
})
