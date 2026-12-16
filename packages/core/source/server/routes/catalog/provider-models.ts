import { z } from 'zod'
import { ProtocolSchema } from '@common/schemas'
import { resourceNotFoundError } from '@server/errors'
import { catalogService } from '../../services/catalog'
import { routeGroup } from '../define'

const ListProviderModelsSchema = z.object({ includeDeleted: z.boolean().optional() }).default({})
const ListByLogicalModelSchema = z.object({
  logicalModelId: z.string().min(1),
  includeDeleted: z.boolean().optional(),
})
const GetProviderModelSchema = z.object({ id: z.string().min(1) })
const ProviderModelEndpointSchema = z.object({
  protocol: ProtocolSchema,
  endpointUrl: z.string().default(''),
  customAuthHeader: z.string().nullable().default(null),
  protocolConversionEnabled: z.boolean().default(false),
})
const CreateProviderModelSchema = z.object({
  providerId: z.string().min(1),
  modelName: z.string().min(1),
  logicalModelId: z.string().min(1).optional(),
  priority: z.number().int().default(0),
  enabled: z.boolean().default(true),
  endpoints: z.array(ProviderModelEndpointSchema).default([]),
})
const UpdateProviderModelSchema = z.object({
  id: z.string().min(1),
  logicalModelId: z.string().min(1).optional(),
  modelName: z.string().min(1).optional(),
  enabled: z.boolean().optional(),
  endpoints: z.array(ProviderModelEndpointSchema).optional(),
  priority: z.number().int().optional(),
})
const SchedulingPolicyListSchema = z.object({ logicalModelId: z.string().min(1).optional() }).default({})
const SchedulingPolicyUpdateSchema = z.object({
  logicalModelId: z.string().min(1),
  providerModelId: z.string().min(1),
  strategy: z.string().min(1).optional(),
  priority: z.number().int().optional(),
  weight: z.number().int().positive().optional(),
  enabled: z.boolean().optional(),
})
const SchedulingPolicyDeleteSchema = z.object({
  logicalModelId: z.string().min(1),
  providerModelId: z.string().min(1),
})

export const providerModelRoutes = routeGroup([catalogService] as const)
  .post('/api/provider-model/list', ListProviderModelsSchema, (input, context) => (
    context.services.catalog.listProviderModels(input.includeDeleted ?? false)
  ))
  .post('/api/provider-model/list-by-logical-model', ListByLogicalModelSchema, (input, context) => (
    context.services.catalog.listProviderModelsForLogicalModel(
      input.logicalModelId,
      input.includeDeleted ?? false,
      true,
    )
  ))
  .post('/api/provider-model/get', GetProviderModelSchema, async (input, context) => {
    const model = await context.services.catalog.getProviderModel(input.id)
    if (!model) throw resourceNotFoundError('provider model', input.id)
    return model
  })
  .post('/api/provider-model/create', CreateProviderModelSchema, (input, context) => (
    context.services.catalog.createProviderModelWithPolicy(input)
  ))
  .post('/api/provider-model/update', UpdateProviderModelSchema, (input, context) => (
    context.services.catalog.updateProviderModelWithPolicy(input)
  ))
  .post('/api/provider-model/delete', GetProviderModelSchema, async (input, context) => {
    await context.services.catalog.deleteProviderModelRoute(input.id)
    return { id: input.id }
  })
  .post('/api/scheduling-policy/list', SchedulingPolicyListSchema, (input, context) => (
    context.services.catalog.listSchedulingPolicies(input.logicalModelId)
  ))
  .post('/api/scheduling-policy/update', SchedulingPolicyUpdateSchema, (input, context) => (
    context.services.catalog.upsertSchedulingPolicy(input)
  ))
  .post('/api/scheduling-policy/delete', SchedulingPolicyDeleteSchema, async (input, context) => {
    await context.services.catalog.deleteSchedulingPolicy(input.logicalModelId, input.providerModelId)
    return {
      logicalModelId: input.logicalModelId,
      providerModelId: input.providerModelId,
    }
  })
