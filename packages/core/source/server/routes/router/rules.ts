import { z } from 'zod'
import { RouteRuleSetSchema } from '@common/router/route-rules'
import { RouteContextInputSchema } from '@common/router/schemas'
import { routerService } from '../../services/router'
import { routeGroup } from '../define'

const SaveRouteRuleSetSchema = z.object({
  ruleSet: RouteRuleSetSchema,
  name: z.string().max(60).optional(),
  description: z.string().max(200).optional(),
})
const RouteRuleSetVersionSchema = z.object({ id: z.string().min(1) })
const RunRouteRulesSchema = z.object({
  ruleSet: RouteRuleSetSchema,
  inputPayload: RouteContextInputSchema,
})

export const routerRuleRoutes = routeGroup([routerService] as const)
  .post('/api/router/rules', (_input, context) => (
    context.services.router.resolveRouteRuleSet()
  ))
  .post('/api/router/rules/versions', (_input, context) => (
    context.services.router.listRouteRuleSetVersions()
  ))
  .post('/api/router/rules/version', RouteRuleSetVersionSchema, (input, context) => (
    context.services.router.readRouteRuleSetVersion(input.id)
  ))
  .post('/api/router/rules/save', SaveRouteRuleSetSchema, (input, context) => (
    context.services.router.saveRouteRuleSetVersion(
      input.ruleSet,
      input.name,
      input.description,
    )
  ))
  .post('/api/router/rules/run', RunRouteRulesSchema, (input, context) => (
    context.services.router.runRouteRules(input)
  ))
