import type { LiveRequest, RequestLogEntry } from '@common/schemas'
import { isRequestExecuting } from './execution'

/**
 * 请求列表里的一行。
 *
 * 列表只有一张，但一行可以是两种东西：
 *
 * - `execution` —— **用实时形态**：内容来自代理进程内存里的台账，展开是「实时执行详情」。
 * - `log` —— **用落库形态**：内容来自数据库，展开是「请求执行详情」。
 *
 * 用同一个列表装两种行，是这一页最重要的取舍：进行中的请求不是另一张表，而是同一张表的
 * 最新那几行。请求还在内存台账里执行时用实时形态；台账一落定就立即退出实时形态。
 *
 * 选哪种形态只看 {@link shouldUseLiveRow}，不要在其他地方再写一遍。
 */
export type RequestLogsRow =
  | { kind: 'execution'; live: LiveRequest }
  | { kind: 'log'; log: RequestLogEntry }

interface BuildRequestLogRowsInput {
  /** 落库的记录，本页本筛选的那一批，顺序即展示顺序。 */
  logs: RequestLogEntry[]
  /** 台账里的全部请求（进行中在前）。 */
  liveRequests: LiveRequest[]
  /** 是否允许补入「台账里有、这一页却没有」的请求；筛选与翻页会把它关掉。 */
  injectLive: boolean
}

/**
 * 这一行此刻该用实时形态还是落库形态。**整个页面只有这一处判断。**
 *
 * 只认台账：台账说还在跑就用实时形态；台账一落定就立即交回落库形态，不等待数据库轮询，
 * 也不因为用户展开着而额外保留。
 */
export function shouldUseLiveRow(live: LiveRequest | undefined): live is LiveRequest {
  return isRequestExecuting(live)
}

/**
 * 把库里的记录与内存里的台账合成一页要显示的行。
 *
 * **顺序、分页、筛选一律由数据库那一份决定**，台账只做两件事：
 *
 * 1. 同 id 的行按 {@link shouldUseLiveRow} 决定用哪一份。
 * 2. 把台账里还没有对应记录的请求**补在最前面**。
 *
 * 第 2 条不是重复：库里的 `pending` 行是请求入口写下的一副空壳，而「不记录请求日志」
 * 打开时它根本不会写；写入本身也可能失败或比推送慢一拍。补的是「这件事发生过」本身，
 * 而不是任何一条落库事实。
 *
 * `injectLive` 关掉时只做第 1 条——筛选与翻页是用户明确的意图，
 * 补进去的行会绕过它们（比如按「失败」筛选却冒出几条进行中的请求）。
 */
export function buildRequestLogRows(input: BuildRequestLogRowsInput): RequestLogsRow[] {
  const liveById = new Map(input.liveRequests.map(request => [request.id, request]))
  const rows = input.logs.map((log): RequestLogsRow => {
    const live = liveById.get(log.id)
    if (shouldUseLiveRow(live)) return { kind: 'execution', live }
    return { kind: 'log', log }
  })

  if (!input.injectLive) return rows
  const known = new Set(input.logs.map(log => log.id))
  // 只补入还在跑的请求。已经落定、库里却还没有记录的请求不再凭空占位，等落库记录
  // 出现后由历史行接管。
  const injected = input.liveRequests
    .filter(request => !known.has(request.id) && shouldUseLiveRow(request))
    .map((request): RequestLogsRow => ({ kind: 'execution', live: request }))
  return [...injected, ...rows]
}
