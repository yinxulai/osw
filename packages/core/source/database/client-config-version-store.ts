import { createHash } from 'node:crypto'
import { and, desc, eq, sql } from 'drizzle-orm'
import { generateId, now } from '@common/utils'
import type { ClientConfigVersion, ClientConfigVersionOrigin, ClientConfigVersionSummary } from '@common/client-config'
import { getConfigDb, type Database } from './index'
import { clientConfigVersions } from './config-schema'

/* hashClientConfigContent moved into createClientConfigVersionStore */

const PREVIEW_LENGTH = 240

/* toPreview moved into createClientConfigVersionStore */

const SUMMARY_COLUMNS = {
  id: clientConfigVersions.id,
  clientKey: clientConfigVersions.clientKey,
  filePath: clientConfigVersions.filePath,
  contentHash: clientConfigVersions.contentHash,
  sizeBytes: clientConfigVersions.sizeBytes,
  origin: clientConfigVersions.origin,
  note: clientConfigVersions.note,
  createdTime: clientConfigVersions.createdTime,
  content: clientConfigVersions.content,
} as const

/** `SUMMARY_COLUMNS` 选出来的行形状；`origin` 在库里是自由文本，取值时才收窄。 */
interface ClientConfigVersionRow {
  id: string
  clientKey: string
  filePath: string
  contentHash: string
  sizeBytes: number
  origin: string
  note: string
  createdTime: number
  content: string
}

/* toSummary moved into createClientConfigVersionStore */

/* toVersion moved into createClientConfigVersionStore */

export interface SaveClientConfigVersionInput {
  clientKey: string
  filePath: string
  content: string
  origin: ClientConfigVersionOrigin
  note?: string
}

/* saveClientConfigVersion moved into createClientConfigVersionStore */

/* selectVersionRows moved into createClientConfigVersionStore */

/* listClientConfigVersions moved into createClientConfigVersionStore */

/* listClientConfigVersionsWithContent moved into createClientConfigVersionStore */

/* getClientConfigVersion moved into createClientConfigVersionStore */

/* countClientConfigVersions moved into createClientConfigVersionStore */

export interface ClientConfigVersionSummaryCount {
  count: number
  lastTime: number | null
}

/* summarizeClientConfigVersions moved into createClientConfigVersionStore */


