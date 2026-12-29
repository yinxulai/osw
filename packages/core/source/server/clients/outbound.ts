import { defineClient } from '../units'
import * as coreNetwork from '@server/infrastructure/network/core-network'
import * as internetConnectivity from '@server/infrastructure/network/internet-connectivity'
import * as outboundConnector from '@server/infrastructure/network/outbound-connector'
import * as outboundProxy from '@server/infrastructure/network/outbound-proxy'
import type { OutboundConnector, OutboundProxySettings, SystemProxyResolver } from '@server/infrastructure/network/outbound-connector'

/**
 * 出站连接器工厂。
 *
 * 实例的创建与销毁仍归 `ServerRuntime`（它与代理服务共享同一条连接器生命周期）；这里只把
 * 「怎么建」暴露给单元图，让诊断类服务通过 `clients.outbound` 取得工厂而不直接依赖基础设施。
 */
export interface OutboundClient {
  create(
    getSettings: () => OutboundProxySettings | Promise<OutboundProxySettings>,
    systemProxyResolver?: SystemProxyResolver,
  ): OutboundConnector
  systemProxyResolver(): SystemProxyResolver
  createOutboundConnector: typeof outboundConnector.createOutboundConnector
  getSystemProxyResolver: typeof outboundConnector.getSystemProxyResolver
  createCoreNetworkClient: typeof coreNetwork.createCoreNetworkClient
  getCoreNetworkClient(): coreNetwork.CoreNetworkClient
  readonly coreNetworkClient: coreNetwork.CoreNetworkClient
  normalizeProxyUrl: typeof outboundProxy.normalizeProxyUrl
  validateOutboundProxyModeAndUrl: typeof outboundProxy.validateOutboundProxyModeAndUrl
  classifyInternetConnectivity: typeof internetConnectivity.classifyInternetConnectivity
  isOutboundProxyConnectionError: typeof outboundConnector.isOutboundProxyConnectionError
}

export function createOutboundClient(): OutboundClient {
  return {
    create: (getSettings, systemProxyResolver = outboundConnector.getSystemProxyResolver()) =>
      outboundConnector.createOutboundConnector(getSettings, systemProxyResolver),
    systemProxyResolver: () => outboundConnector.getSystemProxyResolver(),
    createOutboundConnector: (...args) => outboundConnector.createOutboundConnector(...args),
    getSystemProxyResolver: () => outboundConnector.getSystemProxyResolver(),
    createCoreNetworkClient: connector => coreNetwork.createCoreNetworkClient(connector),
    getCoreNetworkClient: () => coreNetwork.coreNetworkClient,
    get coreNetworkClient() {
      return coreNetwork.coreNetworkClient
    },
    normalizeProxyUrl: value => outboundProxy.normalizeProxyUrl(value),
    validateOutboundProxyModeAndUrl: (mode, proxyUrl) => outboundProxy.validateOutboundProxyModeAndUrl(mode, proxyUrl),
    classifyInternetConnectivity: () => internetConnectivity.classifyInternetConnectivity(),
    isOutboundProxyConnectionError: error => outboundConnector.isOutboundProxyConnectionError(error),
  }
}

export const outboundClient = defineClient<'outbound', OutboundClient>({
  name: 'outbound',
  create: createOutboundClient,
})
