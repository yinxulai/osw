import { and, asc, desc, eq, inArray, isNull, notInArray } from 'drizzle-orm'
import { ProtocolConverterSchema, ProviderModelEndpointSchema } from '@common/schemas'
import type {
  LogicalModelProviderModel,
  ProtocolConverter,
  ProviderModel,
  ProviderModelEndpoint,
  ProviderModelRoute,
  ProviderModelRouteEndpoint,
} from '@common/schemas'
import { generateId, now } from '@common/utils'
import { CONVERTIBLE_PROTOCOLS } from '@common/protocols'
import { endpointUrlMissingError, resourceNotFoundError } from '../errors'
import { cachedConfigRead } from './config-read-cache'
import { getConfigDb, type Database } from './index'
import {
  providerEndpoints,
  providerModelEndpoints,
  providerModels,
  providers,
  protocolConverters,
  schedulingPolicies,
} from './config-schema'

export interface ProviderModelEndpointView extends ProviderModelEndpoint {
  protocol: ProviderModelRouteEndpoint['protocol']
  conversions: ProtocolConverter[]
}

export interface ProviderModelView extends ProviderModel {
  endpoints: ProviderModelEndpointView[]
}

/* listProviderModels moved into createModelStore */

/* listProviderModelsForLogicalModel moved into createModelStore */

/* readProviderModelsForLogicalModel moved into createModelStore */

/* listProviderModelsForLogicalModels moved into createModelStore */

/* readProviderModelsForLogicalModels moved into createModelStore */

/* getProviderModel moved into createModelStore */

/* listProviderModelRoutesByProvider moved into createModelStore */

/* listProviderModelRoutes moved into createModelStore */

/* getProviderModelRoute moved into createModelStore */

type CreateProviderModelRouteInput = Pick<ProviderModelRoute, 'providerId' | 'modelName' | 'priority'> & Partial<Pick<ProviderModelRoute, 'endpoints' | 'enabled'>>

/* createProviderModelRoute moved into createModelStore */

/* updateProviderModelRoute moved into createModelStore */

/* deleteProviderModelRoute moved into createModelStore */

/* listProviderModelEndpoints moved into createModelStore */

/* getProviderModelEndpoint moved into createModelStore */

type CreateProviderModelEndpointInput = Omit<ProviderModelEndpoint, 'id' | 'createdTime' | 'updatedTime' | 'deletedTime' | 'url' | 'enabled'> & { url?: string | null; enabled?: boolean }

/* createProviderModelEndpoint moved into createModelStore */

/* updateProviderModelEndpoint moved into createModelStore */

/* deleteProviderModelEndpoint moved into createModelStore */

/* listProtocolConverters moved into createModelStore */

/* getProtocolConverter moved into createModelStore */

type CreateProtocolConverterInput = Omit<ProtocolConverter, 'id' | 'createdTime' | 'updatedTime' | 'enabled' | 'deletedTime'> & { enabled?: boolean }

/* createProtocolConverter moved into createModelStore */

/* updateProtocolConverter moved into createModelStore */

/* deleteProtocolConverter moved into createModelStore */

type Transaction = Parameters<Parameters<ReturnType<typeof getConfigDb>['transaction']>[0]>[0]

/* replaceRouteEndpoints moved into createModelStore */

/* syncProtocolConverters moved into createModelStore */

/* parseProviderModelEndpoint moved into createModelStore */

/* parseProtocolConverter moved into createModelStore */

/* mapProviderModelView moved into createModelStore */

/* mapProviderModelRoute moved into createModelStore */


