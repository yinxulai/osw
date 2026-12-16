import type { ServerResponse } from 'node:http'

/**
 * 直接写 Node `ServerResponse` 的场所（静态托管、hijack 后的流）用它回错误。
 *
 * 正常业务路由不经过这里：handler 返回数据、抛 `AppError`，信封由框架统一生成。
 */
export function sendEnvelopeError(res: ServerResponse, status: string, message: string, statusCode = 400, _params?: unknown): void {
  if (res.writableEnded) return
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify({ status, message, data: null }))
}
