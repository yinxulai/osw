import { describe, expect, it } from 'vitest'
import { projectRouteRequestModel, withRouteRequestModel } from './route-request'

describe('route request model projection', () => {
  it('projects the Gemini URL model into request.body.model without mutating the request or dropping body fields', () => {
    const request = {
      path: '/v1beta/models/gemini-2.5-pro:generateContent',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { contents: [{ role: 'user', parts: [{ text: 'hello' }] }] },
    }

    const projected = projectRouteRequestModel(request)

    expect(projected.body).toEqual({
      model: 'gemini-2.5-pro',
      contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
    })
    expect(request.body).toEqual({ contents: [{ role: 'user', parts: [{ text: 'hello' }] }] })
    expect(projected.path).toBe(request.path)
  })

  it('also reads the model from a full Gemini action URL with a URL-encoded resource name', () => {
    const projected = projectRouteRequestModel({
      path: '/v1/models/models%2Fgemini-2.5-flash:streamGenerateContent?alt=sse',
      method: 'POST',
      body: {},
    })

    expect(projected.body).toEqual({ model: 'gemini-2.5-flash' })
  })

  it('keeps the request unchanged for protocols without URL model projection', () => {
    const request = {
      path: '/v1/chat/completions',
      method: 'POST',
      body: { model: 'gpt-4o-mini', messages: [] },
    }
    expect(projectRouteRequestModel(request)).toEqual(request)
  })

  it('does not project when the caller explicitly declares a different protocol', () => {
    const request = {
      path: '/v1beta/models/gemini-2.5-pro:generateContent',
      method: 'POST',
      body: {},
    }
    expect(projectRouteRequestModel(request, 'openai-completions')).toBe(request)
  })

  it('returns the original request when the path or endpoint cannot be recognised', () => {
    const missingPath = { method: 'POST', body: {} }
    expect(projectRouteRequestModel(missingPath)).toBe(missingPath)

    const unknownPath = { path: '/v1/embeddings', method: 'POST', body: {} }
    expect(projectRouteRequestModel(unknownPath)).toBe(unknownPath)
  })

  it('builds a copy with the authoritative model on the route body', () => {
    const request = { path: '/v1/chat/completions', body: { messages: [] } }
    expect(withRouteRequestModel(request, 'logical-model')).toEqual({
      path: '/v1/chat/completions',
      body: { messages: [], model: 'logical-model' },
    })
    expect(request.body).toEqual({ messages: [] })
  })
})