/** Store bound to an explicitly supplied database handle. */
export function createModelStore(database: Database) {
  async function listProviderModels(includeDeleted = false): Promise<ProviderModelView[]> {
    const rows = database.select().from(providerModels)
      .where(includeDeleted ? undefined : isNull(providerModels.deletedTime))
      .orderBy(providerModels.createdTime).all()
    return rows.map(mapProviderModelView)
  }

  /**
   * 列出一个逻辑模型（**按数据记录 id**，不是模型名）的绑定。
   *
   * 运行时拿到的是请求里的模型名，翻译成记录 id 由 `@server/proxy/routing/router` 负责；
   * 这里只认外键那一把钥匙，两把混用不会报错，只会静静查到另一个模型的绑定。
   *
   * 走常驻读缓存：这是代理每请求的读路径（见 `./config-read-cache.ts`）。
   */
  async function listProviderModelsForLogicalModel(logicalModelRecordId: string, includeDeleted = false, includeDisabled = false): Promise<LogicalModelProviderModel[]> {
    return cachedConfigRead(
      `provider-models-for-logical-model:${logicalModelRecordId}:${includeDeleted}:${includeDisabled}`,
      () => readProviderModelsForLogicalModel(logicalModelRecordId, includeDeleted, includeDisabled),
    )
  }

  async function readProviderModelsForLogicalModel(logicalModelRecordId: string, includeDeleted: boolean, includeDisabled: boolean): Promise<LogicalModelProviderModel[]> {
    // 这里必须分开取「绑定开关」与「模型本体开关」：两列同名（`scheduling_policies.enabled`
    // 与 `provider_models.enabled`），把策略行整行嵌进 select 时后者会被前者盖住——不是
    // node:sqlite 折叠了列名，而是整行嵌入时后一个 `enabled` 覆盖了前一个。
    // 逻辑模型页的开关写的是绑定开关，列表要读同一列，否则刷新会把已关闭的绑定弹回去；
    // 同时还要把模型本体的开关带出去，界面才能把「模型已停用」和「这个逻辑模型没启用它」
    // 分开画——前者不会被调度。
    const rows = database.select({
      model: providerModels,
      policyEnabled: schedulingPolicies.enabled,
      policyPriority: schedulingPolicies.priority,
    })
      .from(schedulingPolicies)
      .innerJoin(providerModels, eq(schedulingPolicies.providerModelId, providerModels.id))
      .where(and(eq(schedulingPolicies.logicalModelId, logicalModelRecordId), isNull(schedulingPolicies.deletedTime)))
      .orderBy(asc(schedulingPolicies.priority), desc(schedulingPolicies.weight), asc(schedulingPolicies.createdTime), asc(schedulingPolicies.providerModelId))
      .all()
    return rows
      .filter(({ model, policyEnabled }) => (includeDeleted || model.deletedTime === null) && (includeDisabled || (model.enabled && policyEnabled)))
      .map(({ model, policyEnabled, policyPriority }) => ({
        ...mapProviderModelRoute(model),
        priority: policyPriority,
        enabled: policyEnabled,
        modelEnabled: model.enabled,
      }))
  }

  /**
   * 批量读取多个逻辑模型的绑定（同样按**数据记录 id**）。
   *
   * 返回 Map 而不是扁平数组，因为调用方已经拿着「落点顺序」；把排序重新塞回数组里只会
   * 多一层按 id 分组的逻辑。键就是传进来的记录 id，查询仍按调度策略的优先级、权重和创建时间稳定排序。
   *
   * 走常驻读缓存；键把「哪些落点」编码进去，所以不同的落点组合各存一份，
   * 而一次批量规划里的同一组合也会命中（见 `./config-read-cache.ts`）。
   */
  async function listProviderModelsForLogicalModels(logicalModelRecordIds: readonly string[], includeDeleted = false, includeDisabled = false): Promise<Map<string, LogicalModelProviderModel[]>> {
    return cachedConfigRead(
      `provider-models-for-logical-models:${[...logicalModelRecordIds].join(',')}:${includeDeleted}:${includeDisabled}`,
      () => readProviderModelsForLogicalModels(logicalModelRecordIds, includeDeleted, includeDisabled),
    )
  }

  async function readProviderModelsForLogicalModels(logicalModelRecordIds: readonly string[], includeDeleted: boolean, includeDisabled: boolean): Promise<Map<string, LogicalModelProviderModel[]>> {
    const result = new Map<string, LogicalModelProviderModel[]>()
    if (logicalModelRecordIds.length === 0) return result

    const rows = database.select({
      logicalModelId: schedulingPolicies.logicalModelId,
      model: providerModels,
      policyEnabled: schedulingPolicies.enabled,
      policyPriority: schedulingPolicies.priority,
    })
      .from(schedulingPolicies)
      .innerJoin(providerModels, eq(schedulingPolicies.providerModelId, providerModels.id))
      .where(and(
        inArray(schedulingPolicies.logicalModelId, [...logicalModelRecordIds]),
        isNull(schedulingPolicies.deletedTime),
      ))
      .orderBy(asc(schedulingPolicies.logicalModelId), asc(schedulingPolicies.priority), desc(schedulingPolicies.weight), asc(schedulingPolicies.createdTime), asc(schedulingPolicies.providerModelId))
      .all()

    for (const { logicalModelId, model, policyEnabled, policyPriority } of rows) {
      if (!includeDeleted && model.deletedTime !== null) continue
      if (!includeDisabled && (!model.enabled || !policyEnabled)) continue
      const candidates = result.get(logicalModelId) ?? []
      candidates.push({
        ...mapProviderModelRoute(model),
        priority: policyPriority,
        enabled: policyEnabled,
        modelEnabled: model.enabled,
      })
      result.set(logicalModelId, candidates)
    }
    return result
  }

  async function getProviderModel(id: string): Promise<ProviderModelView | undefined> {
    const row = database.select().from(providerModels).where(eq(providerModels.id, id)).get()
    return row ? mapProviderModelView(row) : undefined
  }

  async function listProviderModelRoutesByProvider(providerId: string, includeDeleted = false): Promise<ProviderModelRoute[]> {
    const rows = database.select().from(providerModels)
      .where(includeDeleted ? eq(providerModels.providerId, providerId) : and(eq(providerModels.providerId, providerId), isNull(providerModels.deletedTime)))
      .orderBy(providerModels.createdTime).all()
    return rows.map(mapProviderModelRoute)
  }

  async function listProviderModelRoutes(includeDeleted = true): Promise<ProviderModelRoute[]> {
    const rows = database.select().from(providerModels)
      .where(includeDeleted ? undefined : isNull(providerModels.deletedTime))
      .orderBy(providerModels.createdTime).all()
    return rows.map(mapProviderModelRoute)
  }

  async function getProviderModelRoute(id: string): Promise<ProviderModelRoute | undefined> {
    const row = database.select().from(providerModels).where(eq(providerModels.id, id)).get()
    return row ? mapProviderModelRoute(row) : undefined
  }

  /**
   * 新建一个供应商模型。
   *
   * **不做重名检查**：同一供应商下允许存在多条同名模型 —— 同一个模型接两个区域、两套密钥、
   * 两条不同端点，是很正常的用法，两条记录各自绑自己的端点。删掉再建一个同名的，走的也是这里，
   * 不会撞上任何既有的行。要区分它们靠的是这行的 `id`，不是名字。
   */
  async function createProviderModelRoute(input: CreateProviderModelRouteInput): Promise<ProviderModelRoute> {
    const id = generateId('model_')
    const time = now()
    const db = database
    db.transaction(transaction => {
      transaction.insert(providerModels).values({ id, providerId: input.providerId, modelName: input.modelName, enabled: input.enabled ?? true, createdTime: time, updatedTime: time }).run()
      replaceRouteEndpoints(transaction, id, input.providerId, input.endpoints ?? [], time)
    })
    return { id, providerId: input.providerId, modelName: input.modelName, endpoints: input.endpoints ?? [], priority: input.priority, enabled: input.enabled ?? true, createdTime: time, updatedTime: time, deletedTime: null }
  }

  /** 改一个供应商模型。改名不撞任何东西：同名是允许的，身份是 `id`。 */
  async function updateProviderModelRoute(id: string, updates: Partial<Omit<ProviderModelRoute, 'id' | 'createdTime'>>): Promise<ProviderModelRoute> {
    const time = now()
    const db = database
    const existing = await getProviderModelRoute(id)
    if (!existing) throw resourceNotFoundError('provider model', id)
    db.transaction(transaction => {
      transaction.update(providerModels).set({
        ...(updates.providerId !== undefined ? { providerId: updates.providerId } : {}),
        ...(updates.modelName !== undefined ? { modelName: updates.modelName } : {}),
        ...(updates.enabled !== undefined ? { enabled: updates.enabled } : {}),
        ...(updates.deletedTime !== undefined ? { deletedTime: updates.deletedTime } : {}),
        updatedTime: time,
      }).where(eq(providerModels.id, id)).run()
      if (updates.enabled === false) {
        // 关闭模型时，把它在所有逻辑模型里的调度绑定一并禁用：
        // 模型已经不可用了，绑定仍「开启」会让人误以为它还会参与调度。
        transaction.update(schedulingPolicies).set({ enabled: false, updatedTime: time })
          .where(and(eq(schedulingPolicies.providerModelId, id), isNull(schedulingPolicies.deletedTime))).run()
      }
      if (updates.endpoints !== undefined) {
        // 端点集合变化交给 `replaceRouteEndpoints` 做差异更新：没变的绑定原地保留
        // （连同它的 id），只对增减做软删除/新增。
        replaceRouteEndpoints(transaction, id, updates.providerId ?? existing.providerId, updates.endpoints, time)
      }
    })
    return { ...existing, ...updates, id, updatedTime: time }
  }

  /**
   * 删除模型：软删除模型本身，并把挂在它下面的东西一起打标。
   *
   * 绑定、协议转换器、调度策略全部以这个模型为主语，模型软删了它们就不该再被读到
   * （逻辑模型中也不该再出现一个已删除的模型）。打标而不是删除，是为了之后仍能回答
   * 「这个模型以前绑过哪个端点」。
   */
  async function deleteProviderModelRoute(id: string): Promise<void> {
    const time = now()
    database.transaction(transaction => {
      const bindingIds = transaction.select({ id: providerModelEndpoints.id }).from(providerModelEndpoints)
        .where(and(eq(providerModelEndpoints.providerModelId, id), isNull(providerModelEndpoints.deletedTime))).all().map(row => row.id)
      if (bindingIds.length > 0) {
        transaction.update(protocolConverters).set({ enabled: false, deletedTime: time, updatedTime: time })
          .where(and(inArray(protocolConverters.providerModelEndpointId, bindingIds), isNull(protocolConverters.deletedTime))).run()
        transaction.update(providerModelEndpoints).set({ enabled: false, deletedTime: time, updatedTime: time })
          .where(inArray(providerModelEndpoints.id, bindingIds)).run()
      }
      transaction.update(schedulingPolicies).set({ enabled: false, deletedTime: time, updatedTime: time })
        .where(and(eq(schedulingPolicies.providerModelId, id), isNull(schedulingPolicies.deletedTime))).run()
      transaction.update(providerModels).set({ enabled: false, deletedTime: time, updatedTime: time })
        .where(and(eq(providerModels.id, id), isNull(providerModels.deletedTime))).run()
    })
  }

  async function listProviderModelEndpoints(providerModelId: string): Promise<ProviderModelEndpoint[]> {
    return database.select().from(providerModelEndpoints)
      .where(and(eq(providerModelEndpoints.providerModelId, providerModelId), isNull(providerModelEndpoints.deletedTime)))
      .orderBy(providerModelEndpoints.createdTime, providerModelEndpoints.id).all().map(parseProviderModelEndpoint)
  }

  async function getProviderModelEndpoint(id: string): Promise<ProviderModelEndpoint | undefined> {
    const row = database.select().from(providerModelEndpoints).where(and(eq(providerModelEndpoints.id, id), isNull(providerModelEndpoints.deletedTime))).get()
    return row ? parseProviderModelEndpoint(row) : undefined
  }

  /**
   * 建一条绑定。同一（模型，端点）若已有历史行，**原地复活**它（连同 id），不新增：
   * 绑定的身份是这一对关系，不是这一行。
   */
  async function createProviderModelEndpoint(input: CreateProviderModelEndpointInput): Promise<ProviderModelEndpoint> {
    const time = now()
    const db = database
    const existing = db.select().from(providerModelEndpoints)
      .where(and(eq(providerModelEndpoints.providerModelId, input.providerModelId), eq(providerModelEndpoints.providerEndpointId, input.providerEndpointId)))
      .orderBy(desc(providerModelEndpoints.updatedTime)).get()
    if (existing) {
      db.update(providerModelEndpoints).set({ url: input.url ?? null, enabled: input.enabled ?? true, deletedTime: null, updatedTime: time }).where(eq(providerModelEndpoints.id, existing.id)).run()
      return ProviderModelEndpointSchema.parse({ ...existing, url: input.url ?? null, enabled: input.enabled ?? true, updatedTime: time, deletedTime: null })
    }
    const endpoint = ProviderModelEndpointSchema.parse({ ...input, id: generateId('pme_'), url: input.url ?? null, enabled: input.enabled ?? true, createdTime: time, updatedTime: time })
    db.insert(providerModelEndpoints).values({ ...endpoint, deletedTime: null }).run()
    return endpoint
  }

  async function updateProviderModelEndpoint(id: string, updates: Partial<Pick<ProviderModelEndpoint, 'providerEndpointId' | 'url' | 'enabled'>>): Promise<ProviderModelEndpoint> {
    const existing = await getProviderModelEndpoint(id)
    if (!existing) throw resourceNotFoundError('provider model endpoint', id)
    const endpoint = ProviderModelEndpointSchema.parse({ ...existing, ...updates, id, updatedTime: now() })
    database.update(providerModelEndpoints).set({ providerEndpointId: endpoint.providerEndpointId, url: endpoint.url, enabled: endpoint.enabled, updatedTime: endpoint.updatedTime })
      .where(and(eq(providerModelEndpoints.id, id), isNull(providerModelEndpoints.deletedTime))).run()
    return endpoint
  }

  /** 软删除一条绑定（连同它的协议转换器）：行留下来才能回答「这个模型以前绑过什么」。 */
  async function deleteProviderModelEndpoint(id: string): Promise<void> {
    const time = now()
    database.transaction(transaction => {
      transaction.update(protocolConverters).set({ enabled: false, deletedTime: time, updatedTime: time })
        .where(and(eq(protocolConverters.providerModelEndpointId, id), isNull(protocolConverters.deletedTime))).run()
      transaction.update(providerModelEndpoints).set({ enabled: false, deletedTime: time, updatedTime: time })
        .where(and(eq(providerModelEndpoints.id, id), isNull(providerModelEndpoints.deletedTime))).run()
    })
  }

  async function listProtocolConverters(providerModelEndpointId: string): Promise<ProtocolConverter[]> {
    return database.select().from(protocolConverters)
      .where(and(eq(protocolConverters.providerModelEndpointId, providerModelEndpointId), isNull(protocolConverters.deletedTime)))
      .orderBy(protocolConverters.createdTime, protocolConverters.id).all().map(parseProtocolConverter)
  }

  async function getProtocolConverter(id: string): Promise<ProtocolConverter | undefined> {
    const row = database.select().from(protocolConverters).where(and(eq(protocolConverters.id, id), isNull(protocolConverters.deletedTime))).get()
    return row ? parseProtocolConverter(row) : undefined
  }

  /** 建一个协议转换器；同一（绑定，客户端协议）已有历史行时原地复活。 */
  async function createProtocolConverter(input: CreateProtocolConverterInput): Promise<ProtocolConverter> {
    const time = now()
    const db = database
    const existing = db.select().from(protocolConverters)
      .where(and(eq(protocolConverters.providerModelEndpointId, input.providerModelEndpointId), eq(protocolConverters.clientProtocol, input.clientProtocol)))
      .orderBy(desc(protocolConverters.updatedTime)).get()
    if (existing) {
      db.update(protocolConverters).set({ enabled: input.enabled ?? true, deletedTime: null, updatedTime: time }).where(eq(protocolConverters.id, existing.id)).run()
      return ProtocolConverterSchema.parse({ ...existing, enabled: input.enabled ?? true, updatedTime: time, deletedTime: null })
    }
    const converter = ProtocolConverterSchema.parse({ ...input, id: generateId('conv_'), enabled: input.enabled ?? true, createdTime: time, updatedTime: time })
    db.insert(protocolConverters).values({ ...converter, deletedTime: null }).run()
    return converter
  }

  async function updateProtocolConverter(id: string, updates: Partial<Pick<ProtocolConverter, 'clientProtocol' | 'enabled'>>): Promise<ProtocolConverter> {
    const existing = await getProtocolConverter(id)
    if (!existing) throw resourceNotFoundError('protocol converter', id)
    const converter = ProtocolConverterSchema.parse({ ...existing, ...updates, id, updatedTime: now() })
    database.update(protocolConverters).set({ clientProtocol: converter.clientProtocol, enabled: converter.enabled, updatedTime: converter.updatedTime })
      .where(and(eq(protocolConverters.id, id), isNull(protocolConverters.deletedTime))).run()
    return converter
  }

  async function deleteProtocolConverter(id: string): Promise<void> {
    const time = now()
    database.update(protocolConverters).set({ enabled: false, deletedTime: time, updatedTime: time })
      .where(and(eq(protocolConverters.id, id), isNull(protocolConverters.deletedTime))).run()
  }

  /**
   * 把模型的端点绑定调成给定集合。
   *
   * 「目标集合」是完整的：目标里没有的绑定一律软删除（连带它的转换器），
   * 目标里有的则原地更新——能重用就不新增，行的 id 保持稳定，
   * 因此频繁编辑模型不会每次都把全部绑定重建一遍。
   *
   * 写之前先确认每个协议都拿得到地址：模型自己没写地址、供应商那一层也没有同协议的可用地址时
   * 直接抛错，一个字节都不落库（见 `endpointUrlMissingError`）。
   */
  function replaceRouteEndpoints(transaction: Transaction, modelId: string, providerId: string, endpoints: ProviderModelRouteEndpoint[], time: number): void {
    const allBindings = transaction.select().from(providerModelEndpoints)
      .where(eq(providerModelEndpoints.providerModelId, modelId)).all()
    const activeBindings = allBindings.filter(binding => binding.deletedTime === null)
    const retainedBindingIds = new Set<string>()

    // 模型自己没写地址时，地址只能来自供应商那一层，而且必须是**带地址且启用**的行：
    // `mapProviderModelRoute` 取 `binding.url ?? endpoint.url` 时要求供应商端点 `enabled = true`，
    // 两边的判断必须一致，否则这里会放过一个读回来根本没地址的模型。
    const addressedProtocols = new Set(
      transaction.select({ protocol: providerEndpoints.protocol, enabled: providerEndpoints.enabled, url: providerEndpoints.url }).from(providerEndpoints)
        .where(and(eq(providerEndpoints.providerId, providerId), isNull(providerEndpoints.deletedTime))).all()
        .filter(row => row.enabled && row.url.trim().length > 0)
        .map(row => row.protocol),
    )
    const unaddressedProtocols = endpoints
      .filter(endpoint => endpoint.endpointUrl.trim().length === 0 && !addressedProtocols.has(endpoint.protocol))
      .map(endpoint => endpoint.protocol)
    // 两层都没地址就报错，**不保存**：这时无论落空串还是落一个占位地址，存下来的都是一个
    // 打不出去的模型，而用户看不出是哪一步出的问题（见 `endpointUrlMissingError`）。
    if (unaddressedProtocols.length > 0) {
      const providerName = transaction.select({ name: providers.name }).from(providers).where(eq(providers.id, providerId)).get()?.name ?? providerId
      throw endpointUrlMissingError(providerName, unaddressedProtocols)
    }

    for (const endpoint of endpoints) {
      const endpointRow = transaction.select().from(providerEndpoints)
        .where(and(eq(providerEndpoints.providerId, providerId), eq(providerEndpoints.protocol, endpoint.protocol), isNull(providerEndpoints.deletedTime))).get()
      const endpointId = endpointRow?.id ?? generateId('end_')
      // 走到这个分支说明供应商这一层还没有这个协议的行，而它只可能是「模型自己带地址」的那种：
      // 模型没带地址的情况已经在上面被拦掉了（要么有供应商默认地址，要么直接报错）。
      //
      // 这一行是**协议载体**：绑定的协议只能记在供应商端点上（见 `apps/docs/specs/data/data-model.md` §3.7），
      // 所以哪怕地址全在模型自己身上也得先有这一行，它的地址恒为空串——**空串就是「还没有默认地址」**。
      // 这里绝不能编地址：编一个假地址会让用户在自己的供应商配置里看到一个没写过的「已配置」地址，
      // 请求也会真的打到那里去。也不要顺手把模型自己的地址提升成
      // 供应商默认地址：那会让一个模型的自定义值悄悄变成所有同协议绑定的默认值。模型自己的地址
      // 只记在绑定上（见下）。
      if (!endpointRow) transaction.insert(providerEndpoints).values({ id: endpointId, providerId, protocol: endpoint.protocol, url: '', enabled: true, createdTime: time, updatedTime: time, deletedTime: null }).run()

      const binding = activeBindings.find(item => item.providerEndpointId === endpointId)
        // 没有活跃绑定就找同一（模型，端点）的**历史**绑定原地复活：取消绑定再重新绑上时，
        // 复用原来那行的 id，跟它一起被软删的转换器也能用同一个 id 复活，不会每来一次就多一行。
        ?? allBindings.find(item => item.providerEndpointId === endpointId)
      const bindingId = binding?.id ?? generateId('pme_')
      if (binding) transaction.update(providerModelEndpoints).set({ url: endpoint.endpointUrl || null, enabled: true, deletedTime: null, updatedTime: time }).where(eq(providerModelEndpoints.id, bindingId)).run()
      else transaction.insert(providerModelEndpoints).values({ id: bindingId, providerModelId: modelId, providerEndpointId: endpointId, url: endpoint.endpointUrl || null, enabled: true, createdTime: time, updatedTime: time, deletedTime: null }).run()
      retainedBindingIds.add(bindingId)
      syncProtocolConverters(transaction, bindingId, endpoint.protocol, endpoint.protocolConversionEnabled, time)
    }

    const removedBindings = activeBindings.filter(binding => !retainedBindingIds.has(binding.id))
    if (removedBindings.length === 0) return
    const removedBindingIds = removedBindings.map(binding => binding.id)
    transaction.update(protocolConverters).set({ enabled: false, deletedTime: time, updatedTime: time })
      .where(and(inArray(protocolConverters.providerModelEndpointId, removedBindingIds), isNull(protocolConverters.deletedTime))).run()
    transaction.update(providerModelEndpoints).set({ enabled: false, deletedTime: time, updatedTime: time })
      .where(inArray(providerModelEndpoints.id, removedBindingIds)).run()
  }

  /**
   * 把一条绑定的协议转换器调成给定状态。
   *
   * 开启转换时目标集合是 `CONVERTIBLE_PROTOCOLS[protocol]`，关闭时是空集。
   * 同 `replaceRouteEndpoints`：能重用就原地启用，多出来的软删除。
   */
  function syncProtocolConverters(transaction: Transaction, providerModelEndpointId: string, protocol: ProviderModelRouteEndpoint['protocol'], enabled: boolean, time: number): void {
    const desiredProtocols = enabled ? CONVERTIBLE_PROTOCOLS[protocol] : []
    const allConverters = transaction.select().from(protocolConverters)
      .where(eq(protocolConverters.providerModelEndpointId, providerModelEndpointId)).all()
    const activeByProtocol = new Map(allConverters.filter(converter => converter.deletedTime === null).map(converter => [converter.clientProtocol, converter]))
    // 没有活跃行就找同一（绑定，客户端协议）的历史行原地复活：与绑定同一套做法，
    // 关掉再打开转换不会每次多留一行。
    const historicalByProtocol = new Map(allConverters.map(converter => [converter.clientProtocol, converter]))
    const retainedProtocols: string[] = []

    for (const clientProtocol of desiredProtocols) {
      retainedProtocols.push(clientProtocol)
      const active = activeByProtocol.get(clientProtocol)
      if (active) {
        if (!active.enabled) transaction.update(protocolConverters).set({ enabled: true, updatedTime: time }).where(eq(protocolConverters.id, active.id)).run()
        continue
      }
      const historical = historicalByProtocol.get(clientProtocol)
      if (historical) {
        transaction.update(protocolConverters).set({ enabled: true, deletedTime: null, updatedTime: time }).where(eq(protocolConverters.id, historical.id)).run()
        continue
      }
      transaction.insert(protocolConverters).values({ id: generateId('conv_'), providerModelEndpointId, clientProtocol, enabled: true, createdTime: time, updatedTime: time, deletedTime: null }).run()
    }

    transaction.update(protocolConverters).set({ enabled: false, deletedTime: time, updatedTime: time })
      .where(and(
        eq(protocolConverters.providerModelEndpointId, providerModelEndpointId),
        isNull(protocolConverters.deletedTime),
        retainedProtocols.length === 0 ? undefined : notInArray(protocolConverters.clientProtocol, retainedProtocols),
      )).run()
  }

  function parseProviderModelEndpoint(row: typeof providerModelEndpoints.$inferSelect): ProviderModelEndpoint {
    return ProviderModelEndpointSchema.parse({ ...row, createdTime: Number(row.createdTime), updatedTime: Number(row.updatedTime) })
  }

  function parseProtocolConverter(row: typeof protocolConverters.$inferSelect): ProtocolConverter {
    return ProtocolConverterSchema.parse({ ...row, createdTime: Number(row.createdTime), updatedTime: Number(row.updatedTime) })
  }

  function mapProviderModelView(row: typeof providerModels.$inferSelect): ProviderModelView {
    const endpointRows = database.select({ endpoint: providerEndpoints, binding: providerModelEndpoints })
      .from(providerModelEndpoints)
      .innerJoin(providerEndpoints, eq(providerModelEndpoints.providerEndpointId, providerEndpoints.id))
      .where(and(eq(providerModelEndpoints.providerModelId, row.id), eq(providerModelEndpoints.enabled, true), isNull(providerModelEndpoints.deletedTime), eq(providerEndpoints.enabled, true), isNull(providerEndpoints.deletedTime))).all()
    return {
      id: row.id,
      providerId: row.providerId,
      modelName: row.modelName,
      enabled: row.enabled,
      createdTime: Number(row.createdTime),
      updatedTime: Number(row.updatedTime),
      deletedTime: row.deletedTime === null ? null : Number(row.deletedTime),
      endpoints: endpointRows.map(({ endpoint, binding }) => ({
        ...parseProviderModelEndpoint(binding),
        protocol: endpoint.protocol as ProviderModelRouteEndpoint['protocol'],
        conversions: database.select().from(protocolConverters).where(and(eq(protocolConverters.providerModelEndpointId, binding.id), isNull(protocolConverters.deletedTime))).all().map(parseProtocolConverter),
      })),
    }
  }

  function mapProviderModelRoute(row: typeof providerModels.$inferSelect): ProviderModelRoute {
    const endpointRows = database.select({ endpoint: providerEndpoints, binding: providerModelEndpoints })
      .from(providerModelEndpoints)
      .innerJoin(providerEndpoints, eq(providerModelEndpoints.providerEndpointId, providerEndpoints.id))
      .where(and(eq(providerModelEndpoints.providerModelId, row.id), eq(providerModelEndpoints.enabled, true), isNull(providerModelEndpoints.deletedTime), eq(providerEndpoints.enabled, true), isNull(providerEndpoints.deletedTime))).all()
    return {
      id: row.id,
      providerId: row.providerId,
      modelName: row.modelName,
      endpoints: endpointRows.map(({ endpoint, binding }) => ({
        protocol: endpoint.protocol as ProviderModelRouteEndpoint['protocol'],
        endpointUrl: binding.url ?? endpoint.url,
        customAuthHeader: null,
        protocolConversionEnabled: database.select().from(protocolConverters).where(and(eq(protocolConverters.providerModelEndpointId, binding.id), isNull(protocolConverters.deletedTime))).all().some(conversion => conversion.enabled),
      })),
      priority: 0,
      enabled: row.enabled,
      createdTime: Number(row.createdTime),
      updatedTime: Number(row.updatedTime),
      deletedTime: row.deletedTime === null ? null : Number(row.deletedTime),
    }
  }

  return {
    listProviderModels,
    listProviderModelsForLogicalModel,
    listProviderModelsForLogicalModels,
    getProviderModel,
    listProviderModelRoutesByProvider,
    listProviderModelRoutes,
    getProviderModelRoute,
    createProviderModelRoute,
    updateProviderModelRoute,
    deleteProviderModelRoute,
    listProviderModelEndpoints,
    getProviderModelEndpoint,
    createProviderModelEndpoint,
    updateProviderModelEndpoint,
    deleteProviderModelEndpoint,
    listProtocolConverters,
    getProtocolConverter,
    createProtocolConverter,
    updateProtocolConverter,
    deleteProtocolConverter,
  }
}

