import { z } from 'zod'
import {
  ProviderModelRequestRewriteRuleSchema,
  RequestRewriteRuleSchema,
  TransportKindSchema,
  withoutDefaults,
} from '@common/schemas'
import { AppError } from '@server/errors'
import { relationsService } from '../../services/relations'
import { routeGroup } from '../define'

const IdSchema = z.object({ id: z.string().min(1) })
const ModelSchema = z.object({ providerModelId: z.string().min(1) })
const RuleInput = RequestRewriteRuleSchema.omit({
  id: true,
  createdTime: true,
  updatedTime: true,
  deletedTime: true,
})
const UpdateSchema = withoutDefaults(RequestRewriteRuleSchema).partial().required({ id: true })
const BindingsSchema = z.object({
  providerModelId: z.string().min(1),
  bindings: z.array(ProviderModelRequestRewriteRuleSchema.pick({
    ruleId: true,
    priority: true,
    enabled: true,
  })).max(50),
})
const TestSchema = z.object({
  rule: RequestRewriteRuleSchema,
  testCase: z.object({
    stage: z.enum(['request', 'response']),
    body: z.string(),
    headers: z.string(),
    clientProtocol: z.string(),
    upstreamProtocol: z.string(),
    transport: TransportKindSchema,
  }),
})

export const requestRewriteRuleRoutes = routeGroup([relationsService] as const)
  .post('/api/request-rewrite-rule/list', (_input, context) => (
    context.services.relations.listRequestRewriteRules()
  ))
  .post('/api/request-rewrite-rule/get', IdSchema, async (input, context) => {
    const rule = await context.services.relations.getRequestRewriteRule(input.id)
    if (!rule) throw new AppError('NOT_FOUND', 404, 'Request rewrite rule not found')
    return rule
  })
  .post('/api/request-rewrite-rule/create', RuleInput, (input, context) => (
    context.services.relations.createRewriteRule(input)
  ))
  .post('/api/request-rewrite-rule/update', UpdateSchema, (input, context) => (
    context.services.relations.updateRewriteRule(input)
  ))
  .post('/api/request-rewrite-rule/delete', IdSchema, (input, context) => (
    context.services.relations.deleteRequestRewriteRule(input.id)
  ))
  .post('/api/request-rewrite-rule/test', TestSchema, (input, context) => (
    context.services.relations.testRewriteRule(input)
  ))
  .post('/api/request-rewrite-rule/bindings', ModelSchema, (input, context) => (
    context.services.relations.listProviderModelRequestRewriteRules(input.providerModelId)
  ))
  .post('/api/request-rewrite-rule/replace-bindings', BindingsSchema, (input, context) => (
    context.services.relations.replaceProviderModelRequestRewriteRuleBindings(
      input.providerModelId,
      input.bindings,
    )
  ))
