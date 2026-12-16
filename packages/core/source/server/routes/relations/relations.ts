import { z } from 'zod'
import {
  ProtocolConverterSchema,
  ProviderEndpointSchema,
  ProviderModelEndpointSchema,
  ProviderSettingSchema,
  withoutDefaults,
} from '@common/schemas'
import { AppError } from '@server/errors'
import { catalogService } from '../../services/catalog'
import { routeGroup } from '../define'

const IdSchema = z.object({ id: z.string().min(1) })
const ProviderIdSchema = z.object({ providerId: z.string().startsWith('prov_') })
const SettingIdSchema = ProviderSettingSchema.pick({ providerId: true, key: true })
const ProviderModelIdSchema = z.object({ providerModelId: z.string().min(1) })
const ProviderModelEndpointIdSchema = z.object({ providerModelEndpointId: z.string().min(1) })
const ProviderEndpointPatchSchema = withoutDefaults(ProviderEndpointSchema)
const ProviderModelEndpointPatchSchema = withoutDefaults(ProviderModelEndpointSchema)
const ProtocolConverterPatchSchema = withoutDefaults(ProtocolConverterSchema)
const CreateEndpointSchema = ProviderEndpointPatchSchema.pick({
  providerId: true,
  protocol: true,
  url: true,
  enabled: true,
}).partial({ enabled: true })
const UpdateEndpointSchema = ProviderEndpointPatchSchema.pick({
  id: true,
  protocol: true,
  url: true,
  enabled: true,
}).partial().required({ id: true })
const CreateModelEndpointSchema = ProviderModelEndpointPatchSchema.pick({
  providerModelId: true,
  providerEndpointId: true,
  url: true,
  enabled: true,
}).partial({ url: true, enabled: true })
const UpdateModelEndpointSchema = ProviderModelEndpointPatchSchema.pick({
  id: true,
  providerEndpointId: true,
  url: true,
  enabled: true,
}).partial().required({ id: true })
const CreateConverterSchema = ProtocolConverterPatchSchema.pick({
  providerModelEndpointId: true,
  clientProtocol: true,
  enabled: true,
}).partial({ enabled: true })
const UpdateConverterSchema = ProtocolConverterPatchSchema.pick({
  id: true,
  clientProtocol: true,
  enabled: true,
}).partial().required({ id: true })

function missing(label: string): never {
  throw new AppError('NOT_FOUND', 404, `${label} not found`)
}

export const relationRoutes = routeGroup([catalogService] as const)
  .post('/api/relation/provider-setting/list', ProviderIdSchema, (input, context) => (
    context.services.catalog.listProviderSettings(input.providerId)
  ))
  .post('/api/relation/provider-setting/get', SettingIdSchema, async (input, context) => (
    await context.services.catalog.getProviderSetting(input.providerId, input.key) ?? missing('Provider setting')
  ))
  .post('/api/relation/provider-setting/upsert', ProviderSettingSchema.omit({ updatedTime: true }), (input, context) => (
    context.services.catalog.upsertProviderSetting(input)
  ))
  .post('/api/relation/provider-setting/delete', SettingIdSchema, async (input, context) => {
    await context.services.catalog.deleteProviderSetting(input.providerId, input.key)
    return input
  })
  .post('/api/relation/provider-endpoint/list', ProviderIdSchema, (input, context) => (
    context.services.catalog.listProviderEndpoints(input.providerId)
  ))
  .post('/api/relation/provider-endpoint/get', IdSchema, async (input, context) => (
    await context.services.catalog.getProviderEndpoint(input.id) ?? missing('Provider endpoint')
  ))
  .post('/api/relation/provider-endpoint/create', CreateEndpointSchema, (input, context) => (
    context.services.catalog.createProviderEndpoint(input)
  ))
  .post('/api/relation/provider-endpoint/update', UpdateEndpointSchema, (input, context) => {
    const { id, ...updates } = input
    return context.services.catalog.updateProviderEndpoint(id, updates)
  })
  .post('/api/relation/provider-endpoint/delete', IdSchema, async (input, context) => {
    await context.services.catalog.deleteProviderEndpoint(input.id)
    return input
  })
  .post('/api/relation/provider-model-endpoint/list', ProviderModelIdSchema, (input, context) => (
    context.services.catalog.listProviderModelEndpoints(input.providerModelId)
  ))
  .post('/api/relation/provider-model-endpoint/get', IdSchema, async (input, context) => (
    await context.services.catalog.getProviderModelEndpoint(input.id) ?? missing('Provider model endpoint')
  ))
  .post('/api/relation/provider-model-endpoint/create', CreateModelEndpointSchema, (input, context) => (
    context.services.catalog.createProviderModelEndpoint(input)
  ))
  .post('/api/relation/provider-model-endpoint/update', UpdateModelEndpointSchema, (input, context) => {
    const { id, ...updates } = input
    return context.services.catalog.updateProviderModelEndpoint(id, updates)
  })
  .post('/api/relation/provider-model-endpoint/delete', IdSchema, async (input, context) => {
    await context.services.catalog.deleteProviderModelEndpoint(input.id)
    return input
  })
  .post('/api/relation/protocol-converter/list', ProviderModelEndpointIdSchema, (input, context) => (
    context.services.catalog.listProtocolConverters(input.providerModelEndpointId)
  ))
  .post('/api/relation/protocol-converter/get', IdSchema, async (input, context) => (
    await context.services.catalog.getProtocolConverter(input.id) ?? missing('Protocol converter')
  ))
  .post('/api/relation/protocol-converter/create', CreateConverterSchema, (input, context) => (
    context.services.catalog.createProtocolConverter(input)
  ))
  .post('/api/relation/protocol-converter/update', UpdateConverterSchema, (input, context) => {
    const { id, ...updates } = input
    return context.services.catalog.updateProtocolConverter(id, updates)
  })
  .post('/api/relation/protocol-converter/delete', IdSchema, async (input, context) => {
    await context.services.catalog.deleteProtocolConverter(input.id)
    return input
  })
