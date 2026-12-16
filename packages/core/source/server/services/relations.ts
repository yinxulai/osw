import { RESPONSE_REWRITE_ENABLED } from '@common/features'
import { RequestRewriteRuleSchema } from '@common/schemas'
import type { RequestRewriteRule } from '@common/schemas'
import type { TransportKind } from '@common/schemas'
import { AppError } from '@server/errors'
import { createModelStore } from '@server/database/model-store'
import { createProviderStore } from '@server/database/provider-store'
import { createRequestRewriteRuleStore } from '@server/database/request-rewrite-rule-store'
import { bodyDeliveryShape } from '@server/proxy/contracts'
import { applyRequestRewriteRules } from '@server/proxy/request-rewrite/request-rewrite-engine'
import { telemetryClient } from '../clients'
import { databaseStore } from '../stores/database'
import { defineService } from '../units'

type RequestRewriteRuleInput = Omit<RequestRewriteRule, 'id' | 'createdTime' | 'updatedTime' | 'deletedTime'>

interface RequestRewriteRuleTestInput {
  rule: RequestRewriteRule
  testCase: {
    stage: 'request' | 'response'
    body: string
    headers: string
    clientProtocol: string
    upstreamProtocol: string
    transport: TransportKind
  }
}

interface DisabledResponseStageInput {
  actions?: readonly { stage: string }[]
  testCases?: readonly { stage: string }[]
}

function disabledResponseStageReason(input: DisabledResponseStageInput): string | null {
  if (RESPONSE_REWRITE_ENABLED) return null
  if (input.actions?.some(action => action.stage === 'response')) {
    return 'Response-stage actions are disabled: streaming responses cannot be rewritten yet'
  }
  if (input.testCases?.some(testCase => testCase.stage === 'response')) {
    return 'Response-stage test cases are disabled: streaming responses cannot be rewritten yet'
  }
  return null
}

/** Relations, provider-model bindings, and request rewrite rules. */
export const relationsService = defineService({
  name: 'relations',
  uses: [databaseStore, telemetryClient] as const,
  create: context => {
    const providers = createProviderStore(context.stores.database.config)
    const models = createModelStore(context.stores.database.config)
    const rewriteRules = createRequestRewriteRuleStore(context.stores.database.config)
    const telemetry = context.clients.telemetry

    async function createRewriteRule(input: RequestRewriteRuleInput) {
      const disabled = disabledResponseStageReason(input)
      if (disabled) throw new AppError('RESPONSE_REWRITE_DISABLED', 400, disabled)
      const rule = await rewriteRules.createRequestRewriteRule(input)
      telemetry.report({
        name: 'rewrite_rule_created',
        kind: input.source === 'builtin' ? 'builtin' : 'custom',
      })
      return rule
    }

    async function updateRewriteRule(input: Partial<RequestRewriteRule> & Pick<RequestRewriteRule, 'id'>) {
      const disabled = disabledResponseStageReason(input)
      if (disabled) throw new AppError('RESPONSE_REWRITE_DISABLED', 400, disabled)
      const { id, ...updates } = input
      return rewriteRules.updateRequestRewriteRule(id, updates)
    }

    async function testRewriteRule(input: RequestRewriteRuleTestInput) {
      const disabled = disabledResponseStageReason({
        actions: input.rule.actions,
        testCases: [input.testCase],
      })
      if (disabled) throw new AppError('RESPONSE_REWRITE_DISABLED', 400, disabled)
      if (input.testCase.transport === 'websocket') {
        throw new AppError(
          'TRANSPORT_NOT_IMPLEMENTED',
          400,
          'WebSocket transport is not implemented: its request/response cannot be rewritten',
        )
      }

      let parsedBody: object
      try {
        parsedBody = JSON.parse(input.testCase.body) as object
      } catch {
        throw new AppError('VALIDATION_ERROR', 400, 'Test case body is not valid JSON')
      }
      let parsedHeaders: Record<string, string | string[] | undefined>
      try {
        parsedHeaders = JSON.parse(input.testCase.headers) as Record<string, string | string[] | undefined>
      } catch {
        throw new AppError('VALIDATION_ERROR', 400, 'Test case headers are not valid JSON')
      }

      const result = applyRequestRewriteRules(
        Buffer.from(JSON.stringify(parsedBody)),
        parsedHeaders,
        [input.rule],
        {
          stage: input.testCase.stage,
          clientProtocol: input.testCase.clientProtocol as Parameters<typeof applyRequestRewriteRules>[3]['clientProtocol'],
          upstreamProtocol: input.testCase.upstreamProtocol as Parameters<typeof applyRequestRewriteRules>[3]['upstreamProtocol'],
          shape: bodyDeliveryShape(input.testCase.transport),
        },
      )
      return { ...result, body: result.body.toString('utf8') }
    }

    return {
      ...providers,
      ...models,
      ...rewriteRules,
      createRewriteRule,
      updateRewriteRule,
      testRewriteRule,
    }
  },
})

export { RequestRewriteRuleSchema }
