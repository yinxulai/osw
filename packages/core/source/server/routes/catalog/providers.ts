import { z } from 'zod'
import { ProviderBundleExportRequestSchema, ProviderBundleImportRequestSchema } from '@common/provider-bundle'
import { ProtocolSchema, ProviderSchema } from '@common/schemas'
import { AppError } from '@server/errors'
import { catalogService } from '../../services/catalog'
import { routeGroup } from '../define'

const ListProvidersSchema = z.object({ includeDeleted: z.boolean().optional() }).default({})
const GetProviderSchema = z.object({ id: z.string() })
const ReorderProvidersSchema = z.object({ ids: z.array(z.string().min(1)).min(1) })
const ProviderEndpointsSchema = z.partialRecord(ProtocolSchema, z.string().url())
const CreateProviderSchema = ProviderSchema.pick({
  name: true,
  timeoutMilliseconds: true,
  enabled: true,
}).extend({
  apiKey: z.string().trim().min(1).optional(),
  endpoints: ProviderEndpointsSchema.optional(),
}).partial({ timeoutMilliseconds: true, enabled: true })
const UpdateProviderSchema = ProviderSchema.pick({
  id: true,
  name: true,
  timeoutMilliseconds: true,
  enabled: true,
}).partial().required({ id: true }).extend({
  apiKey: z.string().trim().min(1).optional(),
  endpoints: ProviderEndpointsSchema.optional(),
})
const DeleteProviderSchema = z.object({ id: z.string() })
const ResetHealthSchema = z.object({ providerId: z.string() })

export const providerRoutes = routeGroup([catalogService] as const)
  .post('/api/provider/list', ListProvidersSchema, async (input, context) => (
    context.services.catalog.listProviders(input.includeDeleted ?? false)
  ))
  .post('/api/provider/get', GetProviderSchema, async (input, context) => {
    const provider = await context.services.catalog.getProvider(input.id)
    if (!provider) {
      throw new AppError('NOT_FOUND', 404, `Provider not found: ${input.id}`, {
        details: { providerId: input.id },
      })
    }
    return provider
  })
  .post('/api/provider/endpoints', GetProviderSchema, (input, context) => (
    context.services.catalog.listProviderEndpoints(input.id)
  ))
  .post('/api/provider/create', CreateProviderSchema, (input, context) => (
    context.services.catalog.createProviderWithSecret(input)
  ))
  .post('/api/provider/update', UpdateProviderSchema, (input, context) => (
    context.services.catalog.updateProviderWithSecret(input)
  ))
  .post('/api/provider/reorder', ReorderProvidersSchema, (input, context) => (
    context.services.catalog.reorderProviders(input.ids)
  ))
  .post('/api/provider/delete', DeleteProviderSchema, async (input, context) => {
    await context.services.catalog.deleteProviderAndSecret(input.id)
    return { id: input.id }
  })
  .post('/api/provider/reset-health', ResetHealthSchema, async (input, context) => {
    await context.services.catalog.resetProviderHealth(input.providerId)
    return { providerId: input.providerId }
  })
  .post('/api/provider/export', ProviderBundleExportRequestSchema, (input, context) => (
    context.services.catalog.exportProviderBundle(input)
  ))
  .post('/api/provider/import', ProviderBundleImportRequestSchema, (input, context) => (
    context.services.catalog.importProviderBundle(input)
  ))
