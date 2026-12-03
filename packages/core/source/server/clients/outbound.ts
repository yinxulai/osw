import { defineClient } from '@taicode/common-server'
import {
  createOutboundConnector,
  getSystemProxyResolver,
  type OutboundConnector,
  type OutboundProxySettings,
  type SystemProxyResolver,
} from '@server/infrastructure/network/outbound-connector'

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
}

export const outboundClient = defineClient<'outbound', OutboundClient>({
  name: 'outbound',
  create: () => ({
    create: (getSettings, systemProxyResolver = getSystemProxyResolver()) =>
      createOutboundConnector(getSettings, systemProxyResolver),
    systemProxyResolver: () => getSystemProxyResolver(),
  }),
})