/** Store bound to an explicitly supplied database handle. */
export function createClientConfigVersionStore(database: Database) {
  /** 内容摘要。去重、以及「这次改动到底改没改」都以它为准。 */
  function hashClientConfigContent(content: string): string {
    return createHash('sha256').update(content, 'utf8').digest('hex')
  }

  function toPreview(content: string): string {
    return content.length > PREVIEW_LENGTH ? content.slice(0, PREVIEW_LENGTH) : content
  }

  function toSummary(row: ClientConfigVersionRow): ClientConfigVersionSummary {
    return {
      id: row.id,
      clientKey: row.clientKey,
      filePath: row.filePath,
      contentHash: row.contentHash,
      sizeBytes: row.sizeBytes,
      origin: (row.origin as ClientConfigVersionOrigin) ?? 'apply',
      note: row.note,
      createdTime: row.createdTime,
      preview: toPreview(row.content),
    }
  }

  function toVersion(row: ClientConfigVersionRow): ClientConfigVersion {
    return { ...toSummary(row), content: row.content }
  }

  /**
   * 存一个版本。
   *
   * 这就是用户要的那条规则：**同一份内容只存一次**。命中 `(clientKey, filePath, contentHash)`
   * 唯一索引时 `onConflictDoNothing` 什么也不写，返回 `null` 表示「本次没有新增版本」；
   * 由此「提交前自动备份」天然是幂等的——用户反复点同一个提交，历史里也只有一条。
   *
   * 返回 `null` 还有一个来源：内容为空。空文件不是「一个版本」，存下来只会让历史列表里
   * 多出一堆看不出区别的空条目。
   */
  function saveClientConfigVersion(input: SaveClientConfigVersionInput): ClientConfigVersionSummary | null {
    if (input.content === '') return null

    const db = database
    const time = now()
    const row = {
      id: generateId('ccv_'),
      clientKey: input.clientKey,
      filePath: input.filePath,
      contentHash: hashClientConfigContent(input.content),
      content: input.content,
      sizeBytes: Buffer.byteLength(input.content, 'utf8'),
      origin: input.origin,
      note: input.note ?? '',
      createdTime: time,
    }

    const inserted = db
      .insert(clientConfigVersions)
      .values(row)
      // 冲突即「这个版本已在库里」——按用户的说法，此时不更新、不新增。
      .onConflictDoNothing()
      .returning(SUMMARY_COLUMNS)
      .all()

    const created = inserted[0]
    return created ? toSummary(created) : null
  }

  function selectVersionRows(clientKey: string, filePath: string, limit: number): ClientConfigVersionRow[] {
    const db = database
    return db
      .select(SUMMARY_COLUMNS)
      .from(clientConfigVersions)
      .where(and(eq(clientConfigVersions.clientKey, clientKey), eq(clientConfigVersions.filePath, filePath)))
      .orderBy(desc(clientConfigVersions.createdTime), desc(clientConfigVersions.id))
      .limit(limit)
      .all()
  }

  /** 某个文件的历史版本，新的在前。 */
  function listClientConfigVersions(clientKey: string, filePath: string, limit = 100): ClientConfigVersionSummary[] {
    return selectVersionRows(clientKey, filePath, limit).map(toSummary)
  }

  /**
   * 同上，但带着**完整内容**回来。
   *
   * 版本列表要按「与当前文件相比改了哪几行」作摘要（见 `version-diff.ts`），那就得拿到两边的内容；
   * 一次查询把内容一起捎上，比每行再回头查一次省得多。
   */
  function listClientConfigVersionsWithContent(clientKey: string, filePath: string, limit = 100): ClientConfigVersion[] {
    return selectVersionRows(clientKey, filePath, limit).map(toVersion)
  }

  /** 取一个版本的完整内容（恢复时用）。 */
  function getClientConfigVersion(id: string): ClientConfigVersion | null {
    const db = database
    const row = db.select(SUMMARY_COLUMNS).from(clientConfigVersions).where(eq(clientConfigVersions.id, id)).get()
    if (!row) return null
    return toVersion(row)
  }

  /** 版本总数，用于展示与「历史被清空了吗」这类判断。 */
  function countClientConfigVersions(clientKey: string, filePath: string): number {
    const db = database
    return db
      .select({ id: clientConfigVersions.id })
      .from(clientConfigVersions)
      .where(and(eq(clientConfigVersions.clientKey, clientKey), eq(clientConfigVersions.filePath, filePath)))
      .all().length
  }

  /**
   * 某个客户端**名下所有文件**的版本数与最近一次备份时间。
   *
   * 列表页一行一个客户端，而版本是按文件存的，
   * 所以这里按客户端聚合，而不是复用 `countClientConfigVersions` 去数某一个文件。
   */
  function summarizeClientConfigVersions(clientKey: string): ClientConfigVersionSummaryCount {
    const row = database
      .select({ count: sql<number>`count(*)`, lastTime: sql<number | null>`max(${clientConfigVersions.createdTime})` })
      .from(clientConfigVersions)
      .where(eq(clientConfigVersions.clientKey, clientKey))
      .get()
    return { count: row?.count ?? 0, lastTime: row?.lastTime ?? null }
  }

  return {
    hashClientConfigContent,
    saveClientConfigVersion,
    listClientConfigVersions,
    listClientConfigVersionsWithContent,
    getClientConfigVersion,
    countClientConfigVersions,
    summarizeClientConfigVersions,
  }
}

/** Backwards-compatible module functions for non-application callers. */
export type CreateClientConfigVersionStore = ReturnType<typeof createClientConfigVersionStore>
let legacyDatabase: Database | null = null
let legacyStore: ReturnType<typeof createClientConfigVersionStore> | null = null
function legacyBoundStore(): ReturnType<typeof createClientConfigVersionStore> {
  const current = getConfigDb()
  if (current !== legacyDatabase || legacyStore === null) {
    legacyDatabase = current
    legacyStore = createClientConfigVersionStore(current)
  }
  return legacyStore
}

export const hashClientConfigContent: ReturnType<typeof createClientConfigVersionStore>['hashClientConfigContent'] = (...args) => legacyBoundStore().hashClientConfigContent(...args)

export const saveClientConfigVersion: ReturnType<typeof createClientConfigVersionStore>['saveClientConfigVersion'] = (...args) => legacyBoundStore().saveClientConfigVersion(...args)

export const listClientConfigVersions: ReturnType<typeof createClientConfigVersionStore>['listClientConfigVersions'] = (...args) => legacyBoundStore().listClientConfigVersions(...args)

export const listClientConfigVersionsWithContent: ReturnType<typeof createClientConfigVersionStore>['listClientConfigVersionsWithContent'] = (...args) => legacyBoundStore().listClientConfigVersionsWithContent(...args)

export const getClientConfigVersion: ReturnType<typeof createClientConfigVersionStore>['getClientConfigVersion'] = (...args) => legacyBoundStore().getClientConfigVersion(...args)

export const countClientConfigVersions: ReturnType<typeof createClientConfigVersionStore>['countClientConfigVersions'] = (...args) => legacyBoundStore().countClientConfigVersions(...args)

export const summarizeClientConfigVersions: ReturnType<typeof createClientConfigVersionStore>['summarizeClientConfigVersions'] = (...args) => legacyBoundStore().summarizeClientConfigVersions(...args)
