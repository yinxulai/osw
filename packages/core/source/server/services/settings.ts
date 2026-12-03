import { defineService } from '@taicode/common-server'
import * as settings from '@server/database/settings-store'
import { readDataStorageBytes } from '@server/database'
import { validateOutboundProxyModeAndUrl } from '@server/infrastructure/network/outbound-proxy'
import { databaseStore } from '../stores/database'

/** 设置、运行控制与存储用量：写设置前的出站代理校验也收在这里。 */
export const settingsService = defineService({
  name: 'settings',
  uses: [databaseStore] as const,
  create: () => ({ ...settings, readDataStorageBytes, validateOutboundProxyModeAndUrl }),
})

export { readDataStorageBytes }
export * from '@server/database/settings-store'
export { validateOutboundProxyModeAndUrl }
