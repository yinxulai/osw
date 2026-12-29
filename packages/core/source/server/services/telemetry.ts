import { parseTelemetryEventInput } from '@common/telemetry'
import { telemetryClient } from '../clients'
import { defineService } from '../units'

/** Management telemetry endpoints, backed by the injected telemetry client. */
export const telemetryService = defineService({
  name: 'telemetry',
  uses: [telemetryClient] as const,
  create: context => ({
    preview: () => context.clients.telemetry.preview(),
    report(body: unknown) {
      const event = parseTelemetryEventInput(body)
      if (event !== null) context.clients.telemetry.report(event)
      return { accepted: event !== null }
    },
  }),
})
