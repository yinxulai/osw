import { z } from 'zod'
import { RouteContextInputSchema, WorkflowGraphSchema } from '@common/router/schemas'
import { routerService } from '../../services/router'
import { routeGroup } from '../define'

const RouterRunRequestSchema = z.object({
  graph: WorkflowGraphSchema,
  inputPayload: RouteContextInputSchema,
})

export const routerRunRoutes = routeGroup([routerService] as const)
  .post('/api/router/run', RouterRunRequestSchema, (input, context) => (
    context.services.router.runWorkflow(input)
  ))
