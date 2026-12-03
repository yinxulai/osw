import { EventEmitter } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { RouteContext, Router } from '@taicode/common-server'
import { AppError, getErrorResponseMessage } from '@server/errors'

// `Router` 在 `uses` 上逆变；测试只需要抹掉类型参数即可统一收纳各路由组。
type AnyRouter = Router<any>

/**
 * 路由单测的调用 harness（**测试专用**，不进生产导出）。
 *
 * 旧测试按 `routeGroup.invoke(path, res, body)` 调用 handler。重构后路由是
 * `defineRouter` 产出的纯数据数组，没有 `.invoke()`，于是这里只做一件事：找到匹配的
 * `Router`，用测试请求调用它真正的 `definition.handler`，再把返回值写成与旧分发器相同的
 * 响应形状。它不实现任何分发语义（路径匹配用精确比较），也不被运行期引用。
 *
 * 传输级的新信封（`{ status, message, data }`）由 `server/server.test.ts` 走真实
 * `startServer` + `app.inject()` 覆盖；这里验证的是路由 handler 的业务行为。
 */

export type RoutePathHandler = (request: IncomingMessage, response: ServerResponse, body?: unknown) => Promise<void>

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

export function routeHarness(routes: readonly AnyRouter[]): RouteHarness {
  const list = routes
  const find = (path: string): AnyRouter => {
    const normalized = normalize(path)
    const route = list.find(candidate => normalize(candidate.definition.path) === normalized)
    if (!route) throw new Error(`Test route not found: ${path}`)
    return route
  }

  const run = (path: string, response: ServerResponse, body: unknown, request?: IncomingMessage): Promise<void> => {
    const route = find(path)
    const definition = route.definition
    const req = request ?? createRequest(path, definition.method)
    const fastifyRequest = req as unknown as FastifyRequest & { raw?: IncomingMessage }
    fastifyRequest.raw = req
    const handle: FakeRequest = {
      params: {},
      query: definition.method === 'GET' ? body : {},
      body: definition.method === 'GET' ? undefined : body,
      headers: (req.headers as Readonly<Record<string, string | string[] | undefined>>) ?? {},
      method: definition.method,
      url: path,
      ip: '127.0.0.1',
      raw: fastifyRequest,
    }
    const fail = (error: unknown): never => {
      if (error instanceof AppError && error.wire) {
        writeWireError(response, error)
        return undefined as never
      }
      // 业务层错误会被 `normalizeError` 收成 INTERNAL_ERROR；旧测试断言的是原始原因，
      // 在 harness 里把 cause 还原出来，真实传输仍由 `server/server.test.ts` 覆盖。
      if (error instanceof AppError && !error.expose && error.cause instanceof Error) {
        throw error.cause
      }
      throw error
    }
    let result: unknown
    try {
      result = definition.handler(handle as never, createContext() as unknown as RouteContext<never>)
    } catch (error) {
      fail(error)
      return Promise.resolve()
    }
    if (isThenable(result)) {
      return Promise.resolve(result).then(value => writeResult(value, response), fail)
    }
    return writeResult(result, response)
  }

  const target: Record<string, unknown> = {
    invoke: async (path: string, response: ServerResponse, body: unknown = {}, request?: IncomingMessage) => {
      await run(path, response, body, request)
    },
    request: async (path: string, body: unknown = {}): Promise<HarnessResponse> => {
      const response = createResponse()
      await run(path, response as unknown as ServerResponse, body)
      return response
    },
    match: (method: string, path: string): AnyRouter | undefined => {
      const normalized = normalize(path)
      return list.find(candidate => candidate.definition.method === method.toUpperCase() && normalize(candidate.definition.path) === normalized)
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

function isThenable(value: unknown): value is Promise<unknown> {
  return typeof value === 'object' && value !== null && typeof (value as { then?: unknown }).then === 'function'
}

async function writeResult(result: unknown, response: ServerResponse): Promise<void> {
  // 客户端断开后 handler 返回 `undefined`：此时连接已不可写，不能再 `end()`。
  if (result === undefined) return
  if (result !== null && typeof result === 'object') {
    for (const symbol of Object.getOwnPropertySymbols(result)) {
      const value = (result as Record<symbol, unknown>)[symbol]
      if (typeof value === 'function') {
        await value(createReply(response))
        return
      }
      if (value !== undefined) {
        writeSuccess(response, value)
        return
      }
    }
  }
  writeSuccess(response, result)
}

/** common 统一成功信封 `{ status, message, data }`，与真实 `startServer` 一致。 */
function writeSuccess(response: ServerResponse, data: unknown): void {
  response.statusCode = 200
  response.setHeader('Content-Type', 'application/json')
  response.end(JSON.stringify({ status: 'SUCCESS', message: 'ok', data }))
}

/** 按 common 统一错误信封输出：`status` 即稳定错误码，`data` 恒为 `null`。 */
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

function createContext(): Record<string, unknown> {
  return {
    log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    configs: {},
    clients: {},
    services: {},
    requestId: 'test',
    user: undefined,
    token: undefined,
    setCookie: () => {},
    header: () => {},
  }
}

function createReply(response: ServerResponse): FastifyReply {
  const reply = {
    raw: response,
    hijack: () => {},
    header: () => reply,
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
      if (payload !== undefined) {
        response.setHeader('Content-Type', 'application/json')
        response.end(JSON.stringify(payload))
      } else {
        response.end()
      }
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
    headers: {} as Record<string, string>,
    body: '',
    setHeader(name: string, value: string | number | readonly string[]): void {
      response.headers[name.toLowerCase()] = String(value)
    },
    end(value?: string | Uint8Array): void {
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

