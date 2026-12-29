import { modelRoutes, providerModelRoutes, providerRoutes } from './catalog'
import { modelConnectivityRoutes, outboundProxyTestRoutes, providerModelFetchRoutes } from './diagnostics'
import { analyticsRoutes, logRoutes, requestLogRoutes } from './observability'
import {
  clientConfigRoutes,
  cloudSyncRoutes,
  developmentRoutes,
  runtimeControlRoutes,
  settingsRoutes,
  storageRoutes,
  telemetryRoutes,
} from './operations'
import { relationRoutes, requestRewriteRuleRoutes } from './relations'
import { routerGraphRoutes, routerRuleRoutes, routerRunRoutes } from './router'
import { taskRoutes } from './tasks'

export { modelRoutes, providerRoutes, providerModelRoutes } from './catalog'
export { settingsRoutes, runtimeControlRoutes, telemetryRoutes, developmentRoutes, storageRoutes, clientConfigRoutes, cloudSyncRoutes } from './operations'
export { logRoutes, requestLogRoutes, analyticsRoutes } from './observability'
export { modelConnectivityRoutes, outboundProxyTestRoutes, providerModelFetchRoutes } from './diagnostics'
export { routerGraphRoutes, routerRuleRoutes, routerRunRoutes } from './router'
export { relationRoutes, requestRewriteRuleRoutes } from './relations'
export { taskRoutes } from './tasks'

/** 全部业务路由，顺序沿用旧 `management/router.ts` 的挂载序。 */
export const routes = [
  ...providerRoutes,
  ...modelRoutes,
  ...providerModelRoutes,
  ...settingsRoutes,
  ...runtimeControlRoutes,
  ...telemetryRoutes,
  ...logRoutes,
  ...requestLogRoutes,
  ...analyticsRoutes,
  ...modelConnectivityRoutes,
  ...outboundProxyTestRoutes,
  ...providerModelFetchRoutes,
  ...routerGraphRoutes,
  ...routerRuleRoutes,
  ...routerRunRoutes,
  ...relationRoutes,
  ...requestRewriteRuleRoutes,
  ...developmentRoutes,
  ...storageRoutes,
  ...clientConfigRoutes,
  ...cloudSyncRoutes,
  ...taskRoutes,
]
