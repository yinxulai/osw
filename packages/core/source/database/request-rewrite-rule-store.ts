import { and, asc, eq, inArray, isNull, notInArray } from 'drizzle-orm'
import { RequestRewriteRuleSchema, ProviderModelRequestRewriteRuleSchema, type RequestRewriteRule, type ProviderModelRequestRewriteRule } from '@common/schemas'
import { generateId, now } from '@common/utils'
import { duplicateRequestRewriteRuleBindingError, resourceNotFoundError } from '../errors'
import { getConfigDb, type Database } from './index'
import { providerModelRequestRewriteRules, providerModels, requestRewriteRules } from './config-schema'

/* parseRule moved into createRequestRewriteRuleStore */
/* parseBinding moved into createRequestRewriteRuleStore */

/* listRequestRewriteRules moved into createRequestRewriteRuleStore */
/* listRequestRewriteRulesByIds moved into createRequestRewriteRuleStore */
/* getRequestRewriteRule moved into createRequestRewriteRuleStore */
/* createRequestRewriteRule moved into createRequestRewriteRuleStore */
/* updateRequestRewriteRule moved into createRequestRewriteRuleStore */
/* countProviderModelsUsingRule moved into createRequestRewriteRuleStore */
/* deleteRequestRewriteRule moved into createRequestRewriteRuleStore */
/* listProviderModelRequestRewriteRules moved into createRequestRewriteRuleStore */
/* replaceProviderModelRequestRewriteRuleBindings moved into createRequestRewriteRuleStore */
/* listRulesForProviderModel moved into createRequestRewriteRuleStore */


