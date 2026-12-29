import { describe, expect, it } from 'vitest'
import { normalizePathname, PathRouter } from './path-router'

describe('PathRouter path matching', () => {
  it.each([
    ['/api/provider/list?verbose=true', '/api/provider/list'],
    ['/api/provider/list/', '/api/provider/list'],
    ['///', '/'],
    ['', '/'],
  ])('normalizes %s to %s', (pathname, expected) => {
    expect(normalizePathname(pathname)).toBe(expected)
    const router = new PathRouter<string>().post(expected, 'matched')
    expect(router.match('POST', pathname)?.handler).toBe('matched')
  })
})

describe('PathRouter method matching', () => {
  const router = new PathRouter<string>()
    .get('/health', 'get-health')
    .post('/health', 'post-health')

  it('matches both method and normalized path', () => {
    expect(router.match('POST', '/health/?check=1')?.handler).toBe('post-health')
    expect(router.match('get', '/health')?.handler).toBe('get-health')
  })

  it('does not match an unsupported method or path', () => {
    expect(router.match('DELETE', '/health')).toBeUndefined()
    expect(router.match('GET', '/missing')).toBeUndefined()
  })

  it('mounts another router including its routes', () => {
    const child = new PathRouter<string>().post('/v1/models', 'models')
    const parent = new PathRouter<string>().mount(child)
    expect(parent.match('POST', '/v1/models')?.handler).toBe('models')
  })
})

describe('PathRouter parameter matching', () => {
  const router = new PathRouter<string>()
    .post('/v1beta/models/{model}:generateContent', 'generate')
    .post('/v1beta/models/{model}:streamGenerateContent', 'stream')
    .post('/v1beta/models/exact:generateContent', 'exact')

  it('matches parameters embedded in a path segment', () => {
    expect(router.match('POST', '/v1beta/models/gemini-2.5-pro:generateContent')?.handler).toBe('generate')
    expect(router.match('POST', '/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse')?.handler).toBe('stream')
  })

  it('prefers an exact route over a parameterized route', () => {
    expect(router.match('POST', '/v1beta/models/exact:generateContent')?.handler).toBe('exact')
  })

  it('does not match empty parameters or unknown actions', () => {
    expect(router.match('POST', '/v1beta/models/:generateContent')).toBeUndefined()
    expect(router.match('POST', '/v1beta/models/gemini:countTokens')).toBeUndefined()
  })

  it('rejects malformed parameter declarations', () => {
    expect(() => new PathRouter<string>().post('/v1beta/models/{model', 'bad')).toThrow('Invalid path parameter')
    expect(() => new PathRouter<string>().post('/v1beta/models/{}:generateContent', 'bad')).toThrow('Invalid path parameter')
  })
})
