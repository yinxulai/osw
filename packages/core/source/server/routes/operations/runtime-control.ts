import { z } from 'zod'
import { createSuccessResponse } from '@taicode/common-server'
import { AppError } from '@server/errors'
import { runtimeControlService } from '../../services/runtime-control'
import { routeGroup } from '../define'

const LogicalModelStatusSchema = z.object({ logicalModelId: z.string().min(1) })
const SwitchLogicalModelSchema = z.object({
  logicalModelId: z.string().min(1),
  modelId: z.string().nullable(),
})

export const runtimeControlRoutes = routeGroup([runtimeControlService] as const)
  .post('/api/logical-model/status', LogicalModelStatusSchema, (input, context) => (
    context.services.runtimeControl.logicalModelStatus(input)
  ))
  .post('/api/logical-model/switch', SwitchLogicalModelSchema, (input, context) => (
    context.services.runtimeControl.switchLogicalModel(input)
  ))
  .post('/api/health/list', (_input, context) => (
    context.services.runtimeControl.listHealth()
  ))
  .post('/api/proxy/status', (_input, context) => (
    context.services.runtimeControl.getProxyStatus()
  ))
  .post('/api/proxy/start', (_input, context) => (
    context.services.runtimeControl.startProxy()
  ))
  .post('/api/proxy/stop', (_input, context) => (
    context.services.runtimeControl.stopProxy()
  ))
  .post('/api/proxy/restart', (_input, context) => (
    context.services.runtimeControl.restartProxy()
  ))
  .post('/api/network/status', (_input, context) => (
    context.services.runtimeControl.networkStatus()
  ))
  .raw('/api/runtime/shutdown', (reply, context) => {
    const handshake = context.services.runtimeControl.shutdownHandshake()
    if (!handshake) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Runtime shutdown endpoint is not enabled')
    }
    console.info('[management] runtime shutdown accepted')
    reply.raw.once('finish', handshake.onRequest)
    reply.send(createSuccessResponse({ stopping: true }))
  })
