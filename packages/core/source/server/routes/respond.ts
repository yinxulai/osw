import { AppError, type ErrorCode } from '@server/errors'

/**
 * 管理路由的返回值约定。
 *
 * 框架在 `preSerialization` 里把普通载荷包成 `{ status, message, data }`，所以成功路径
 * 不需要自己拼信封——`sendSuccess` 只是把「这是成功数据」写清楚，返回原值。
 */
export function sendSuccess<T>(data: T): T {
  return data
}

/**
 * 管理路由的失败约定。
 *
 * `AppError` 在构造时已经打上 common 的 `UserError` / `SystemError` 品牌，框架错误处理器
 * 会按 `statusCode` 选 HTTP 状态，并把 `code` 原样作为信封 `status`。错误码是稳定契约，
 * 文案只给日志与外部工具看；错误参数留在 `details`，不再进入响应信封。
 */
export function sendError(code: string, message: string, statusCode = 400, details?: unknown): void {
  throw new AppError(code as ErrorCode, statusCode, message, { details, wire: true })
}
