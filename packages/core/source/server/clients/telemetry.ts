import { defineClient } from '@taicode/common-server'
import { createTelemetrySender, type TelemetrySender } from '@server/telemetry/sender'

/**
 * 遥测发送端工厂。
 *
 * 统计流量走独立直连连接器（不经用户出站代理），创建时机由宿主决定；这里只暴露工厂，
 * 让上层按需建一个一次性的发送端。
 */
export interface TelemetryClient {
  createSender(): TelemetrySender
}

export const telemetryClient = defineClient<'telemetry', TelemetryClient>({
  name: 'telemetry',
  create: () => ({ createSender: createTelemetrySender }),
})
