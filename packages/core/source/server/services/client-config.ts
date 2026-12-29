import { createClientConfigService } from '@server/client-config/service'
import { createClientConfigVersionStore } from '@server/database/client-config-version-store'
import { databaseStore } from '../stores/database'
import { defineService } from '../units'
import { catalogService } from './catalog'
import { settingsService } from './settings'

/** Client configuration files and their persisted version history. */
export const clientConfigService = defineService({
  name: 'clientConfig',
  uses: [databaseStore, catalogService, settingsService] as const,
  create: context => createClientConfigService({
    versions: createClientConfigVersionStore(context.stores.database.config),
    logicalModels: context.services.catalog,
    settings: context.services.settings,
  }),
})
