import { definePlugin } from '@taicode/common-server'
import { createConsoleHost } from '@server/management/gateway/console-host'
import { runtimeConfig } from '../configs/runtime'

/**
 * 静态控制台：必须排在凭证门之前。
 *
 * 命中静态产物（含 SPA 回退）后 `reply.hijack()`，后续钩子与路由都不再执行；`/api/*`
 * 与非 GET/HEAD 原样放过，交给管理凭据插件。
 *
 * 框架内置的探活与系统信息路由（`/health`、`/system/*`）必须放行给框架：它们不是
 * 控制台页面，被 SPA 回退吃掉会让探活拿到一份 HTML。
 */
export const consoleHostPlugin = definePlugin({
  name: 'console-host',
  uses: [runtimeConfig] as const,
  setup(app, ctx) {
    let cached: { root: string; host: ReturnType<typeof createConsoleHost> } | null = null
    app.addHook('onRequest', async (request, reply) => {
      const { webRoot, token } = ctx.configs.runtime
      if (!webRoot) return
      if (request.method !== 'GET' && request.method !== 'HEAD') return
      const pathname = new URL(request.raw.url ?? '/', 'http://localhost').pathname
      if (pathname === '/api' || pathname.startsWith('/api/')) return
      // 框架内置路由归框架：`/` 例外——它就是要交给控制台入口页。
      if (pathname === '/health' || pathname === '/system' || pathname.startsWith('/system/')) return

      if (!cached || cached.root !== webRoot) {
        cached = { root: webRoot, host: createConsoleHost(webRoot, token) }
      }
      reply.hijack()
      await cached.host.handle(request.raw, reply.raw)
    })
  },
})
