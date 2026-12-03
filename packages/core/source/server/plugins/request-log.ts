import { definePlugin } from '@taicode/common-server'
import type { FastifyRequest } from 'fastify'

/**
 * 一条请求跑完之后的日志分级，与原 `server.ts` 的 `logCompleted` 同一判据：
 * 5xx 记 error；4xx 或超过 1s 记 warn；其余 debug。
 */
export const requestLogPlugin = definePlugin({
  name: 'request-log',
  setup(app) {
    const startedAt = new WeakMap<FastifyRequest, number>()
    app.addHook('onRequest', async (request) => {
      startedAt.set(request, Date.now())
    })
    app.addHook('onResponse', async (request, reply) => {
      const duration = Date.now() - (startedAt.get(request) ?? Date.now())
      const method = request.method ?? 'UNKNOWN'
      const url = request.raw.url ?? '/'
      const status = reply.statusCode
      const message = `[management] request completed method=${method} path=${url} status=${status} duration=${duration}ms`
      if (status >= 500) {
        request.log.error(message)
        return
      }
      if (status >= 400 || duration >= 1_000) {
        request.log.warn(message)
        return
      }
      request.log.debug(message)
    })
  },
})
