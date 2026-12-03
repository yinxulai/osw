import { defineService } from '@taicode/common-server'
import * as cloudSync from '@server/management/cloud-sync/service'
import { databaseStore } from '../stores/database'

/** 配置快照的远端同步（GitHub Gist 等后端）。 */
export const cloudSyncService = defineService({
  name: 'cloudSync',
  uses: [databaseStore] as const,
  create: () => ({ ...cloudSync }),
})

export * from '@server/management/cloud-sync/service'
