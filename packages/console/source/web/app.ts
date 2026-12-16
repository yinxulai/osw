import { browserPlatform, defineWeb } from '@taicode/common-web/core'
import { managementClient } from './clients/management'
import { routes } from './routes'
import { appState } from './services/app-state'
import { ui } from './services/ui'
import { shell } from './shell'
import { preferences } from './stores/preferences'

/**
 * 控制台组合根。
 *
 * `stores → clients → services → routes/shell` 由 common-web 装配；根应用、Suspense、
 * 错误边界、Toaster、主题 Provider 与 i18n Provider 由内核内置。
 */
export const app = defineWeb(browserPlatform, {
  stores: [preferences],
  clients: [managementClient],
  services: [appState, ui],
  routes,
  shell,
})