/** Store bound to an explicitly supplied database handle. */
export function createRequestRewriteRuleStore(database: Database) {
  function parseRule(row: typeof requestRewriteRules.$inferSelect): RequestRewriteRule { return RequestRewriteRuleSchema.parse({ ...row, match: JSON.parse(row.match), actions: JSON.parse(row.actions), testCases: JSON.parse(row.testCases) }) }

  function parseBinding(row: typeof providerModelRequestRewriteRules.$inferSelect): ProviderModelRequestRewriteRule { return ProviderModelRequestRewriteRuleSchema.parse({ ...row, ruleId: row.requestRewriteRuleId }) }

  async function listRequestRewriteRules(includeDeleted = false): Promise<RequestRewriteRule[]> {
    const rows = database.select().from(requestRewriteRules).where(includeDeleted ? undefined : isNull(requestRewriteRules.deletedTime)).orderBy(asc(requestRewriteRules.name)).all()
    return rows.map(parseRule)
  }

  async function listRequestRewriteRulesByIds(ids: string[]): Promise<RequestRewriteRule[]> {
    if (ids.length === 0) return []
    return database.select().from(requestRewriteRules).where(inArray(requestRewriteRules.id, ids)).all().map(parseRule)
  }

  async function getRequestRewriteRule(id: string): Promise<RequestRewriteRule | undefined> {
    const row = database.select().from(requestRewriteRules).where(eq(requestRewriteRules.id, id)).get()
    return row ? parseRule(row) : undefined
  }

  async function createRequestRewriteRule(input: Omit<RequestRewriteRule, 'id' | 'createdTime' | 'updatedTime' | 'deletedTime'>): Promise<RequestRewriteRule> {
    const time = now(); const rule = RequestRewriteRuleSchema.parse({ ...input, id: generateId('rule_'), createdTime: time, updatedTime: time, deletedTime: null })
    database.insert(requestRewriteRules).values({ ...rule, match: JSON.stringify(rule.match), actions: JSON.stringify(rule.actions), testCases: JSON.stringify(rule.testCases) }).run(); return rule
  }

  async function updateRequestRewriteRule(id: string, updates: Partial<Omit<RequestRewriteRule, 'id' | 'createdTime'>>): Promise<RequestRewriteRule> {
    const existing = await getRequestRewriteRule(id); if (!existing) throw resourceNotFoundError('request rewrite rule', id)
    const rule = RequestRewriteRuleSchema.parse({ ...existing, ...updates, id, updatedTime: now() })
    database.update(requestRewriteRules).set({ name: rule.name, description: rule.description, enabled: rule.enabled, scope: rule.scope, schemaVersion: rule.schemaVersion, source: rule.source, match: JSON.stringify(rule.match), actions: JSON.stringify(rule.actions), testCases: JSON.stringify(rule.testCases), updatedTime: rule.updatedTime, deletedTime: rule.deletedTime }).where(eq(requestRewriteRules.id, id)).run(); return rule
  }

  async function countProviderModelsUsingRule(ruleId: string): Promise<number> {
    return database.select({ providerModelId: providerModelRequestRewriteRules.providerModelId }).from(providerModelRequestRewriteRules).where(and(eq(providerModelRequestRewriteRules.requestRewriteRuleId, ruleId), isNull(providerModelRequestRewriteRules.deletedTime))).all().length
  }

  async function deleteRequestRewriteRule(id: string): Promise<{ id: string; affectedProviderModelCount: number }> {
    const affectedProviderModelCount = await countProviderModelsUsingRule(id)
    const updatedTime = now()
    database.transaction(tx => {
      tx.update(providerModelRequestRewriteRules).set({ enabled: false, deletedTime: updatedTime, updatedTime }).where(and(eq(providerModelRequestRewriteRules.requestRewriteRuleId, id), isNull(providerModelRequestRewriteRules.deletedTime))).run()
      tx.update(requestRewriteRules).set({ enabled: false, deletedTime: updatedTime, updatedTime }).where(and(eq(requestRewriteRules.id, id), isNull(requestRewriteRules.deletedTime))).run()
    })
    return { id, affectedProviderModelCount }
  }

  async function listProviderModelRequestRewriteRules(providerModelId: string): Promise<ProviderModelRequestRewriteRule[]> {
    return database.select().from(providerModelRequestRewriteRules).where(and(eq(providerModelRequestRewriteRules.providerModelId, providerModelId), isNull(providerModelRequestRewriteRules.deletedTime))).orderBy(asc(providerModelRequestRewriteRules.priority)).all().map(parseBinding)
  }

  async function replaceProviderModelRequestRewriteRuleBindings(providerModelId: string, bindings: Array<Pick<ProviderModelRequestRewriteRule, 'ruleId' | 'priority' | 'enabled'>>): Promise<ProviderModelRequestRewriteRule[]> {
    // 两条都是请求体自己前后矛盾（同一条规则绑两次、两个绑定抢同一个优先级），
    // 是用户可修正的输入而不是服务端故障：用 409 + `DUPLICATE_RESOURCE` 说清楚，
    // 别让它变成一句「内部错误」。库里的主键只保证「一对（模型，规则）一行」，
    // 优先级不重复完全靠这里把关。
    if (new Set(bindings.map(item => item.ruleId)).size !== bindings.length) throw duplicateRequestRewriteRuleBindingError('rule')
    if (new Set(bindings.map(item => item.priority)).size !== bindings.length) throw duplicateRequestRewriteRuleBindingError('priority')
    const time = now(); const db = database
    db.transaction(tx => {
      const model = tx.select({ id: providerModels.id }).from(providerModels).where(and(eq(providerModels.id, providerModelId), isNull(providerModels.deletedTime))).get()
      if (!model) throw resourceNotFoundError('provider model', providerModelId)
      for (const item of bindings) {
        const rule = tx.select().from(requestRewriteRules).where(and(eq(requestRewriteRules.id, item.ruleId), isNull(requestRewriteRules.deletedTime))).get()
        if (!rule) throw resourceNotFoundError('request rewrite rule', item.ruleId)
      }
      const activeScope = and(eq(providerModelRequestRewriteRules.providerModelId, providerModelId), isNull(providerModelRequestRewriteRules.deletedTime))
      const retainedRuleIds = bindings.map(item => item.ruleId)
      tx.update(providerModelRequestRewriteRules).set({ enabled: false, deletedTime: time, updatedTime: time }).where(retainedRuleIds.length === 0 ? activeScope : and(activeScope, notInArray(providerModelRequestRewriteRules.requestRewriteRuleId, retainedRuleIds))).run()
      for (const item of bindings) {
        // 绑定按主键原地复活：取消绑定再加回来只更新那一行，不新增、也不撞任何历史行。
        tx.insert(providerModelRequestRewriteRules).values({ providerModelId, requestRewriteRuleId: item.ruleId, priority: item.priority, enabled: item.enabled, createdTime: time, updatedTime: time, deletedTime: null }).onConflictDoUpdate({
          target: [providerModelRequestRewriteRules.providerModelId, providerModelRequestRewriteRules.requestRewriteRuleId],
          set: { priority: item.priority, enabled: item.enabled, updatedTime: time, deletedTime: null },
        }).run()
      }
    })
    return listProviderModelRequestRewriteRules(providerModelId)
  }

  async function listRulesForProviderModel(providerModelId: string): Promise<RequestRewriteRule[]> {
    try {
      const db = database
      const globalRows = db.select().from(requestRewriteRules).where(and(eq(requestRewriteRules.scope, 'global'), eq(requestRewriteRules.enabled, true), isNull(requestRewriteRules.deletedTime))).orderBy(asc(requestRewriteRules.createdTime)).all()
      const boundRows = db.select({ rule: requestRewriteRules, bindingEnabled: providerModelRequestRewriteRules.enabled }).from(providerModelRequestRewriteRules).innerJoin(requestRewriteRules, eq(providerModelRequestRewriteRules.requestRewriteRuleId, requestRewriteRules.id)).where(and(eq(providerModelRequestRewriteRules.providerModelId, providerModelId), eq(providerModelRequestRewriteRules.enabled, true), isNull(providerModelRequestRewriteRules.deletedTime), eq(requestRewriteRules.enabled, true), isNull(requestRewriteRules.deletedTime))).orderBy(asc(providerModelRequestRewriteRules.priority)).all()
      const databaseRules = [...globalRows.map(parseRule), ...boundRows.map(row => parseRule(row.rule))]
      return databaseRules
    } catch (error) {
      if (error instanceof Error && error.message === 'Config database not initialized') return []
      throw error
    }
  }

  return {
    listRequestRewriteRules,
    listRequestRewriteRulesByIds,
    getRequestRewriteRule,
    createRequestRewriteRule,
    updateRequestRewriteRule,
    countProviderModelsUsingRule,
    deleteRequestRewriteRule,
    listProviderModelRequestRewriteRules,
    replaceProviderModelRequestRewriteRuleBindings,
    listRulesForProviderModel,
  }
}

