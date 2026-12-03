import { defineService } from '@taicode/common-server'
import * as rewriteRules from '@server/database/request-rewrite-rule-store'
import { databaseStore } from '../stores/database'

/** 关系与请求重写规则：同一份 schema 下的跨表约束都在 store 里收口。 */
export const relationsService = defineService({
  name: 'relations',
  uses: [databaseStore] as const,
  create: () => ({ ...rewriteRules }),
})

export * from '@server/database/request-rewrite-rule-store'
