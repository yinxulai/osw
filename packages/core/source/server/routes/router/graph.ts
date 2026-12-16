import { z } from 'zod'
import { WorkflowGraphSchema } from '@common/router/schemas'
import { routerService } from '../../services/router'
import { routeGroup } from '../define'

const SaveRouterGraphSchema = z.object({
  graph: WorkflowGraphSchema,
  name: z.string().max(60).optional(),
  description: z.string().max(200).optional(),
})
const RouterGraphVersionSchema = z.object({ id: z.string().min(1) })

export const routerGraphRoutes = routeGroup([routerService] as const)
  .post('/api/router/graph', (_input, context) => (
    context.services.router.resolveRouterGraph()
  ))
  .post('/api/router/graph/versions', (_input, context) => (
    context.services.router.listRouterGraphVersions()
  ))
  .post('/api/router/graph/version', RouterGraphVersionSchema, (input, context) => (
    context.services.router.readRouterGraphVersion(input.id)
  ))
  .post('/api/router/graph/save', SaveRouterGraphSchema, (input, context) => (
    context.services.router.saveRouterGraphVersion(input.graph, input.name, input.description)
  ))
