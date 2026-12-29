/**
 * 控制台外壳：全局 Provider、侧边栏布局、Electron 标题栏与外壳级浮层。
 *
 * 布局与页面内容解耦：路由组件通过 `children` 注入，切换页面时外壳状态（侧栏展开、
 * 诊断面板、实时流连接）保持不重建。
 */

import { useEffect, useState, type ReactNode } from 'react'
import { defineWebShell, useRoutePath, useTheme } from '@taicode/common-web/core'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ToastProvider } from '@/components/ui/toast'
import { ConfirmProvider } from '@/components/ui/confirm-dialog'
import { AppLayout } from '@/components/layout'
import { ErrorBoundary, ErrorFallback } from '@/components/error-boundary'
import { AppSidebar } from '@/components/app-sidebar'
import { OnboardingTopbar } from '@/pages/onboarding/onboarding-topbar'
import { ONBOARDING_ACTION_BAR_CLEARANCE } from '@/pages/onboarding/page'
import { useAppUiStore } from '@/store/app-ui-store'
import { useTranslation } from '@/i18n/provider'
import { RouteModeDialog } from '@/components/route-mode/route-mode-dialog'
import { ModelTestPanel } from '@/components/model-test-panel'
import { WindowTitlebar } from '@/components/window-titlebar'
import { PageBreadcrumbsProvider } from '@/components/breadcrumbs'
import { LiveRequestsProvider } from '@/data/live-requests'
import { LiveMetricsProvider } from '@/data/live-metrics'
import { TasksProvider } from '@/data/tasks'
import { useProxyStatus } from '@/data/proxy'
import { useNetworkStatus } from '@/data/network'
import { useSettings } from '@/data/settings'
import { findCurrentNavigationItem } from '@/routing/navigation'
import { routePaths } from '@/routing/routes'
import { useAppearance, useAppearanceUrlSync } from '@/hooks/use-appearance'
import { getPlatformCapabilities } from '@/platform/capabilities'
import { ShellProviders } from '@/shell/providers'

interface RouteOutletProps {
  pathname: string
  children: ReactNode
}

interface ShellFrameProps {
  children: ReactNode
}

function RouteOutlet(props: RouteOutletProps) {
  const t = useTranslation()

  return (
    <ErrorBoundary
      resetKeys={[props.pathname]}
      fallback={fallbackProps => (
        <ErrorFallback
          {...fallbackProps}
          embedded
          title={t('common.error.pageTitle')}
          description={t('common.error.pageDescription')}
        />
      )}
    >
      {props.children}
    </ErrorBoundary>
  )
}

function ShellFrame(props: ShellFrameProps) {
  const pathname = useRoutePath()
  const sidebarPinned = useAppUiStore(state => state.sidebarPinned)
  const setSidebarPinned = useAppUiStore(state => state.setSidebarPinned)
  const testPanelOpen = useAppUiStore(state => state.testPanelOpen)
  const [sidebarHovered, setSidebarHovered] = useState(false)
  const sidebarExpanded = sidebarPinned || sidebarHovered
  const { theme, effectiveThemeMode, toggleTheme } = useAppearance()
  // 主题只有 common-web 内置 Provider 一个写入者：我们只把「生效模式」推给它，
  // 由它负责跟随系统并落到 `<html class="dark">`。不要再另写 documentElement。
  const { setTheme } = useTheme()
  const proxyStatus = useProxyStatus()
  const networkConnectivity = useNetworkStatus()
  const settings = useSettings()
  const t = useTranslation()
  const isElectron = getPlatformCapabilities().name === 'electron'
  const isOnboarding = pathname === routePaths.onboarding
  const currentPage = findCurrentNavigationItem(pathname)
  const windowTitle = isOnboarding
    ? t('route.onboarding')
    : currentPage
      ? t(currentPage.labelKey)
      : t('app.windowTitle')

  useAppearanceUrlSync()

  useEffect(() => {
    document.title = windowTitle
  }, [windowTitle])

  useEffect(() => {
    setTheme(effectiveThemeMode)
  }, [effectiveThemeMode, setTheme])

  useEffect(() => {
    getPlatformCapabilities().setTheme?.(effectiveThemeMode)
  }, [effectiveThemeMode])

  const needsLiveRequests = pathname === routePaths.logicalModels || pathname === routePaths.requestLogs

  return (
    <ToastProvider bottomOffset={isOnboarding ? ONBOARDING_ACTION_BAR_CLEARANCE : undefined}>
      <ConfirmProvider>
        <TooltipProvider>
          <PageBreadcrumbsProvider>
            <LiveMetricsProvider enabled={isElectron && (settings?.liveMetricWindowEnabled ?? false)}>
              <div className="flex h-screen min-h-0 flex-col overflow-hidden bg-sidebar text-foreground">
                {isElectron && (
                  <WindowTitlebar
                    title={windowTitle}
                    proxyRunning={proxyStatus?.running ?? false}
                    proxyPort={proxyStatus?.port}
                  />
                )}
                <div className="relative min-h-0 flex-1">
                  {isOnboarding ? (
                    <div className="h-full overflow-auto bg-background text-foreground">
                      <div className={isElectron ? 'fixed right-4 top-13 z-sticky' : 'fixed right-4 top-4 z-sticky'}>
                        <OnboardingTopbar theme={theme} onToggleTheme={toggleTheme} />
                      </div>
                      <RouteOutlet pathname={pathname}>{props.children}</RouteOutlet>
                    </div>
                  ) : (
                    <LiveRequestsProvider enabled={needsLiveRequests}>
                      <AppLayout
                        sidebarExpanded={sidebarExpanded}
                        sidebar={(
                          <AppSidebar
                            showBrand={!isElectron}
                            theme={theme}
                            onToggleTheme={toggleTheme}
                            proxyPort={proxyStatus?.port}
                            proxyRunning={proxyStatus?.running ?? false}
                            networkConnectivity={networkConnectivity}
                            expanded={sidebarExpanded}
                            onHoverChange={setSidebarHovered}
                            pinned={sidebarPinned}
                            onTogglePinned={() => setSidebarPinned(!sidebarPinned)}
                          />
                        )}
                      >
                        <RouteOutlet pathname={pathname}>{props.children}</RouteOutlet>
                      </AppLayout>
                    </LiveRequestsProvider>
                  )}
                </div>

                <RouteModeDialog />

                <TasksProvider enabled={testPanelOpen}>
                  <ModelTestPanel />
                </TasksProvider>
              </div>
            </LiveMetricsProvider>
          </PageBreadcrumbsProvider>
        </TooltipProvider>
      </ConfirmProvider>
    </ToastProvider>
  )
}

export const shell = defineWebShell({
  create: () => function ConsoleShell(props: ConsoleShellProps) {
    return (
      <ShellProviders>
        <ShellFrame>{props.children}</ShellFrame>
      </ShellProviders>
    )
  },
})

interface ConsoleShellProps {
  children?: ReactNode
}
