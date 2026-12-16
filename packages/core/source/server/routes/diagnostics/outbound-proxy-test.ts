import { diagnosticsService, OutboundProxyTestSchema } from '../../services/diagnostics'
import { routeGroup } from '../define'

export const outboundProxyTestRoutes = routeGroup([diagnosticsService] as const)
  .post('/api/outbound-proxy/test', OutboundProxyTestSchema, async (input, context) => {
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    context.req.once('aborted', onAbort)
    try {
      return await context.services.diagnostics.testOutboundProxy(input, controller.signal)
    } finally {
      context.req.removeListener('aborted', onAbort)
    }
  })
