import {
  TaskCancelRequestSchema,
  TaskEnqueueRequestSchema,
} from '@common/tasks'
import { tasksService } from '../services/tasks'
import { routeGroup } from './define'

export const taskRoutes = routeGroup([tasksService] as const)
  .post('/api/tasks/enqueue', TaskEnqueueRequestSchema, (input, context) => {
    const result = context.services.tasks.enqueue(input.kind, input.items, {
      concurrency: input.concurrency,
    })
    return { accepted: result.accepted, skipped: result.skipped }
  })
  .post('/api/tasks/snapshot', (_input, context) => ({
    tasks: context.services.tasks.snapshot(),
  }))
  .stream('/api/tasks/stream', (response, context) => {
    response.statusCode = 200
    response.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
    response.setHeader('Cache-Control', 'no-store, no-transform')
    return context.services.tasks.stream(response)
  })
  .post('/api/tasks/cancel', TaskCancelRequestSchema, (input, context) => {
    const byIds = input.taskIds ? context.services.tasks.cancel(input.taskIds) : 0
    const byKind = input.kind ? context.services.tasks.cancelKind(input.kind) : 0
    return { cancelled: byIds + byKind }
  })
  .post('/api/tasks/clear', (_input, context) => ({
    cleared: context.services.tasks.clear(),
  }))
