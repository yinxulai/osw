import type {
  EnvelopeInput,
  EnvelopeWriteResult,
  ProtocolEnvelope,
  ProtocolModelReadResult,
  TransportKind,
} from '@server/proxy/contracts'
import { JSON_BODY_REQUIRED_MESSAGE, parseJsonObject } from '../shared/json-envelope'
import { readGeminiActionFromPathname, readGeminiModelFromPathname, replaceGeminiModelInUrl } from './url'

export function createGeminiEnvelope(): ProtocolEnvelope {
  return {
    body: 'json',
    deliveryModeFields: [],
    readModel(input: EnvelopeInput): ProtocolModelReadResult {
      if (parseJsonObject(input.body) === null) return { ok: false, reason: JSON_BODY_REQUIRED_MESSAGE }
      if (input.url === null) return { ok: false, reason: 'The request URL is required to read the Gemini model' }
      const model = readGeminiModelFromPathname(input.url.pathname)
      if (model === null) return { ok: false, reason: 'The request path must contain a non-empty model name' }
      return { ok: true, model }
    },
    writeModel(input: EnvelopeInput, modelName: string): EnvelopeWriteResult {
      return {
        body: input.body,
        url: input.url === null ? null : replaceGeminiModelInUrl(input.url, modelName),
      }
    },
    resolveTransport(input: EnvelopeInput): TransportKind {
      if (input.url === null) return 'http'
      return readGeminiActionFromPathname(input.url.pathname) === 'streamGenerateContent' ? 'http-stream' : 'http'
    },
  }
}
