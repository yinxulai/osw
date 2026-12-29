import { telemetryService } from '../../services/telemetry'
import { routeGroup } from '../define'

export const telemetryRoutes = routeGroup([telemetryService] as const)
  .get('/api/telemetry/preview', (_input, context) => (
    context.services.telemetry.preview()
  ))
  .post('/api/telemetry/report', (body, context) => (
    context.services.telemetry.report(body)
  ))
