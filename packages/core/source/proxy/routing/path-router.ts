/**
 * 代理入口的路径匹配器（与 `node:http` 分发无关）。
 *
 * 管理服务的 HTTP 分发已经迁到 `defineServer` / `defineRouter`，这里只保留代理侧
 * 「按方法与路径挑选本地端点或协议入口」所需的最小匹配能力。入口路径都是字面量
 * （不含参数占位），因此按归一化后的字符串精确比较即可。
 */
export type HttpMethod = 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT'

/** 全部受支持的方法。声明「方法无关」的入口时按这个列表展开。 */
export const HTTP_METHODS: readonly HttpMethod[] = ['DELETE', 'GET', 'PATCH', 'POST', 'PUT']

interface PathRoute<THandler> {
  method: HttpMethod
  path: string
  handler: THandler
}

export class PathRouter<THandler> {
  private readonly routes: PathRoute<THandler>[] = []

  get(path: string, handler: THandler): this {
    return this.add('GET', path, handler)
  }

  post(path: string, handler: THandler): this {
    return this.add('POST', path, handler)
  }

  put(path: string, handler: THandler): this {
    return this.add('PUT', path, handler)
  }

  patch(path: string, handler: THandler): this {
    return this.add('PATCH', path, handler)
  }

  delete(path: string, handler: THandler): this {
    return this.add('DELETE', path, handler)
  }

  mount(routes: Record<string, THandler> | PathRouter<THandler>, method: HttpMethod = 'POST'): this {
    if (routes instanceof PathRouter) {
      for (const route of routes.routes) this.routes.push({ ...route })
      return this
    }
    for (const [path, handler] of Object.entries(routes)) this.add(method, path, handler)
    return this
  }

  match(method: string | undefined, pathname: string): PathRoute<THandler> | undefined {
    return findRoute(this.routes, method, pathname)
  }

  private add(method: HttpMethod, path: string, handler: THandler): this {
    this.routes.push({ method, path: normalizePathname(path), handler })
    return this
  }
}

export function normalizePathname(pathname: string): string {
  const path = pathname.split('?', 1)[0]
  if (path.length <= 1) return path || '/'
  return `/${path.replace(/^\/+|\/+$/g, '')}`
}

function findRoute<THandler>(routes: readonly PathRoute<THandler>[], method: string | undefined, pathname: string): PathRoute<THandler> | undefined {
  const normalizedMethod = method?.toUpperCase()
  const normalizedPath = normalizePathname(pathname)
  return routes.find(route => route.method === normalizedMethod && route.path === normalizedPath)
}
