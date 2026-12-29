import { createCloudSyncService } from '@server/management/cloud-sync/service'
import { createConfigSnapshotExporter } from '@server/management/cloud-sync/export-config-snapshot'
import { createConfigSnapshotImporter } from '@server/management/cloud-sync/import-config-snapshot'
import { secretsClient } from '../clients'
import { catalogService } from './catalog'
import { settingsService } from './settings'
import { defineService } from '../units'

/** Remote config snapshots, with every storage and secret dependency injected. */
export const cloudSyncService = defineService({
  name: 'cloudSync',
  uses: [catalogService, settingsService, secretsClient] as const,
  create: context => {
    const catalog = context.services.catalog
    const exportConfigSnapshot = createConfigSnapshotExporter({
      exportProviderBundle: catalog.exportProviderBundle,
      listLogicalModels: catalog.listLogicalModels,
      listSchedulingPolicies: catalog.listSchedulingPolicies,
      listProviderModels: catalog.listProviderModels,
      listProviders: catalog.listProviders,
    })
    const importConfigSnapshot = createConfigSnapshotImporter({
      importProviderBundle: catalog.importProviderBundle,
      logicalModels: catalog,
      models: catalog,
      providers: catalog,
    })
    return createCloudSyncService({
      settings: context.services.settings,
      secrets: context.clients.secrets,
      exportConfigSnapshot,
      importConfigSnapshot,
    })
  },
})