/** Backwards-compatible module functions for non-application callers. */
export type CreateModelStore = ReturnType<typeof createModelStore>
let legacyDatabase: Database | null = null
let legacyStore: ReturnType<typeof createModelStore> | null = null
function legacyBoundStore(): ReturnType<typeof createModelStore> {
  const current = getConfigDb()
  if (current !== legacyDatabase || legacyStore === null) {
    legacyDatabase = current
    legacyStore = createModelStore(current)
  }
  return legacyStore
}

export const listProviderModels: ReturnType<typeof createModelStore>['listProviderModels'] = (...args) => legacyBoundStore().listProviderModels(...args)

export const listProviderModelsForLogicalModel: ReturnType<typeof createModelStore>['listProviderModelsForLogicalModel'] = (...args) => legacyBoundStore().listProviderModelsForLogicalModel(...args)

export const listProviderModelsForLogicalModels: ReturnType<typeof createModelStore>['listProviderModelsForLogicalModels'] = (...args) => legacyBoundStore().listProviderModelsForLogicalModels(...args)

export const getProviderModel: ReturnType<typeof createModelStore>['getProviderModel'] = (...args) => legacyBoundStore().getProviderModel(...args)

export const listProviderModelRoutesByProvider: ReturnType<typeof createModelStore>['listProviderModelRoutesByProvider'] = (...args) => legacyBoundStore().listProviderModelRoutesByProvider(...args)

