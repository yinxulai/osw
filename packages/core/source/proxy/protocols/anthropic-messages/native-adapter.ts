import type { Protocol } from '@common/schemas'
import type { NativeProtocolAdapter, PreparedProtocolRequest, ProtocolRequestInput, StreamConverter } from '../shared/types'
import { writeJsonModel } from '../shared/json-envelope'
import { applyAnthropicMessagesRequestDefaults } from './request-defaults'

export class AnthropicMessagesNativeAdapter implements NativeProtocolAdapter {
  readonly kind = 'native' as const
  readonly clientProtocol: Protocol = 'anthropic-messages'
  readonly endpointProtocol: Protocol = 'anthropic-messages'
  readonly requiresResponseConversion = false as const

  prepareRequest(input: ProtocolRequestInput): PreparedProtocolRequest {
    return {
      body: applyAnthropicMessagesRequestDefaults(
        writeJsonModel(input.context.requestBody, input.providerModelName),
      ),
      url: input.upstreamUrl,
    }
  }

  createStreamConverter(): null {
    return null
  }

  finishStream(_converter: StreamConverter): string {
    return ''
  }

  convertResponse(body: Buffer): Buffer {
    return body
  }
}
