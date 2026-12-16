import { getShutdownHandshake } from '@server/management/core/shutdown-handshake'
import {
  getProxyServerStatus,
  restartProxyServer,
  startProxyServer,
  stopProxyServer,
} from '@server/proxy/runtime/server'
import { getManualModel, setManualModel } from '@server/proxy/routing/manual-routing'
import { outboundClient } from '../clients'
import { defineService } from '../units'
import { catalogService } from './catalog'
import { settingsService } from './settings'

interface LogicalModelStatusInput {
  logicalModelId: string
}

interface SwitchLogicalModelInput {
  logicalModelId: string
  modelId: string | null
}

/** Runtime controls that need live process state plus injected catalog/settings views. */
export const runtimeControlService = defineService({
  name: 'runtimeControl',
  uses: [catalogService, settingsService, outboundClient] as const,
  create: context => {
    async function logicalModelStatus(input: LogicalModelStatusInput) {
      return {
        logicalModelId: input.logicalModelId,
        manualModelId: getManualModel(input.logicalModelId),
      }
    }

    async function switchLogicalModel(input: SwitchLogicalModelInput) {
      setManualModel(input.logicalModelId, input.modelId)
      const [logicalModel, providerModel] = await Promise.all([
        context.services.catalog.getLogicalModel(input.logicalModelId),
        input.modelId === null
          ? Promise.resolve(undefined)
          : context.services.catalog.getProviderModel(input.modelId),
      ])
      const provider = providerModel === undefined
        ? undefined
        : await context.services.catalog.getProvider(providerModel.providerId)
      console.info(
        `[management] manual route updated logicalModelId=${input.logicalModelId} model=${logicalModel?.modelId ?? input.logicalModelId} target=${providerModel === undefined ? 'automatic' : `${provider?.name ?? providerModel.providerId}/${providerModel.modelName}`}`,
      )
      return input
    }

    async function listHealth() {
      const [providers, providerModels] = await Promise.all([
        context.services.catalog.listProviderHealth(),
        context.services.catalog.listProviderModelHealth(),
      ])
      return { providers, providerModels }
    }

    async function startProxy() {
      console.info('[management] proxy start requested')
      await startProxyServer()
      const status = await getProxyServerStatus()
      console.info(`[management] proxy start completed host=${status.host} port=${status.port} running=${status.running}`)
      return status
    }

    async function stopProxy() {
      console.info('[management] proxy stop requested')
      await stopProxyServer()
      const status = await getProxyServerStatus()
      console.info(`[management] proxy stop completed host=${status.host} port=${status.port} running=${status.running}`)
      return status
    }

    async function restartProxy() {
      console.info('[management] proxy restart requested')
      const settings = await context.services.settings.getSettings()
      await restartProxyServer({ host: settings.listenHost, port: settings.listenPort })
      const status = await getProxyServerStatus()
      console.info(`[management] proxy restart completed host=${status.host} port=${status.port} running=${status.running}`)
      return status
    }

    return {
      logicalModelStatus,
      switchLogicalModel,
      listHealth,
      getProxyStatus: getProxyServerStatus,
      startProxy,
      stopProxy,
      restartProxy,
      networkStatus: async () => ({
        connectivity: await context.clients.outbound.classifyInternetConnectivity(),
      }),
      shutdownHandshake: () => {
        const handshake = getShutdownHandshake()
        return handshake ? { onRequest: handshake.onRequest } : null
      },
    }
  },
})
