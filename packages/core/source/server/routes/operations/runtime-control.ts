import { routeGroup } from '../define'
import { sendSuccess } from '../respond'
import type { FastifyReply } from 'fastify'
import { z } from 'zod'
import { getLogicalModel } from '@server/server/services/catalog'
import { getProviderModel } from '@server/server/services/catalog'
import { getProvider } from '@server/server/services/catalog'
import { getSettings } from '@server/server/services/settings'
import { listProviderHealth, listProviderModelHealth } from '@server/server/services/catalog'
import { getManualModel, setManualModel } from '@server/proxy/routing/manual-routing'
import {
  getProxyServerStatus,
  restartProxyServer,
  startProxyServer,
  stopProxyServer,
} from '@server/proxy/runtime/server'
import { classifyInternetConnectivity } from '@server/infrastructure/network/internet-connectivity'
import { getShutdownHandshake } from '@server/management/core/shutdown-handshake'

export const runtimeControlRoutes = routeGroup()
  .post('/api/logical-model/status', handleLogicalModelStatus)
  .post('/api/logical-model/switch', handleLogicalModelSwitch)
  .post('/api/health/list', handleListHealth)
  .post('/api/proxy/status', handleProxyStatus)
  .post('/api/proxy/start', handleProxyStart)
  .post('/api/proxy/stop', handleProxyStop)
  .post('/api/proxy/restart', handleProxyRestart)
  .post('/api/network/status', handleNetworkStatus)
  .raw('/api/runtime/shutdown', handleRuntimeShutdown)

const LogicalModelStatusSchema = z.object({ logicalModelId: z.string().min(1) })
function handleLogicalModelStatus(body: unknown) {
  const { logicalModelId } = LogicalModelStatusSchema.parse(body)
  return sendSuccess({ logicalModelId, manualModelId: getManualModel(logicalModelId) })
}

const SwitchLogicalModelSchema = z.object({ logicalModelId: z.string().min(1), modelId: z.string().nullable() })
async function handleLogicalModelSwitch(body: unknown) {
  const { logicalModelId, modelId } = SwitchLogicalModelSchema.parse(body)
  setManualModel(logicalModelId, modelId)
  // 这行日志是给人排查「我刚才在界面上把 A 切到 B 了」的，因此写名字而不是记录 id：
  // id 只有对着数据库才认得出来，而这里已经能读到名字。查不到时回落成 id，别把事实吞掉。
  const [logicalModel, providerModel] = await Promise.all([
    getLogicalModel(logicalModelId),
    modelId === null ? Promise.resolve(undefined) : getProviderModel(modelId),
  ])
  const provider = providerModel === undefined ? undefined : await getProvider(providerModel.providerId)
  console.info(`[management] manual route updated logicalModelId=${logicalModelId} model=${logicalModel?.modelId ?? logicalModelId} target=${providerModel === undefined ? 'automatic' : `${provider?.name ?? providerModel.providerId}/${providerModel.modelName}`}`)
  return sendSuccess({ logicalModelId, modelId })
}

async function handleListHealth() {
  const [providers, providerModels] = await Promise.all([listProviderHealth(), listProviderModelHealth()])
  return sendSuccess({ providers, providerModels })
}

async function handleProxyStatus() {
  return sendSuccess(await getProxyServerStatus())
}

async function handleProxyStart() {
  console.info('[management] proxy start requested')
  await startProxyServer()
  const status = await getProxyServerStatus()
  console.info(`[management] proxy start completed host=${status.host} port=${status.port} running=${status.running}`)
  return sendSuccess(status)
}

async function handleProxyStop() {
  console.info('[management] proxy stop requested')
  await stopProxyServer()
  const status = await getProxyServerStatus()
  console.info(`[management] proxy stop completed host=${status.host} port=${status.port} running=${status.running}`)
  return sendSuccess(status)
}

async function handleProxyRestart() {
  console.info('[management] proxy restart requested')
  const settings = await getSettings()
  await restartProxyServer({ host: settings.listenHost, port: settings.listenPort })
  const status = await getProxyServerStatus()
  console.info(`[management] proxy restart completed host=${status.host} port=${status.port} running=${status.running}`)
  return sendSuccess(status)
}

async function handleNetworkStatus() {
  return sendSuccess({ connectivity: await classifyInternetConnectivity() })
}

/**
 * 请求宿主优雅退出。
 *
 * 端点只在宿主显式配置了握手时存在（CLI 会配，桌面形态不会）。**这里不再做身份校验**：
 * 凭证已经由请求守卫验过了（`x-osw-token`，见 `../../plugins/management-auth.ts`），
 * 这个端点只回答「本次宿主允许被停掉吗」。
 */
function handleRuntimeShutdown(reply: FastifyReply) {
  const handshake = getShutdownHandshake()
  if (!handshake) {
    reply.code(404).send({ status: 'RESOURCE_NOT_FOUND', message: 'Runtime shutdown endpoint is not enabled', data: null })
    return
  }

  console.info('[management] runtime shutdown accepted')
  // 先把响应写回去再触发停止：宿主一收尾就会关掉监听，不能让自己的响应被一起掐掉。
  reply.raw.once('finish', () => handshake.onRequest())
  reply.send({ status: 'SUCCESS', message: 'ok', data: { stopping: true } })
}
