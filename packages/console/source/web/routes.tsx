/**
 * 控制台路由树：`defineRoute` 是页面、分组与重定向的唯一声明处。
 *
 * 路径与旧 TanStack 树完全一致；参数段从 `$providerId` 改成 common-web 的 `:providerId`。
 * 语言 / 主题是查询参数，由 `appearanceSearch` 在每个可导航节点上声明。
 */

import { useEffect } from 'react'
import { resolveLocale } from '@common/i18n'
import { createAppTranslator } from '@common/i18n/catalogs'
import { defineRoute, useCore } from '@taicode/common-web/core'
import { routePaths } from '@/routing/routes'
import { navigationBreadcrumb } from '@/routing/route-breadcrumbs'
import { parseOverrides } from '@/routing/url-overrides'
import { appearanceOf, appearanceSearch, logsSearch, overviewSearch } from './search'
import { useAppUiStore } from '@/store/app-ui-store'

import { OnboardingPage } from '@/pages/onboarding/page'
import { LogicalModelsPage } from '@/pages/logical-models/page'
import { ModelManagementPage } from '@/pages/model-management/page'
import { OverviewPage } from '@/pages/overview/page'
import { RuntimeSettingsPage } from '@/pages/runtime-settings/page'
import { LogsPage } from '@/pages/logs/page'
import { RequestLogsPage } from '@/pages/request-logs/page'
import { RequestRewriteRulesPage } from '@/pages/request-rewrite-rules/page'
import { ClientConfigPage } from '@/pages/client-config/page'
import { ClientConfigDetailPage } from '@/pages/client-config/detail'
import { RouterPage } from '@/pages/router/page'

const urlLanguage = typeof window === 'undefined' ? undefined : parseOverrides(window.location.href).lang
const routeText = createAppTranslator(resolveLocale(urlLanguage, undefined))

/** 入口重定向：按引导完成标记落到引导页或智能路由，并带上当前语言 / 主题。 */
function IndexRedirect() {
  const { router } = useCore()
  const onboardingComplete = useAppUiStore(state => state.onboardingComplete)

  useEffect(() => {
    const search = appearanceOf(parseOverrides(window.location.href))
    router.navigate(onboardingComplete ? routePaths.router : routePaths.onboarding, {
      search,
      replace: true,
    })
  }, [onboardingComplete, router])

  return null
}

export const routes = [
  defineRoute({ path: '/', title: routeText('app.windowTitle'), component: IndexRedirect }),
  defineRoute({
    path: routePaths.onboarding,
    title: routeText('route.onboarding'),
    component: OnboardingPage,
    search: appearanceSearch,
  }),
  defineRoute({
    path: routePaths.logicalModels,
    title: routeText('nav.page.logicalModels'),
    component: LogicalModelsPage,
    search: appearanceSearch,
    meta: navigationBreadcrumb(routePaths.logicalModels),
  }),
  defineRoute({
    path: routePaths.modelManagement,
    title: routeText('nav.page.providers'),
    component: ModelManagementPage,
    search: appearanceSearch,
    meta: navigationBreadcrumb(routePaths.modelManagement),
  }),
  defineRoute({
    path: routePaths.requestRewriteRules,
    title: routeText('nav.page.rules'),
    component: RequestRewriteRulesPage,
    search: appearanceSearch,
    meta: navigationBreadcrumb(routePaths.requestRewriteRules),
  }),
  defineRoute({
    path: routePaths.router,
    title: routeText('nav.page.router'),
    component: RouterPage,
    search: appearanceSearch,
    meta: navigationBreadcrumb(routePaths.router),
  }),
  defineRoute({
    path: routePaths.requestLogs,
    title: routeText('nav.page.requests'),
    component: RequestLogsPage,
    search: appearanceSearch,
    meta: navigationBreadcrumb(routePaths.requestLogs),
  }),
  defineRoute({
    path: routePaths.runtimeSettings,
    title: routeText('nav.page.settings'),
    component: RuntimeSettingsPage,
    search: appearanceSearch,
    meta: navigationBreadcrumb(routePaths.runtimeSettings),
  }),
  defineRoute({
    path: routePaths.overview,
    meta: navigationBreadcrumb(routePaths.overview),
    children: [
      defineRoute({ path: '', title: routeText('nav.page.overview'), component: OverviewPage, search: overviewSearch }),
      defineRoute({ path: ':providerId', title: routeText('route.overviewProvider'), component: OverviewPage, search: overviewSearch }),
    ],
  }),
  defineRoute({
    path: routePaths.clientConfig,
    meta: navigationBreadcrumb(routePaths.clientConfig),
    children: [
      defineRoute({ path: '', title: routeText('nav.page.clientConfig'), component: ClientConfigPage, search: appearanceSearch }),
      defineRoute({ path: ':clientKey', title: routeText('route.clientConfigDetail'), component: ClientConfigDetailPage, search: appearanceSearch }),
    ],
  }),
  defineRoute({
    path: routePaths.logs,
    title: routeText('nav.page.logs'),
    component: LogsPage,
    search: logsSearch,
    meta: navigationBreadcrumb(routePaths.logs),
  }),
] as const
