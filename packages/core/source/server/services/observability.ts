import { defineService } from '@taicode/common-server'
import * as analytics from '@server/database/analytics-store'
import * as requestLogs from '@server/database/request-log-store'
import { databaseStore } from '../stores/database'

/** 日志、统计、请求记录：读侧一次性查询全部经由这里。 */
export const observabilityService = defineService({
  name: 'observability',
  uses: [databaseStore] as const,
  create: () => ({ ...analytics, ...requestLogs }),
})

export * from '@server/database/analytics-store'
export * from '@server/database/request-log-store'
