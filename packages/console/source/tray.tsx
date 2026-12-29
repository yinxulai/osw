/**
 * 托盘面板入口：与控制台主界面共享组件与数据层，但拥有自己的 common-web 装配。
 *
 * 面板没有可导航的目标，因此只声明一条 `/` 路由；外壳只负责 QueryClient、I18n、
 * 错误边界、Toast 与一条实时请求流。语言 / 主题在窗口创建前已由 `boot.js` 读进 `<html>`，
 * `useResolvedAppearance` 不依赖地址栏也能工作。
 */

import { useEffect, type ReactNode } from 'react'
import {
  browserPlatform,
  defineRoute,
  defineWeb,
  defineWebShell,
  mountWebApp,
  useTheme,
} from '@taicode/common-web/core'
import { ToastProvider } from '@/components/ui/toast'
import { LiveRequestsProvider } from '@/data/live-requests'
import { useResolvedAppearance } from '@/hooks/use-appearance'
import { ShellProviders } from '@/shell/providers'
import { TrayPanelPage } from './pages/tray/page'
// 放最后：面板专属样式要盖在控制台那份基础样式之上。
import './pages/tray/tray.css'

interface TrayShellProps {
  children?: ReactNode
}

function ThemeBridge() {
  const { effectiveThemeMode } = useResolvedAppearance()
  const { setTheme } = useTheme()

  useEffect(() => {
    setTheme(effectiveThemeMode)
  }, [effectiveThemeMode, setTheme])

  return null
}

const trayShell = defineWebShell({
  create: () => function TrayShell(props: TrayShellProps) {
    return (
      <ShellProviders>
        <ToastProvider>
          <LiveRequestsProvider enabled>
            <ThemeBridge />
            {props.children}
          </LiveRequestsProvider>
        </ToastProvider>
      </ShellProviders>
    )
  },
})

const trayApp = defineWeb(browserPlatform, {
  routes: [
    // 生产态由 Electron 以 `file://` 加载，common-web 切到 hash history，路径是 `/`；
    // 开发态加载 `http://…/tray.html`，用 browser history，pathname 是 `/tray.html`。
    // 两个入口渲染同一页面，于是托盘在两种形态下都能命中。
    defineRoute({ path: '/', title: 'OSW', component: TrayPanelPage }),
    defineRoute({ path: '/tray.html', title: 'OSW', component: TrayPanelPage }),
  ],
  shell: trayShell,
})

const container = document.getElementById('root')
if (container === null) throw new Error('tray root element #root is missing')

void mountWebApp(trayApp, { container, env: {} }).catch((cause: unknown) => {
  container.textContent = `Failed to start tray: ${cause instanceof Error ? cause.message : String(cause)}`
  console.error(cause)
})
