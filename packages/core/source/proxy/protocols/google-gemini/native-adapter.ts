import type { Protocol } from '@common/schemas'
import type { NativeProtocolAdapter, PreparedProtocolRequest, ProtocolRequestInput, StreamConverter } from '../shared/types'
import { buildGeminiUpstreamUrl } from './url'

export class GoogleGeminiNativeAdapter implements NativeProtocolAdapter {
  readonly kind = 'native' as const
  readonly clientProtocol: Protocol = 'google-gemini'
  readonly endpointProtocol: Protocol = 'google-gemini'
  readonly requiresResponseConversion = false as const

  prepareRequest(input: ProtocolRequestInput): PreparedProtocolRequest {
    return {
      // Gemini 的模型名与流式动作都在 URL 里：在渠道 models 端点后拼模型与 action，正文保持客户端原样。
      body: input.context.requestBody,
      url: buildGeminiUpstreamUrl(input.upstreamUrl, input.providerModelName, input.context.transport === 'http-stream'),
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
