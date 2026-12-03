import { routeHarness } from './testing'
import { modelRoutes as modelRouteList, providerModelRoutes as providerModelRouteList, providerRoutes as providerRouteList } from './routes/catalog'
import { modelConnectivityRoutes as modelConnectivityRouteList, outboundProxyTestRoutes as outboundProxyTestRouteList, providerModelFetchRoutes as providerModelFetchRouteList } from './routes/diagnostics'
import { analyticsRoutes as analyticsRouteList, logRoutes as logRouteList, requestLogRoutes as requestLogRouteList } from './routes/observability'
import {
  clientConfigRoutes as clientConfigRouteList,
  cloudSyncRoutes as cloudSyncRouteList,
  developmentRoutes as developmentRouteList,
  runtimeControlRoutes as runtimeControlRouteList,
  settingsRoutes as settingsRouteList,
  storageRoutes as storageRouteList,
  telemetryRoutes as telemetryRouteList,
} from './routes/operations'
import { relationRoutes as relationRouteList, requestRewriteRuleRoutes as requestRewriteRuleRouteList } from './routes/relations'
import { routerGraphRoutes as routerGraphRouteList, routerRuleRoutes as routerRuleRouteList, routerRunRoutes as routerRunRouteList } from './routes/router'
import { taskRoutes as taskRouteList } from './routes/tasks'

/**
 * 测试专用的路由组：把 `defineRouter` 数组包成旧测试使用的 `invoke/request/[path]` 形状。
 * 只被 `*.test.ts` 引用，生产组合根不会 import 这个文件。
 */
export const providerRoutes = routeHarness(providerRouteList)
export const modelRoutes = routeHarness(modelRouteList)
export const providerModelRoutes = routeHarness(providerModelRouteList)
export const settingsRoutes = routeHarness(settingsRouteList)
export const runtimeControlRoutes = routeHarness(runtimeControlRouteList)
export const telemetryRoutes = routeHarness(telemetryRouteList)
export const developmentRoutes = routeHarness(developmentRouteList)
export const storageRoutes = routeHarness(storageRouteList)
export const clientConfigRoutes = routeHarness(clientConfigRouteList)
export const cloudSyncRoutes = routeHarness(cloudSyncRouteList)
export const logRoutes = routeHarness(logRouteList)
export const requestLogRoutes = routeHarness(requestLogRouteList)
export const analyticsRoutes = routeHarness(analyticsRouteList)
export const modelConnectivityRoutes = routeHarness(modelConnectivityRouteList)
export const outboundProxyTestRoutes = routeHarness(outboundProxyTestRouteList)
export const providerModelFetchRoutes = routeHarness(providerModelFetchRouteList)
export const routerGraphRoutes = routeHarness(routerGraphRouteList)
export const routerRuleRoutes = routeHarness(routerRuleRouteList)
export const routerRunRoutes = routeHarness(routerRunRouteList)
export const relationRoutes = routeHarness(relationRouteList)
export const requestRewriteRuleRoutes = routeHarness(requestRewriteRuleRouteList)
export const taskRoutes = routeHarness(taskRouteList)

export { deleteProviderAndSecret } from './routes/catalog/providers'
export { resolveProbeUrl } from './routes/diagnostics/model-connectivity'
export { buildModelListUrls, parseModelListResponse } from './routes/diagnostics/provider-models-fetch'
