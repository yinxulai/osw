import { defineService } from '@taicode/common-server'
import * as clientConfig from '@server/client-config/service'
import { databaseStore } from '../stores/database'

/** 生成 / 读取 / 覆盖客户端配置文件。 */
export const clientConfigService = defineService({
  name: 'clientConfig',
  uses: [databaseStore] as const,
  create: () => ({ ...clientConfig }),
})

export * from '@server/client-config/service'
