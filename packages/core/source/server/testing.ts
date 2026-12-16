import { EventEmitter } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { ModuleUnit, RouteContext, Router } from '@taicode/common-server'
import { AppError, getErrorResponseMessage, normalizeError } from '@server/errors'
import { getServerUnitDefinition, type ServerUnitDefinition } from './units'

// `Router` is contravariant in `uses`; tests keep route groups from different domains
// in one array, so the harness deliberately erases that type parameter.
type AnyRouter = Router<any>

/**
 * Lightweight HTTP harness for route tests.
 *
 * Unlike the old dispatcher shim, this assembles each route's declared dependency
 * graph and executes the real schema and handler boundaries. Every call builds fresh
 * unit values and a fresh route context; overrides never leak across requests.
 */

export type RoutePathHandler = (request: IncomingMessage, response: ServerResponse, body?: unknown) => Promise<void>

export interface RouteHarnessOverrides {
  readonly stores?: Readonly<Record<string, unknown>>
  readonly configs?: Readonly<Record<string, unknown>>
  readonly clients?: Readonly<Record<string, unknown>>
  readonly services?: Readonly<Record<string, unknown>>
}

export interface RouteHarnessOptions {
  readonly overrides?: RouteHarnessOverrides
}

export interface RouteHarness {
  invoke(path: string, response: ServerResponse, body?: unknown, request?: IncomingMessage): Promise<void>
  request(path: string, body?: unknown): Promise<HarnessResponse>
  match(method: string, path: string): AnyRouter | undefined
  [path: `/${string}`]: RoutePathHandler
}

export interface HarnessResponse {
  statusCode: number
  headers: Record<string, string>
  body: string
  json<T = unknown>(): T
}

interface FakeRequest {
  params: unknown
  query: unknown
  body: unknown
  headers: Readonly<Record<string, string | string[] | undefined>>
  method: string
  url: string
  ip: string
  raw: FastifyRequest
}

interface UnitViews {
  stores: Record<string, unknown>
  configs: Record<string, unknown>
  clients: Record<string, unknown>
  services: Record<string, unknown>
}

const CREATED = Symbol.for('taicode.server/created')
const RAW = Symbol.for('taicode.server/raw')

const logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
}

export function routeHarness(routes: readonly AnyRouter[], options: RouteHarnessOptions = {}): RouteHarness {
  const list = routes
  const overrides = options.overrides ?? {}

  const find = (path: string): AnyRouter => {
    const normalized = normalize(path)
    const route = list.find(candidate => normalize(candidate.definition.path) === normalized)
    if (!route) throw new Error(`Test route not found: ${path}`)
    return route
  }

  const run = async (path: string, response: ServerResponse, body: unknown, request?: IncomingMessage): Promise<void> => {
    const route = find(path)
    const definition = route.definition
    const req = request ?? createRequest(path, definition.method)
    const headers = (req.headers as Readonly<Record<string, string | string[] | undefined>>) ?? {}
    const fastifyRequest = { raw: req } as unknown as FastifyRequest

    const collected = {
      params: {},
      query: definition.method === 'GET' ? body : {},
      body: definition.method === 'GET' ? undefined : body,
      headers,
    }
    for (const key of ['params', 'query', 'body', 'headers'] as const) {
      const schema = definition.request?.[key]
      if (!schema) continue
      const parsed = schema.safeParse(collected[key])
      if (!parsed.success) {
        writeValidationError(response, parsed.error.issues.map(issue => issue.message).join('; '))
        return
      }
      collected[key] = parsed.data as never
    }

    try {
      const views = await buildViews(definition.uses ?? [], overrides)
      const selected = pickRouteViews(definition.uses ?? [], views)
      const context: RouteContext<any> = {
        log: logger,
        configs: selected.configs,
        clients: selected.clients,
        services: selected.services,
        requestId: 'test',
        user: undefined,
        token: undefined,
        setCookie: () => {},
        header: (name, value) => {
          response.setHeader(name, value)
        },
      }
      const handle: FakeRequest = {
        params: collected.params,
        query: collected.query,
        body: collected.body,
        headers: collected.headers,
        method: definition.method,
        url: path,
        ip: '127.0.0.1',
        raw: fastifyRequest,
      }
      const result = await definition.handler(handle as never, context)
      await writeResult(result, response)
    } catch (error) {
      writeWireError(response, normalizeError(error))
    }
  }

  const target: Record<string, unknown> = {
    invoke: async (path: string, response: ServerResponse, body: unknown = {}, request?: IncomingMessage) => {
      await run(path, response, body, request)
    },
    request: async (path: string, body: unknown = {}): Promise<HarnessResponse> => {
      const response = createResponse()
      await run(path, response, body)
      return response
    },
    match: (method: string, path: string): AnyRouter | undefined => {
      const normalized = normalize(path)
      return list.find(candidate => (
        candidate.definition.method === method.toUpperCase()
        && normalize(candidate.definition.path) === normalized
      ))
    },
  }

  return new Proxy(target, {
    get: (object, property, receiver) => {
      if (typeof property === 'string' && property.startsWith('/')) {
        return async (req: IncomingMessage, res: ServerResponse, body: unknown = {}) => {
          await run(property, res, body, req)
        }
      }
      return Reflect.get(object, property, receiver)
    },
  }) as unknown as RouteHarness
}

