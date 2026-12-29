import {
  defineRouter,
  raw as rawResponse,
  type RouteContext,
  type RouteRequest,
  type RouteUses,
  type Router,
} from '@taicode/common-server'
import { z } from 'zod'
import type { FastifyReply } from 'fastify'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { normalizeError } from '@server/errors'

// `Router` 在 `uses` 上逆变；路由组只需要擦掉类型参数后统一收纳。
type AnyRouter = Router<any>

/** 路由处理器拿到的框架请求对象（含 `raw` 原始 `IncomingMessage`）。 */
export type RouteRequestHandle = RouteRequest

export interface ManagementRouteContext<
  Uses extends RouteUses = [],
  Body = unknown,
  Query = unknown,
> extends RouteContext<Uses> {
  readonly request: RouteRequest<undefined, Query, Body>
  /** 原始 Node 请求：仅用于监听 `aborted` 这类连接事件。 */
  readonly req: IncomingMessage
}

export type ManagementHandler<Uses extends RouteUses = [], Input = unknown> = (
  input: Input,
  context: ManagementRouteContext<Uses>,
) => unknown | Promise<unknown>

/** NDJSON 长响应：handler 自己写 `ServerResponse`，必须等到连接关闭才返回。 */
export type StreamHandler<Uses extends RouteUses = []> = (
  res: ServerResponse,
  context: ManagementRouteContext<Uses>,
) => void | Promise<void>

/** 需要直接操作 `FastifyReply` 的少数路由（如等响应 `finish` 后再触发宿主退出）。 */
export type RawHandler<Uses extends RouteUses = []> = (
  reply: FastifyReply,
  context: ManagementRouteContext<Uses>,
) => void | Promise<void>

/**
 * 管理端口的 operationId。
 *
 * 路径本身在本应用内唯一，用 `method + 路径` 组成稳定 key：`post.provider.list`
 * （`/api/provider/list`）。管理端口没有 RBAC，operationId 只用于 OpenAPI 与日志。
 */
function operationIdOf(method: string, path: string): string {
  const suffix = path.replace(/^\/+/, '').replace(/\//g, '.')
  return `${method.toLowerCase()}.${suffix}`
}

/**
 * 管理路由组：一个**数组**，同时带链式注册方法。
 *
 * 数组形态让 `defineServer({ routes })` 可以直接展开；链式方法把每个域的声明保持紧凑。
 * 每个方法最终都走 `defineRouter`，没有第二套分发器。`uses` 同时约束 handler 的上下文
 * 类型，并交给 common-server 在运行期只注入这里声明的 client / service。
 */
export class RouteGroup<Uses extends RouteUses = []> extends Array<AnyRouter> {
  readonly uses: Uses

  static get [Symbol.species](): ArrayConstructor {
    return Array
  }

  constructor(uses: Uses = [] as unknown as Uses) {
    super()
    this.uses = uses
  }

  post(path: string, handler: ManagementHandler<Uses>): this
  post<S extends z.ZodType>(path: string, schema: S, handler: ManagementHandler<Uses, z.infer<S>>): this
  post(path: string, schemaOrHandler: z.ZodType | ManagementHandler<Uses>, maybeHandler?: ManagementHandler<Uses>): this {
    const { schema, handler } = resolveRegistration(schemaOrHandler, maybeHandler)
    return this.add('POST', path, schema, handler)
  }

  get(path: string, handler: ManagementHandler<Uses>): this
  get<S extends z.ZodType>(path: string, schema: S, handler: ManagementHandler<Uses, z.infer<S>>): this
  get(path: string, schemaOrHandler: z.ZodType | ManagementHandler<Uses>, maybeHandler?: ManagementHandler<Uses>): this {
    const { schema, handler } = resolveRegistration(schemaOrHandler, maybeHandler)
    return this.add('GET', path, schema, handler)
  }

  stream(path: string, handler: StreamHandler<Uses>): this {
    this.push(defineRouter({
      method: 'POST',
      path,
      operationId: operationIdOf('POST', path),
      summary: `POST ${path}`,
      access: 'public',
      uses: this.uses,
      response: z.unknown(),
      handler: (request, context) => rawResponse(async reply => {
        try {
          // 长响应完全由 handler 接管：先 hijack，确保 Fastify 不会再套信封或重复发送。
          reply.hijack()
          reply.raw.statusCode = 200
          await handler(reply.raw, managementContext(context, request))
        } catch (error) {
          throw normalizeError(error)
        }
      }),
    }) as AnyRouter)
    return this
  }

  raw(path: string, handler: RawHandler<Uses>): this {
    this.push(defineRouter({
      method: 'POST',
      path,
      operationId: operationIdOf('POST', path),
      summary: `POST ${path}`,
      access: 'public',
      uses: this.uses,
      response: z.unknown(),
      handler: (request, context) => rawResponse(async reply => {
        try {
          await handler(reply, managementContext(context, request))
        } catch (error) {
          throw normalizeError(error)
        }
      }),
    }) as AnyRouter)
    return this
  }

  private add(method: 'POST' | 'GET', path: string, schema: z.ZodType | undefined, handler: ManagementHandler<Uses>): this {
    this.push(defineRouter({
      method,
      path,
      operationId: operationIdOf(method, path),
      summary: `${method} ${path}`,
      access: 'public',
      uses: this.uses,
      ...(schema ? { request: method === 'POST' ? { body: schema } : { query: schema } } : {}),
      response: z.unknown(),
      handler: async (request: RouteRequest<any, any, any>, context: RouteContext<any>) => {
        const input = method === 'POST' ? request.body : request.query
        try {
          return await handler(input, managementContext(context, request) as ManagementRouteContext<Uses>)
        } catch (error) {
          throw normalizeError(error)
        }
      },
    }) as AnyRouter)
    return this
  }
}

function resolveRegistration(schemaOrHandler: z.ZodType | ManagementHandler<RouteUses, any>, maybeHandler?: ManagementHandler<RouteUses, any>): { schema?: z.ZodType; handler: ManagementHandler<RouteUses, any> } {
  if (typeof schemaOrHandler === 'function') {
    return { handler: schemaOrHandler as ManagementHandler<RouteUses, any> }
  }
  if (!maybeHandler) throw new Error('Route handler is required')
  return { schema: schemaOrHandler, handler: maybeHandler as ManagementHandler<RouteUses, any> }
}

function managementContext<Uses extends RouteUses>(context: RouteContext<Uses>, request: RouteRequest<any, any, any>): ManagementRouteContext<Uses> {
  return {
    ...context,
    request,
    req: request.raw.raw,
  }
}

export function routeGroup<Uses extends RouteUses = []>(uses?: Uses): RouteGroup<Uses> {
  return new RouteGroup<Uses>(uses)
}
