import { defineRouter, raw as rawResponse, type Router, type RouteRequest } from '@taicode/common-server'
import { z } from 'zod'
import type { FastifyReply } from 'fastify'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { normalizeError } from '@server/errors'

/** 路由处理器拿到的框架请求对象（含 `raw` 原始 `IncomingMessage`）。 */
export type RouteRequestHandle = RouteRequest

export interface ManagementRouteContext {
  readonly request: RouteRequest
  /** 原始 Node 请求：仅用于监听 `aborted` 这类连接事件。 */
  readonly req: IncomingMessage
}

export type ManagementHandler = (body: unknown, context: ManagementRouteContext) => unknown | Promise<unknown>

/** NDJSON 长响应：handler 自己写 `ServerResponse`，必须等到连接关闭才返回。 */
export type StreamHandler = (res: ServerResponse) => void | Promise<void>

/** 需要直接操作 `FastifyReply` 的少数路由（如等响应 `finish` 后再触发宿主退出）。 */
export type RawHandler = (reply: FastifyReply) => void | Promise<void>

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
 * 数组形态让 `defineServer({ routes })` 可以直接展开；链式方法只是让每个域的
 * 路由声明读起来仍然紧凑。每一条最终都走 `defineRouter`，没有第二套分发器。
 */
export class RouteGroup extends Array<Router<[]>> {
  post(path: string, handler: ManagementHandler): this {
    return this.add('POST', path, handler)
  }

  get(path: string, handler: ManagementHandler): this {
    return this.add('GET', path, handler)
  }

  stream(path: string, handler: StreamHandler): this {
    this.push(defineRouter({
      method: 'POST',
      path,
      operationId: operationIdOf('POST', path),
      summary: `POST ${path}`,
      access: 'public',
      response: z.unknown(),
      handler: () => rawResponse(async reply => {
        // 长响应完全由 handler 接管：先 hijack，确保 Fastify 不会再套信封或重复发送。
        reply.hijack()
        reply.raw.statusCode = 200
        await handler(reply.raw)
      }),
    }))
    return this
  }

  raw(path: string, handler: RawHandler): this {
    this.push(defineRouter({
      method: 'POST',
      path,
      operationId: operationIdOf('POST', path),
      summary: `POST ${path}`,
      access: 'public',
      response: z.unknown(),
      handler: () => rawResponse(handler),
    }))
    return this
  }

  private add(method: 'POST' | 'GET', path: string, handler: ManagementHandler): this {
    this.push(defineRouter({
      method,
      path,
      operationId: operationIdOf(method, path),
      summary: `${method} ${path}`,
      access: 'public',
      response: z.unknown(),
      handler: async request => {
        const body = method === 'POST' ? request.body : request.query
        // 与旧 `error-handler` 对齐：域错误原样透出，zod → VALIDATION_ERROR，SQLite 唯一冲突
        // → DUPLICATE_RESOURCE，其余 → INTERNAL_ERROR。框架只认 common 品牌，所以在这里收口。
        try {
          return await handler(body, { request, req: request.raw.raw })
        } catch (error) {
          throw normalizeError(error)
        }
      },
    }))
    return this
  }
}

export function routeGroup(): RouteGroup {
  return new RouteGroup()
}
