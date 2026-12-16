import { z } from 'zod'
import { LogScopeSchema } from '@common/schemas'
import { observabilityService } from '../../services/observability'
import { routeGroup } from '../define'

const ListLogsSchema = z.object({
  limit: z.number().int().positive().max(500).optional(),
  offset: z.number().int().nonnegative().optional(),
  level: z.enum(['log', 'warn', 'error', 'info', 'debug']).optional(),
  scope: LogScopeSchema.optional(),
  query: z.string().max(500).optional(),
})

export const logRoutes = routeGroup([observabilityService] as const)
  .post('/api/logs/list', ListLogsSchema, (input, context) => (
    context.services.observability.listLogsPage(input)
  ))
  .post('/api/logs/export', async (_input, context) => ({
    content: context.services.observability.exportLogs(),
  }))
  .post('/api/logs/clear', (_input, context) => (
    context.services.observability.clearLogs()
  ))
