import {
  diagnosticsService,
  ModelConnectivityRequestSchema,
} from '../../services/diagnostics'
import { routeGroup } from '../define'

export const modelConnectivityRoutes = routeGroup([diagnosticsService] as const)
  .post('/api/model/connectivity-test', ModelConnectivityRequestSchema, async (input, context) => {
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    context.req.once('aborted', onAbort)
    try {
      const results = await context.services.diagnostics.testModelConnectivity(input, controller.signal)
      return results === null ? undefined : { results }
    } finally {
      context.req.removeListener('aborted', onAbort)
    }
  })
