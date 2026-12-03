import { timingSafeEqual } from 'node:crypto'
import { definePlugin } from '@taicode/common-server'
import { MANAGEMENT_TOKEN_HEADER } from '@server/management/token'
import { runtimeConfig } from '../configs/runtime'
import type { FastifyReply, FastifyRequest } from 'fastify'

/** 开发形态下唯一的例外路径：生产形态必须表现为「不存在」。 */
const DEVELOPMENT_SEED_PATH = '/api/development/seed'
const ALLOWED_METHODS = 'POST, OPTIONS'

/**
 * 管理网关插件：CORS → 预检 → 路径/方法 → 凭证 → 开发路径。
 *
 * 顺序与旧 `gateway/access.ts` + `gateway/development.ts` 完全一致，理由也一样：
 * 预检不能被要求带凭证；对不存在的路径回 401 等于用状态码确认「凭证不对」；开发路径
 * 必须在凭证之后、路由之前，生产形态以 404 表现「不存在」。
 *
 * 所有业务路由声明 `access: 'public'`——管理端口只有一枚进程级口令，没有账号体系；
 * 口令由本插件统一守门，因此框架内置 auth 不会介入。
 */
export const managementAuthPlugin = definePlugin({
  name: 'management-auth',
  uses: [runtimeConfig] as const,
  setup(app, ctx) {
    app.addHook('onRequest', async (request, reply) => {
      const runtime = ctx.configs.runtime
      setCorsHeaders(request, reply)

      if (request.method === 'OPTIONS') {
        reply.code(204).send()
        return
      }

      const pathname = pathnameOf(request)
      if (!pathname.startsWith('/api/')) {
        // 框架内置路由（`/`、`/health`、`/system/*`）由框架应答，不归管理口守卫。
        if (isFrameworkPath(pathname)) return
        reply.code(404).send(envelope('RESOURCE_NOT_FOUND', `Management API path not found: ${pathname}`))
        return
      }

      const isTelemetryPreview = pathname === '/api/telemetry/preview' && request.method === 'GET'
      if (request.method !== 'POST' && !isTelemetryPreview) {
        reply.code(405).send(envelope('METHOD_NOT_ALLOWED', `Only POST is supported, received ${request.method}`))
        return
      }

      // 开发形态旁路：判据只来自启动配置，不来自请求内容（见旧 `gateway/access.ts` 的说明）。
      if (runtime.environment !== 'development' && !hasValidToken(request, runtime.token)) {
        reply.code(401).send(envelope('UNAUTHORIZED', 'Missing or invalid management token'))
        return
      }

      if (runtime.environment !== 'development' && pathname === DEVELOPMENT_SEED_PATH) {
        reply.code(404).send(envelope('NOT_FOUND', `API path not found: ${pathname}`))
      }
    })
  },
})

function envelope(status: string, message: string): { status: string; message: string; data: null } {
  return { status, message, data: null }
}

function pathnameOf(request: FastifyRequest): string {
  return new URL(request.raw.url ?? '/', 'http://localhost').pathname
}

/** 框架默认注册的系统路由；`/` 在没有静态控制台时也由框架返回。 */
function isFrameworkPath(pathname: string): boolean {
  return pathname === '/' || pathname === '/health' || pathname === '/system' || pathname.startsWith('/system/')
}

function setCorsHeaders(request: FastifyRequest, reply: FastifyReply): void {
  const origin = request.headers.origin
  if (typeof origin === 'string' && origin.length > 0) {
    reply.header('Access-Control-Allow-Origin', origin)
    reply.header('Vary', 'Origin')
  } else {
    reply.header('Access-Control-Allow-Origin', '*')
  }
  const requested = request.headers['access-control-request-headers']
  const value = Array.isArray(requested) ? requested.join(', ') : requested
  reply.header('Access-Control-Allow-Headers', typeof value === 'string' && value.trim() ? value : '*')
  reply.header('Access-Control-Allow-Methods', ALLOWED_METHODS)
}

/** 定长比较；重复头 / 缺头 / 宿主未给凭证一律当不匹配（fail-closed）。 */
function hasValidToken(request: FastifyRequest, expected: string | null): boolean {
  const provided = request.headers[MANAGEMENT_TOKEN_HEADER]
  if (expected === null) return false
  if (typeof provided !== 'string' || provided.length === 0) return false
  const expectedBytes = Buffer.from(expected, 'utf8')
  const providedBytes = Buffer.from(provided, 'utf8')
  if (expectedBytes.length !== providedBytes.length) return false
  return timingSafeEqual(expectedBytes, providedBytes)
}
