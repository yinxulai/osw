import { defineService } from '@taicode/common-server'
import * as health from '@server/database/health-store'
import * as logicalModels from '@server/database/logical-model-store'
import * as models from '@server/database/model-store'
import * as providers from '@server/database/provider-store'
import { databaseStore } from '../stores/database'

/**
 * 目录层：Provider / LogicalModel / ProviderModel / 健康状态。
 *
 * 路由文件从本模块取函数，数据库细节留在 store；`defineServer` 只登记一次装配。
 */
export const catalogService = defineService({
  name: 'catalog',
  uses: [databaseStore] as const,
  create: () => ({ ...providers, ...logicalModels, ...models, ...health }),
})

export * from '@server/database/health-store'
export * from '@server/database/logical-model-store'
export * from '@server/database/model-store'
export * from '@server/database/provider-store'
