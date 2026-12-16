import type { LogEntry, LogScope } from '@common/schemas'
import { getDataDb, type Database } from './index'

interface ListRuntimeLogsOptions {
  after?: number
  limit?: number
}

const DEFAULT_LIMIT = 500

type RuntimeLogRow = {
  id: number | bigint
  level: string
  scope: string
  message: string
  timestamp: number | bigint
}

/* mapLogRow moved into createRuntimeLogStore */

/* createRuntimeLog moved into createRuntimeLogStore */

/* listRuntimeLogs moved into createRuntimeLogStore */

export interface RuntimeLogFilter {
  level?: LogEntry['level']
  scope?: LogScope
  query?: string
}

export interface RuntimeLogPage {
  logs: LogEntry[]
  total: number
}

/* buildRuntimeLogConditions moved into createRuntimeLogStore */

/* listRuntimeLogsPaged moved into createRuntimeLogStore */

/* listAllRuntimeLogs moved into createRuntimeLogStore */

/* clearRuntimeLogs moved into createRuntimeLogStore */

/* pruneRuntimeLogsBefore moved into createRuntimeLogStore */


/** Store bound to an explicitly supplied database handle. */
export function createRuntimeLogStore(database: Database) {
  function mapLogRow(row: RuntimeLogRow): LogEntry {
    return {
      id: Number(row.id),
      level: row.level as LogEntry['level'],
      scope: row.scope as LogScope,
      message: row.message,
      timestamp: Number(row.timestamp),
    }
  }

  function createRuntimeLog(level: LogEntry['level'], scope: LogScope, message: string, timestamp = Date.now()): LogEntry {
    const result = database.$client
      .prepare('INSERT INTO runtime_logs (level, scope, message, timestamp) VALUES (?, ?, ?, ?)')
      .run(level, scope, message, timestamp)

    return {
      id: Number(result.lastInsertRowid),
      level,
      scope,
      message,
      timestamp,
    }
  }

  function listRuntimeLogs(options?: ListRuntimeLogsOptions): LogEntry[] {
    const after = options?.after ?? 0
    const limit = options?.limit ?? DEFAULT_LIMIT

    if (after > 0) {
      const rows = database.$client
        .prepare('SELECT id, level, scope, message, timestamp FROM runtime_logs WHERE id > ? ORDER BY id DESC LIMIT ?')
        .all(after, limit) as RuntimeLogRow[]
      return rows.map(mapLogRow)
    }

    const rows = database.$client
      .prepare('SELECT id, level, scope, message, timestamp FROM runtime_logs ORDER BY id DESC LIMIT ?')
      .all(limit) as RuntimeLogRow[]
    return rows.map(mapLogRow)
  }

  function buildRuntimeLogConditions(filter?: RuntimeLogFilter): {
    sql: string
    params: Array<string | number>
  } {
    const conditions: string[] = []
    const params: Array<string | number> = []
    if (filter?.level) {
      conditions.push('level = ?')
      params.push(filter.level)
    }
    if (filter?.scope) {
      conditions.push('scope = ?')
      params.push(filter.scope)
    }
    if (filter?.query) {
      conditions.push('message LIKE ?')
      params.push(`%${filter.query}%`)
    }
    return { sql: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '', params }
  }

  function listRuntimeLogsPaged(limit: number, offset: number, filter?: RuntimeLogFilter): RuntimeLogPage {
    const { sql, params } = buildRuntimeLogConditions(filter)
    const rows = database.$client
      .prepare(`SELECT id, level, scope, message, timestamp FROM runtime_logs ${sql} ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as RuntimeLogRow[]
    const countRow = database.$client
      .prepare(`SELECT count(*) AS total FROM runtime_logs ${sql}`)
      .get(...params) as { total: number | bigint } | undefined
    return { logs: rows.map(mapLogRow), total: Number(countRow?.total ?? 0) }
  }

  function listAllRuntimeLogs(): LogEntry[] {
    const rows = database.$client
      .prepare('SELECT id, level, scope, message, timestamp FROM runtime_logs ORDER BY id ASC')
      .all() as RuntimeLogRow[]
    return rows.map(mapLogRow)
  }

  function clearRuntimeLogs(): void {
    database.$client.prepare('DELETE FROM runtime_logs').run()
    database.$client.exec('PRAGMA incremental_vacuum(2000)')
  }

  function pruneRuntimeLogsBefore(retentionDays: number): number {
    if (!Number.isInteger(retentionDays) || retentionDays < 1) return 0
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000
    const result = database.$client.prepare('DELETE FROM runtime_logs WHERE timestamp < ?').run(cutoff)
    database.$client.exec('PRAGMA incremental_vacuum(2000)')
    return Number(result.changes)
  }

  return {
    createRuntimeLog,
    listRuntimeLogs,
    listRuntimeLogsPaged,
    listAllRuntimeLogs,
    clearRuntimeLogs,
    pruneRuntimeLogsBefore,
  }
}

/** Backwards-compatible module functions for non-application callers. */
export type CreateRuntimeLogStore = ReturnType<typeof createRuntimeLogStore>
let legacyDatabase: Database | null = null
let legacyStore: ReturnType<typeof createRuntimeLogStore> | null = null
function legacyBoundStore(): ReturnType<typeof createRuntimeLogStore> {
  const current = getDataDb()
  if (current !== legacyDatabase || legacyStore === null) {
    legacyDatabase = current
    legacyStore = createRuntimeLogStore(current)
  }
  return legacyStore
}

export const createRuntimeLog: ReturnType<typeof createRuntimeLogStore>['createRuntimeLog'] = (...args) => legacyBoundStore().createRuntimeLog(...args)

export const listRuntimeLogs: ReturnType<typeof createRuntimeLogStore>['listRuntimeLogs'] = (...args) => legacyBoundStore().listRuntimeLogs(...args)

export const listRuntimeLogsPaged: ReturnType<typeof createRuntimeLogStore>['listRuntimeLogsPaged'] = (...args) => legacyBoundStore().listRuntimeLogsPaged(...args)

export const listAllRuntimeLogs: ReturnType<typeof createRuntimeLogStore>['listAllRuntimeLogs'] = (...args) => legacyBoundStore().listAllRuntimeLogs(...args)

export const clearRuntimeLogs: ReturnType<typeof createRuntimeLogStore>['clearRuntimeLogs'] = (...args) => legacyBoundStore().clearRuntimeLogs(...args)

export const pruneRuntimeLogsBefore: ReturnType<typeof createRuntimeLogStore>['pruneRuntimeLogsBefore'] = (...args) => legacyBoundStore().pruneRuntimeLogsBefore(...args)
