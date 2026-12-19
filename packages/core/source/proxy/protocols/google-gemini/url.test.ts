import { describe, expect, it } from 'vitest'
import {
  buildGeminiUpstreamUrl,
  readGeminiActionFromPathname,
  readGeminiModelFromPathname,
  replaceGeminiModelInUrl,
} from './url'

describe('Gemini URL mapping', () => {
  it('appends model and generateContent to the canonical /v1beta/models endpoint', () => {
    expect(buildGeminiUpstreamUrl('https://generativelanguage.googleapis.com/v1beta/models', 'gemini-2.5-pro', false))
      .toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent')
  })

  it('switches to streamGenerateContent and adds alt=sse while preserving other query params', () => {
    expect(buildGeminiUpstreamUrl(
      'https://gateway.example/google/v1beta/models?key=provider-key',
      'models/gemini-2.5-flash',
      true,
    )).toBe('https://gateway.example/google/v1beta/models/gemini-2.5-flash:streamGenerateContent?key=provider-key&alt=sse')
  })

  it('accepts full action URLs with a {model} placeholder or concrete model without duplicating path segments', () => {
    expect(buildGeminiUpstreamUrl(
      'https://gateway.example/google/v1beta/models/{model}:generateContent?key=provider-key',
      'gemini',
      true,
    )).toBe('https://gateway.example/google/v1beta/models/gemini:streamGenerateContent?key=provider-key&alt=sse')
    expect(buildGeminiUpstreamUrl(
      'https://gateway.example/google/v1beta/models/client-model:streamGenerateContent?alt=sse&key=provider-key',
      'gemini',
      false,
    )).toBe('https://gateway.example/google/v1beta/models/gemini:generateContent?key=provider-key')
  })

  it('also tolerates a version base or bare origin by inserting /models', () => {
    expect(buildGeminiUpstreamUrl('https://generativelanguage.googleapis.com/v1beta', 'gemini', false))
      .toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent')
    expect(buildGeminiUpstreamUrl('https://generativelanguage.googleapis.com', 'gemini', false))
      .toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent')
  })

  it('reads and replaces percent-encoded client model names', () => {
    const path = '/v1beta/models/models%2Fgemini-2.5-pro:streamGenerateContent'
    expect(readGeminiModelFromPathname(path)).toBe('gemini-2.5-pro')
    expect(readGeminiActionFromPathname(path)).toBe('streamGenerateContent')

    const replaced = replaceGeminiModelInUrl(new URL(`http://localhost${path}?alt=sse`), 'gemini-2.5-flash')
    expect(replaced.pathname).toBe('/v1beta/models/gemini-2.5-flash:streamGenerateContent')
    expect(replaced.search).toBe('?alt=sse')
  })

  it('rejects empty model names and paths that are not Gemini actions', () => {
    expect(() => buildGeminiUpstreamUrl('https://example.com/v1beta', '  ', false)).toThrow('non-empty')
    expect(() => replaceGeminiModelInUrl(new URL('https://example.com/v1beta/models/gemini:countTokens'), 'next'))
      .toThrow(':generateContent')
    expect(readGeminiModelFromPathname('/v1beta/models/gemini:countTokens')).toBeNull()
  })
})
