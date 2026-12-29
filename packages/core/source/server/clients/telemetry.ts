import { defineClient } from '../units'
import type { TelemetryEventInput, TelemetryPreview } from '@common/telemetry'
import type { WorkflowTrace } from '@common/router/types'
import * as telemetry from '@server/telemetry'
import * as telemetryEvents from '@server/telemetry/events'
import * as telemetrySender from '@server/telemetry/sender'
import type { TelemetrySender } from '@server/telemetry/sender'

/**
 * 遥测发送端工厂。
 *
 * 统计流量走独立直连连接器（不经用户出站代理），创建时机由宿主决定；这里只暴露工厂，
 * 让上层按需建一个一次性的发送端。
 */
export interface TelemetryClient {
  createSender(): TelemetrySender
  report(input: TelemetryEventInput): void
  reportWorkflowTrace(trace: readonly WorkflowTrace[]): void
  preview(): TelemetryPreview
}

export function createTelemetryClient(): TelemetryClient {
  return {
    createSender: () => telemetrySender.createTelemetrySender(),
    report: input => telemetry.reportTelemetryEvent(input),
    reportWorkflowTrace: trace => telemetryEvents.reportWorkflowTrace(trace),
    preview: () => telemetry.previewTelemetry(),
  }
}

export const telemetryClient = defineClient<'telemetry', TelemetryClient>({
  name: 'telemetry',
  create: createTelemetryClient,
})