async function buildViews(uses: readonly ModuleUnit[], overrides: RouteHarnessOverrides): Promise<UnitViews> {
  const views: UnitViews = { stores: {}, configs: {}, clients: {}, services: {} }
  const cache = new Map<ModuleUnit, unknown>()
  const resolving = new Set<ModuleUnit>()

  const overrideFor = (definition: ServerUnitDefinition): { found: boolean; value?: unknown } => {
    const bucket = overrides[`${definition.kind}s` as keyof RouteHarnessOverrides]
    if (!bucket || !Object.hasOwn(bucket, definition.name)) return { found: false }
    return { found: true, value: bucket[definition.name] }
  }

  const resolveUnit = async (unit: ModuleUnit): Promise<unknown> => {
    if (cache.has(unit)) return cache.get(unit)
    if (resolving.has(unit)) {
      throw new Error(`[route-harness] circular dependency involving ${unit.kind}:${unit.name}`)
    }
    resolving.add(unit)
    try {
      const definition = getServerUnitDefinition(unit)
      const override = overrideFor(definition)
      if (override.found) {
        views[`${definition.kind}s`][definition.name] = override.value
        cache.set(unit, override.value)
        return override.value
      }

      for (const dependency of definition.uses) await resolveUnit(dependency)

      const moduleContext = createModuleContext(definition, views)
      const value = await definition.create(moduleContext)
      if (definition.init) await definition.init(value)
      views[`${definition.kind}s`][definition.name] = value
      cache.set(unit, value)
      return value
    } finally {
      resolving.delete(unit)
    }
  }

  for (const unit of uses) await resolveUnit(unit)
  return views
}

function createModuleContext(definition: ServerUnitDefinition, views: UnitViews): Record<string, unknown> {
  const selected = pickViews(definition.uses, views)
  switch (definition.kind) {
    case 'store':
      return { log: logger, env: { ...process.env } }
    case 'config':
      return { log: logger, env: { ...process.env }, stores: selected.stores }
    case 'client':
      return { log: logger, stores: selected.stores, configs: selected.configs }
    case 'service':
      return {
        log: logger,
        stores: selected.stores,
        configs: selected.configs,
        clients: selected.clients,
        services: selected.services,
      }
  }
}

function pickViews(uses: readonly ModuleUnit[], views: UnitViews) {
  return {
    stores: pickKind(uses, 'store', views.stores),
    configs: pickKind(uses, 'config', views.configs),
    clients: pickKind(uses, 'client', views.clients),
    services: pickKind(uses, 'service', views.services),
  }
}

