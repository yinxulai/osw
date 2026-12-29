import { useMemo } from 'react'
import { useRouteMatch, type WebRouteMeta } from '@taicode/common-web/core'
import type { UiCatalogKey } from '@common/i18n/catalogs'
import { useTranslation } from '@/i18n/provider'
import { appNavigationItems } from './navigation'
import type { AppNavPath } from './routes'

export interface RouteBreadcrumbMetadata {
  labelKey: UiCatalogKey
  to: AppNavPath
}

export interface RouteBreadcrumb {
  label: string
  to?: AppNavPath
}

declare module '@taicode/common-web/core' {
  interface WebRouteMeta {
    readonly breadcrumb?: RouteBreadcrumbMetadata
  }
}

/**
 * 导航页的路由元数据直接复用侧栏的层级文案。
 * 路由是层级的唯一来源，子页面不能重新定义父级叫什么。
 */
export function navigationBreadcrumb(to: AppNavPath): WebRouteMeta {
  const item = appNavigationItems.find(candidate => candidate.to === to)
  if (!item) throw new Error(`Missing navigation item for ${to}`)
  return { breadcrumb: { labelKey: item.labelKey, to } }
}

export function routeBreadcrumbMetadata(staticData: unknown): RouteBreadcrumbMetadata | undefined {
  if (!staticData || typeof staticData !== 'object') return undefined
  return (staticData as { breadcrumb?: RouteBreadcrumbMetadata }).breadcrumb
}

export function useRouteBreadcrumbs(): RouteBreadcrumb[] {
  const match = useRouteMatch()
  const t = useTranslation()
  const chain = match?.chain ?? []

  return useMemo(
    () => chain.flatMap(route => {
      const metadata = routeBreadcrumbMetadata(route.meta)
      return metadata ? [{ label: t(metadata.labelKey), to: metadata.to }] : []
    }),
    [chain, t],
  )
}
