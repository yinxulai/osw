import { defineServer } from '@taicode/common-server'
import packageJson from '../../package.json' with { type: 'json' }
import { outboundClient, secretsClient, telemetryClient } from './clients'
import { runtimeConfig, serverConfig } from './configs'
import { bodyParserPlugin, consoleHostPlugin, managementAuthPlugin, requestLogPlugin } from './plugins'
import { routes } from './routes'
import {
  catalogService,
  clientConfigService,
  cloudSyncService,
  developmentService,
  diagnosticsService,
  observabilityService,
  relationsService,
  routerService,
  runtimeControlService,
  settingsService,
  tasksService,
  telemetryService,
} from './services'
import { databaseStore } from './stores'

/**
 * one-switch 管理服务（设计见 `apps/docs/specs/overview/define-server-web-refactor.md`）。
 *
 * 这里只声明「服务由哪些单元组成」：不建连、不读 env、不 listen。实例锁、数据库初始化、
 * 出站连接器、遥测与代理服务仍归 `ServerRuntime`，管理服务是它启动的第二顺位消费者。
 */
export const server = defineServer({
  app: {
    service: 'one-switch',
    title: 'One Switch Management',
    version: packageJson.version,
  },
  stores: [databaseStore],
  configs: [runtimeConfig, serverConfig],
  clients: [outboundClient, secretsClient, telemetryClient],
  services: [
    settingsService,
    catalogService,
    relationsService,
    routerService,
    clientConfigService,
    cloudSyncService,
    observabilityService,
    tasksService,
    diagnosticsService,
    runtimeControlService,
    developmentService,
    telemetryService,
  ],
  plugins: [bodyParserPlugin, consoleHostPlugin, managementAuthPlugin, requestLogPlugin],
  routes,
})