/** Backwards-compatible module functions for non-application callers. */
export type CreateRequestRewriteRuleStore = ReturnType<typeof createRequestRewriteRuleStore>
let legacyDatabase: Database | null = null
let legacyStore: ReturnType<typeof createRequestRewriteRuleStore> | null = null
function legacyBoundStore(): ReturnType<typeof createRequestRewriteRuleStore> {
  const current = getConfigDb()
  if (current !== legacyDatabase || legacyStore === null) {
    legacyDatabase = current
    legacyStore = createRequestRewriteRuleStore(current)
  }
  return legacyStore
}

export const listRequestRewriteRules: ReturnType<typeof createRequestRewriteRuleStore>['listRequestRewriteRules'] = (...args) => legacyBoundStore().listRequestRewriteRules(...args)

export const listRequestRewriteRulesByIds: ReturnType<typeof createRequestRewriteRuleStore>['listRequestRewriteRulesByIds'] = (...args) => legacyBoundStore().listRequestRewriteRulesByIds(...args)

export const getRequestRewriteRule: ReturnType<typeof createRequestRewriteRuleStore>['getRequestRewriteRule'] = (...args) => legacyBoundStore().getRequestRewriteRule(...args)

export const createRequestRewriteRule: ReturnType<typeof createRequestRewriteRuleStore>['createRequestRewriteRule'] = (...args) => legacyBoundStore().createRequestRewriteRule(...args)

export const updateRequestRewriteRule: ReturnType<typeof createRequestRewriteRuleStore>['updateRequestRewriteRule'] = (...args) => legacyBoundStore().updateRequestRewriteRule(...args)

export const countProviderModelsUsingRule: ReturnType<typeof createRequestRewriteRuleStore>['countProviderModelsUsingRule'] = (...args) => legacyBoundStore().countProviderModelsUsingRule(...args)

export const deleteRequestRewriteRule: ReturnType<typeof createRequestRewriteRuleStore>['deleteRequestRewriteRule'] = (...args) => legacyBoundStore().deleteRequestRewriteRule(...args)

export const listProviderModelRequestRewriteRules: ReturnType<typeof createRequestRewriteRuleStore>['listProviderModelRequestRewriteRules'] = (...args) => legacyBoundStore().listProviderModelRequestRewriteRules(...args)

export const replaceProviderModelRequestRewriteRuleBindings: ReturnType<typeof createRequestRewriteRuleStore>['replaceProviderModelRequestRewriteRuleBindings'] = (...args) => legacyBoundStore().replaceProviderModelRequestRewriteRuleBindings(...args)

export const listRulesForProviderModel: ReturnType<typeof createRequestRewriteRuleStore>['listRulesForProviderModel'] = (...args) => legacyBoundStore().listRulesForProviderModel(...args)