export const listProviderModelRoutes: ReturnType<typeof createModelStore>['listProviderModelRoutes'] = (...args) => legacyBoundStore().listProviderModelRoutes(...args)

export const getProviderModelRoute: ReturnType<typeof createModelStore>['getProviderModelRoute'] = (...args) => legacyBoundStore().getProviderModelRoute(...args)

export const createProviderModelRoute: ReturnType<typeof createModelStore>['createProviderModelRoute'] = (...args) => legacyBoundStore().createProviderModelRoute(...args)

export const updateProviderModelRoute: ReturnType<typeof createModelStore>['updateProviderModelRoute'] = (...args) => legacyBoundStore().updateProviderModelRoute(...args)

export const deleteProviderModelRoute: ReturnType<typeof createModelStore>['deleteProviderModelRoute'] = (...args) => legacyBoundStore().deleteProviderModelRoute(...args)

export const listProviderModelEndpoints: ReturnType<typeof createModelStore>['listProviderModelEndpoints'] = (...args) => legacyBoundStore().listProviderModelEndpoints(...args)

export const getProviderModelEndpoint: ReturnType<typeof createModelStore>['getProviderModelEndpoint'] = (...args) => legacyBoundStore().getProviderModelEndpoint(...args)

export const createProviderModelEndpoint: ReturnType<typeof createModelStore>['createProviderModelEndpoint'] = (...args) => legacyBoundStore().createProviderModelEndpoint(...args)

export const updateProviderModelEndpoint: ReturnType<typeof createModelStore>['updateProviderModelEndpoint'] = (...args) => legacyBoundStore().updateProviderModelEndpoint(...args)

export const deleteProviderModelEndpoint: ReturnType<typeof createModelStore>['deleteProviderModelEndpoint'] = (...args) => legacyBoundStore().deleteProviderModelEndpoint(...args)

export const listProtocolConverters: ReturnType<typeof createModelStore>['listProtocolConverters'] = (...args) => legacyBoundStore().listProtocolConverters(...args)

export const getProtocolConverter: ReturnType<typeof createModelStore>['getProtocolConverter'] = (...args) => legacyBoundStore().getProtocolConverter(...args)

export const createProtocolConverter: ReturnType<typeof createModelStore>['createProtocolConverter'] = (...args) => legacyBoundStore().createProtocolConverter(...args)

export const updateProtocolConverter: ReturnType<typeof createModelStore>['updateProtocolConverter'] = (...args) => legacyBoundStore().updateProtocolConverter(...args)

export const deleteProtocolConverter: ReturnType<typeof createModelStore>['deleteProtocolConverter'] = (...args) => legacyBoundStore().deleteProtocolConverter(...args)