function pickRouteViews(uses: readonly ModuleUnit[], views: UnitViews) {
  const selected = pickViews(uses, views)
  return {
    configs: selected.configs,
    clients: selected.clients,
    services: selected.services,
  }
}

function pickKind(uses: readonly ModuleUnit[], kind: ModuleUnit['kind'], source: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const picked: Record<string, unknown> = {}
  for (const unit of uses) {
    if (unit.kind === kind) picked[unit.name] = source[unit.name]
  }
  return picked
}

async function writeResult(result: unknown, response: ServerResponse): Promise<void> {
  // A stopped client can make the handler return without a response.
  if (result === undefined) return
  if (result !== null && typeof result === 'object') {
    if (RAW in result) {
      const respond = (result as Record<symbol, unknown>)[RAW]
      if (typeof respond === 'function') await respond(createReply(response))
      return
    }
    if (CREATED in result) {
      writeSuccess(response, (result as Record<symbol, unknown>)[CREATED], 201)
      return
    }
  }
  writeSuccess(response, result, 200)
}

function writeSuccess(response: ServerResponse, data: unknown, statusCode: number): void {
  if (response.writableEnded) return
  response.statusCode = statusCode
  response.setHeader('Content-Type', 'application/json')
  response.end(JSON.stringify({ status: 'SUCCESS', message: 'ok', data }))
}

function writeValidationError(response: ServerResponse, message: string): void {
  if (response.writableEnded) return
  response.statusCode = 400
  response.setHeader('Content-Type', 'application/json')
  response.end(JSON.stringify({
    status: 'VALIDATION_ERROR',
    message,
    data: null,
  }))
}

function writeWireError(response: ServerResponse, error: AppError): void {
  if (response.writableEnded) return
  response.statusCode = error.statusCode
  response.setHeader('Content-Type', 'application/json')
  response.end(JSON.stringify({
    status: error.code,
    message: getErrorResponseMessage(error, 'Internal server error'),
    data: null,
  }))
}

function createReply(response: ServerResponse): FastifyReply {
  const reply = {
    raw: response,
    hijack: () => {},
    header: (name: string, value: string | number | readonly string[]) => {
      response.setHeader(name, value)
      return reply
    },
    code: (statusCode: number) => {
      response.statusCode = statusCode
      return reply
    },
    status: (statusCode: number) => {
      response.statusCode = statusCode
      return reply
    },
    send: (payload?: unknown) => {
      if (response.writableEnded) return reply
      if (!response.statusCode) response.statusCode = 200
      if (payload === undefined) {
        response.end()
        return reply
      }
      response.setHeader('Content-Type', 'application/json')
      response.end(typeof payload === 'string' ? payload : JSON.stringify(payload))
      return reply
    },
  } as unknown as FastifyReply
  return reply
}

function createRequest(path: string, method: string): IncomingMessage {
  const request = new EventEmitter() as EventEmitter & IncomingMessage
  request.method = method
  request.url = path
  request.headers = { host: 'localhost', 'content-type': 'application/json' }
  return request as IncomingMessage
}

function createResponse(): HarnessResponse & ServerResponse {
  const response: HarnessResponse & ServerResponse = {
    statusCode: 200,
    headersSent: false,
    writableEnded: false,
    headers: {} as Record<string, string>,
    body: '',
    setHeader(name: string, value: string | number | readonly string[]): void {
      response.headers[name.toLowerCase()] = String(value)
    },
    end(value?: string | Uint8Array): void {
      const writable = response as unknown as { headersSent: boolean; writableEnded: boolean }
      writable.headersSent = true
      writable.writableEnded = true
      response.body = value ? Buffer.from(value).toString('utf8') : ''
    },
    json<T = unknown>(): T {
      return JSON.parse(response.body) as T
    },
  } as unknown as HarnessResponse & ServerResponse
  return response
}

function normalize(pathname: string): string {
  const path = pathname.split('?', 1)[0]
  if (path.length <= 1) return '/'
  return `/${path.replace(/^\/+|\/+$/g, '')}`
}
