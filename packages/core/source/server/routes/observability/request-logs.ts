import { z } from 'zod'
import { observabilityService } from '../../services/observability'
import { routeGroup } from '../define'

const ListRequestLogsSchema = z.object({
  limit: z.number().int().positive().max(200).optional(),
  offset: z.number().int().nonnegative().optional(),
  providerId: z.string().optional(),
  providerModelId: z.string().optional(),
  logicalModelId: z.string().optional(),
  clientProtocol: z.string().optional(),
  status: z.enum(['pending', 'success', 'failed', 'cancelled']).optional(),
  createdTimeFrom: z.number().int().nonnegative().optional(),
  createdTimeTo: z.number().int().nonnegative().optional(),
})
const PruneRequestLogsSchema = z.object({
  requestLogRetentionDays: z.number().int().nonnegative().optional(),
  contentRetentionDays: z.number().int().nonnegative().optional(),
})
const RequestLogIdSchema = z.object({ id: z.string().trim().min(1) })

export const requestLogRoutes = routeGroup([observabilityService] as const)
  .post('/api/request-log/list', ListRequestLogsSchema, (input, context) => (
    context.services.observability.listRequestLogsPage(input)
  ))
  .stream('/api/request-log/live/stream', (response, context) => (
    context.services.observability.streamLiveRequests(response)
  ))
  .stream('/api/live-metrics/stream', (response, context) => (
    context.services.observability.streamLiveMetrics(response)
  ))
  .post('/api/request-log/detail', RequestLogIdSchema, (input, context) => (
    context.services.observability.getRequestLogDetail(input.id)
  ))
  .post('/api/request-log/bodies', RequestLogIdSchema, (input, context) => (
    context.services.observability.getRequestLogBodies(input.id)
  ))
  .post('/api/request-log/prune', PruneRequestLogsSchema, (input, context) => (
    context.services.observability.pruneRequestLogs(input)
  ))
