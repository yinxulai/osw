import { runWorkflow } from '@common/router/engine'
import { runRouteRules } from '@common/router/route-rule-engine'
import type { RouteRuleSet } from '@common/router/route-rules'
import type { RouteContextInput, WorkflowGraph } from '@common/router/types'
import { createRouteCapabilities } from '@server/proxy/capabilities/route-capabilities'
import { createRouteRuleStore } from '@server/database/route-rule-store'
import { createRouterGraphStore } from '@server/database/router-graph-store'
import { projectRouteRequestModel } from '@server/proxy/routing/route-request'
import { telemetryClient } from '../clients'
import { databaseStore } from '../stores/database'
import { defineService } from '../units'

interface RouteRulesRunInput {
  ruleSet: RouteRuleSet
  inputPayload: RouteContextInput
}

interface WorkflowRunInput {
  graph: WorkflowGraph
  inputPayload: RouteContextInput
}

/** 试运行也要与真实代理入口看到同一份路由视图（例如 Gemini 的 URL 模型投影）。 */
function projectDryRunInput(input: RouteContextInput): RouteContextInput {
  const request = projectRouteRequestModel(input.request, input.protocol)
  return request === input.request ? input : { ...input, request }
}

/** Router workbench: graph versions, rule-set versions, and server-side dry runs. */
export const routerService = defineService({
  name: 'router',
  uses: [databaseStore, telemetryClient] as const,
  create: context => {
    const graph = createRouterGraphStore(context.stores.database.config)
    const rules = createRouteRuleStore(context.stores.database.config)
    const telemetry = context.clients.telemetry
    const capabilities = createRouteCapabilities()

    return {
      ...graph,
      ...rules,
      runRouteRules(input: RouteRulesRunInput) {
        return runRouteRules(input.ruleSet, projectDryRunInput(input.inputPayload))
      },
      async runWorkflow(input: WorkflowRunInput) {
        const result = await runWorkflow(input.graph, projectDryRunInput(input.inputPayload), { capabilities })
        telemetry.reportWorkflowTrace(result.trace)
        return result
      },
    }
  },
})
