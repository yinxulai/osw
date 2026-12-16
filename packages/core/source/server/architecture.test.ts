import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createTestServer, type TestServer } from '@taicode/common-server/core'
import { defineRouter, defineServer } from '@taicode/common-server'
import { AppError } from '@server/errors'
import { routeGroup } from './routes/define'
import { serverConfig } from './configs'
import { routeHarness } from './testing'
import { defineClient, defineConfigUnit, defineService, defineStore } from './units'

const contractService = defineService({
  name: 'contract',
  create: () => ({}),
})

const contractRoutes = routeGroup([contractService] as const)
  .post('/api/contract/not-found', () => {
    throw new AppError('RESOURCE_NOT_FOUND', 404, 'missing resource')
  })
  .post('/api/contract/conflict', () => {
    throw new AppError('RESOURCE_CONFLICT', 409, 'duplicate resource')
  })
  .post('/api/contract/aborted', () => {
    throw new AppError('CLIENT_REQUEST_ABORTED', 499, 'request cancelled')
  })
  .post('/api/contract/bad-gateway', () => {
    throw new AppError('UPSTREAM_UNAVAILABLE', 502, 'upstream unavailable')
  })
  .post('/api/contract/timeout', () => {
    throw new AppError('UPSTREAM_TIMEOUT', 504, 'upstream timed out')
  })
  .post('/api/contract/validation', z.object({ name: z.string().min(1) }), () => ({}))

// This route deliberately bypasses routeGroup's normalizer so the response
// layer's top-level ZodError branch is exercised directly.
const topLevelZodRoute = defineRouter({
  method: 'POST',
  path: '/api/contract/top-level-zod',
  operationId: 'post.api.contract.top-level-zod',
  summary: 'POST /api/contract/top-level-zod',
  access: 'public',
  response: z.unknown(),
  handler: () => {
    z.string().parse(1)
  },
})

const contractServer = defineServer({
  app: {
    service: 'contract-test',
    title: 'Contract Test',
    version: '1.0.0',
  },
  stores: [],
  configs: [serverConfig],
  clients: [],
  services: [contractService],
  routes: [...contractRoutes, topLevelZodRoute],
})

describe('server error contract', () => {
  let testServer: TestServer<any, any, any, any, any>

  beforeAll(async () => {
    testServer = await createTestServer(contractServer)
  })

  afterAll(async () => {
    await testServer?.app.close()
  })

  it.each([
    ['/api/contract/not-found', 404, 'RESOURCE_NOT_FOUND', 'missing resource'],
    ['/api/contract/conflict', 409, 'RESOURCE_CONFLICT', 'duplicate resource'],
    ['/api/contract/aborted', 499, 'CLIENT_REQUEST_ABORTED', 'request cancelled'],
    ['/api/contract/bad-gateway', 502, 'UPSTREAM_UNAVAILABLE', 'upstream unavailable'],
    ['/api/contract/timeout', 504, 'UPSTREAM_TIMEOUT', 'upstream timed out'],
  ] as const)('preserves AppError status for %s', async (url, statusCode, status, message) => {
    const response = await testServer.app.inject({ method: 'POST', url, payload: {} })

    expect(response.statusCode).toBe(statusCode)
    expect(response.json()).toEqual({ status, message, data: null })
  })

  it('turns request-schema failures into 400 VALIDATION_ERROR', async () => {
    const response = await testServer.app.inject({
      method: 'POST',
      url: '/api/contract/validation',
      payload: {},
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ status: 'VALIDATION_ERROR', data: null })
  })

  it('turns top-level ZodErrors into 400 VALIDATION_ERROR', async () => {
    const response = await testServer.app.inject({
      method: 'POST',
      url: '/api/contract/top-level-zod',
      payload: {},
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ status: 'VALIDATION_ERROR', data: null })
  })
})

describe('route harness dependency assembly', () => {
  it('exposes only route uses and feeds overridden store/config values through real clients and services', async () => {
    const archStore = defineStore({
      name: 'archStore',
      create: () => ({ value: 'default-store' }),
    })
    const archConfig = defineConfigUnit({
      name: 'archConfig',
      create: () => ({ value: 'default-config' }),
    })
    const archClient = defineClient({
      name: 'archClient',
      uses: [archStore, archConfig] as const,
      create: context => ({
        value: `${context.stores.archStore.value}+${context.configs.archConfig.value}`,
      }),
    })
    const archService = defineService({
      name: 'archService',
      uses: [archStore, archConfig, archClient] as const,
      create: context => ({
        describe: () => ({
          store: context.stores.archStore.value,
          config: context.configs.archConfig.value,
          client: context.clients.archClient.value,
        }),
      }),
    })
    const routes = routeGroup([archService] as const)
      .post('/api/arch/context', (_input, context) => ({
        result: context.services.archService.describe(),
        serviceKeys: Object.keys(context.services),
        clientKeys: Object.keys(context.clients),
        configKeys: Object.keys(context.configs),
      }))

    const harness = routeHarness(routes, {
      overrides: {
        stores: { archStore: { value: 'override-store' } },
        configs: { archConfig: { value: 'override-config' } },
      },
    })
    const response = await harness.request('/api/arch/context', {})

    expect(response.json()).toEqual({
      status: 'SUCCESS',
      message: 'ok',
      data: {
        result: {
          store: 'override-store',
          config: 'override-config',
          client: 'override-store+override-config',
        },
        serviceKeys: ['archService'],
        clientKeys: [],
        configKeys: [],
      },
    })

    const clientOverride = routeHarness(routes, {
      overrides: { clients: { archClient: { value: 'override-client' } } },
    })
    const overridden = await clientOverride.request('/api/arch/context', {})
    expect(overridden.json()).toMatchObject({
      data: { result: { client: 'override-client' } },
    })
  })

  it('builds a fresh service value and context for every request', async () => {
    let created = 0
    const requestService = defineService({
      name: 'requestScoped',
      create: () => {
        created += 1
        return { requestNumber: created }
      },
    })
    const routes = routeGroup([requestService] as const)
      .post('/api/arch/request-number', (_input, context) => ({
        requestNumber: context.services.requestScoped.requestNumber,
      }))
    const harness = routeHarness(routes)

    const first = await harness.request('/api/arch/request-number', {})
    const second = await harness.request('/api/arch/request-number', {})

    expect(created).toBe(2)
    expect(first.json()).toMatchObject({ data: { requestNumber: 1 } })
    expect(second.json()).toMatchObject({ data: { requestNumber: 2 } })
  })
})
