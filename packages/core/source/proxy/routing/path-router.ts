/**
 * 代理入口的路径匹配器（与 `node:http` 分发无关）。
 *
 * 管理服务的 HTTP 分发已经迁到 `defineServer` / `defineRouter`，这里只保留代理侧
 * 「按方法与路径挑选本地端点或协议入口」所需的最小匹配能力。路径可以是字面量，
 * 也可以包含 `{name}` 参数段（例如 Gemini 的 `/models/{model}:generateContent`）。
 * 字面量优先于参数模式，避免动态入口吞掉更具体的接口。
 */
export type HttpMethod = 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT'

/** 全部受支持的方法。声明「方法无关」的入口时按这个列表展开。 */
export const HTTP_METHODS: readonly HttpMethod[] = ['DELETE', 'GET', 'PATCH', 'POST', 'PUT']

interface PathRoute<THandler> {
  method: HttpMethod
  path: string
  pattern: RegExp | null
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
    const normalized = normalizePathname(path)
    this.routes.push({ method, path: normalized, pattern: compilePathPattern(normalized), handler })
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
    ?? routes.find(route => route.method === normalizedMethod && route.pattern?.test(normalizedPath) === true)
}

function compilePathPattern(path: string): RegExp | null {
  if (!path.includes('{') && !path.includes('}')) return null

  let source = '^'
  let cursor = 0
  for (const match of path.matchAll(/\{([^{}]*)\}/g)) {
    const index = match.index ?? 0
    const literal = path.slice(cursor, index)
    assertNoStrayBraces(literal, path)
    source += escapeRegExp(literal)
    const name = match[1]
    if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(`Invalid path parameter in route pattern: ${path}`)
    source += '([^/]+)'
    cursor = index + match[0].length
  }
  const tail = path.slice(cursor)
  assertNoStrayBraces(tail, path)
  return new RegExp(`${source}${escapeRegExp(tail)}$`)
}

function assertNoStrayBraces(part: string, path: string): void {
  if (part.includes('{') || part.includes('}')) throw new Error(`Invalid path parameter in route pattern: ${path}`)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
