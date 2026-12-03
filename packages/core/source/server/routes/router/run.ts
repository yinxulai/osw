import { routeGroup } from '../define'
import { sendSuccess } from '../respond'
import { z } from 'zod'
import { runWorkflow } from '@common/router/engine'
import { RouteContextInputSchema, WorkflowGraphSchema } from '@common/router/schemas'
import { createRouteCapabilities } from '@server/proxy/capabilities/route-capabilities'
import { reportWorkflowTrace } from '@server/telemetry/events'

/**
 * 路由图的试跑接口：画布上的「试运行」走这里，而不是在渲染进程里跑。
 *
 * 引擎在渲染进程里跑得动（它是纯计算），但脚本沙箱与提示词调用需要主进程的资源：
 * 在画布上试跑却拿到「能力未注入」，用户会以为自己的图写错了。因此试跑一律交给服务端。
 */

const RouterRunRequestSchema = z.object({
  graph: WorkflowGraphSchema,
  inputPayload: RouteContextInputSchema,
})

export const routerRunRoutes = routeGroup()
  .post('/api/router/run', handleRouterRun)

async function handleRouterRun(body: unknown) {
  const input = RouterRunRequestSchema.parse(body)
  const result = await runWorkflow(input.graph, input.inputPayload, { capabilities: createRouteCapabilities() })
  // 画布试跑也是「节点被执行了一次」，与代理路径同一口径（见 `proxy/routing/route-resolver.ts`）。
  reportWorkflowTrace(result.trace)
  return sendSuccess(result)
}
