import { defineService } from '@taicode/common-server'
import * as graph from '@server/database/router-graph-store'
import * as rules from '@server/database/route-rule-store'
import { databaseStore } from '../stores/database'

/** 路由工作台：图版本与规则集版本各自独立存，试跑在读侧完成。 */
export const routerService = defineService({
  name: 'router',
  uses: [databaseStore] as const,
  create: () => ({ ...graph, ...rules }),
})

export * from '@server/database/route-rule-store'
export * from '@server/database/router-graph-store'
