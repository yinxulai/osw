import { routeGroup } from '../define'
import { sendSuccess } from '../respond'
import { z } from 'zod'
import { LogScopeSchema } from '@common/schemas'
import { clearLogs, exportLogs, listLogsPaged } from '@server/management/infrastructure/log-buffer'

export const logRoutes = routeGroup()
  .post('/api/logs/list', handleListLogs)
  .post('/api/logs/export', handleExportLogs)
  .post('/api/logs/clear', handleClearLogs)

const ListLogsSchema = z.object({
  limit: z.number().int().positive().max(500).optional(),
  offset: z.number().int().nonnegative().optional(),
  level: z.enum(['log', 'warn', 'error', 'info', 'debug']).optional(),
  scope: LogScopeSchema.optional(),
  query: z.string().max(500).optional(),
})

function handleListLogs(body: unknown) {
  const { limit, offset, level, scope, query } = ListLogsSchema.parse(body)
  const pageSize = limit ?? 100
  const normalizedQuery = query?.trim() || undefined
  const result = listLogsPaged(pageSize, offset ?? 0, { level, scope, query: normalizedQuery })
  return sendSuccess({ logs: result.logs, total: result.total })
}

function handleExportLogs() {
  // 导出**不埋点**：这一段是纯文本的运行日志，从来不带请求 / 响应正文，所以上报它所能说的
  // 只有「用户点过一次下载」——不值得占一个事件名（契约注释里有完整取舍）。
  return sendSuccess({ content: exportLogs() })
}

function handleClearLogs() {
  clearLogs()
  return sendSuccess({ cleared: true })
}
