import { diagnosticsService, FetchProviderModelsSchema } from '../../services/diagnostics'
import { routeGroup } from '../define'

export const providerModelFetchRoutes = routeGroup([diagnosticsService] as const)
  .post('/api/provider/fetch-models', FetchProviderModelsSchema, async (input, context) => {
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    context.req.once('aborted', onAbort)
    try {
      return await context.services.diagnostics.fetchProviderModels(input, controller.signal) ?? undefined
    } finally {
      context.req.removeListener('aborted', onAbort)
    }
  })
