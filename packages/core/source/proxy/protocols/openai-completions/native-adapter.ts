import type { Protocol } from '@common/schemas'
import type { NativeProtocolAdapter, PreparedProtocolRequest, ProtocolRequestInput, StreamConverter } from '../shared/types'
import { writeJsonModel } from '../shared/json-envelope'
import { applyOpenAiCompletionsRequestDefaults } from './request-defaults'

export class OpenAiCompletionsNativeAdapter implements NativeProtocolAdapter {
  readonly kind = 'native' as const
  readonly clientProtocol: Protocol = 'openai-completions'
  readonly endpointProtocol: Protocol = 'openai-completions'
  readonly requiresResponseConversion = false as const

  prepareRequest(input: ProtocolRequestInput): PreparedProtocolRequest {
    return {
      body: applyOpenAiCompletionsRequestDefaults(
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
