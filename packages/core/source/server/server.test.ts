import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestServer, type TestServer } from '@taicode/common-server/core'
import { closeDatabases, initDatabases } from '@server/database'
import { server } from './app'
import { setManagementRuntimeState } from './runtime-state'

const TOKEN = 'test-management-token'
const TOKEN_HEADER = 'x-osw-token'

let directory: string
let testServer: TestServer<any, any, any, any, any>

beforeAll(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'osw-server-'))
  await initDatabases(directory)
  setManagementRuntimeState({
    environment: 'production',
    host: '127.0.0.1',
    port: 0,
    webRoot: null,
    token: TOKEN,
    dataDir: null,
  })
  testServer = await createTestServer(server)
})

afterAll(async () => {
  await testServer?.app.close()
  await closeDatabases()
  fs.rmSync(directory, { recursive: true, force: true })
})

describe('management server defineServer assembly', () => {
  it('answers framework health routes without a management token', async () => {
    const health = await testServer.app.inject({ method: 'GET', url: '/health' })
    expect(health.statusCode).toBe(200)
    expect(health.json()).toMatchObject({ status: 'SUCCESS', data: { healthy: true } })
  })

  it('rejects API calls without the management token in production', async () => {
    const response = await testServer.app.inject({ method: 'POST', url: '/api/provider/list', payload: {} })
    expect(response.statusCode).toBe(401)
    expect(response.json()).toMatchObject({ status: 'UNAUTHORIZED', data: null })
  })

  it('serves the provider list through defineRouter with the token', async () => {
    const response = await testServer.app.inject({
      method: 'POST',
      url: '/api/provider/list',
      headers: { [TOKEN_HEADER]: TOKEN },
      payload: {},
    })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'SUCCESS', data: [] })
  })

  it('allows CORS preflight without the token', async () => {
    const response = await testServer.app.inject({
      method: 'OPTIONS',
      url: '/api/provider/list',
      headers: {
        origin: 'http://localhost:3000',
        'access-control-request-method': 'POST',
      },
    })
    expect(response.statusCode).toBe(204)
  })

  it('rejects GET on an API route that only supports POST', async () => {
    const response = await testServer.app.inject({
      method: 'GET',
      url: '/api/provider/list',
      headers: { [TOKEN_HEADER]: TOKEN },
    })
    expect(response.statusCode).toBe(405)
    expect(response.json()).toMatchObject({ status: 'METHOD_NOT_ALLOWED' })
  })

  it('serves the GET telemetry preview route', async () => {
    const response = await testServer.app.inject({
      method: 'GET',
      url: '/api/telemetry/preview',
      headers: { [TOKEN_HEADER]: TOKEN },
    })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'SUCCESS' })
  })

  it('registers every management path', () => {
    const paths = new Set(testServer.routes.map(route => route.path))
    expect(paths.has('/api/provider/list')).toBe(true)
    expect(paths.has('/api/telemetry/preview')).toBe(true)
    expect(paths.has('/api/tasks/stream')).toBe(true)
    // 109 条业务路由（108 POST + 1 GET）
    expect(testServer.routes).toHaveLength(109)
  })
})
