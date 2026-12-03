/**
 * 管理 API 失败的统一错误类型与错误码本地化。
 *
 * 契约见 `apps/docs/specs/data/i18n.md` §5：
 * - 服务端只输出**英文**诊断消息；
 * - `status` 承载机器契约错误码，界面按它取本地化文案；
 * - 服务端不再下发插值参数，模板无法填充时退回 `message`。
 */

import type { ApiError } from '@common/schemas'
import { tryTranslate, type AppTranslator } from '@/i18n/active'

/**
 * 管理 API 调用失败。
 *
 * `message` 是**已经本地化**的界面文案，所以既有的 `toast.error(error.message)` 不需要逐个改写；
 * `diagnosticMessage` 保留服务端的英文原文，只给日志与「复制详情」用。
 */
export class ApiRequestError extends Error {
  readonly errorCode: string
  readonly diagnosticMessage: string

  constructor(error: ApiError) {
    super(localizeErrorCode(error.status, error.message))
    this.name = 'ApiRequestError'
    this.errorCode = error.status
    this.diagnosticMessage = error.message
  }
}

/**
 * 按错误码取界面文案；目录里没有这个码时退回英文诊断原文。
 *
 * 退回原文而不是「未知错误」：原文至少说清了事实（「供应商不存在：prov_x」），
 * 而且服务端先上线新错误码时界面不会集体退化成一句废话。
 */
export function localizeErrorCode(errorCode: string, diagnosticMessage: string): string {
  const translated = tryTranslate(`errors.${errorCode}`)
  // 模板里还留着 `{name}` 说明当前错误码需要插值参数，而新信封不再下发这些参数，
  // 与其把花括号原样呈现在界面上，不如退回服务端那句可读的英文诊断。
  return translated !== null && !translated.includes('{') ? translated : diagnosticMessage
}

/** 把任意异常转成可以直接展示的界面文案。 */
export function localizeError(t: AppTranslator, error: unknown): string {
  if (error instanceof ApiRequestError) return error.message
  if (error instanceof Error && error.message) return error.message
  return t('common.label.unknownError')
}
