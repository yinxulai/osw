import { generateKeyReference } from '@common/secret-store'
import type { Protocol, Provider } from '@common/schemas'
import { AppError } from '@server/errors'
import { createHealthStore } from '@server/database/health-store'
import { createLogicalModelStore } from '@server/database/logical-model-store'
import { createModelStore } from '@server/database/model-store'
import { createProviderStore } from '@server/database/provider-store'
import { createProviderBundleExporter } from '@server/management/provider-transfer/export-provider-bundle'
import { createProviderBundleImporter } from '@server/management/provider-transfer/import-provider-bundle'
import { secretsClient, telemetryClient } from '../clients'
import { databaseStore } from '../stores/database'
import { defineService } from '../units'

interface ProviderModelEndpointInput {
  protocol: Protocol
  endpointUrl: string
  customAuthHeader: string | null
  protocolConversionEnabled: boolean
}

export interface CreateProviderWithSecretInput {
  name: string
  timeoutMilliseconds?: number
  enabled?: boolean
  apiKey?: string
  endpoints?: Partial<Record<Protocol, string>>
}

export interface UpdateProviderWithSecretInput {
  id: string
  name?: string
  timeoutMilliseconds?: number
  enabled?: boolean
  apiKey?: string
  endpoints?: Partial<Record<Protocol, string>>
}

export interface CreateProviderModelWithPolicyInput {
  providerId: string
  modelName: string
  logicalModelId?: string
  priority: number
  enabled: boolean
  endpoints: ProviderModelEndpointInput[]
}

export interface UpdateProviderModelWithPolicyInput {
  id: string
  logicalModelId?: string
  modelName?: string
  enabled?: boolean
  endpoints?: ProviderModelEndpointInput[]
  priority?: number
}

/**
 * Provider / logical-model / provider-model / health data access, bound to the
 * database handles injected into the management server.
 */
export const catalogService = defineService({
  name: 'catalog',
  uses: [databaseStore, secretsClient, telemetryClient] as const,
  create: context => {
    const providers = createProviderStore(context.stores.database.config)
    const logicalModels = createLogicalModelStore(context.stores.database.config)
    const models = createModelStore(context.stores.database.config)
    const health = createHealthStore(context.stores.database.data)
    const secrets = context.clients.secrets
    const telemetry = context.clients.telemetry
    const exportProviderBundle = createProviderBundleExporter({ providers, models, secrets })
    const importProviderBundle = createProviderBundleImporter({
      providers,
      models,
      logicalModels,
      secrets,
      telemetry,
    })

    async function createProviderWithSecret(input: CreateProviderWithSecretInput): Promise<Provider> {
      const apiKeyReference = generateKeyReference()
      if (input.apiKey) await secrets.set(apiKeyReference, input.apiKey)
      try {
        const provider = await providers.createProvider({
          name: input.name,
          apiKeyReference,
          timeoutMilliseconds: input.timeoutMilliseconds ?? 30000,
          enabled: input.enabled ?? true,
        })
        await providers.replaceProviderEndpoints(provider.id, input.endpoints ?? {})
        return provider
      } catch (error) {
        await secrets.delete(apiKeyReference)
        throw error
      }
    }

    async function updateProviderWithSecret(input: UpdateProviderWithSecretInput): Promise<Provider> {
      const { id, apiKey, endpoints, ...updates } = input
      const current = await providers.getProvider(id)
      if (!current || current.deletedTime !== null) {
        throw new AppError('NOT_FOUND', 404, `Provider not found: ${id}`, { details: { providerId: id } })
      }
      if (endpoints !== undefined) await providers.replaceProviderEndpoints(id, endpoints)
      if (apiKey) await secrets.set(current.apiKeyReference, apiKey)
      return providers.updateProvider(id, updates)
    }

    async function deleteProviderAndSecret(id: string): Promise<void> {
      const provider = await providers.getProvider(id)
      await providers.deleteProvider(id)
      if (provider) await secrets.delete(provider.apiKeyReference)
    }

    async function resolveSchedulingTarget(logicalModelId: string | undefined): Promise<string> {
      if (logicalModelId === undefined) return logicalModels.getDefaultLogicalModelRecordId()
      return logicalModels.getLogicalModelRecordIdOrThrow(logicalModelId)
    }

    async function createProviderModelWithPolicy(input: CreateProviderModelWithPolicyInput) {
      const logicalModelRecordId = await resolveSchedulingTarget(input.logicalModelId)
      const model = await models.createProviderModelRoute({
        providerId: input.providerId,
        modelName: input.modelName,
        endpoints: input.endpoints,
        priority: input.priority,
        enabled: input.enabled,
      })
      await logicalModels.upsertSchedulingPolicy({
        logicalModelId: logicalModelRecordId,
        providerModelId: model.id,
        priority: input.priority,
        enabled: model.enabled,
      })
      for (const endpoint of input.endpoints) {
        telemetry.report({ name: 'model_created', protocol: endpoint.protocol })
      }
      return (await models.getProviderModel(model.id)) ?? model
    }

    async function updateProviderModelWithPolicy(input: UpdateProviderModelWithPolicyInput) {
      const updated = await models.updateProviderModelRoute(input.id, {
        ...(input.modelName !== undefined ? { modelName: input.modelName } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.endpoints !== undefined ? { endpoints: input.endpoints } : {}),
      })
      if (input.logicalModelId && input.priority !== undefined) {
        await logicalModels.upsertSchedulingPolicy({
          logicalModelId: await logicalModels.getLogicalModelRecordIdOrThrow(input.logicalModelId),
          providerModelId: input.id,
          priority: input.priority,
        })
      }
      return (await models.getProviderModel(updated.id)) ?? updated
    }

    return {
      ...providers,
      ...logicalModels,
      ...models,
      ...health,
      createProviderWithSecret,
      updateProviderWithSecret,
      deleteProviderAndSecret,
      createProviderModelWithPolicy,
      updateProviderModelWithPolicy,
      exportProviderBundle,
      importProviderBundle,
    }
  },
})
