import { describe, expect, it } from 'vitest'
import { createGeminiEnvelope } from './envelope'

const envelope = createGeminiEnvelope()

function input(path: string, body: Record<string, unknown> = { contents: [] }) {
  return {
    headers: {},
    body: Buffer.from(JSON.stringify(body)),
    url: new URL(`http://localhost${path}`),
  }
}

describe('Gemini envelope', () => {
  it('reads the model from the URL and requires a JSON object body', () => {
    expect(envelope.readModel(input('/v1beta/models/gemini-2.5-pro:generateContent'))).toEqual({
      ok: true,
      model: 'gemini-2.5-pro',
    })
    expect(envelope.readModel({ ...input('/v1beta/models/gemini:generateContent'), body: Buffer.alloc(0) })).toEqual({
      ok: false,
      reason: 'The request body must be a JSON object',
    })
    expect(envelope.readModel(input('/v1beta/models/:generateContent'))).toEqual({
      ok: false,
      reason: 'The request path must contain a non-empty model name',
    })
  })

  it('rewrites only the URL model and leaves the body byte-for-byte unchanged', () => {
    const source = input('/v1beta/models/client-model:streamGenerateContent?alt=sse', {
      contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
    })
    const written = envelope.writeModel(source, 'provider-model')

    expect(written.body).toBe(source.body)
    expect(written.url?.pathname).toBe('/v1beta/models/provider-model:streamGenerateContent')
    expect(written.url?.search).toBe('?alt=sse')
  })

  it('resolves streaming from the action in the URL, not from a body field', () => {
    expect(envelope.resolveTransport(input('/v1beta/models/gemini:generateContent', { stream: true }))).toBe('http')
    expect(envelope.resolveTransport(input('/v1beta/models/gemini:streamGenerateContent'))).toBe('http-stream')
  })

  it('does not expose a body delivery-mode field for request rewriting to protect', () => {
    expect(envelope.deliveryModeFields).toEqual([])
  })
})
