import { developmentService } from '../../services/development'
import { routeGroup } from '../define'

export const developmentRoutes = routeGroup([developmentService] as const)
  .post('/api/development/seed', async (_input, context) => ({
    inserted: await context.services.development.seed(),
  }))
